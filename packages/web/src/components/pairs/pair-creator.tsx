"use client";

import { useEffect, useState } from "react";
import { Sentence, WordButton } from "@/components/app/sentence";
import { TokenDialog } from "@/components/app/token-dialog";
import { Button } from "@/components/ui/button";
import { useTokenInfo } from "@/hooks/use-token-info";
import { TOKENS } from "@/lib/constants";

export function PairCreator({ suggestedToken, onSuggestConsumed, onPairCreated }: {
  suggestedToken?: string | null;
  onSuggestConsumed?: () => void;
  onPairCreated: (token1: string, token2: string) => void;
}) {
  const [pair, setPair] = useState<[string, string]>([TOKENS.WETH, TOKENS.USDC]);
  const [picking, setPicking] = useState<0 | 1 | null>(null);
  const { getSymbol } = useTokenInfo(pair);

  const put = (side: 0 | 1, address: string) =>
    setPair(([a, b]) => {
      const other = side === 0 ? b : a;
      if (address.toLowerCase() === other.toLowerCase()) return [b, a];
      return side === 0 ? [address, b] : [a, address];
    });

  useEffect(() => {
    if (!suggestedToken) return;
    put(0, suggestedToken);
    onSuggestConsumed?.();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [suggestedToken, onSuggestConsumed]);

  return (
    <section aria-label="Look at a pair" className="rounded-2xl bg-card p-5 sm:p-8">
      <Sentence>
        Show me{" "}
        <WordButton tone="sell" label={`First token: ${getSymbol(pair[0])}`} onClick={() => setPicking(0)}>{getSymbol(pair[0])}</WordButton> against{" "}
        <WordButton tone="buy" label={`Second token: ${getSymbol(pair[1])}`} onClick={() => setPicking(1)}>{getSymbol(pair[1])}</WordButton>.
      </Sentence>
      <Button className="mt-5" size="lg" onClick={() => onPairCreated(pair[0], pair[1])}>Open pair</Button>
      <TokenDialog
        open={picking != null}
        onOpenChange={(o) => !o && setPicking(null)}
        title="Choose a token"
        onPick={(t) => picking != null && put(picking, t.address)}
      />
    </section>
  );
}
