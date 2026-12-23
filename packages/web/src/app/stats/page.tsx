import type { Metadata } from "next";
import { Shell } from "@/components/app/shell";
import { formatUsd } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Protocol stats — Rebalancer",
  description:
    "Live, verifiable protocol metrics for Rebalancer on Base: vaults deployed, TVL, and rebalance activity.",
};

// Rendered per request: at build time there is no API to ask, and the page
// would be baked as "unavailable".
export const dynamic = "force-dynamic";

type Stats = {
  network?: string;
  factory?: string;
  vaults?: number;
  agentVaults?: number | null;
  x402Payments?: number | null;
  agentFactory?: string;
  tvlUsd?: number;
  tvlByToken?: Record<string, number>;
  rebalances?: number;
  deposits?: number;
  activeUsers?: number;
  sources?: Record<string, string>;
  updatedAt?: string;
  error?: string;
};

async function getStats(): Promise<Stats> {
  const base = process.env.INTERNAL_APP_URL || process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3001";
  try {
    const res = await fetch(`${base}/api/stats`, { cache: "no-store" });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return (await res.json()) as Stats;
  } catch (e) {
    return { error: String(e) };
  }
}

function Metric({ value, label, source }: { value: string; label: string; source?: string }) {
  return (
    <div className="border-t border-border pt-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-4xl font-semibold tracking-tight">{value}</dd>
      {source && value !== "—" && <dd className="mt-1 text-xs text-muted-foreground">{source.startsWith("onchain") ? "Read from the chain" : "From our log"}</dd>}
    </div>
  );
}

/** A number we could not read is not a zero. */
const count = (n?: number | null) => (n == null ? "—" : n.toLocaleString("en-US"));

export default async function StatsPage() {
  const s = await getStats();
  const src = s.sources ?? {};
  const row = "flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3";
  return (
    <Shell>
      <h1 className="text-4xl font-semibold tracking-[-0.03em]">Stats</h1>
      <p className="mt-3 max-w-[56ch] text-muted-foreground">
        Vaults and their value are read from the contracts on Base, so anyone can check them.
      </p>
      {s.error ? (
        <p className="mt-10 text-muted-foreground">Stats could not be loaded right now. Try again in a minute.</p>
      ) : (
        <>
          <dl className="mt-10 grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-3">
            <Metric value={s.tvlUsd == null ? "—" : formatUsd(s.tvlUsd)} label="Value in vaults" source={src.tvlUsd} />
            <Metric value={count(s.vaults)} label="Personal vaults" source={src.vaults} />
            <Metric value={count(s.agentVaults)} label="Agent vaults" source={src.agentVaults} />
            <Metric value={count(s.activeUsers)} label="People with a vault" source={src.activeUsers} />
            <Metric value={count(s.rebalances)} label="Automatic trades" source={src.rebalances} />
            <Metric value={count(s.x402Payments)} label="Signals sold to agents" source={src.x402Payments} />
          </dl>
          <h2 className="mt-14 text-lg font-semibold">Check it yourself</h2>
          <dl className="mt-2 divide-y divide-border text-sm">
            <div className={row}>
              <dt className="text-muted-foreground">Vault factory</dt>
              <dd><a href={`https://basescan.org/address/${s.factory ?? ""}#code`} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-xs underline decoration-border underline-offset-4">{s.factory ?? "—"}</a></dd>
            </div>
            <div className={row}>
              <dt className="text-muted-foreground">These numbers as JSON</dt>
              <dd><a href="/api/stats" className="underline decoration-border underline-offset-4">/api/stats</a></dd>
            </div>
          </dl>
          {s.updatedAt && <p className="mt-4 text-xs text-muted-foreground">Updated {new Date(s.updatedAt).toUTCString()}</p>}
        </>
      )}
    </Shell>
  );
}
