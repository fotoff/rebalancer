/**
 * Self-hosted trigger checker for the non-custodial vaults.
 *
 *   CHECKER_MODE=live   sends real trades
 *   anything else       DRY RUN: does everything, signature included, but sends nothing
 *
 * Requires PRIVATE_KEY (operator), FACTORY_ADDRESS, INTERNAL_API_KEY.
 * Decision logic lives in checker-core.mjs; this file only wires up I/O.
 */
import { createPublicClient, createWalletClient, http, parseAbi, encodeFunctionData, parseEventLogs, recoverMessageAddress } from "viem";
import { base } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { createChecker } from "./checker-core.mjs";
import { createTriggerTypedData } from "./trigger-auth.mjs";

const { PRIVATE_KEY, FACTORY_ADDRESS, INTERNAL_API_KEY } = process.env;
for (const [k, v] of Object.entries({ PRIVATE_KEY, FACTORY_ADDRESS, INTERNAL_API_KEY })) {
  if (!v) {
    console.error(`❌ ${k} not set`);
    process.exit(1);
  }
}
const API = process.env.API_BASE_URL || "https://tokenrebalancer.com";
const RPC_URL = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const LIVE = process.env.CHECKER_MODE === "live";
const INTERVAL = 5 * 60 * 1000;
const ZERO = "0x0000000000000000000000000000000000000000";
const num = (name, dflt) => {
  const v = Number(process.env[name] ?? dflt);
  if (!Number.isFinite(v) || v < 0) throw new Error(`${name} must be a non-negative number`);
  return v;
};
const cfg = {
  live: LIVE,
  maxTradeUsd: num("MAX_TRADE_USD", 100),
  maxLossPct: num("MAX_LOSS_PCT", 5),
  minLiquidityUsd: num("MIN_LIQUIDITY_USD", 5000),
  pendingTimeoutMs: 30 * 60 * 1000,
};

const ABI = parseAbi([
  "function vaultOf(address) view returns (address)",
  "function owner() view returns (address)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function rebalance(address from, address to, uint256 amountIn, address router, bytes swapData, uint256 operatorMinOut) returns (uint256)",
  "event Rebalanced(address indexed from, address indexed to, uint256 amountIn, uint256 netOut, uint256 fee)",
]);

const account = privateKeyToAccount(PRIVATE_KEY.startsWith("0x") ? PRIVATE_KEY : `0x${PRIVATE_KEY}`);
const pub = createPublicClient({ chain: base, transport: http(RPC_URL, { timeout: 20_000 }) });
const wallet = createWalletClient({ account, chain: base, transport: http(RPC_URL, { timeout: 20_000 }) });
const read = (address, functionName, args = []) => pub.readContract({ address, abi: ABI, functionName, args });
const log = (m) => console.log(m);

