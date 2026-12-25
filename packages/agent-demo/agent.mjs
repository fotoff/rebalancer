#!/usr/bin/env node
/**
 * Reference autonomous rebalancing agent for Base.
 *
 * The whole point of this file is that it holds no funds. It trades out of a
 * vault someone else owns, inside limits they set, and the chain rejects it if
 * it steps outside them. It cannot withdraw, and where the pair has an oracle it
 * cannot accept a worse price. So the interesting logic here is deciding *whether* to trade.
 *
 * Each cycle:
 *   1. canTrade()  — ask the vault whether we're allowed right now, and why not
 *   2. signal      — buy a rebalancing decision (x402, $0.01) or read the free one
 *   3. quote       — ask LI.FI for a route, with the VAULT as sender and recipient
 *   4. agentTrade()— submit; the vault enforces the oracle floor over our min-out
 *
 * Safety: nothing is broadcast unless --execute is passed. Without it the agent
 * runs the full decision path and prints the transaction it *would* send.
 *
 *   node agent.mjs --once            # one dry cycle, free signal, no broadcast
 *   node agent.mjs --once --force    # ignore the signal (testing/demo only)
 *   node agent.mjs --once --pay      # probe free, pay $0.01 only if there is a signal
 *   node agent.mjs --once --pay-always  # pay for every poll (demo of the flow)
 *   node agent.mjs --execute         # live: real trades, on a loop
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  erc20Abi,
  formatUnits,
  parseUnits,
} from "viem";
import { keccak256, encodePacked, parseAbiItem, parseEventLogs } from "viem";
import { appendFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

// Node does not read .env on its own. loadEnvFile lands in 20.12; on anything
// older the operator can still export the variables or use --env-file.
try {
  process.loadEnvFile(new URL(".env", import.meta.url).pathname);
} catch {
  /* no .env, or a Node too old — fall through to the env check below */
}

// ─── Flags ────────────────────────────────────────────────
const argv = new Set(process.argv.slice(2));
const EXECUTE = argv.has("--execute");
const ONCE = argv.has("--once");
const PAY_FOR_SIGNAL = argv.has("--pay");
// Override the signal gate. The chain still enforces every limit — this only
// skips *our* opinion about whether the trade is worth making.
const FORCE = argv.has("--force");
// Pay for every poll instead of probing first. Kept for demonstrating the
// payment flow; probing is the sane default because most polls have no answer
// worth buying.
const PAY_ALWAYS = argv.has("--pay-always");

// ─── Config ───────────────────────────────────────────────
const RPC_URL = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const VAULT = process.env.AGENT_VAULT_ADDRESS;
const PRIVATE_KEY = process.env.AGENT_PRIVATE_KEY;
const API = process.env.REBALANCER_API || "https://tokenrebalancer.com";
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 15 * 60 * 1000);

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WETH = "0x4200000000000000000000000000000000000006";

// The pair this agent is authorised for, in the direction the agent page suggests.
const FROM = process.env.FROM_TOKEN || USDC;
const TO = process.env.TO_TOKEN || WETH;
// Share of the vault's balance per trade, before the owner's limits cut it down.
const TRADE_FRACTION = Number(process.env.TRADE_FRACTION || 0.25);

const SIGNAL_PRICE = 10_000n; // $0.01, 6 decimals

const LIFI_QUOTE_URL = "https://li.quest/v1/quote";
const SLIPPAGE = 0.01; // 1%, matching the grant the UI issues

