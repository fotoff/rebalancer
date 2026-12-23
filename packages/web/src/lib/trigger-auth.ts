/**
 * EIP-712 messages that authorise trigger changes. Shared by browser and server.
 *
 * A trigger makes the bot sell from someone's vault, so naming an address is not
 * proof of owning it: the owner signs every change with their wallet.
 *
 * KEEP CreateTrigger IN SYNC with packages/trigger-checker/trigger-auth.mjs. The
 * bot verifies the same signature again before each trade.
 */
export const DOMAIN = { name: "Rebalancer", version: "1", chainId: 8453 } as const;

export const CREATE_TYPES = {
  CreateTrigger: [
    { name: "owner", type: "address" },
    { name: "sell", type: "address" },
    { name: "buy", type: "address" },
    { name: "direction", type: "string" },
    { name: "metric", type: "string" },
    { name: "priceToken", type: "address" },
    { name: "condition", type: "string" },
    { name: "value", type: "string" },
    { name: "amountMode", type: "string" },
    { name: "amount", type: "string" },
    { name: "nonce", type: "string" },
    { name: "issuedAt", type: "uint256" },
  ],
} as const;

export const ACTION_TYPES = {
  TriggerAction: [
    { name: "owner", type: "address" },
    { name: "action", type: "string" },
    { name: "triggerId", type: "string" },
    { name: "nonce", type: "string" },
    { name: "issuedAt", type: "uint256" },
  ],
} as const;

const ZERO = "0x0000000000000000000000000000000000000000";
const addr = (a: string) => a.toLowerCase() as `0x${string}`;

/** A signature is accepted for this long after signing. */
export const MAX_AGE_SEC = 10 * 60;

export type TriggerFields = {
  userAddress: string;
  fromToken: string;
  toToken: string;
  direction: string;
  metric: string;
  priceToken?: string;
  type: string;
  value: number;
  amountMode: string;
  amount: number;
};
export type Stamp = { nonce: string; issuedAt: number };
export type Auth = Stamp & { signature: `0x${string}` };
export type TriggerActionName = "enable" | "disable" | "delete";

export function newStamp(): Stamp {
  return { nonce: crypto.randomUUID(), issuedAt: Math.floor(Date.now() / 1000) };
}

export function createTriggerTypedData(t: TriggerFields & Stamp) {
  return {
    domain: DOMAIN,
    types: CREATE_TYPES,
    primaryType: "CreateTrigger" as const,
    message: {
      owner: addr(t.userAddress),
      sell: addr(t.fromToken),
      buy: addr(t.toToken),
      direction: t.direction,
      metric: t.metric,
      priceToken: addr(t.priceToken || ZERO),
      condition: t.type,
      value: String(t.value),
      amountMode: t.amountMode,
      amount: String(t.amount),
      nonce: t.nonce,
      issuedAt: BigInt(t.issuedAt),
    },
  };
}

export function triggerActionTypedData(
  a: { userAddress: string; action: TriggerActionName; triggerId: string } & Stamp
) {
  return {
    domain: DOMAIN,
    types: ACTION_TYPES,
    primaryType: "TriggerAction" as const,
    message: {
      owner: addr(a.userAddress),
      action: a.action,
      triggerId: a.triggerId,
      nonce: a.nonce,
      issuedAt: BigInt(a.issuedAt),
    },
  };
}
