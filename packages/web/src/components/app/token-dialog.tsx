"use client";

import { useMemo, useState } from "react";
import { useReadContracts } from "wagmi";
import { erc20Abi, isAddress } from "viem";
import { Search } from "lucide-react";
import { TOKENS } from "@/lib/constants";
import { KNOWN_TOKENS } from "@/lib/tokens";
import { amountText, short } from "@/lib/format";
import { formatUsd } from "@/lib/utils";
import type { Token } from "@/lib/triggers";
import type { Holding } from "@/hooks/use-vault-holdings";
import { usePortfolioTokens } from "@/hooks/use-portfolio-tokens";
import { useTokenSearch } from "@/hooks/use-token-search";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTokenMeta } from "@/hooks/use-token-meta";
import { TokenLogo } from "./token-logo";

const POPULAR = [TOKENS.WETH, TOKENS.USDC, TOKENS.AERO, TOKENS.cbETH, TOKENS.DEGEN, TOKENS.BRETT, TOKENS.TOSHI, TOKENS.OWB, TOKENS.RNBW];
const lc = (a: string) => a.toLowerCase();

type Row = { address: `0x${string}`; symbol: string; note?: string; usd?: number };

export function TokenDialog({
  open,
  onOpenChange,
  title,
  vaultHoldings = [],
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  vaultHoldings?: Holding[];
  onPick: (t: Token) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} className="sm:h-[34rem]">
        <TokenList
          vaultHoldings={vaultHoldings}
          onPick={(t) => {
            onPick(t);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function TokenList({ vaultHoldings, onPick }: { vaultHoldings: Holding[]; onPick: (t: Token) => void }) {
  const [q, setQ] = useState("");
  const query = q.trim();
  const { items } = usePortfolioTokens();
  const { data: found = [], isFetching } = useTokenSearch(query);

  const groups = useMemo(() => {
    const used = new Set<string>();
    const match = (r: Row) => !query || r.symbol.toLowerCase().includes(query.toLowerCase()) || lc(r.address) === lc(query);
    const take = (rows: Row[]) =>
      rows.filter((r) => {
        if (used.has(lc(r.address)) || !match(r)) return false;
        used.add(lc(r.address));
        return true;
      });
    const pasted: Row[] = isAddress(query) ? [{ address: query, symbol: KNOWN_TOKENS[lc(query)]?.symbol ?? "Token" }] : [];
    return [
      { label: "In your vault", rows: take(vaultHoldings.map((h) => ({ address: h.address, symbol: h.symbol, note: amountText(h.amount), usd: h.usd }))) },
      {
        label: "In your wallet",
        rows: take(
          items.map((i) => ({
            address: i.tokenAddress as `0x${string}`,
            symbol: i.address === "native" ? "WETH" : i.symbol,
            note: `${amountText(i.balance)}${i.address === "native" ? " ETH" : ""}`,
            usd: i.usdValue,
          }))
        ),
      },
      { label: "Popular on Base", rows: take(POPULAR.map((a) => ({ address: a, symbol: KNOWN_TOKENS[lc(a)]?.symbol ?? short(a) }))) },
      { label: "Search results", rows: take([...pasted, ...found.map((f) => ({ address: f.address as `0x${string}`, symbol: f.symbol }))]) },
    ].filter((g) => g.rows.length > 0);
  }, [query, items, found, vaultHoldings]);

  // Symbol and decimals always come from the token itself: a search result can lie.
  const rows = groups.flatMap((g) => g.rows);
  const { data: info } = useReadContracts({
    contracts: rows.flatMap((r) => [
      { address: r.address, abi: erc20Abi, functionName: "symbol" as const },
      { address: r.address, abi: erc20Abi, functionName: "decimals" as const },
    ]),
    query: { enabled: rows.length > 0, staleTime: Infinity },
  });
  const { data: meta } = useTokenMeta(rows.map((r) => r.address));
  const infoOf = (r: Row): Token | null => {
    const known = KNOWN_TOKENS[lc(r.address)];
    if (known) return { address: r.address, symbol: known.symbol, decimals: known.decimals };
    const i = rows.indexOf(r);
    const symbol = info?.[i * 2]?.result as string | undefined;
    const decimals = info?.[i * 2 + 1]?.result as number | undefined;
    return decimals == null ? null : { address: r.address, symbol: symbol || r.symbol, decimals };
  };

  return (
    <>
      <div className="sticky top-0 z-10 bg-popover pb-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or contract address" className="h-11 pl-9 text-base sm:text-sm" aria-label="Search tokens" />
        </div>
      </div>
      {groups.map((g) => (
        <section key={g.label} className="mb-4">
          <h3 className="mb-1 text-xs font-medium text-muted-foreground">{g.label}</h3>
          <ul className="-mx-2">
            {g.rows.map((r) => {
              const t = infoOf(r);
              const known = KNOWN_TOKENS[lc(r.address)];
              return (
                <li key={r.address}>
                  <button
                    type="button"
                    disabled={!t}
                    onClick={() => t && onPick(t)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-accent disabled:opacity-50"
                  >
                    <TokenLogo address={r.address} symbol={r.symbol} size={32} src={meta?.[lc(r.address)]?.logoURI ?? null} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{t?.symbol ?? r.symbol}</span>
                      <span className="block truncate text-xs text-muted-foreground">{known?.name ?? short(r.address)}</span>
                    </span>
                    {r.note && (
                      <span className="text-right text-sm">
                        <span className="block">{r.note}</span>
                        {r.usd ? <span className="block text-xs text-muted-foreground">{formatUsd(r.usd)}</span> : null}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {groups.length === 0 && (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {isFetching ? "Searching…" : "No token found. Paste its contract address to use it anyway."}
        </p>
      )}
    </>
  );
}