// Minimal ABI — only what the agent actually calls.
const VAULT_ABI = [
  {
    type: "function",
    name: "canTrade",
    stateMutability: "view",
    inputs: [
      { name: "agent", type: "address" },
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "amountIn", type: "uint256" },
    ],
    outputs: [
      { name: "allowed", type: "bool" },
      { name: "reason", type: "string" },
    ],
  },
  {
    type: "function",
    name: "remainingBudget",
    stateMutability: "view",
    inputs: [
      { name: "agent", type: "address" },
      { name: "token", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "permissions",
    stateMutability: "view",
    inputs: [{ type: "address" }, { type: "bytes32" }],
    outputs: [
      { name: "enabled", type: "bool" },
      { name: "maxSlippageBps", type: "uint16" },
      { name: "cooldown", type: "uint32" },
      { name: "lastExec", type: "uint64" },
      { name: "expiresAt", type: "uint64" },
      { name: "maxNotional", type: "uint128" },
      { name: "trustAgentMinOut", type: "bool" },
    ],
  },
  {
    type: "function",
    name: "agentTrade",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "amountIn", type: "uint256" },
      { name: "router", type: "address" },
      { name: "swapData", type: "bytes" },
      { name: "agentMinOut", type: "uint256" },
    ],
    outputs: [{ name: "received", type: "uint256" }],
  },
];

function requireEnv() {
  // The placeholders from .env.example count as missing too.
  const missing = [];
  if (!/^0x[0-9a-fA-F]{40}$/.test(VAULT ?? "")) missing.push("AGENT_VAULT_ADDRESS");
  if (!/^0x[0-9a-fA-F]{64}$/.test(PRIVATE_KEY ?? "")) missing.push("AGENT_PRIVATE_KEY");
  if (missing.length) {
    console.error(`Not set in .env, or not a full 0x… value: ${missing.join(", ")}.`);
    process.exit(1);
  }
}

/**
 * Only --pay needs x402-fetch, and it brings hundreds of packages with it, so it
 * is not installed by default. Say so at the start and not halfway through a cycle.
 */
async function requirePaymentLibrary() {
  if (!PAY_FOR_SIGNAL) return;
  try {
    await import("x402-fetch");
  } catch (e) {
    if (e?.code !== "ERR_MODULE_NOT_FOUND") throw e;
    console.error(
      "--pay needs the x402-fetch package. Install it here with:\n" +
        "  npm install --ignore-scripts --workspaces=false --no-save x402-fetch@1.2.0"
    );
    process.exit(1);
  }
}

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ─── Execution receipt ────────────────────────────────────

/**
 * A record of what the agent was permitted to do, what it decided, and what
 * happened — written every cycle, including the cycles where it does nothing.
 *
 * Refusals are the point. A well-behaved agent checks canTrade() and stays
 * home, which leaves no transaction and no event, so on-chain history cannot
 * distinguish restraint from inactivity — while an agent that spams doomed
 * transactions at least leaves failed ones. Recording the refusal is the only
 * way round that, and it has to happen here: a revert rolls back its own logs,
 * so the contract cannot report why it said no.
 */
const RECEIPTS_FILE = process.env.RECEIPTS_FILE || "receipts.jsonl";

const pairKey = (a, b) =>
  keccak256(encodePacked(["address", "address"], [a, b]));

/** Read the grant as it stands right now, straight from the vault. */
async function readGrant(publicClient, agent, decimals) {
  const [p, remaining] = await Promise.all([
    publicClient.readContract({
      address: VAULT,
      abi: VAULT_ABI,
      functionName: "permissions",
      args: [agent, pairKey(FROM, TO)],
    }),
    publicClient.readContract({
      address: VAULT,
      abi: VAULT_ABI,
      functionName: "remainingBudget",
      args: [agent, FROM],
    }),
  ]);
  const [enabled, maxSlippageBps, cooldown, lastExec, expiresAt, maxNotional, trustAgentMinOut] = p;
  const unlimited = (v) => (v === 0n ? "unlimited" : formatUnits(v, decimals));
  return {
    enabled,
    max_slippage_bps: Number(maxSlippageBps),
    cooldown_s: Number(cooldown),
    last_exec: lastExec === 0n ? null : new Date(Number(lastExec) * 1000).toISOString(),
    stale_after: expiresAt === 0n ? null : new Date(Number(expiresAt) * 1000).toISOString(),
    max_per_trade: unlimited(maxNotional),
    // Whose number becomes the floor: the oracle's, or the agent's own quote.
    quote_source: trustAgentMinOut ? "agent" : "oracle",
    budget_24h_remaining:
      remaining > 2n ** 200n ? "unlimited" : formatUnits(remaining, decimals),
    // The most one trade may sell right now: raw units, kept out of the receipt.
    cap: maxNotional !== 0n && maxNotional < remaining ? maxNotional : remaining,
  };
}

