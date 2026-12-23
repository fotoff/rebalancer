"use client";

import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useReadContracts } from "wagmi";
import { erc20Abi } from "viem";
import { TOKENS } from "@/lib/constants";
import { units } from "@/lib/format";
import type { Token } from "@/lib/triggers";
import { useTokenPrices } from "./use-token-prices";

export type Holding = Token & { raw: bigint; amount: number; price: number; usd: number };

const ALWAYS: Token[] = [
  { address: TOKENS.WETH, symbol: "WETH", decimals: 18 },
  { address: TOKENS.USDC, symbol: "USDC", decimals: 6 },
];

const seenKey = (vault: string) => `vault-tokens:${vault.toLowerCase()}`;
function readSeen(vault: string): Token[] {
  try {
    return JSON.parse(localStorage.getItem(seenKey(vault)) ?? "[]");
  } catch {
    return [];
  }
}
/** The token indexer lags by minutes, so remember what was just deposited here. */
export function rememberVaultToken(vault: string, t: Token) {
  const rest = readSeen(vault).filter((x) => x.address.toLowerCase() !== t.address.toLowerCase());
  try {
    localStorage.setItem(seenKey(vault), JSON.stringify([t, ...rest].slice(0, 30)));
  } catch {
    // storage blocked: the indexer catches up on its own
  }
}

/** Everything a vault holds. The indexer only finds tokens; balances are read from chain. */
export function useVaultHoldings(vault: `0x${string}` | null, extra: Token[] = []) {
  const { data: found = [] } = useQuery({
    queryKey: ["vault-tokens", vault],
    queryFn: async () => {
      const res = await fetch(`/api/portfolio/scan?address=${vault}&raw=1`);
      const d = res.ok ? await res.json() : null;
      return [...readSeen(vault!), ...((d?.tokens ?? []) as Token[])];
    },
    enabled: Boolean(vault),
    staleTime: 30_000,
  });

  const extraKey = extra.map((t) => t.address).join();
  const tokens = useMemo(() => {
    const map = new Map<string, Token>();
    for (const t of [...ALWAYS, ...extra, ...found]) {
      const k = t.address.toLowerCase();
      if (!map.has(k)) map.set(k, { address: t.address, symbol: t.symbol, decimals: t.decimals });
    }
    return [...map.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, extraKey]);

  const read = useReadContracts({
    contracts: tokens.map((t) => ({
      address: t.address,
      abi: erc20Abi,
      functionName: "balanceOf" as const,
      args: [vault ?? "0x"] as const,
    })),
    query: { enabled: Boolean(vault), refetchInterval: 30_000 },
  });

  const held = useMemo(
    () => tokens.map((t, i) => ({ ...t, raw: (read.data?.[i]?.result as bigint | undefined) ?? 0n })),
    [tokens, read.data]
  );
  const { data: prices, isFetched: priced } = useTokenPrices(held.filter((t) => t.raw > 0n).map((t) => t.address));

  const holdings: Holding[] = useMemo(
    () =>
      held
        .map((t) => {
          const amount = units(t.raw, t.decimals);
          const price = prices?.[t.address.toLowerCase()] ?? 0;
          return { ...t, amount, price, usd: amount * price };
        })
        .filter((t) => t.raw > 0n)
        .sort((a, b) => b.usd - a.usd),
    [held, prices]
  );

  const balanceOf = useCallback(
    (addr: string) => held.find((t) => t.address.toLowerCase() === addr.toLowerCase())?.raw ?? 0n,
    [held]
  );

  return {
    holdings,
    balanceOf,
    totalUsd: holdings.reduce((s, h) => s + h.usd, 0),
    isLoading: Boolean(vault) && read.isLoading,
    /** Balances are known, prices are not yet: a dollar figure now would be a false zero. */
    isPricing: holdings.length > 0 && !prices && !priced,
    isError: read.isError || Boolean(read.data?.some((r) => r.status === "failure")),
    refetch: read.refetch,
  };
}
