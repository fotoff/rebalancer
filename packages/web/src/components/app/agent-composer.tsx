"use client";

import { useEffect, useState } from "react";
import { useReadContracts } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { isAddress, parseUnits } from "viem";
import { ArrowRight } from "lucide-react";
import { AGENT_FACTORY_ABI, AGENT_VAULT_ABI } from "@/lib/agent-abi";
import type { GrantRef } from "@/lib/agent-grants";
import { AGENT_FACTORY_ADDRESS, TOKENS } from "@/lib/constants";
import { amountText, parseNum, plain, short, units } from "@/lib/format";
import { formatUsd } from "@/lib/utils";
import type { Token } from "@/lib/triggers";
import { useConnected } from "@/hooks/use-connected";
import { until, useSend } from "@/hooks/use-send";
import { useAgentVault } from "@/hooks/use-agent-vault";
import { useTokenPrices } from "@/hooks/use-token-prices";
import { useVaultHoldings } from "@/hooks/use-vault-holdings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DepositForm } from "./funds";
import { Presets, Sentence, WordButton, WordInput, WordSelect } from "./sentence";
import { ActionButton, Steps, TrustBox, useOracle, useRefreshChain } from "./steps";
import { TokenDialog } from "./token-dialog";

type Draft = { agent: string; sell: Token; buy: Token; perTrade: string; perDay: string; days: "1" | "7" | "30" };
const DEFAULT: Draft = {
  agent: "",
  sell: { address: TOKENS.USDC, symbol: "USDC", decimals: 6 },
  buy: { address: TOKENS.WETH, symbol: "WETH", decimals: 18 },
  perTrade: "10",
  perDay: "50",
  days: "7",
};
const DRAFT_KEY = "agent-draft";
const DAYS = [
  { value: "1" as const, label: "24 hours" },
  { value: "7" as const, label: "7 days" },
  { value: "30" as const, label: "30 days" },
];
const MAX_U128 = 2n ** 128n - 1n;

type Grant = { agent: `0x${string}`; sell: Token; buy: Token; perTrade: bigint; perDay: bigint; days: number; text: string };

function toLimit(s: string, decimals: number): bigint | null {
  if (parseNum(s) == null) return null;
  try {
    const v = parseUnits(s.trim().replace(",", "."), decimals);
    // In the contract 0 means "no limit", so it must never get there from here.
    return v > 0n && v <= MAX_U128 ? v : null;
  } catch {
    return null;
  }
}

