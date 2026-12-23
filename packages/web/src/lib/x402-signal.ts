import { NextRequest, NextResponse } from "next/server";
import { AiAdvisorError, callAiAdvisor } from "@/lib/ai-client";
import { log } from "@/lib/logger";

/** What the advisor's /ai/signal returns: one computation behind the paid signal and the free probe. */
export interface Signal {
  action: "HOLD" | "REBALANCE_NOW";
  reason: string;
  rationale: string;
  trade: { sell_token: string; buy_token: string; sell_pct: number } | null;
  outperformer: string | null;
  divergence_24h_pct: number;
  cost_bps: number;
  history: Record<string, unknown>;
  stats: Record<string, unknown>;
  review: Record<string, unknown> | null;
  model_version: string;
  as_of: string;
}

const isAddr = (a: string) => /^0x[a-fA-F0-9]{40}$/.test(a);
const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/**
 * Parse the pair and compute its signal, or return an error response.
 * Every failure is a 4xx/5xx: x402 settles only below 400, so nobody pays for one.
 */
export async function requestSignal(
  request: NextRequest,
  paid: boolean
): Promise<{ tokenA: string; tokenB: string; signal: Signal } | NextResponse> {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Invalid JSON body");
  }
  const tokenA = String(body?.tokenA ?? body?.token_a ?? "");
  const tokenB = String(body?.tokenB ?? body?.token_b ?? "");
  if (!isAddr(tokenA) || !isAddr(tokenB)) {
    return fail(400, "tokenA and tokenB must be valid Base ERC-20 addresses");
  }
  if (tokenA.toLowerCase() === tokenB.toLowerCase()) {
    return fail(400, "tokenA and tokenB must differ");
  }

  try {
    const signal = await callAiAdvisor<Signal>("/ai/signal", {
      token_a: tokenA,
      token_b: tokenB,
      symbol_a: String(body.symbolA ?? body.symbol_a ?? ""),
      symbol_b: String(body.symbolB ?? body.symbol_b ?? ""),
      paid,
    });
    return { tokenA, tokenB, signal };
  } catch (err) {
    log.error("x402_signal", "Signal failed", { paid, error: String(err) });
    // 422 is about the pair itself (too new, not traded): worth telling the caller.
    if (err instanceof AiAdvisorError && err.status === 422 && err.detail) {
      return fail(422, err.detail);
    }
    return fail(502, "Signal generation failed");
  }
}
