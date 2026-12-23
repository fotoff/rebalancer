"use client";

import { useState } from "react";
import { useReadContract } from "wagmi";
import { Check } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { FACTORY_ADDRESS } from "@/lib/constants";
import { FACTORY_ABI, USER_VAULT_ABI } from "@/lib/noncustodial-abi";
import type { Token } from "@/lib/triggers";
import { txError, useSend } from "@/hooks/use-send";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type Step = { id: string; title: string; done: boolean; doneNote?: string; body: React.ReactNode };

/**
 * A checklist where only the first unfinished step is open. What is done is read
 * from chain, so closing the dialog half-way and coming back loses nothing.
 */
export function Steps({ steps }: { steps: Step[] }) {
  const active = steps.findIndex((s) => !s.done);
  return (
    <ol>
      {steps.map((s, i) => {
        const open = i === active;
        return (
          <li key={s.id} aria-current={open ? "step" : undefined} className="relative flex gap-4 pb-6 last:pb-0">
            {i < steps.length - 1 && <span aria-hidden className="absolute bottom-0 left-[13px] top-7 w-0.5 bg-border" />}
            <span
              className={cn(
                "grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold",
                s.done ? "bg-positive text-card" : open ? "bg-foreground text-background" : "bg-secondary text-muted-foreground"
              )}
            >
              {s.done ? <Check className="h-4 w-4" strokeWidth={3} aria-label="Done" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <h3 className={cn("font-semibold", !open && !s.done && "text-muted-foreground")}>{s.title}</h3>
              {s.done && s.doneNote && <p className="text-sm text-muted-foreground">{s.doneNote}</p>}
              {open && <div className="mt-2 space-y-3 text-sm text-muted-foreground">{s.body}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Re-read every on-chain value on the page after a transaction. */
export function useRefreshChain() {
  const qc = useQueryClient();
  return () =>
    qc.invalidateQueries({
      predicate: (q) => ["readContract", "readContracts", "balance", "vault-tokens"].includes(String(q.queryKey[0])),
    });
}

/** One wallet action: its button, its two waits, its error. */
export function ActionButton({ label, disabled, run }: {
  label: string;
  disabled?: boolean;
  run: (sent: (hash: `0x${string}`) => void) => Promise<unknown>;
}) {
  const [state, setState] = useState<"idle" | "wallet" | "chain">("idle");
  const [hash, setHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        size="lg"
        className="w-full"
        disabled={disabled || state !== "idle"}
        onClick={async () => {
          setError(null);
          setHash(null);
          setState("wallet");
          try {
            await run((h) => { setHash(h); setState("chain"); });
            setHash(null);
          } catch (e) {
            setError(txError(e));
          } finally {
            setState("idle");
          }
        }}
      >
        {state === "wallet" ? "Confirm in your wallet…" : state === "chain" ? "Waiting for Base…" : label}
      </Button>
      {hash && (
        <a href={`https://basescan.org/tx/${hash}`} target="_blank" rel="noopener noreferrer" className="block text-center text-xs underline underline-offset-4">
          View the transaction
        </a>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </>
  );
}

export function useOracle(sell: Token | undefined, buy: Token | undefined) {
  const { data, isSuccess, isError } = useReadContract({
    address: FACTORY_ADDRESS,
    abi: FACTORY_ABI,
    functionName: "hasOracle",
    args: [sell?.address ?? "0x", buy?.address ?? "0x"],
    query: { enabled: Boolean(sell && buy) },
  });
  // A failed read is not "no oracle": the caller must not offer the trust box on it.
  return { known: isSuccess, failed: isError, hasOracle: data === true };
}

export function TrustBox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer gap-3 rounded-lg bg-warning-soft p-3 text-sm text-warning">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-current" />
      <span>{children}</span>
    </label>
  );
}

/** Let the service swap one pair in one direction. */
export function AllowStep({ vault, sell, buy, onDone }: {
  vault: `0x${string}`;
  sell: Token;
  buy: Token;
  onDone: () => void | Promise<unknown>;
}) {
  const send = useSend();
  const { known, failed, hasOracle } = useOracle(sell, buy);
  const [trust, setTrust] = useState(false);
  return (
    <>
      <p>
        The service may swap {sell.symbol} into {buy.symbol} inside your vault, and nothing else.{" "}
        {hasOracle && "The contract compares every price with an independent oracle and refuses anything more than 1% worse."}
      </p>
      {failed && <p className="text-destructive">Could not check price protection for this pair. Try again in a moment.</p>}
      {known && !hasOracle && (
        <TrustBox checked={trust} onChange={setTrust}>
          This pair has no price oracle, so the contract cannot check the price itself. I accept the service&apos;s own quote as the limit.
        </TrustBox>
      )}
      <ActionButton
        label={`Allow ${sell.symbol} → ${buy.symbol}`}
        disabled={!known || (!hasOracle && !trust)}
        run={async (sent) => {
          await send(
            {
              address: vault,
              abi: USER_VAULT_ABI,
              functionName: "setPairPolicy",
              // 1% slippage; the 5-minute cooldown caps how fast a stolen service
              // key could churn an allowed pair.
              args: [sell.address, buy.address, true, 100, 300, !hasOracle],
            },
            sent
          );
          await onDone();
        }}
      />
    </>
  );
}
