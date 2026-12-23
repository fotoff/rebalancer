import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { verifyTypedData } from "viem";
import { amountToSell, createChecker, currentValue, isFired, pickPrices } from "../checker-core.mjs";
import { createTriggerTypedData, CREATE_TYPES, DOMAIN } from "../trigger-auth.mjs";
import * as web from "../../web/src/lib/trigger-auth.ts";

const RNBW = "0xa53887f7e7c1bf5010b8627f1c1ba94fe7a5d6e0";
const OWB = "0xef5997c2cf2f6c138196f8a6203afc335206b3c1";
const USER = "0xcc52f72c0813e1ada3e4acacd57d7ffeca3620ec";
const VAULT = "0xae2a87275cd1cb3a629867b48d5e03a40b38eb32";
const CFG = { live: true, maxTradeUsd: 100, maxLossPct: 5, minLiquidityUsd: 5000, pendingTimeoutMs: 1_800_000 };
const E18 = 10n ** 18n;

const trig = (o = {}) => ({
  id: "t1", userAddress: USER, pairId: `${RNBW}-${OWB}`, direction: "2to1", metric: "ratio", type: "lte",
  value: 0.757696, fromToken: RNBW, toToken: OWB, amountMode: "percent", amount: 50, auth: { signature: "0x1" }, ...o,
});
const pair = (a, p, liquidity = 50_000) => ({ baseToken: { address: a }, priceUsd: String(p), liquidity: { usd: liquidity } });

/** In-memory API + chain that records every trade actually broadcast. */
function world(list, over = {}, cfg = {}) {
  const w = { sent: [], logs: [], rows: new Map(list.map((t) => [t.id, { ...t, on: true }])), hist: [] };
  const rows = () => [...w.rows.values()];
  const api = {
    active: async () => rows().filter((t) => t.on),
    pending: async () => rows().filter((t) => t.autoTaskId === "executing"),
    claim: async (id, h) => {
      const r = w.rows.get(id);
      if (!r.on) return false;
      Object.assign(r, { on: false, autoTaskId: "executing", txHash: h, lastTriggered: new Date().toISOString() });
      return true;
    },
    finish: async (id, f) => void Object.assign(w.rows.get(id), f),
    history: async (t, h, f) => void w.hist.push({ id: t.id, h, f }),
    ...over.api,
  };
  let n = 0;
  const chain = {
    verifyOwner: async () => true, vaultOf: async () => VAULT, vaultOwner: async () => USER,
    balanceOf: async () => 100n * E18, decimals: async () => 18,
    signRebalance: async () => `0x${(++n).toString(16).padStart(4, "0")}`,
    broadcast: async (raw) => void w.sent.push(raw),
    waitReceipt: async () => ({ status: "success", blockNumber: 1n, logs: [] }),
    getReceipt: async () => null, readFill: () => ({ amountIn: 1n, netOut: 2n }), ...over.chain,
  };
  const deps = {
    api, chain, log: (m) => w.logs.push(m), getPairs: async () => [pair(RNBW, 0.008757), pair(OWB, 0.003949)],
    getQuote: async (_v, _f, _t, amt) => ({ toAmountMin: (amt * 219n) / 100n, router: VAULT, swapData: "0x", tool: "x" }),
    ...over.deps,
  };
  w.checker = createChecker(deps, { ...CFG, ...cfg });
  return w;
}

test("ratio uses the user's token order, not the sorted pairId (live numbers of Dec 23)", () => {
  const prices = { [RNBW]: 0.008757, [OWB]: 0.003949 };
  const sellOwb = trig({ direction: "1to2", fromToken: OWB, toToken: RNBW, type: "gte", value: 1.366286 });
  assert.ok(Math.abs(currentValue(sellOwb, prices) - 0.451) < 0.001);
  assert.equal(isFired(sellOwb, currentValue(sellOwb, prices)), false); // the old bot fired this every 5 min
  assert.equal(isFired(trig(), currentValue(trig(), prices)), true); // and never fired this one
});

test("price comes from the deepest pool; thin pools and unknown prices are ignored", () => {
  assert.equal(pickPrices([pair(OWB, 9, 6000), pair(OWB, 0.004, 40000)], 5000)[OWB], 0.004);
  assert.deepEqual(pickPrices([pair(OWB, 9, 10)], 5000), {});
  assert.equal(currentValue(trig(), { [RNBW]: 1 }), null);
});

test("amounts: exact percent, token decimals, garbage rejected", () => {
  assert.equal(amountToSell(trig({ amount: 8.25 }), 10_000n, 18), 825n);
  assert.equal(amountToSell(trig({ amountMode: "tokens", amount: 10 }), 10n ** 9n, 6), 10_000_000n);
  assert.equal(amountToSell(trig({ amountMode: "tokens", amount: 5000 }), 10n ** 9n, 6), 10n ** 9n);
  for (const amount of [1e308, Infinity, NaN, 0, -1, 101]) assert.throws(() => amountToSell(trig({ amount }), 1n, 18));
  assert.throws(() => amountToSell(trig({ amountMode: "tokens", amount: 1e308 }), 1n, 18));
});

