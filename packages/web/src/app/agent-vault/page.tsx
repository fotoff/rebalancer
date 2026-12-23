"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AgentActivity } from "@/components/agent/agent-activity";
import { AgentComposer } from "@/components/app/agent-composer";
import { AgentList } from "@/components/app/agent-list";
import { Shell } from "@/components/app/shell";
import { VaultPanel } from "@/components/app/vault-panel";
import { useAgentVault } from "@/hooks/use-agent-vault";
import { useConnected } from "@/hooks/use-connected";
import { useVaultHoldings } from "@/hooks/use-vault-holdings";
import { forgetGrantRef, loadGrantRefs, rememberGrantRef, type GrantRef } from "@/lib/agent-grants";

export default function AgentPage() {
  const isConnected = useConnected();
  const { vaultAddress } = useAgentVault();
  const data = useVaultHoldings(vaultAddress);
  const [grants, setGrants] = useState<GrantRef[]>([]);
  useEffect(() => setGrants(vaultAddress ? loadGrantRefs(vaultAddress) : []), [vaultAddress]);

  return (
    <Shell>
      <div className="space-y-10">
        {isConnected && vaultAddress ? (
          <VaultPanel label="Agent vault" vault={vaultAddress} data={data} />
        ) : (
          <header>
            <h1 className="max-w-[18ch] text-4xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-5xl">Your agent trades. Your vault says how much.</h1>
            <p className="mt-4 max-w-[56ch] text-muted-foreground">
              Give any trading agent a spending limit instead of your keys. It works inside a vault only you can withdraw from.
            </p>
          </header>
        )}
        <AgentComposer onGranted={(g) => vaultAddress && setGrants(rememberGrantRef(vaultAddress, g))} />
        {isConnected && vaultAddress && (
          <>
            <AgentList vault={vaultAddress} grants={grants} onForget={(g) => setGrants(forgetGrantRef(vaultAddress, g))} />
            <AgentActivity vault={vaultAddress} />
          </>
        )}
        <p className="text-sm text-muted-foreground">
          Building an agent? <Link href="/agents" className="text-foreground underline underline-offset-4">Read how it trades through a vault</Link> and how it can buy signals.
        </p>
      </div>
    </Shell>
  );
}
