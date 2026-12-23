import { NextRequest, NextResponse } from "next/server";
import { withX402 } from "x402-next";
import { requestSignal } from "@/lib/x402-signal";
import {
  X402_PAY_TO,
  X402_NETWORK,
  X402_SIGNAL_PRICE,
  X402_SIGNAL_DESCRIPTION,
  getFacilitator,
} from "@/lib/x402-config";

/**
 * POST /api/x402/signal — paid rebalancing signal for a Base token pair.
 *
 * Pay-per-call in USDC via x402: no account, no API key.
 * Body: { tokenA, tokenB, symbolA?, symbolB? }. Response shape: see the manifest.
 */
const handler = async (
  request: NextRequest
): Promise<NextResponse<unknown>> => {
  const r = await requestSignal(request, true);
  if (r instanceof NextResponse) return r;
  const { signal, tokenA, tokenB } = r;
  return NextResponse.json({
    pair: { tokenA, tokenB },
    ...signal,
    timestamp: signal.as_of,
  });
};

export const POST = withX402(
  handler,
  X402_PAY_TO,
  {
    price: X402_SIGNAL_PRICE,
    network: X402_NETWORK,
    config: {
      description: X402_SIGNAL_DESCRIPTION,
      // Behind nginx the request's own host is localhost; agents need the public URL.
      resource: `${process.env.NEXT_PUBLIC_APP_URL || "https://tokenrebalancer.com"}/api/x402/signal` as `${string}://${string}`,
      // Computing can take a while on a cold cache; the authorisation must outlive it.
      maxTimeoutSeconds: 180,
    },
  },
  getFacilitator()
);
