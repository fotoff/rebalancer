"use client";

import { HowItWorks } from "@/components/app/how-it-works";
import { RuleComposer } from "@/components/app/rule-composer";
import { RulesList } from "@/components/app/rules-list";
import { Shell } from "@/components/app/shell";
import { VaultPanel } from "@/components/app/vault-panel";
import { useConnected } from "@/hooks/use-connected";
import { useUserVault } from "@/hooks/use-user-vault";
import { useVaultHoldings } from "@/hooks/use-vault-holdings";

export default function Home() {
  const { vaultAddress } = useUserVault();
  const data = useVaultHoldings(vaultAddress);
  const connected = useConnected();

  return (
    <Shell>
      <div className="space-y-10">
        {connected && vaultAddress ? (
          <VaultPanel label="Your vault" vault={vaultAddress} data={data} />
        ) : (
          <header>
            <h1 className="max-w-[15ch] text-[2.6rem] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-6xl">
              Say when to swap. Your vault does the rest.
            </h1>
            <p className="mt-5 max-w-[54ch] text-lg leading-relaxed text-muted-foreground">
              Write one rule. Rebalancer watches the price on Base and moves one token into another, inside a vault only you can withdraw from.
            </p>
          </header>
        )}
        <RuleComposer />
        {connected ? <RulesList /> : <HowItWorks />}
      </div>
    </Shell>
  );
}
