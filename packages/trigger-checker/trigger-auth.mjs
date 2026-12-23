/**
 * EIP-712 message a vault owner signs to create a trigger.
 *
 * KEEP IN SYNC with packages/web/src/lib/trigger-auth.ts (a test compares them).
 *
 * The bot re-verifies this signature itself before every trade, so neither a
 * forged API call nor an edited database row can make it move someone's funds.
 */
export const DOMAIN = { name: "Rebalancer", version: "1", chainId: 8453 };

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
};

const ZERO = "0x0000000000000000000000000000000000000000";

export function createTriggerTypedData(t) {
  return {
    domain: DOMAIN,
    types: CREATE_TYPES,
    primaryType: "CreateTrigger",
    message: {
      owner: t.userAddress.toLowerCase(),
      sell: t.fromToken.toLowerCase(),
      buy: t.toToken.toLowerCase(),
      direction: t.direction,
      metric: t.metric,
      priceToken: (t.priceToken || ZERO).toLowerCase(),
      condition: t.type,
      value: String(t.value),
      amountMode: t.amountMode,
      amount: String(t.amount),
      nonce: t.nonce,
      issuedAt: BigInt(t.issuedAt),
    },
  };
}
