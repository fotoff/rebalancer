/**
 * Trigger execution logic, free of I/O so every failure path can be tested.
 *
 * Order of operations for one trade:
 *   verify owner's signature -> price -> quote -> sanity check -> estimate gas
 *   -> sign locally -> CLAIM (atomic, stores tx hash) -> broadcast -> receipt
 *
 * The hash is stored before the broadcast. Whatever happens afterwards (timeout,
 * crash, API outage) the trigger is no longer active, so it cannot run twice;
 * reconcile() settles the outcome from the chain.
 */
import { keccak256, parseUnits } from "viem";

const lc = (a) => a.toLowerCase();
const short = (e) => String(e?.shortMessage || e?.message || e).split("\n")[0].slice(0, 160);

/** Deepest pool per token wins; a thin pool must not be able to set the price. */
export function pickPrices(pairs, minLiquidityUsd) {
  const best = {};
  for (const p of pairs) {
    const addr = p.baseToken?.address?.toLowerCase();
    const price = Number(p.priceUsd);
    const liq = Number(p.liquidity?.usd ?? 0);
    if (!addr || !Number.isFinite(price) || price <= 0 || liq < minLiquidityUsd) continue;
    if (!best[addr] || liq > best[addr].liq) best[addr] = { price, liq };
  }
  return Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.price]));
}

/**
 * Current value of what the trigger watches, or null when it cannot be known.
 *
 * Ratio is price(token1)/price(token2) in the order the USER saw. pairId is
 * sorted by address and says nothing about that order; direction does.
 */
export function currentValue(t, prices) {
  if (t.metric === "price") return prices[lc(t.priceToken || t.fromToken)] ?? null;
  if (t.metric !== "ratio") return null;
  const [t1, t2] = t.direction === "1to2" ? [t.fromToken, t.toToken] : [t.toToken, t.fromToken];
  const p1 = prices[lc(t1)];
  const p2 = prices[lc(t2)];
  return p1 && p2 ? p1 / p2 : null;
}

export function isFired(t, value) {
  if (t.type === "gte") return value >= t.value;
  if (t.type === "lte") return value <= t.value;
  if (t.type === "eq") return Math.abs(value - t.value) / t.value < 0.005;
  return false;
}

export function amountToSell(t, balance, decimals) {
  const amount = Number(t.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`invalid amount ${t.amount}`);
  if (t.amountMode === "percent") {
    if (amount > 100) throw new Error(`invalid percent ${amount}`);
    return (balance * BigInt(Math.round(amount * 100))) / 10_000n;
  }
  if (t.amountMode !== "tokens") throw new Error(`invalid amountMode ${t.amountMode}`);
  if (amount > 1e15) throw new Error(`amount out of range ${amount}`);
  const text = amount.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: Math.min(decimals, 20) });
  const raw = parseUnits(text, decimals);
  return raw > balance ? balance : raw;
}

/**
 * deps: { api, chain, getPairs, getQuote, now, log }
 * cfg:  { live, maxTradeUsd, maxLossPct, minLiquidityUsd, pendingTimeoutMs }
 */
