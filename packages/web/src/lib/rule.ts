import { TOKENS } from "./constants";
import { parseNum, plain } from "./format";
import type { Token } from "./triggers";

export type RuleDraft = {
  sell: Token;
  buy: Token;
  watch: "sell" | "buy" | "ratio";
  /** Percent from the current price, or null once a number is typed. */
  nudge: number | null;
  target: string;
  mode: "percent" | "tokens";
  amount: string;
};

/** A rule with every number settled, ready to be signed. */
export type Rule = {
  sell: Token;
  buy: Token;
  watch: RuleDraft["watch"];
  op: "gte" | "lte";
  value: number;
  mode: "percent" | "tokens";
  amount: number;
};

export const DEFAULT_DRAFT: RuleDraft = {
  sell: { address: TOKENS.WETH, symbol: "WETH", decimals: 18 },
  buy: { address: TOKENS.USDC, symbol: "USDC", decimals: 6 },
  watch: "sell",
  nudge: 10,
  target: "",
  mode: "percent",
  amount: "25",
};

const isDollar = (t: Token) => /USD|DAI/i.test(t.symbol);

/** Watch the token whose price moves; sell it high, or buy it low. */
export function withTokens(d: RuleDraft, sell: Token, buy: Token): RuleDraft {
  const watch = isDollar(sell) && !isDollar(buy) ? "buy" : "sell";
  return { ...d, sell, buy, watch, nudge: watch === "buy" ? -10 : 10, target: "", ...(d.mode === "tokens" ? { mode: "percent" as const, amount: "25" } : {}) };
}

export function currentOf(watch: RuleDraft["watch"], pSell: number, pBuy: number): number {
  if (watch === "sell") return pSell;
  if (watch === "buy") return pBuy;
  return pSell && pBuy ? pSell / pBuy : 0;
}

export const targetText = (d: RuleDraft, now: number) =>
  d.nudge == null ? d.target : plain(now * (1 + d.nudge / 100));

/**
 * The direction follows from the number: a target above the current price can
 * only be risen to. That leaves no way to write a rule that is already true.
 */
export function settle(d: RuleDraft, now: number): Rule | null {
  const value = parseNum(targetText(d, now));
  const amount = parseNum(d.amount);
  if (!now || value == null || amount == null || value === now) return null;
  if (d.mode === "percent" && amount > 100) return null;
  return { sell: d.sell, buy: d.buy, watch: d.watch, op: value > now ? "gte" : "lte", value, mode: d.mode, amount };
}
