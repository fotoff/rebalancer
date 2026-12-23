"use client";

import { useState } from "react";
import { useAccount, useBalance, useReadContract } from "wagmi";
import { erc20Abi, formatUnits, parseUnits } from "viem";
import { base } from "viem/chains";
import { ChevronDown } from "lucide-react";
import { TOKENS } from "@/lib/constants";
import { USER_VAULT_ABI } from "@/lib/noncustodial-abi";
import { amountText, parseNum, units } from "@/lib/format";
import { formatUsd } from "@/lib/utils";
import type { Token } from "@/lib/triggers";
import { rememberVaultToken, type Holding } from "@/hooks/use-vault-holdings";
import { txError, useSend } from "@/hooks/use-send";
import { useTokenPrices } from "@/hooks/use-token-prices";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { TokenDialog } from "./token-dialog";
import { TokenLogo } from "./token-logo";

const WETH_ABI = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
] as const;

// Kept back so the deposit itself and the steps after it can still be paid for.
const GAS_RESERVE = parseUnits("0.0003", 18);
const isWeth = (t: Token) => t.address.toLowerCase() === TOKENS.WETH.toLowerCase();

/** Exact when the text came from the Max button, so "Max" never leaves dust or overshoots. */
function toRaw(text: string, decimals: number): bigint | null {
  if (parseNum(text) == null) return null;
  try {
    const v = parseUnits(text.trim().replace(",", "."), decimals);
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

function AmountField({ value, onChange, token, max, price, onPickToken, busy }: {
  value: string;
  onChange: (v: string) => void;
  token: { symbol: string; address: string; decimals: number };
  /** undefined while the balance is still being read. */
  max: bigint | undefined;
  price: number;
  onPickToken?: () => void;
  busy: boolean;
}) {
  const n = parseNum(value);
  return (
    <div className="rounded-xl bg-muted p-4">
      <div className="flex items-center gap-3">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          placeholder="0"
          disabled={busy}
          aria-label={`Amount of ${token.symbol}`}
          className="min-w-0 flex-1 bg-transparent text-3xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/60"
        />
        <button
          type="button"
          onClick={onPickToken}
          disabled={!onPickToken || busy}
          className="flex shrink-0 items-center gap-2 rounded-full bg-card py-1.5 pl-1.5 pr-3 text-sm font-semibold"
        >
          <TokenLogo address={token.address} symbol={token.symbol} size={24} />
          {token.symbol}
          {onPickToken && <ChevronDown className="h-4 w-4 text-muted-foreground" />}
        </button>
      </div>
      <div className="mt-2 flex justify-between text-sm text-muted-foreground">
        <span>{n && price ? formatUsd(n * price) : "\u00a0"}</span>
        <button type="button" disabled={busy || !max} onClick={() => max && onChange(formatUnits(max, token.decimals))} className="hover:text-foreground">
          {max == null ? "Reading balance…" : <>{amountText(units(max, token.decimals))} available · <span className="font-medium text-foreground">Max</span></>}
        </button>
      </div>
    </div>
  );
}

/** Both vault types read their own ERC-20 balance, so funding is one plain transfer. */
export function DepositForm({ vault, token: fixed, vaultHoldings, onDone }: {
  vault: `0x${string}`;
  token?: Token;
  vaultHoldings?: Holding[];
  onDone: () => void | Promise<unknown>;
}) {
  const { address } = useAccount();
  const send = useSend();
  const [picked, setPicked] = useState<Token>({ address: TOKENS.WETH, symbol: "WETH", decimals: 18 });
  const token = fixed ?? picked;
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState<"eth" | "weth" | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const eth = useBalance({ address, chainId: base.id });
  const erc20 = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address) },
  });
  const { data: prices } = useTokenPrices([token.address]);

  const ethRaw = eth.data?.value ?? 0n;
  const ethFree = ethRaw > GAS_RESERVE ? ethRaw - GAS_RESERVE : 0n;
  const erc20Raw = erc20.data ?? 0n;
  // The vault holds WETH. Someone with only ETH should not have to know that.
  const useEth = isWeth(token) && (source ? source === "eth" : ethFree > erc20Raw);
  const max = useEth ? ethFree : erc20Raw;
  const raw = toRaw(amount, token.decimals);
  const tooMuch = raw != null && raw > max;
  const symbol = useEth ? "ETH" : token.symbol;

  async function run() {
    if (!raw || tooMuch) return;
    setError(null);
    try {
      if (useEth) {
        setStage("Wrapping ETH, 1 of 2…");
        await send({ address: TOKENS.WETH, abi: WETH_ABI, functionName: "deposit", value: raw });
        // If the next step is cancelled, a retry must send this WETH, not wrap again.
        setSource("weth");
        await erc20.refetch();
      }
      setStage(useEth ? "Sending to your vault, 2 of 2…" : "Sending to your vault…");
      await send({ address: token.address, abi: erc20Abi, functionName: "transfer", args: [vault, raw] });
      rememberVaultToken(vault, token);
      setAmount("");
      setSource(null);
      void eth.refetch();
      void erc20.refetch();
      await onDone();
    } catch (e) {
      setError(txError(e));
    } finally {
      setStage(null);
    }
  }

  return (
    <div className="space-y-3">
      <AmountField
        value={amount}
        onChange={setAmount}
        token={{ ...token, symbol }}
        max={address && (erc20.data == null || (isWeth(token) && eth.data == null)) ? undefined : max}
        price={prices?.[token.address.toLowerCase()] ?? 0}
        onPickToken={fixed ? undefined : () => setPicking(true)}
        busy={stage != null}
      />
      {isWeth(token) && (ethFree > 0n || erc20Raw > 0n) && (
        <div className="flex gap-2 text-sm" role="group" aria-label="Pay with">
          {(["eth", "weth"] as const).map((s) => (
            <button
              key={s}
              type="button"
              disabled={stage != null}
              aria-pressed={useEth === (s === "eth")}
              onClick={() => { setSource(s); setAmount(""); }}
              className="rounded-full border border-input px-3 py-1 text-muted-foreground aria-pressed:border-foreground aria-pressed:text-foreground"
            >
              From {s.toUpperCase()}
            </button>
          ))}
        </div>
      )}
      <Button size="lg" className="w-full" disabled={!raw || tooMuch || stage != null} onClick={run}>
        {stage ?? (tooMuch ? `Not enough ${symbol}` : "Add to vault")}
      </Button>
      {useEth && !stage && (
        <p className="text-xs text-muted-foreground">Two confirmations: ETH is first wrapped into WETH, then sent. A little ETH stays for gas.</p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!fixed && (
        <TokenDialog open={picking} onOpenChange={setPicking} title="Token to add" vaultHoldings={vaultHoldings} onPick={(t) => { setPicked(t); setAmount(""); setSource(null); }} />
      )}
    </div>
  );
}

