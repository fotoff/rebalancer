"use client";

import { useEffect, useState } from "react";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useQueryClient } from "@tanstack/react-query";
import { encodePacked, keccak256 } from "viem";
import { ArrowRight } from "lucide-react";
import { FACTORY_ADDRESS } from "@/lib/constants";
import { FACTORY_ABI, USER_VAULT_ABI } from "@/lib/noncustodial-abi";
import { amountText, parseNum, plain, priceText, units } from "@/lib/format";
import { formatUsd } from "@/lib/utils";
import { currentOf, DEFAULT_DRAFT, settle, targetText, withTokens, type Rule, type RuleDraft } from "@/lib/rule";
import { useAutomation } from "@/hooks/use-automation";
import { useConnected } from "@/hooks/use-connected";
import { until, useSend } from "@/hooks/use-send";
import { useTokenPrices } from "@/hooks/use-token-prices";
import { useTriggerSigner } from "@/hooks/use-trigger-signer";
import { useUserVault } from "@/hooks/use-user-vault";
import { useVaultHoldings } from "@/hooks/use-vault-holdings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DepositForm } from "./funds";
import { Presets, Sentence, WordButton, WordInput, WordSelect } from "./sentence";
import { ActionButton, AllowStep, Steps, useOracle, useRefreshChain } from "./steps";
import { TokenDialog } from "./token-dialog";

export const pairKey = (a: `0x${string}`, b: `0x${string}`) => keccak256(encodePacked(["address", "address"], [a, b]));

const DRAFT_KEY = "rule-draft";
const EXAMPLE_USD = 100;