export function AgentComposer({ onGranted }: { onGranted?: (g: GrantRef) => void }) {
  const isConnected = useConnected();
  const { openConnectModal } = useConnectModal();
  const { vaultAddress } = useAgentVault();
  const [draft, setDraft] = useState<Draft>(DEFAULT);
  const [picking, setPicking] = useState<"sell" | "buy" | null>(null);
  const [setup, setSetup] = useState<Grant | null>(null);
  const { sell, buy } = draft;

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (saved) setDraft({ ...DEFAULT, ...JSON.parse(saved) });
    } catch {
      // ignore a broken draft
    }
  }, []);
  const change = (d: Draft) => {
    setDraft(d);
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      // storage blocked
    }
  };

  const { holdings } = useVaultHoldings(vaultAddress, [sell, buy]);
  const { data: prices } = useTokenPrices([sell.address, buy.address]);
  const price = prices?.[sell.address.toLowerCase()] ?? 0;
  const perTrade = toLimit(draft.perTrade, sell.decimals);
  const perDay = toLimit(draft.perDay, sell.decimals);
  const agentOk = isAddress(draft.agent.trim());
  const ordered = perTrade != null && perDay != null && perTrade <= perDay;
  const ready = agentOk && ordered;
  const period = DAYS.find((d) => d.value === draft.days)!.label;
  const dayUsd = (parseNum(draft.perDay) ?? 0) * price;

  // Limits are in tokens; switching tokens keeps their dollar size, not the digits.
  const pick = (side: "sell" | "buy", t: Token) => {
    const swap = t.address.toLowerCase() === (side === "sell" ? buy : sell).address.toLowerCase();
    const next = swap ? { sell: buy, buy: sell } : side === "sell" ? { sell: t, buy } : { sell, buy: t };
    const p = prices?.[next.sell.address.toLowerCase()] ?? 0;
    const same = next.sell.address === sell.address;
    const conv = (s: string) => (price && p && parseNum(s) ? plain((parseNum(s)! * price) / p, 2) : "");
    change({ ...draft, ...next, ...(same ? {} : { perTrade: conv(draft.perTrade), perDay: conv(draft.perDay) }) });
  };

  const review = () =>
    ready &&
    setSetup({
      agent: draft.agent.trim() as `0x${string}`,
      sell,
      buy,
      perTrade,
      perDay,
      days: Number(draft.days),
      text: `${short(draft.agent.trim())} may sell up to ${draft.perTrade} ${sell.symbol} per trade and ${draft.perDay} a day for ${buy.symbol}, for ${period}.`,
    });

  return (
    <section aria-label="New agent permission" className="rounded-2xl bg-card p-5 sm:p-8">
      <Sentence>
        Let agent{" "}
        <WordInput
          label="Agent wallet address"
          mode="text"
          value={draft.agent}
          placeholder="0x…"
          onChange={(agent) => change({ ...draft, agent })}
          invalid={draft.agent !== "" && !agentOk}
          className="max-w-full [&_input]:max-w-[min(15ch,60vw)] [&_input]:text-ellipsis"
        />{" "}
        sell up to{" "}
        <WordInput label={`Most ${sell.symbol} per trade`} value={draft.perTrade} onChange={(perTrade) => change({ ...draft, perTrade })} invalid={draft.perTrade !== "" && (perTrade == null || (perDay != null && !ordered))} />{" "}
        <WordButton tone="sell" label={`Token the agent sells: ${sell.symbol}`} onClick={() => setPicking("sell")}>{sell.symbol}</WordButton> per trade and{" "}
        <WordInput label={`Most ${sell.symbol} per day`} value={draft.perDay} onChange={(perDay) => change({ ...draft, perDay })} invalid={draft.perDay !== "" && perDay == null} /> a day for{" "}
        <WordButton tone="buy" label={`Token the agent buys: ${buy.symbol}`} onClick={() => setPicking("buy")}>{buy.symbol}</WordButton>, for{" "}
        <WordSelect label="How long" value={draft.days} options={DAYS} onChange={(days) => change({ ...draft, days })} />.
      </Sentence>

      <div className="mt-5">
        {price > 0 ? (
          <Presets
            label="A day"
            value={null}
            onPick={(usd) => change({ ...draft, perDay: plain(usd / price, 3), perTrade: plain(usd / 5 / price, 3) })}
            options={[25, 50, 100, 250].map((v) => ({ value: v, label: `$${v}` }))}
          />
        ) : null}
      </div>

      <p className="mt-6 max-w-[60ch] text-sm text-muted-foreground">
        {perTrade != null && perDay != null && !ordered
          ? "The amount per trade cannot be larger than the amount per day."
          : `The contract holds the agent to this${dayUsd ? `: at most ${formatUsd(dayUsd)} a day` : ""}. It can never withdraw, and you can revoke it at any moment.`}
      </p>

      <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button size="lg" className="w-full sm:w-auto" disabled={isConnected && !ready} onClick={() => (isConnected ? review() : openConnectModal?.())}>
          {isConnected ? "Give this permission" : "Connect wallet to start"} <ArrowRight className="h-4 w-4" />
        </Button>
        {isConnected && !agentOk && <p className="text-sm text-muted-foreground">Paste the wallet address your agent signs with.</p>}
      </div>

      <TokenDialog open={picking != null} onOpenChange={(o) => !o && setPicking(null)} title={picking === "buy" ? "Token the agent buys" : "Token the agent sells"} vaultHoldings={holdings} onPick={(t) => picking && pick(picking, t)} />
      {setup && (
        <AgentSetup
          grant={setup}
          onClose={() => setSetup(null)}
          onGranted={(g) => {
            change({ ...draft, agent: "" });
            onGranted?.(g);
          }}
        />
      )}
    </section>
  );
}

