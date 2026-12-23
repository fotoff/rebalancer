"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useQueryClient } from "@tanstack/react-query";
import { Shell } from "@/components/app/shell";
import { PairCreator } from "@/components/pairs/pair-creator";
import { PairSuggestions } from "@/components/pairs/pair-suggestions";
import { SavedPairs } from "@/components/pairs/saved-pairs";
import { PortfolioList } from "@/components/portfolio/portfolio-list";
import { Button } from "@/components/ui/button";
import { VaultBalancesProvider } from "@/hooks/use-vault-balances";

const PairDashboard = dynamic(() => import("@/components/rebalance/pair-dashboard").then((m) => m.PairDashboard), { ssr: false });

type Pair = { token1: string; token2: string };

export default function ToolsPage() {
  const { isConnected, address } = useAccount();
  const { openConnectModal } = useConnectModal();
  const qc = useQueryClient();
  const [mounted, setMounted] = useState(false);
  const [pair, setPair] = useState<Pair | null>(null);
  const [suggested, setSuggested] = useState<string | null>(null);
  useEffect(() => setMounted(true), []);

  const consumed = useCallback(() => setSuggested(null), []);
  const open = useCallback((token1: string, token2: string) => {
    setPair({ token1, token2 });
    window.scrollTo({ top: 0 });
  }, []);
  const create = useCallback(
    async (token1: string, token2: string) => {
      if (address) {
        await fetch("/api/pairs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userAddress: address, token1, token2 }),
        });
        void qc.invalidateQueries({ queryKey: ["pairs", address] });
      }
      open(token1, token2);
    },
    [address, open, qc]
  );

  return (
    <Shell wide>
      {mounted && isConnected ? (
        <VaultBalancesProvider>
          {pair ? (
            <PairDashboard token1={pair.token1} token2={pair.token2} onBack={() => setPair(null)} />
          ) : (
            <div className="space-y-8">
              <Intro />
              <PairCreator suggestedToken={suggested} onSuggestConsumed={consumed} onPairCreated={create} />
              <PairSuggestions onCreatePair={create} />
              <SavedPairs onSelectPair={open} />
              <PortfolioList onAddToPair={setSuggested} />
            </div>
          )}
        </VaultBalancesProvider>
      ) : (
        <div className="space-y-6">
          <Intro />
          {mounted && <Button size="lg" onClick={() => openConnectModal?.()}>Connect wallet to see your tokens</Button>}
        </div>
      )}
    </Shell>
  );
}

function Intro() {
  return (
    <header>
      <h1 className="text-4xl font-semibold tracking-[-0.03em]">Tools</h1>
      <p className="mt-3 max-w-[56ch] text-muted-foreground">
        Extras for looking closer: which of your tokens have drifted apart, how a pair behaved, and a one-off swap from your wallet.
      </p>
    </header>
  );
}
