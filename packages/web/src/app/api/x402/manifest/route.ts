import { NextResponse } from "next/server";
import {
  X402_PAY_TO,
  X402_NETWORK,
  X402_SIGNAL_PRICE,
  X402_SIGNAL_DESCRIPTION,
} from "@/lib/x402-config";

/**
 * GET /api/x402/manifest — free service discovery for autonomous agents.
 *
 * Describes the x402-paid endpoints this service exposes, so an agent can
 * decide whether to call (and pay for) them without a signup flow.
 */
export async function GET() {
  const base =
    process.env.NEXT_PUBLIC_APP_URL || "https://tokenrebalancer.com";

  return NextResponse.json({
    name: "Rebalancer",
    description:
      "Non-custodial token rebalancing on Base. Agents can buy rebalancing signals per call via x402, and execute trades through user-owned vaults that cap slippage on-chain.",
    protocol: "x402",
    network: X402_NETWORK,
    payTo: X402_PAY_TO,
    services: [
      {
        endpoint: `${base}/api/x402/signal`,
        method: "POST",
        price: X402_SIGNAL_PRICE,
        description: X402_SIGNAL_DESCRIPTION,
        input: {
          tokenA: "0x… (Base ERC-20 address, required)",
          tokenB: "0x… (Base ERC-20 address, required)",
          symbolA: "string (optional, used in texts)",
          symbolB: "string (optional, used in texts)",
        },
        output: {
          action: "HOLD | REBALANCE_NOW",
          reason:
            "no_divergence | too_few_precedents | did_not_pay_historically | paid_historically | vetoed_by_review",
          rationale: "string",
          trade:
            "null | { sell_token, buy_token, sell_pct } — sell_pct is a share of your sell_token balance",
          divergence_24h_pct: "number",
          outperformer: "address | null",
          cost_bps: "number — our estimate, not a quote; thin pools cost more",
          history:
            "{ occurrences, win_rate, mean_edge_bps, stderr_bps, worst_bps, results_bps, days } — the rule replayed on this pair, net of cost_bps",
          stats:
            "{ regime, is_cointegrated, cointegration_pvalue, spread_zscore, half_life_hours, correlation, order } — context, not used for the decision",
          review:
            "null | { verdict, rationale, risks, model } — a Claude model's check of a proposed trade; it can veto a trade but not create one; null when none was made",
          model_version: "string",
          as_of: "ISO time of the computation (up to 15 minutes old)",
        },
        errors:
          "Any 4xx or 5xx is not charged. 422 means the pair cannot be judged: under 7 days of history, or no trades in 24 hours.",
      },
      {
        endpoint: `${base}/api/x402/probe`,
        method: "POST",
        price: "free",
        description:
          "Whether the paid signal currently proposes a trade for this pair. Ask here first and pay only on true.",
        input: { tokenA: "0x…", tokenB: "0x…" },
        output: { signal: "boolean", as_of: "ISO time" },
      },
    ],
    disclaimer:
      "Past results on a few weeks of data do not predict future ones. Not investment advice.",
    docs: `${base}/agents`,
  });
}
