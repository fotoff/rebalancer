"use client";

import { useCallback } from "react";
import { useAccount, useSignTypedData } from "wagmi";
import {
  createTriggerTypedData,
  newStamp,
  triggerActionTypedData,
  type TriggerActionName,
  type TriggerFields,
} from "@/lib/trigger-auth";

async function send(method: string, body: unknown) {
  const res = await fetch("/api/triggers", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message ?? "The service did not answer. Try again in a moment.");
  return data;
}

/** Trigger changes signed by the connected wallet. Signing is free (no gas). */
export function useTriggerSigner() {
  const { address } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();

  const createTrigger = useCallback(
    async (fields: Omit<TriggerFields, "userAddress">) => {
      if (!address) throw new Error("Connect your wallet first");
      const t = { ...fields, userAddress: address };
      const stamp = newStamp();
      const signature = await signTypedDataAsync(createTriggerTypedData({ ...t, ...stamp }));
      return send("POST", { ...t, auth: { ...stamp, signature } });
    },
    [address, signTypedDataAsync]
  );

  const triggerAction = useCallback(
    async (id: string, action: TriggerActionName) => {
      if (!address) throw new Error("Connect your wallet first");
      const stamp = newStamp();
      const signature = await signTypedDataAsync(
        triggerActionTypedData({ userAddress: address, action, triggerId: id, ...stamp })
      );
      return send(action === "delete" ? "DELETE" : "PATCH", {
        id,
        action,
        auth: { ...stamp, signature },
      });
    },
    [address, signTypedDataAsync]
  );

  return { createTrigger, triggerAction };
}

/** Wallet errors are paragraphs of internals; show one readable line. */
export function signerError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/rejected|denied/i.test(msg)) return "Cancelled in your wallet.";
  return msg.split("\n")[0].slice(0, 140);
}
