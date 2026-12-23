"use client";

import { useState } from "react";
import { useAccount, useReadContracts } from "wagmi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { erc20Abi } from "viem";
import { X } from "lucide-react";
import { USER_VAULT_ABI } from "@/lib/noncustodial-abi";
import { amountText, priceText, units } from "@/lib/format";
import { formatUsd } from "@/lib/utils";
import type { Token, Trigger } from "@/lib/triggers";
import { useAutomation } from "@/hooks/use-automation";
import { txError, useSend } from "@/hooks/use-send";
import { useTokenInfo } from "@/hooks/use-token-info";
import { useTokenPrices } from "@/hooks/use-token-prices";
import { signerError, useTriggerSigner } from "@/hooks/use-trigger-signer";
import { useUserVault } from "@/hooks/use-user-vault";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { pairKey } from "./rule-composer";
import { AllowStep, useRefreshChain } from "./steps";

const lc = (a: string) => a.toLowerCase();

export function RulesList() {
  const { address } = useAccount();
  const qc = useQueryClient();
  const { vaultAddress: vault } = useUserVault();
  const { maxTradeUsd } = useAutomation();
  const { triggerAction } = useTriggerSigner();
  const refresh = useRefreshChain();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allowing, setAllowing] = useState<{ sell: Token; buy: Token } | null>(null);

  const { data: rules = [], isLoading, isError } = useQuery({
    queryKey: ["triggers", address],
    queryFn: async () => {
      const res = await fetch(`/api/triggers?address=${address}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Trigger[];
    },
    enabled: Boolean(address),
    refetchInterval: 60_000,
  });
  const active = rules.filter((r) => r.status !== "triggered");
  const past = rules
    .filter((r) => r.status === "triggered")
    .sort((a, b) => Date.parse(b.lastTriggered ?? "0") - Date.parse(a.lastTriggered ?? "0"));

  const addrs = rules.flatMap((r) => [r.fromToken, r.toToken]);
  const { getSymbol, getDecimals } = useTokenInfo(addrs);
  const { data: prices } = useTokenPrices(active.flatMap((r) => [r.fromToken, r.toToken]));
  const priceOf = (a: string) => prices?.[lc(a)] ?? 0;
  const tokenOf = (a: string): Token => ({ address: a as `0x${string}`, symbol: getSymbol(a), decimals: getDecimals(a) });

  const { data: chain } = useReadContracts({
    contracts: active.flatMap((r) => [
      { address: vault ?? "0x", abi: USER_VAULT_ABI, functionName: "pairPolicy", args: [pairKey(r.fromToken as `0x${string}`, r.toToken as `0x${string}`)] },
      { address: r.fromToken as `0x${string}`, abi: erc20Abi, functionName: "balanceOf", args: [vault ?? "0x"] },
    ]),
    query: { enabled: Boolean(vault) && active.length > 0, refetchInterval: 30_000 },
  });

  async function act(id: string, action: "enable" | "disable" | "delete") {
    setBusy(id);
    setError(null);
    try {
      await triggerAction(id, action);
      await qc.invalidateQueries({ queryKey: ["triggers", address] });
    } catch (e) {
      setError(signerError(e));
    } finally {
      setBusy(null);
    }
  }

  /** "1 sell = N buy" in the order the owner chose; pairId is sorted and cannot tell. */
  const ratioTokens = (r: Trigger) => (r.direction === "1to2" ? [r.fromToken, r.toToken] : [r.toToken, r.fromToken]);

  function sentence(r: Trigger) {
    const [a, b] = ratioTokens(r);
    const ratio = r.metric === "ratio";
    const what = ratio ? `1 ${getSymbol(a)}` : getSymbol(r.priceToken ?? r.fromToken);
    const verb = r.type === "gte" ? "rises to" : r.type === "lte" ? "falls to" : "reaches";
    const value = ratio ? `${amountText(r.value)} ${getSymbol(b)}` : priceText(r.value);
    const amount = r.amountMode === "tokens" ? amountText(r.amount ?? 0) : `${r.amount ?? 100}% of`;
    return (
      <>
        When {what} {verb} <strong className="font-semibold">{value}</strong>, move {amount}{" "}
        <span className="font-semibold text-sell-ink">{getSymbol(r.fromToken)}</span> into{" "}
        <span className="font-semibold text-buy-ink">{getSymbol(r.toToken)}</span>
      </>
    );
  }

  function status(r: Trigger, i: number): { text: string; warn?: boolean; fix?: () => void; fixLabel?: string } {
    if (!r.signed) return { text: "Not running. It was made before rules needed your signature: delete it and create it again.", warn: true };
    if (r.autoTaskId === "executing") return { text: "Trading now…" };
    if (r.autoTaskId === "reverted" || r.autoTaskId === "expired") return { text: "Stopped: the last trade did not go through. Turn it on to try again.", warn: true };
    if (!r.autoEnabled) return { text: "Paused" };
    if (!vault) return { text: "Can't run: you have no vault yet.", warn: true };
    const policy = chain?.[i * 2]?.result as unknown as readonly [boolean, ...unknown[]] | undefined;
    const raw = chain?.[i * 2 + 1]?.result as unknown as bigint | undefined;
    const sell = tokenOf(r.fromToken);
    const buy = tokenOf(r.toToken);
    if (policy && !policy[0]) return { text: `Can't run: ${sell.symbol} → ${buy.symbol} is not allowed.`, warn: true, fix: () => setAllowing({ sell, buy }), fixLabel: "Allow it" };
    if (raw === 0n) return { text: `Can't run: no ${sell.symbol} in the vault.`, warn: true };
    const held = units(raw, sell.decimals);
    const usd = (r.amountMode === "tokens" ? Math.min(r.amount ?? 0, held) : (held * (r.amount ?? 100)) / 100) * priceOf(r.fromToken);
    if (maxTradeUsd != null && usd > maxTradeUsd) return { text: `Will be skipped: about ${formatUsd(usd)}, and the beta limit is ${formatUsd(maxTradeUsd)} per trade.`, warn: true };
    const [a, b] = ratioTokens(r);
    const now = r.metric === "ratio" ? (priceOf(b) ? priceOf(a) / priceOf(b) : 0) : priceOf(r.priceToken ?? r.fromToken);
    if (!now) return { text: "On" };
    const away = Math.abs(r.value / now - 1) * 100;
    return { text: `On. Now ${r.metric === "ratio" ? amountText(now) : priceText(now)}, ${away < 0.1 ? "less than 0.1" : away.toFixed(1)}% away` };
  }

  if (!address) return null;
  return (
    <section aria-label="Your rules">
      <h2 className="text-lg font-semibold tracking-tight">Your rules</h2>
      {isError ? (
        <p className="mt-3 text-sm text-destructive">Could not load your rules. Reload the page to try again.</p>
      ) : active.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{isLoading ? "Loading…" : "None yet. The one you write above will appear here."}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {active.map((r, i) => {
            const s = status(r, i);
            return (
              <li key={r.id} className="flex items-start gap-4 py-4">
                <Switch
                  className="mt-0.5"
                  checked={r.autoEnabled && Boolean(r.signed)}
                  disabled={busy != null || !r.signed || r.autoTaskId === "executing"}
                  onCheckedChange={(on) => act(r.id, on ? "enable" : "disable")}
                  aria-label={r.autoEnabled ? "Pause this rule" : "Turn this rule on"}
                />
                <div className="min-w-0 flex-1">
                  <p className="leading-snug">{sentence(r)}</p>
                  <p className={`mt-1 text-sm ${s.warn ? "text-warning" : "text-muted-foreground"}`}>
                    {busy === r.id ? "Sign in your wallet…" : s.text}{" "}
                    {s.fix && <button type="button" onClick={s.fix} className="font-semibold underline underline-offset-4">{s.fixLabel}</button>}
                  </p>
                </div>
                <button type="button" disabled={busy != null} onClick={() => act(r.id, "delete")} aria-label="Delete this rule" className="-mr-2 rounded-md p-2 text-muted-foreground hover:text-destructive disabled:opacity-40">
                  <X className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}

      {past.length > 0 && (
        <details className="group mt-4">
          <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">Done ({past.length})</summary>
          <ul className="mt-1 divide-y divide-border">
            {past.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <p className="min-w-0 flex-1 basis-60">{sentence(r)}</p>
                {r.lastTriggered && <span className="text-muted-foreground">{new Date(r.lastTriggered).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>}
                {r.txHash && <a href={`https://basescan.org/tx/${r.txHash}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Transaction</a>}
                <Button size="sm" variant="secondary" disabled={busy != null || !r.signed} onClick={() => act(r.id, "enable")}>Run again</Button>
                <button type="button" disabled={busy != null} onClick={() => act(r.id, "delete")} aria-label="Remove from history" className="rounded-md p-2 text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {vault && <Permissions vault={vault} rules={rules} tokenOf={tokenOf} />}
      {allowing && vault && (
        <Dialog open onOpenChange={(o) => !o && setAllowing(null)}>
          <DialogContent title={`Allow ${allowing.sell.symbol} → ${allowing.buy.symbol}`}>
            <div className="space-y-3 text-sm text-muted-foreground">
              <AllowStep vault={vault} sell={allowing.sell} buy={allowing.buy} onDone={async () => { await refresh(); setAllowing(null); }} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

/** Every direction the service may trade in this vault, with a switch-off for each. */
function Permissions({ vault, rules, tokenOf }: { vault: `0x${string}`; rules: Trigger[]; tokenOf: (a: string) => Token }) {
  const { address } = useAccount();
  const send = useSend();
  const refresh = useRefreshChain();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data: pairs = [] } = useQuery({
    queryKey: ["pairs", address],
    queryFn: async () => {
      const res = await fetch(`/api/pairs?address=${address}`);
      return res.ok ? ((await res.json()) as { token1: string; token2: string }[]) : [];
    },
    enabled: Boolean(address),
  });
  const known = new Map<string, readonly [string, string]>();
  for (const [a, b] of [...rules.map((r) => [r.fromToken, r.toToken] as const), ...pairs.map((p) => [p.token1, p.token2] as const)]) {
    known.set(lc(a) + lc(b), [a, b]);
    known.set(lc(b) + lc(a), [b, a]);
  }
  const dirs = [...known.values()];
  const { getSymbol } = useTokenInfo(dirs.flat());
  const { data } = useReadContracts({
    contracts: dirs.map(([a, b]) => ({ address: vault, abi: USER_VAULT_ABI, functionName: "pairPolicy" as const, args: [pairKey(a as `0x${string}`, b as `0x${string}`)] as const })),
    query: { enabled: dirs.length > 0 },
  });
  const on = dirs.filter((_, i) => (data?.[i]?.result as readonly [boolean, ...unknown[]] | undefined)?.[0]);
  if (on.length === 0) return null;

  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">What the service may swap ({on.length})</summary>
      <ul className="mt-1 divide-y divide-border text-sm">
        {on.map(([a, b]) => (
          <li key={a + b} className="flex items-center justify-between gap-4 py-2.5">
            <span>{getSymbol(a)} → {getSymbol(b)}</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy != null}
              onClick={async () => {
                setBusy(a + b);
                setError(null);
                try {
                  await send({ address: vault, abi: USER_VAULT_ABI, functionName: "setPairPolicy", args: [tokenOf(a).address, tokenOf(b).address, false, 100, 300, false] });
                  await refresh();
                } catch (e) {
                  setError(txError(e));
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === a + b ? "Turning off…" : "Turn off"}
            </Button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </details>
  );
}