test("happy path trades once and records the actual fill", async () => {
  const w = world([trig()]);
  assert.deepEqual(await w.checker.run(), { t1: "done" });
  await w.checker.run();
  assert.equal(w.sent.length, 1);
  assert.equal(w.rows.get("t1").status, "triggered");
  assert.equal(w.hist[0].f.netOut, 2n);
});

test("dry run signs but neither claims nor sends", async () => {
  let signed = 0;
  const w = world([trig()], { chain: { signRebalance: async () => (signed++, "0x01") } }, { live: false });
  assert.deepEqual(await w.checker.run(), { t1: "dry-run" });
  assert.equal(signed, 1);
  assert.equal(w.sent.length, 0);
  assert.equal(w.rows.get("t1").on, true);
});

test("receipt timeout: no repeat, settled later from the chain", async () => {
  let mined = null;
  const w = world([trig()], { chain: { waitReceipt: async () => { throw new Error("timeout"); }, getReceipt: async () => mined } });
  assert.deepEqual(await w.checker.run(), { t1: "pending" });
  await w.checker.run();
  assert.equal(w.sent.length, 1);
  mined = { status: "success", blockNumber: 5n, logs: [] };
  await w.checker.run();
  assert.equal(w.sent.length, 1);
  assert.equal(w.rows.get("t1").status, "triggered");
});

test("revert is a failure, not a success", async () => {
  const w = world([trig()], { chain: { waitReceipt: async () => ({ status: "reverted", logs: [] }) } });
  assert.deepEqual(await w.checker.run(), { t1: "reverted" });
  assert.equal(w.rows.get("t1").status, "disabled");
  assert.equal(w.hist.length, 0);
});

test("API failure after a trade cannot cause a second trade", async () => {
  const w = world([trig()], { api: { finish: async () => { throw new Error("HTTP 500"); } } });
  for (let i = 0; i < 3; i++) await w.checker.run();
  assert.equal(w.sent.length, 1);
});

test("claim failure or a lost race means nothing is sent", async () => {
  for (const claim of [async () => false, async () => { throw new Error("HTTP 429"); }]) {
    const w = world([trig()], { api: { claim } });
    await w.checker.run();
    assert.equal(w.sent.length, 0);
  }
});

test("overlapping passes do not double-trade", async () => {
  const w = world([trig()], { chain: { waitReceipt: () => new Promise((r) => setTimeout(() => r({ status: "success", logs: [] }), 50)) } });
  const [, second] = await Promise.all([w.checker.run(), w.checker.run()]);
  assert.equal(second, null);
  assert.equal(w.sent.length, 1);
});

test("refuses: unsigned, forged signature, transferred vault", async () => {
  const cases = [
    [trig({ auth: undefined }), {}, undefined],
    [trig(), { verifyOwner: async () => false }, "unsigned"],
    [trig(), { vaultOwner: async () => OWB }, "not-owner"],
  ];
  for (const [t, chain, want] of cases) {
    const w = world([t], { chain });
    assert.equal((await w.checker.run()).t1, want);
    assert.equal(w.sent.length, 0);
  }
});

test("refuses: decimals unavailable, bad quote, over the cap, would revert", async () => {
  const boom = async () => { throw new Error("rpc down"); };
  const cases = [
    [{ chain: { decimals: boom } }, "error"],
    [{ deps: { getQuote: async () => ({ toAmountMin: 1n }) } }, "bad-quote"],
    [{ chain: { balanceOf: async () => 10n ** 24n } }, "over-cap"],
    [{ chain: { signRebalance: boom } }, "would-revert"],
  ];
  for (const [over, want] of cases) {
    const w = world([trig()], over);
    assert.equal((await w.checker.run()).t1, want);
    assert.equal(w.sent.length, 0);
  }
});

test("one broken trigger does not stop the others", async () => {
  const w = world([trig({ id: "bad", amount: 1e308 }), trig()]);
  assert.deepEqual(await w.checker.run(), { bad: "error", t1: "done" });
});

test("web and bot sign the same message, and any edited field breaks it", async () => {
  assert.deepEqual(CREATE_TYPES, web.CREATE_TYPES);
  assert.deepEqual(DOMAIN, web.DOMAIN);
  const acct = privateKeyToAccount(generatePrivateKey());
  const t = trig({ userAddress: acct.address, ...web.newStamp() });
  const signature = await acct.signTypedData(web.createTriggerTypedData(t));
  const ok = (x) => verifyTypedData({ address: acct.address, signature, ...createTriggerTypedData(x) });
  assert.equal(await ok(t), true);
  for (const edit of [{ amount: 100 }, { value: 1 }, { toToken: USER }, { type: "gte" }, { direction: "1to2" }, { nonce: "x" }]) {
    assert.equal(await ok({ ...t, ...edit }), false, JSON.stringify(edit));
  }
});