export function WithdrawForm({ vault, holdings, onDone }: {
  vault: `0x${string}`;
  holdings: Holding[];
  onDone: () => void | Promise<unknown>;
}) {
  const send = useSend();
  const [addr, setAddr] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const h = holdings.find((x) => x.address === addr) ?? holdings[0];
  if (!h) return <p className="py-6 text-center text-sm text-muted-foreground">The vault is empty.</p>;
  const raw = toRaw(amount, h.decimals);
  const tooMuch = raw != null && raw > h.raw;

  async function run() {
    if (!raw || tooMuch) return;
    setBusy(true);
    setError(null);
    try {
      // withdraw(token, amount) is identical in the personal and the agent vault.
      await send({ address: vault, abi: USER_VAULT_ABI, functionName: "withdraw", args: [h.address, raw] });
      setAmount("");
      await onDone();
    } catch (e) {
      setError(txError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {holdings.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {holdings.map((x) => (
            <button
              key={x.address}
              type="button"
              disabled={busy}
              aria-pressed={x.address === h.address}
              onClick={() => { setAddr(x.address); setAmount(""); }}
              className="rounded-full border border-input px-3 py-1 text-sm text-muted-foreground aria-pressed:border-foreground aria-pressed:text-foreground"
            >
              {x.symbol}
            </button>
          ))}
        </div>
      )}
      <AmountField value={amount} onChange={setAmount} token={h} max={h.raw} price={h.price} busy={busy} />
      <Button size="lg" className="w-full" disabled={!raw || tooMuch || busy} onClick={run}>
        {busy ? "Withdrawing…" : tooMuch ? "More than the vault holds" : "Withdraw to my wallet"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export function FundsDialog({ mode, onClose, vault, holdings, onDone }: {
  mode: "add" | "withdraw" | null;
  onClose: () => void;
  vault: `0x${string}`;
  holdings: Holding[];
  onDone: () => void | Promise<unknown>;
}) {
  const done = async () => { await onDone(); onClose(); };
  return (
    <Dialog open={mode != null} onOpenChange={(o) => !o && onClose()}>
      {mode === "add" && (
        <DialogContent title="Add funds" description="Tokens go to your own vault. Only your wallet can take them out.">
          <DepositForm vault={vault} vaultHoldings={holdings} onDone={done} />
        </DialogContent>
      )}
      {mode === "withdraw" && (
        <DialogContent title="Withdraw" description="Always available, even if the service is down or paused.">
          <WithdrawForm vault={vault} holdings={holdings} onDone={done} />
        </DialogContent>
      )}
    </Dialog>
  );
}