async function getJson(url, init = {}) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) {
    const e = new Error(`HTTP ${r.status} from ${new URL(url).host}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}
const headers = {
  "Content-Type": "application/json", "x-api-key": INTERNAL_API_KEY,
  // The site shows people whether trades are really sent, and up to what size.
  "x-checker-mode": LIVE ? "live" : "test", "x-checker-max-usd": String(cfg.maxTradeUsd),
};
const patch = (body) => getJson(`${API}/api/triggers`, { method: "PATCH", headers, body: JSON.stringify(body) });

const api = {
  active: () => getJson(`${API}/api/triggers?autoEnabled=true`, { headers }),
  pending: () => getJson(`${API}/api/triggers?pending=true`, { headers }),
  async claim(id, txHash) {
    try {
      await patch({ id, claim: true, txHash });
      return true;
    } catch (e) {
      if (e.status === 409) return false;
      throw e; // unknown outcome: do not broadcast
    }
  },
  finish: (id, fields) => patch({ id, finish: true, ...fields }),
  history: (t, txHash, fill) =>
    getJson(`${API}/api/vault/history`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        userAddress: t.userAddress, pairId: t.pairId, type: "rebalance",
        fromToken: t.fromToken, toToken: t.toToken,
        amountIn: fill.amountIn.toString(), amountOut: fill.netOut.toString(), txHash,
      }),
    }).catch((e) => log(`  ⚠ history not saved: ${e.message}`)),
};

const decimalsCache = new Map();
const chain = {
  // Handles plain wallets and smart accounts (EIP-1271 / ERC-6492).
  verifyOwner: (t) =>
    pub.verifyTypedData({ address: t.userAddress, signature: t.auth.signature, ...createTriggerTypedData({ ...t, ...t.auth }) }),
  async vaultOf(user) {
    const v = await read(FACTORY_ADDRESS, "vaultOf", [user]);
    return v === ZERO ? null : v;
  },
  vaultOwner: (vault) => read(vault, "owner"),
  balanceOf: (token, who) => read(token, "balanceOf", [who]),
  async decimals(token) {
    if (!decimalsCache.has(token)) decimalsCache.set(token, Number(await read(token, "decimals")));
    return decimalsCache.get(token);
  },
  async signRebalance(vault, t, amountIn, q) {
    const data = encodeFunctionData({
      abi: ABI, functionName: "rebalance",
      args: [t.fromToken, t.toToken, amountIn, q.router, q.swapData, q.toAmountMin],
    });
    const gas = ((await pub.estimateGas({ account: account.address, to: vault, data })) * 120n) / 100n;
    const request = await wallet.prepareTransactionRequest({ to: vault, data, gas });
    return wallet.signTransaction(request);
  },
  broadcast: (serializedTransaction) => pub.sendRawTransaction({ serializedTransaction }),
  waitReceipt: (hash) => pub.waitForTransactionReceipt({ hash, timeout: 90_000 }),
  async getReceipt(hash) {
    try {
      return await pub.getTransactionReceipt({ hash });
    } catch (e) {
      if (e.name === "TransactionReceiptNotFoundError") return null;
      throw e;
    }
  },
  readFill: (receipt) => parseEventLogs({ abi: ABI, eventName: "Rebalanced", logs: receipt.logs })[0]?.args ?? null,
};

/** DexScreener takes at most 30 addresses per call and drops the rest. */
async function getPairs(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 30) {
    out.push(...(await getJson(`https://api.dexscreener.com/tokens/v1/base/${tokens.slice(i, i + 30).join(",")}`)));
  }
  return out;
}

async function getQuote(vault, fromToken, toToken, amount) {
  const params = new URLSearchParams({
    fromChain: "8453", toChain: "8453", fromToken, toToken, fromAmount: amount.toString(),
    fromAddress: vault, toAddress: vault, slippage: "0.01", order: "CHEAPEST",
  });
  const d = await getJson(`https://li.quest/v1/quote?${params}`, { headers: { Accept: "application/json" } });
  if (!d.estimate || !d.transactionRequest) throw new Error("LI.FI returned no route");
  return {
    toAmountMin: BigInt(d.estimate.toAmountMin), router: d.transactionRequest.to,
    swapData: d.transactionRequest.data, tool: d.tool || "unknown",
  };
}

// Signing was silently broken for months by a mismatched crypto package. Prove it
// works before doing anything else, and stop loudly if it does not.
const probe = await account.signMessage({ message: "checker self-test" });
if ((await recoverMessageAddress({ message: "checker self-test", signature: probe })) !== account.address) {
  throw new Error("signature self-test failed");
}

log(`🔄 Trigger checker started — ${LIVE ? "LIVE: real trades" : "DRY RUN: nothing is sent"}`);
log(`   operator ${account.address} (signature self-test passed)`);
log(`   limits   $${cfg.maxTradeUsd} per trade, max loss ${cfg.maxLossPct}%, pools from $${cfg.minLiquidityUsd}`);

const checker = createChecker({ api, chain, getPairs, getQuote, log }, cfg);
async function tick() {
  log(`[${new Date().toISOString()}] check`);
  try {
    await checker.run();
  } catch (e) {
    log(`  ⚠ pass failed: ${String(e.shortMessage || e.message).split("\n")[0]}`);
  }
}
if (process.argv.includes("--once")) {
  await tick();
  process.exit(0);
}
await tick();
setInterval(tick, INTERVAL);