function AgentSetup({ grant, onClose, onGranted }: { grant: Grant; onClose: () => void; onGranted: (g: GrantRef) => void }) {
  const { agent, sell, buy, perTrade, perDay } = grant;
  const send = useSend();
  const refresh = useRefreshChain();
  const { vaultAddress: vault, hasVault, refetch } = useAgentVault();
  const { balanceOf } = useVaultHoldings(vault, [sell, buy]);
  const { known, failed, hasOracle } = useOracle(sell, buy);
  const [trust, setTrust] = useState(false);
  const [saved, setSaved] = useState(false);
  const held = balanceOf(sell.address);

  const { data: budgetRead } = useReadContracts({
    contracts: [{ address: vault ?? "0x", abi: AGENT_VAULT_ABI, functionName: "budgets", args: [agent, sell.address] }],
    query: { enabled: hasVault },
  });
  const limit = (budgetRead?.[0]?.result as readonly [bigint, bigint, bigint] | undefined)?.[0];
  const budgeted = limit === perDay;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={saved ? "Permission given" : "Give this permission"} description={grant.text}>
        {saved ? (
          <div className="space-y-4 pt-2 text-sm text-muted-foreground">
            <p>The agent can trade now. Point it at your agent vault:</p>
            <p className="break-all rounded-lg bg-muted p-3 font-mono text-xs text-foreground">{vault}</p>
            <Button size="lg" className="w-full" onClick={onClose}>Done</Button>
          </div>
        ) : (
          <div className="pt-3">
            <Steps
              steps={[
                {
                  id: "vault",
                  title: "Create your agent vault",
                  done: hasVault,
                  doneNote: "Yours. Only your wallet can withdraw.",
                  body: (
                    <>
                      <p>A separate contract just for agents, so they never touch the vault your own rules use. You do this once.</p>
                      <ActionButton
                        label="Create agent vault"
                        run={async (sent) => {
                          await send({ address: AGENT_FACTORY_ADDRESS, abi: AGENT_FACTORY_ABI, functionName: "deployAgentVault" }, sent);
                          await until(async () => /[1-9a-f]/i.test(String((await refetch()).data ?? "0x").slice(2)));
                        }}
                      />
                    </>
                  ),
                },
                {
                  id: "fund",
                  title: `Add ${sell.symbol}`,
                  done: hasVault && held > 0n,
                  doneNote: `${amountText(units(held, sell.decimals))} ${sell.symbol} in the vault`,
                  body: vault && <DepositForm vault={vault} token={sell} onDone={refresh} />,
                },
                {
                  // Before the permission, so there is never a moment without a cap.
                  id: "budget",
                  title: "Set the daily limit",
                  done: hasVault && budgeted,
                  doneNote: `${amountText(units(perDay, sell.decimals))} ${sell.symbol} in 24 hours`,
                  body: (
                    <>
                      <p>
                        The contract counts everything this agent sells in {sell.symbol} over 24 hours.
                        {limit != null && limit > 0n && ` This replaces its current limit of ${amountText(units(limit, sell.decimals))} ${sell.symbol}.`}
                      </p>
                      <ActionButton
                        label="Set limit"
                        run={async (sent) => {
                          await send({ address: vault!, abi: AGENT_VAULT_ABI, functionName: "setAgentBudget", args: [agent, sell.address, perDay] }, sent);
                          await refresh();
                        }}
                      />
                    </>
                  ),
                },
                {
                  id: "allow",
                  title: `Allow ${sell.symbol} → ${buy.symbol}`,
                  done: false,
                  body: (
                    <>
                      <p>
                        This turns the agent on for {grant.days === 1 ? "24 hours" : `${grant.days} days`}, with at least 5 minutes between trades.{" "}
                        {hasOracle && "The contract checks every price against an independent oracle and refuses anything more than 1% worse."}
                      </p>
                      {failed && <p className="text-destructive">Could not check price protection for this pair. Try again in a moment.</p>}
                      {known && !hasOracle && (
                        <TrustBox checked={trust} onChange={setTrust}>
                          This pair has no price oracle, so the contract cannot check the price itself. I accept the agent&apos;s own quote. Only do this for an agent you run.
                        </TrustBox>
                      )}
                      <ActionButton
                        label="Turn the agent on"
                        disabled={!known || (!hasOracle && !trust)}
                        run={async (sent) => {
                          const expires = BigInt(Math.floor(Date.now() / 1000) + grant.days * 86_400);
                          await send(
                            {
                              address: vault!,
                              abi: AGENT_VAULT_ABI,
                              functionName: "setAgentPermission",
                              args: [agent, sell.address, buy.address, true, 100, 300, expires, perTrade, !hasOracle],
                            },
                            sent
                          );
                          onGranted({ agent, from: sell.address, to: buy.address });
                          await refresh();
                          setSaved(true);
                        }}
                      />
                    </>
                  ),
                },
              ]}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