function writeReceipt(r) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...r });
  try {
    appendFileSync(new URL(RECEIPTS_FILE, import.meta.url), line + "\n");
  } catch (e) {
    log(`could not write receipt: ${String(e.message).slice(0, 60)}`);
  }
  log(`receipt: ${r.outcome}${r.reason ? " — " + r.reason : ""}`);
}

// ─── Signal ───────────────────────────────────────────────

/**
 * Buy a rebalancing decision. With --pay this goes through x402: the endpoint
 * answers 402, x402-fetch settles $0.01 USDC on Base, and the retry returns the
 * signal. Without it we read the same analysis from the unpaywalled route, so a
 * dry run costs nothing.
 */
async function getSignal(account, publicClient) {
  // The free analysis measures how far tokenA strayed from tokenB, which says
  // nothing when tokenA is a dollar. So the dollar, if any, goes second.
  const [tokenA, tokenB] = FROM.toLowerCase() === USDC.toLowerCase() ? [TO, FROM] : [FROM, TO];
  const body = JSON.stringify({ tokenA, tokenB });
  const headers = { "content-type": "application/json" };

  // Check we can actually afford the call. Without this the agent signs an
  // authorisation it cannot cover, the facilitator rejects it as an invalid
  // payload, and every cycle fails with an error that says nothing about the
  // real cause — an empty wallet.
  let payable = PAY_FOR_SIGNAL;
  if (PAY_FOR_SIGNAL) {
    const usdc = await publicClient.readContract({
      address: USDC,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [account.address],
    });
    if (usdc < SIGNAL_PRICE) {
      log(
        `only ${formatUnits(usdc, 6)} USDC left, need 0.01 — falling back to the free signal`
      );
      payable = false;
    }
  }

  // Ask for free whether anything is worth buying. Skipped with --pay-always.
  if (payable && !PAY_ALWAYS) {
    try {
      const probe = await fetch(`${API}/api/x402/probe`, {
        method: "POST",
        headers,
        body,
      });
      if (probe.ok) {
        const p = await probe.json();
        if (!p.signal) {
          log("probe: no signal — not buying");
          return { paid: false, probed: true, data: { action: "HOLD" } };
        }
        log("probe: signal available — buying");
      } else {
        // A failed probe must not silently become a free-route decision: fall
        // through and pay, rather than trade on a cheaper answer by accident.
        log(`probe unavailable (HTTP ${probe.status}) — buying anyway`);
      }
    } catch (e) {
      log(`probe failed (${String(e.message).slice(0, 60)}) — buying anyway`);
    }
  }

  if (!payable) {
    const res = await fetch(`${API}/api/ai/analyze-pair`, {
      method: "POST",
      headers,
      body,
    });
    if (!res.ok) throw new Error(`free signal failed: HTTP ${res.status}`);
    return { paid: false, data: await res.json() };
  }

  // x402-fetch wants a signer, not a bare account: paying means signing an
  // EIP-3009 authorisation, which a wallet client exposes and an account does not.
  const { wrapFetchWithPayment, createSigner } = await import("x402-fetch");
  const signer = await createSigner("base", PRIVATE_KEY);
  const payFetch = wrapFetchWithPayment(fetch, signer);
  const res = await payFetch(`${API}/api/x402/signal`, {
    method: "POST",
    headers,
    body,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `paid signal failed: HTTP ${res.status} ${detail.slice(0, 160)}`
    );
  }
  return { paid: true, data: await res.json() };
}

/**
 * Reduce whatever the signal endpoint returned to a yes/no. The paid endpoint
 * answers with an explicit `action`; the free analysis route reports statistics
 * and a backtest verdict, so we require it to actually favour rebalancing.
 */