export function createChecker(deps, cfg) {
  const { api, chain, getPairs, getQuote, log, now = Date.now } = deps;
  let running = false;

  async function reconcile() {
    for (const t of await api.pending()) {
      try {
        const r = await chain.getReceipt(t.txHash);
        if (r) await settle(t, t.txHash, r);
        else if (now() - Date.parse(t.lastTriggered) > cfg.pendingTimeoutMs) {
          log(`  ⚠ ${t.id}: tx ${t.txHash} never landed — disabling, owner must re-enable`);
          await api.finish(t.id, { status: "disabled", autoTaskId: "expired" });
        }
      } catch (e) {
        log(`  ⚠ reconcile ${t.id}: ${short(e)}`);
      }
    }
  }

  async function settle(t, hash, receipt) {
    if (receipt.status !== "success") {
      log(`  ❌ ${t.id}: reverted on-chain ${hash}`);
      await api.finish(t.id, { status: "disabled", autoTaskId: "reverted" });
      return;
    }
    log(`  ✅ ${t.id}: confirmed in block ${receipt.blockNumber} ${hash}`);
    // Amounts come from the Rebalanced event: what happened, not what was quoted.
    const fill = chain.readFill(receipt);
    // Close the trigger first: if this throws, reconcile() retries, and history
    // must not be written twice.
    await api.finish(t.id, { status: "triggered", autoTaskId: null });
    if (fill) await api.history(t, hash, fill);
  }

  async function runTrigger(t, prices) {
    const value = currentValue(t, prices);
    if (value === null) return "no-price";
    if (!isFired(t, value)) return "not-fired";
    log(`  🔥 ${t.id} fired (${t.metric} ${t.type} ${t.value}, now ${value.toPrecision(6)})`);

    if (!(await chain.verifyOwner(t))) {
      log(`  ⛔ ${t.id}: no valid owner signature — refusing`);
      return "unsigned";
    }
    const vault = await chain.vaultOf(t.userAddress);
    if (!vault) return "no-vault";
    if (lc(await chain.vaultOwner(vault)) !== lc(t.userAddress)) {
      log(`  ⛔ ${t.id}: vault ${vault} now belongs to someone else — refusing`);
      return "not-owner";
    }

    const balance = await chain.balanceOf(t.fromToken, vault);
    // Throws on failure. Guessing 18 would turn "sell 10 USDC" into "sell all".
    const [decIn, decOut] = [await chain.decimals(t.fromToken), await chain.decimals(t.toToken)];
    const amountIn = amountToSell(t, balance, decIn);
    if (amountIn === 0n) return "empty";

    const pIn = prices[lc(t.fromToken)];
    const pOut = prices[lc(t.toToken)];
    if (!pIn || !pOut) return "no-price";
    const usdIn = (Number(amountIn) / 10 ** decIn) * pIn;
    if (usdIn > cfg.maxTradeUsd) {
      log(`  ⏭ ${t.id}: $${usdIn.toFixed(2)} exceeds the $${cfg.maxTradeUsd} per-trade cap`);
      return "over-cap";
    }

    const quote = await getQuote(vault, t.fromToken, t.toToken, amountIn);
    // Pairs without an oracle rely on this number alone, so check it against the
    // market before letting it become the on-chain floor.
    const usdMin = (Number(quote.toAmountMin) / 10 ** decOut) * pOut;
    if (usdMin < usdIn * (1 - cfg.maxLossPct / 100)) {
      log(`  ⏭ ${t.id}: quote returns $${usdMin.toFixed(4)} for $${usdIn.toFixed(4)} — too much loss`);
      return "bad-quote";
    }

    let raw;
    try {
      raw = await chain.signRebalance(vault, t, amountIn, quote);
    } catch (e) {
      log(`  ⚠ ${t.id}: cannot prepare tx (policy, oracle or gas): ${short(e)}`);
      return "would-revert";
    }
    const hash = keccak256(raw);

    if (!cfg.live) {
      log(`  👁 ${t.id}: DRY RUN — signed, NOT sent: $${usdIn.toFixed(4)} via ${quote.tool}`);
      return "dry-run";
    }
    if (!(await api.claim(t.id, hash))) {
      log(`  ⏭ ${t.id}: already claimed`);
      return "claimed-elsewhere";
    }
    try {
      await chain.broadcast(raw);
      log(`  📤 ${t.id}: sent ${hash}`);
    } catch (e) {
      // The node may have accepted it before the error: leave it to reconcile().
      log(`  ⚠ ${t.id}: broadcast error, will check ${hash} later: ${short(e)}`);
      return "sent-unknown";
    }
    const receipt = await chain.waitReceipt(hash).catch(() => null);
    if (!receipt) {
      log(`  ⏳ ${t.id}: not confirmed yet, will check later`);
      return "pending";
    }
    await settle(t, hash, receipt);
    return receipt.status === "success" ? "done" : "reverted";
  }

  /** One pass. Returns outcomes by trigger id, or null if a pass is in progress. */
  async function run() {
    if (running) {
      log("  ⏭ previous pass still running");
      return null;
    }
    running = true;
    const out = {};
    try {
      await reconcile();
      const list = await api.active();
      const signed = list.filter((t) => t.auth);
      log(`  ${list.length} active trigger(s), ${signed.length} signed by owner`);
      if (!signed.length) return out;
      const tokens = [...new Set(signed.flatMap((t) => [t.fromToken, t.toToken, t.priceToken].filter(Boolean).map(lc)))];
      const prices = pickPrices(await getPairs(tokens), cfg.minLiquidityUsd);
      for (const t of signed) {
        // One bad trigger must not stop everyone else's.
        try {
          out[t.id] = await runTrigger(t, prices);
        } catch (e) {
          out[t.id] = "error";
          log(`  ⚠ ${t.id}: ${short(e)}`);
        }
      }
      const counts = {};
      for (const o of Object.values(out)) counts[o] = (counts[o] ?? 0) + 1;
      log(`  result: ${JSON.stringify(counts)}`);
    } finally {
      running = false;
    }
    return out;
  }

  return { run };
}
