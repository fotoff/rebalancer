"use client";

import { useState } from "react";
import { amountText, short } from "@/lib/format";
import { formatUsd } from "@/lib/utils";
import type { useVaultHoldings } from "@/hooks/use-vault-holdings";
import { Button } from "@/components/ui/button";
import { FundsDialog } from "./funds";
import { useRefreshChain } from "./steps";
import { TokenLogo } from "./token-logo";

export function VaultPanel({ label, vault, data }: {
  label: string;
  vault: `0x${string}`;
  data: ReturnType<typeof useVaultHoldings>;
}) {
  const [mode, setMode] = useState<"add" | "withdraw" | null>(null);
  const { holdings, totalUsd, isLoading, isPricing, isError } = data;
  const refresh = useRefreshChain();
  return (
    <section aria-label={label}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">
            {label}{" "}
            <a href={`https://basescan.org/address/${vault}`} target="_blank" rel="noopener noreferrer" className="underline decoration-border underline-offset-4 hover:text-foreground">
              {short(vault)}
            </a>
          </p>
          <p className="mt-1 text-4xl font-semibold tracking-tight">{isLoading || isPricing ? "…" : isError && holdings.length === 0 ? "—" : formatUsd(totalUsd)}</p>
          {isError && <p className="mt-1 text-sm text-warning">Some balances could not be read. Your tokens are safe in the contract; reload in a moment.</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setMode("add")}>Add funds</Button>
          <Button variant="secondary" onClick={() => setMode("withdraw")} disabled={holdings.length === 0}>Withdraw</Button>
        </div>
      </div>
      {holdings.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-x-7 gap-y-3">
          {holdings.map((h) => (
            <li key={h.address} className="flex items-center gap-2.5">
              <TokenLogo address={h.address} symbol={h.symbol} size={28} />
              <span className="text-sm leading-tight">
                <span className="block font-medium">{amountText(h.amount)} {h.symbol}</span>
                <span className="block text-xs text-muted-foreground">{h.price ? formatUsd(h.usd) : isPricing ? "…" : "no price"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <FundsDialog mode={mode} onClose={() => setMode(null)} vault={vault} holdings={holdings} onDone={refresh} />
    </section>
  );
}