function decide(signal) {
  if (typeof signal.action === "string") {
    // "Rebalance" has a direction. Selling FROM on a signal to sell TO would be
    // trading against what we just paid for.
    const sells = signal.trade?.sell_token?.toLowerCase();
    const ourWay = sells === FROM.toLowerCase();
    return {
      trade: signal.action === "REBALANCE_NOW" && ourWay,
      why:
        `action=${signal.action}${signal.reason ? ` reason=${signal.reason}` : ""}` +
        (signal.action === "REBALANCE_NOW" && !ourWay ? " (opposite direction)" : ""),
    };
  }
  const verdict = signal.backtest?.verdict ?? signal.verdict;
  const z = signal.stats?.spread_zscore ?? signal.spread_zscore;
  const beats = verdict === "BEATS_HODL";
  const stretched = typeof z === "number" && Math.abs(z) >= 1.5;
  // Above zero tokenA is the expensive one, below zero tokenB is.
  const sellsA = FROM.toLowerCase() !== USDC.toLowerCase();
  const ourWay = sellsA ? z > 0 : z < 0;
  return {
    trade: beats && stretched && ourWay,
    why:
      `verdict=${verdict ?? "?"} z=${typeof z === "number" ? z.toFixed(2) : "?"}` +
      (beats && stretched && !ourWay ? " (opposite direction)" : ""),
  };
}

// ─── Quote ────────────────────────────────────────────────

