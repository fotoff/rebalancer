"use client";

import { useState } from "react";
import { useReadContracts } from "wagmi";
import { AGENT_VAULT_ABI } from "@/lib/agent-abi";
import type { GrantRef } from "@/lib/agent-grants";
import { amountText, short, units } from "@/lib/format";
import { txError, useSend } from "@/hooks/use-send";
import { useTokenInfo } from "@/hooks/use-token-info";
import { Button } from "@/components/ui/button";
import { pairKey } from "./rule-composer";
import { useRefreshChain } from "./steps";

// AgentVault.AgentPermission: enabled, maxSlippageBps, cooldown, lastExec, expiresAt, maxNotional, trustAgentMinOut
type Permission = readonly [boolean, number, number, bigint, bigint, bigint, boolean];
const NO_LIMIT = 2n ** 200n;

function timeLeft(expiresAt: bigint) {
  if (expiresAt === 0n) return "with no end date";
  const h = Math.floor((Number(expiresAt) - Date.now() / 1000) / 3600);
  if (h >= 48) return `for ${Math.floor(h / 24)} more days`;
  return h >= 1 ? `for ${h} more hour${h === 1 ? "" : "s"}` : "for less than an hour";
}

/** The browser remembers which grants to look at; every value shown is read from the vault. */
export function AgentList({ vault, grants, onForget }: { vault: `0x${string}`; grants: GrantRef[]; onForget: (g: GrantRef) => void }) {
  const send = useSend();
  const refresh = useRefreshChain();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { getSymbol, getDecimals } = useTokenInfo(grants.flatMap((g) => [g.from, g.to]));
  const { data, isLoading } = useReadContracts({
    contracts: grants.flatMap((g) => [
      { address: vault, abi: AGENT_VAULT_ABI, functionName: "permissions", args: [g.agent, pairKey(g.from, g.to)] },
      { address: vault, abi: AGENT_VAULT_ABI, functionName: "remainingBudget", args: [g.agent, g.from] },
    ]),
    query: { enabled: grants.length > 0, refetchInterval: 30_000 },
  });

  return (
    <section aria-label="Your agents">
      <h2 className="text-lg font-semibold tracking-tight">Your agents</h2>
      {grants.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No permissions given from this browser yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {grants.map((g, i) => {
            const key = g.agent + g.from + g.to;
            const p = data?.[i * 2]?.result as unknown as Permission | undefined;
            const left = data?.[i * 2 + 1]?.result as unknown as bigint | undefined;
            const dec = getDecimals(g.from);
            const sell = getSymbol(g.from);
            const expired = p != null && p[4] !== 0n && Number(p[4]) * 1000 < Date.now();
            const on = Boolean(p?.[0]) && !expired;
            const unlimited = on && (p![5] === 0n || (left ?? 0n) > NO_LIMIT);
            return (
              <li key={key} className="flex flex-wrap items-start gap-x-4 gap-y-3 py-4">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="leading-snug">
                    <a href={`https://basescan.org/address/${g.agent}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-border underline-offset-4">{short(g.agent)}</a>{" "}
                    {on ? "may sell" : "could sell"} <span className="font-semibold text-sell-ink">{sell}</span> for <span className="font-semibold text-buy-ink">{getSymbol(g.to)}</span>
                    {on && `, ${timeLeft(p![4])}`}
                  </p>
                  <p className={`mt-1 text-sm ${unlimited ? "text-warning" : "text-muted-foreground"}`}>
                    {!p
                      ? isLoading ? "Reading the vault…" : "Could not read this permission from the vault. It may still be active."
                      : !on
                        ? expired ? "Expired. It can no longer trade." : "Revoked. It can no longer trade."
                        : unlimited
                          ? "This permission is missing a limit. Revoke it and give a new one."
                          : `Up to ${amountText(units(p[5], dec))} ${sell} per trade, ${amountText(units(left, dec))} left today${p[6] ? ". Uses the agent's own quote" : ""}`}
                  </p>
                </div>
                {p && !on ? (
                  <Button size="sm" variant="ghost" onClick={() => onForget(g)}>Remove</Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy != null}
                    onClick={async () => {
                      setBusy(key);
                      setError(null);
                      try {
                        await send({ address: vault, abi: AGENT_VAULT_ABI, functionName: "revokeAgentPair", args: [g.agent, g.from, g.to] });
                        await refresh();
                      } catch (e) {
                        setError(txError(e));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    {busy === key ? "Revoking…" : "Revoke"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <p className="mt-3 text-xs text-muted-foreground">
        Permissions given from another browser or directly on-chain are not listed here, but they stay in force.
      </p>
    </section>
  );
}
