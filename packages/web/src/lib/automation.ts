/**
 * What the execution bot last told us about itself. It polls /api/triggers every
 * five minutes and sends its mode and cap along, so the site states what the bot
 * really does instead of a setting someone has to remember to change.
 *
 * Kept in memory: after a restart it is unknown until the next poll.
 */
export type Automation = {
  mode: "live" | "test" | "offline" | "unknown";
  maxTradeUsd: number | null;
  checkedAt: string | null;
};

const POLL_MS = 5 * 60_000;
type Seen = { live: boolean; maxTradeUsd: number | null; at: number };
const store = globalThis as unknown as { __automation?: Seen };

export function recordCheck(headers: Headers) {
  const mode = headers.get("x-checker-mode");
  if (!mode) return;
  const cap = Number(headers.get("x-checker-max-usd"));
  store.__automation = {
    live: mode === "live",
    maxTradeUsd: Number.isFinite(cap) && cap > 0 ? cap : null,
    at: Date.now(),
  };
}

export function readAutomation(): Automation {
  const s = store.__automation;
  if (!s) {
    const mode = process.uptime() * 1000 < 2 * POLL_MS ? "unknown" : "offline";
    return { mode, maxTradeUsd: null, checkedAt: null };
  }
  const stale = Date.now() - s.at > 3 * POLL_MS;
  return {
    mode: stale ? "offline" : s.live ? "live" : "test",
    maxTradeUsd: s.maxTradeUsd,
    checkedAt: new Date(s.at).toISOString(),
  };
}
