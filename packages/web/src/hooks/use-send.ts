"use client";

import { useCallback } from "react";
import { usePublicClient, useWriteContract } from "wagmi";
import { base } from "viem/chains";

type WriteParams = Parameters<ReturnType<typeof useWriteContract>["writeContractAsync"]>[0];
// Without the ABI in the type, wagmi cannot tell that a call may carry ETH.
type SendParams = Omit<WriteParams, "value"> & { value?: bigint };

/** Send a transaction and wait until it has really succeeded on-chain. */
export function useSend() {
  const client = usePublicClient({ chainId: base.id });
  const { writeContractAsync } = useWriteContract();

  return useCallback(
    async (params: SendParams, onSent?: (hash: `0x${string}`) => void) => {
      if (!client) throw new Error("No connection to Base");
      const hash = await writeContractAsync({ ...params, chainId: base.id } as unknown as WriteParams);
      onSent?.(hash);
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
      // A mined transaction can still have failed; the wait alone does not tell.
      if (receipt.status !== "success") throw new Error("The transaction failed on-chain. Nothing changed.");
      return receipt;
    },
    [client, writeContractAsync]
  );
}

/** Wallet and RPC errors are pages of internals; show one line a person can act on. */
export function txError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/rejected|denied/i.test(msg)) return "Cancelled in your wallet.";
  if (/timed out|timeout/i.test(msg))
    return "Not confirmed after two minutes. It may still go through: check your wallet before trying again.";
  if (/insufficient funds|exceeds the balance/i.test(msg)) return "Not enough ETH to pay for gas.";
  return msg.split("\n")[0].slice(0, 160);
}

/** Our node can lag a block behind the wallet's, so re-read until it agrees. */
export async function until(check: () => Promise<boolean>, tries = 8) {
  for (let i = 0; i < tries; i++) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}
