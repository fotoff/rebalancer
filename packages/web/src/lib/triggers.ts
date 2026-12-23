/** A rule ("trigger" in the API and database) as returned by /api/triggers. */
export type Trigger = {
  id: string;
  pairId: string;
  userAddress: string;
  direction: "1to2" | "2to1";
  metric: "price" | "ratio";
  priceToken?: string;
  type: "gte" | "lte" | "eq";
  value: number;
  fromToken: string;
  toToken: string;
  autoEnabled: boolean;
  amountMode?: "percent" | "tokens";
  amount?: number;
  status?: string;
  lastTriggered?: string;
  txHash?: string;
  autoTaskId?: string;
  signed?: boolean;
};

export type Token = { address: `0x${string}`; symbol: string; decimals: number };
