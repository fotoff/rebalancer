import { NextRequest, NextResponse } from "next/server";
import { requestSignal } from "@/lib/x402-signal";
import { X402_SIGNAL_PRICE } from "@/lib/x402-config";

/**
 * Free probe: is there anything worth buying for this pair right now?
 *
 * Paying per poll made the cost track how often an agent asked rather than
 * whether there was anything to say — 112 payments returned "hold". An agent
 * can now ask for free and pay only when the answer is yes.
 *
 * It reads the same computation the paid endpoint sells, kept for 15 minutes,
 * so a "yes" here is still a trade when it is bought. Which token to sell, how
 * much and the evidence are only in the paid answer.
 */

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const r = await requestSignal(req, false);
  if (r instanceof NextResponse) return r;
  return NextResponse.json({
    pair: { tokenA: r.tokenA, tokenB: r.tokenB },
    signal: r.signal.action === "REBALANCE_NOW",
    price_if_you_want_it: X402_SIGNAL_PRICE,
    endpoint: "/api/x402/signal",
    as_of: r.signal.as_of,
  });
}