export function RuleComposer() {
  const isConnected = useConnected();
  const { openConnectModal } = useConnectModal();
  const { vaultAddress } = useUserVault();
  const { maxTradeUsd, mode: botMode } = useAutomation();
  const [draft, setDraft] = useState<RuleDraft>(DEFAULT_DRAFT);
  const [picking, setPicking] = useState<"sell" | "buy" | null>(null);
  const [setup, setSetup] = useState<Rule | null>(null);
  const { sell, buy } = draft;

  // The draft survives connecting a wallet, and other pages can pre-fill it.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (saved) setDraft({ ...DEFAULT_DRAFT, ...JSON.parse(saved) });
    } catch {
      // a broken draft is not worth an error
    }
  }, []);
  const change = (d: RuleDraft) => {
    setDraft(d);
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      // storage blocked: the draft just will not survive a reload
    }
  };

  const { holdings, balanceOf } = useVaultHoldings(vaultAddress, [sell, buy]);
  const { data: prices, isSuccess, isPlaceholderData, isError: priceError } = useTokenPrices([sell.address, buy.address]);
  // While a new pair loads, the hook still returns the old pair: not an answer yet.
  const priced = isSuccess && !isPlaceholderData;
  const pSell = prices?.[sell.address.toLowerCase()] ?? 0;
  const pBuy = prices?.[buy.address.toLowerCase()] ?? 0;
  const now = currentOf(draft.watch, pSell, pBuy);
  const rule = settle(draft, now);
  const target = targetText(draft, now);
  const watched = draft.watch === "buy" ? buy : sell;

  // What would move, at today's prices.
  const held = units(balanceOf(sell.address), sell.decimals);
  const real = held > 0;
  const sellUsd = real ? held * pSell : EXAMPLE_USD;
  const buyUsd = real ? units(balanceOf(buy.address), buy.decimals) * pBuy : 0;
  const amt = parseNum(draft.amount) ?? 0;
  const moveUsd = draft.mode === "percent" ? (sellUsd * Math.min(amt, 100)) / 100 : Math.min(amt * pSell, sellUsd);
  const total = sellUsd + buyUsd;
  const overCap = real && maxTradeUsd != null && moveUsd > maxTradeUsd;
  const pct = (v: number) => `${total ? (v / total) * 100 : 0}%`;

  const pick = (side: "sell" | "buy", t: typeof sell) => {
    const other = side === "sell" ? buy : sell;
    // Choosing the token on the other side means "the other way round".
    if (t.address.toLowerCase() === other.address.toLowerCase()) return change(withTokens(draft, buy, sell));
    change(side === "sell" ? withTokens(draft, t, buy) : withTokens(draft, sell, t));
  };

  const { data: feeBps } = useReadContract({ address: FACTORY_ADDRESS, abi: FACTORY_ABI, functionName: "feeRate", query: { staleTime: Infinity } });
  const fee = feeBps == null ? "" : Number(feeBps) === 0 ? " No fee." : ` Fee: ${Number(feeBps) / 100}% of what you receive.`;

  const rises = rule ? rule.op === "gte" : (draft.nudge ?? 1) > 0;

  return (
    <section aria-label="New rule" className="rounded-2xl bg-card p-5 sm:p-8">
      <Sentence>
        When{" "}
        <WordSelect
          label="What to watch"
          value={draft.watch}
          onChange={(watch) => change({ ...draft, watch, nudge: watch === "buy" ? -10 : 10, target: "" })}
          options={[
            { value: "sell", label: `Price of ${sell.symbol}`, short: draft.watch === "sell" ? sell.symbol : undefined },
            { value: "buy", label: `Price of ${buy.symbol}`, short: buy.symbol },
            { value: "ratio", label: `${sell.symbol} measured in ${buy.symbol}`, short: `1 ${sell.symbol}` },
          ]}
        />{" "}
        {rises ? "rises to" : "falls to"}{" "}
        <WordInput
          label="Target price"
          prefix={draft.watch === "ratio" ? undefined : "$"}
          suffix={draft.watch === "ratio" ? buy.symbol : undefined}
          value={target}
          onChange={(v) => change({ ...draft, target: v, nudge: null })}
          invalid={now > 0 && target !== "" && !settle({ ...draft, amount: "1" }, now)}
        />
        , move{" "}
        <WordInput
          label={draft.mode === "percent" ? "Share to move, percent" : `Amount of ${sell.symbol} to move`}
          suffix={draft.mode === "percent" ? "%" : undefined}
          value={draft.amount}
          onChange={(amount) => change({ ...draft, amount })}
          invalid={draft.amount !== "" && (amt === 0 || (draft.mode === "percent" && amt > 100))}
        />{" "}
        {draft.mode === "percent" && "of my "}
        <WordButton tone="sell" label={`Token to sell: ${sell.symbol}`} onClick={() => setPicking("sell")}>{sell.symbol}</WordButton> into{" "}
        <WordButton tone="buy" label={`Token to buy: ${buy.symbol}`} onClick={() => setPicking("buy")}>{buy.symbol}</WordButton>.
      </Sentence>

      <div className="mt-5 flex flex-wrap gap-x-8 gap-y-2">
        <Presets
          label={now ? `Now ${draft.watch === "ratio" ? `${amountText(now)} ${buy.symbol}` : priceText(now)}` : priceError ? "Price unavailable" : priced ? "No price" : "Loading price"}
          value={draft.nudge}
          onPick={(nudge) => change({ ...draft, nudge, target: "" })}
          options={[-20, -10, -5, 5, 10, 20].map((v) => ({ value: v, label: `${v > 0 ? "+" : "−"}${Math.abs(v)}%` }))}
        />
        <Presets
          label="Move"
          value={draft.mode === "tokens" ? "exact" : draft.amount}
          onPick={(v) => change(v === "exact" ? { ...draft, mode: "tokens", amount: real ? plain(held / 4) : "" } : { ...draft, mode: "percent", amount: v })}
          options={[...["25", "50", "100"].map((v) => ({ value: v, label: `${v}%` })), { value: "exact", label: "Exact amount" }]}
        />
      </div>

      <div className="mt-7">
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${formatUsd(moveUsd)} of ${sell.symbol} would become ${buy.symbol}`}>
          <span className="bg-sell transition-[width] duration-500 ease-out" style={{ width: pct(sellUsd - moveUsd) }} />
          <span className="stripes transition-[width] duration-500 ease-out" style={{ width: pct(moveUsd) }} />
          <span className="bg-buy transition-[width] duration-500 ease-out" style={{ width: pct(buyUsd) }} />
        </div>
        <div className="mt-2.5 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>
            {real ? "In your vault" : "Example with $100"}: {formatUsd(moveUsd)} of {sell.symbol} becomes {buy.symbol}
          </span>
          <span>{formatUsd(sellUsd - moveUsd)} {sell.symbol} stays</span>
        </div>
      </div>

      {priced && !now && (
        <p className="mt-5 rounded-lg bg-warning-soft p-3 text-sm text-warning">
          There is no reliable market price for {watched.symbol}, so a rule could never run. Choose another token.
        </p>
      )}
      {priceError && !now && (
        <p className="mt-5 rounded-lg bg-warning-soft p-3 text-sm text-warning">Prices could not be loaded right now. Reload the page in a moment.</p>
      )}
      {overCap && (
        <p className="mt-5 rounded-lg bg-warning-soft p-3 text-sm text-warning">
          During the beta the service trades up to {formatUsd(maxTradeUsd)} at a time. This rule would be skipped.{" "}
          <button type="button" className="font-semibold underline underline-offset-4" onClick={() => change({ ...draft, mode: "tokens", amount: plain((maxTradeUsd * 0.9) / pSell, 3) })}>
            Lower it to about {formatUsd(maxTradeUsd * 0.9)}
          </button>
        </p>
      )}

      <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button size="lg" disabled={isConnected && (!rule || !pSell || !pBuy)} onClick={() => (isConnected ? setSetup(rule) : openConnectModal?.())} className="w-full sm:w-auto">
          {isConnected ? "Set this rule" : "Connect wallet to start"} <ArrowRight className="h-4 w-4" />
        </Button>
        <p className="text-sm text-muted-foreground">
          {botMode === "test" ? "Test mode: rules are checked, trades are not sent yet." : botMode === "offline" ? "The service is not checking prices right now. Rules wait until it is back." : "Checked every 5 minutes. Runs once, then stops."}
          {fee}
        </p>
      </div>

      <TokenDialog
        open={picking != null}
        onOpenChange={(o) => !o && setPicking(null)}
        title={picking === "buy" ? "Token to buy" : "Token to sell"}
        vaultHoldings={holdings}
        onPick={(t) => picking && pick(picking, t)}
      />
      {setup && <RuleSetup rule={setup} onClose={() => setSetup(null)} />}
    </section>
  );
}

/** Walks through whatever is still missing before the rule can run. */
function RuleSetup({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const { sell, buy } = rule;
  const { address } = useAccount();
  const qc = useQueryClient();
  const refresh = useRefreshChain();
  const send = useSend();
  const { createTrigger } = useTriggerSigner();
  const { vaultAddress: vault, hasVault, refetch: refetchVault } = useUserVault();
  const { balanceOf } = useVaultHoldings(vault, [sell, buy]);
  const { hasOracle } = useOracle(sell, buy);
  const { mode: botMode } = useAutomation();
  const [saved, setSaved] = useState(false);

  const { data: policy } = useReadContracts({
    contracts: [{ address: vault ?? "0x", abi: USER_VAULT_ABI, functionName: "pairPolicy", args: [pairKey(sell.address, buy.address)] }],
    query: { enabled: hasVault },
  });
  const p = policy?.[0]?.result as readonly [boolean, number, number, bigint, boolean] | undefined;
  const allowed = Boolean(p?.[0]) && (hasOracle || Boolean(p?.[4]));
  const held = balanceOf(sell.address);

  const watched = rule.watch === "ratio" ? `1 ${sell.symbol}` : rule.watch === "sell" ? sell.symbol : buy.symbol;
  const value = rule.watch === "ratio" ? `${amountText(rule.value)} ${buy.symbol}` : priceText(rule.value);
  const amount = rule.mode === "percent" ? `${rule.amount}% of my ${sell.symbol}` : `${amountText(rule.amount)} ${sell.symbol}`;
  const text = `When ${watched} ${rule.op === "gte" ? "rises" : "falls"} to ${value}, move ${amount} into ${buy.symbol}.`;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={saved ? "Rule saved" : "Set this rule"} description={text}>
        {saved ? (
          <div className="space-y-4 pt-2 text-sm text-muted-foreground">
            <p>
              {botMode === "test"
                ? "The service is in test mode: it checks this rule against live prices, but does not send trades yet."
                : "You can close this page. The service checks the price every 5 minutes and trades once when the rule is met."}
            </p>
            <Button size="lg" className="w-full" onClick={onClose}>Done</Button>
          </div>
        ) : (
          <div className="pt-3">
            <Steps
              steps={[
                {
                  id: "vault",
                  title: "Create your vault",
                  done: hasVault,
                  doneNote: "Yours. Only your wallet can withdraw.",
                  body: (
                    <>
                      <p>Your own contract on Base. The service can only swap inside it; only your wallet can take tokens out. You do this once.</p>
                      <ActionButton
                        label="Create vault"
                        run={async (sent) => {
                          await send({ address: FACTORY_ADDRESS, abi: FACTORY_ABI, functionName: "deployVault" }, sent);
                          await until(async () => /[1-9a-f]/i.test(String((await refetchVault()).data ?? "0x").slice(2)));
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
                  id: "allow",
                  title: `Allow ${sell.symbol} → ${buy.symbol}`,
                  done: hasVault && allowed,
                  doneNote: "This pair, this direction. You can turn it off any time.",
                  body: vault && <AllowStep vault={vault} sell={sell} buy={buy} onDone={refresh} />,
                },
                {
                  id: "sign",
                  title: "Sign the rule",
                  done: false,
                  body: (
                    <>
                      <p>A free signature that proves the rule is yours. The service refuses rules without it.</p>
                      <ActionButton
                        label="Sign and turn on"
                        run={async () => {
                          await createTrigger({
                            // token1 is what is sold, so a ratio reads "1 sell = N buy".
                            direction: "1to2",
                            metric: rule.watch === "ratio" ? "ratio" : "price",
                            priceToken: rule.watch === "ratio" ? undefined : rule.watch === "sell" ? sell.address : buy.address,
                            type: rule.op,
                            value: rule.value,
                            fromToken: sell.address,
                            toToken: buy.address,
                            amountMode: rule.mode,
                            amount: rule.amount,
                          });
                          await qc.invalidateQueries({ queryKey: ["triggers", address] });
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