/** LI.FI route. Sender and recipient are the VAULT — never the agent. */
async function getQuote(amountIn) {
  const params = new URLSearchParams({
    fromChain: "8453",
    toChain: "8453",
    fromToken: FROM,
    toToken: TO,
    fromAmount: amountIn.toString(),
    fromAddress: VAULT,
    toAddress: VAULT,
    slippage: String(SLIPPAGE),
    order: "CHEAPEST",
  });
  const res = await fetch(`${LIFI_QUOTE_URL}?${params}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`LI.FI ${res.status}: ${(await res.text()).slice(0, 160)}`);
  }
  const d = await res.json();
  if (!d.estimate || !d.transactionRequest) throw new Error("no route");
  return {
    toAmount: BigInt(d.estimate.toAmount),
    toAmountMin: BigInt(d.estimate.toAmountMin),
    router: d.transactionRequest.to,
    swapData: d.transactionRequest.data,
    tool: d.tool || "unknown",
  };
}

// ─── One cycle ────────────────────────────────────────────

async function cycle(publicClient, walletClient, account) {
  const base = {
    agent: account.address,
    vault: VAULT,
    pair: { from: FROM, to: TO },
  };

  // How much are we willing to move? A fraction of what the vault holds.
  const [balance, decimals, symbol] = await Promise.all([
    publicClient.readContract({
      address: FROM,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [VAULT],
    }),
    publicClient.readContract({
      address: FROM,
      abi: erc20Abi,
      functionName: "decimals",
    }),
    publicClient.readContract({
      address: FROM,
      abi: erc20Abi,
      functionName: "symbol",
    }),
  ]);

  if (balance === 0n) {
    writeReceipt({
      ...base,
      outcome: "NO_OP",
      reason: `vault holds no ${symbol}`,
    });
    return;
  }

  // Snapshot the grant before acting, so the receipt shows the limits that
  // applied to this decision rather than whatever they are when it is read.
  const { cap, ...grant } = await readGrant(publicClient, account.address, decimals);
  base.grant = grant;

  const wanted =
    (balance * BigInt(Math.round(TRADE_FRACTION * 10_000))) / 10_000n;
  // A spent budget leaves a cap of zero: keep the wanted amount, so that the
  // vault's refusal names the budget and not an empty trade.
  const amountIn = cap > 0n && cap < wanted ? cap : wanted;
  const human = formatUnits(amountIn, decimals);
  log(`vault ${symbol} balance ${formatUnits(balance, decimals)}, trading ${human}`);
  base.intent = { amount_in: human, token: symbol };

  // 1. Ask the vault first — cheaper than a reverted transaction.
  const [allowed, reason] = await publicClient.readContract({
    address: VAULT,
    abi: VAULT_ABI,
    functionName: "canTrade",
    args: [account.address, FROM, TO, amountIn],
  });
  if (!allowed) {
    writeReceipt({
      ...base,
      preflight: { allowed: false, reason },
      outcome: "REFUSED_BY_VAULT",
      reason,
    });
    return;
  }
  log("canTrade: allowed");
  base.preflight = { allowed: true, reason: "" };

  // 2. Decide.
  const { paid, probed, data } = await getSignal(account, publicClient);
  const { trade, why } = decide(data);
  log(
    `signal (${paid ? "paid $0.01 via x402" : probed ? "free probe" : "free"}): ${why}`
  );
  base.signal = {
    source: paid ? "x402-paid" : probed ? "free-probe" : "free",
    paid_usdc: paid ? "0.01" : "0.00",
    verdict: why,
  };
  if (!trade && !FORCE) {
    writeReceipt({
      ...base,
      outcome: "HELD",
      reason: "signal does not favour rebalancing",
    });
    return;
  }
  if (!trade && FORCE) {
    log("--force: trading against the signal (testing only)");
  }

  // 3. Route.
  const quote = await getQuote(amountIn);
  log(
    `route via ${quote.tool}: ${human} ${symbol} -> ~${quote.toAmount} (min ${quote.toAmountMin})`
  );

  // 4. Trade. The vault raises our min-out to the oracle floor if it is higher.
  base.route = {
    tool: quote.tool,
    min_out: quote.toAmountMin.toString(),
    quote_source: grant.quote_source,
  };
  if (!EXECUTE) {
    writeReceipt({ ...base, outcome: "DRY_RUN", reason: "not broadcast" });
    return;
  }

  const hash = await walletClient.writeContract({
    address: VAULT,
    abi: VAULT_ABI,
    functionName: "agentTrade",
    args: [FROM, TO, amountIn, quote.router, quote.swapData, quote.toAmountMin],
  });
  log(`submitted ${hash}`);
  const txReceipt = await publicClient.waitForTransactionReceipt({ hash });
  log(`${txReceipt.status} in block ${txReceipt.blockNumber}`);

  // Post-trade readback from the chain, not from what we asked for: the vault
  // may have raised min-out to the oracle floor, and the fee is only known
  // after the fact.
  let readback = null;
  try {
    const ev = parseAbiItem(
      "event AgentTraded(address indexed agent, address indexed from, address indexed to, uint256 amountIn, uint256 netOut, uint256 fee)"
    );
    const logs = parseEventLogs({ abi: [ev], logs: txReceipt.logs });
    if (logs.length) {
      readback = {
        amount_in: logs[0].args.amountIn.toString(),
        net_out: logs[0].args.netOut.toString(),
        fee: logs[0].args.fee.toString(),
      };
    }
  } catch {
    /* readback is a nicety; its absence must not fail the cycle */
  }

  writeReceipt({
    ...base,
    outcome: txReceipt.status === "success" ? "TRADED" : "REVERTED",
    reason: txReceipt.status === "success" ? "" : "transaction reverted on-chain",
    tx: { hash, block: txReceipt.blockNumber.toString(), status: txReceipt.status },
    readback,
  });
}

// ─── Main ─────────────────────────────────────────────────

async function main() {
  requireEnv();
  await requirePaymentLibrary();

  const account = privateKeyToAccount(PRIVATE_KEY);
  const publicClient = createPublicClient({ chain: base, transport: http(RPC_URL) });
  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: http(RPC_URL),
  });

  log(`agent ${account.address}`);
  log(`vault ${VAULT}`);
  log(EXECUTE ? "MODE: live — trades will be broadcast" : "MODE: dry run");

  const run = async () => {
    try {
      await cycle(publicClient, walletClient, account);
    } catch (e) {
      writeReceipt({
        agent: account.address,
        vault: VAULT,
        pair: { from: FROM, to: TO },
        outcome: "ERROR",
        reason: String(e.message).slice(0, 200),
      });
    }
  };

  await run();
  if (ONCE) return;

  log(`looping every ${Math.round(INTERVAL_MS / 1000)}s`);
  setInterval(run, INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
