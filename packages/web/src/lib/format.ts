import { formatUnits } from "viem";
import { formatAmount } from "./utils";

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** A number as plain digits for an input: no exponent, no grouping. */
export function plain(n: number, sig = 4): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  const r = Number(n.toPrecision(sig));
  return r.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 });
}

/** Four significant digits below 1, two decimals above a thousand. */
export function amountText(n: number): string {
  if (n === 0) return "0";
  if (Math.abs(n) >= 1000) return formatAmount(n, 0);
  if (Math.abs(n) >= 1) return formatAmount(n, 3);
  return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

export function priceText(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

export const units = (raw: bigint | undefined, decimals: number) =>
  raw == null ? 0 : Number(formatUnits(raw, decimals));

/** Accept "1,5" and "1.5"; anything else that is not a positive number is null. */
export function parseNum(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}
