"use client";

import { useState, useCallback } from "react";
import { signerError, useTriggerSigner } from "@/hooks/use-trigger-signer";

// v2: earlier entries hold made-up edge and probability figures.
const CACHE_PREFIX = "ai-rec-v2-";

export interface AiRecommendation {
  version: string;
  pair: { tokenA: string; tokenB: string; symbolA: string; symbolB: string };
  chain_id: number;
  timestamp: string;
  action: "HOLD" | "REBALANCE_NOW" | "SUGGEST_TRIGGERS";
  expected: {
    /** Mean past result of the rule on this pair; null when it cannot be measured. */
    expected_edge_bps: number | null;
    cost_bps: number;
    /** Share of those past occurrences that beat holding. */
    p_win: number | null;
    occurrences: number;
    history_days: number;
    regime: "MEAN_REVERSION" | "TREND" | "NEUTRAL";
  };
  policy: {
    passed: boolean;
    violations: Array<{
      code: string;
      severity: string;
      actual: number;
      limit: number;
      message: string;
    }>;
  };
  reasons: Array<{
    code: string;
    label: string;
    value: number;
    detail: string;
  }>;
  explain: {
    short: string;
    details: string;
  };
  trade?: {
    sell_token: string;
    buy_token: string;
    sell_amount: string;
    slippage_bps: number;
    gas_usd: number;
  };
  triggers_suggestion: Array<{
    type: string;
    direction: string;
    metric: string;
    trigger_type: string;
    value: number;
    rebalance_pct: number;
    label: string;
  }>;
  ai_review: {
    verdict: "confirm" | "veto";
    rationale: string;
    risks: string[];
    model: string;
  } | null;
  recommendation_id: string;
  model_version: string;
}

export function useAiRecommendation() {
  const [recommendation, setRecommendation] = useState<AiRecommendation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRecommendation = useCallback(
    async (params: {
      chainId?: number;
      pairId?: string;
      tokenA: string;
      tokenB: string;
      symbolA?: string;
      symbolB?: string;
      userAddress?: string;
      vaultBalanceA?: number;
      vaultBalanceB?: number;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch("/api/ai/recommend", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chain_id: params.chainId || 8453,
            pair_id: params.pairId || "",
            pair: {
              token_a: params.tokenA,
              token_b: params.tokenB,
              symbol_a: params.symbolA || "",
              symbol_b: params.symbolB || "",
            },
            user_address: params.userAddress || "",
            portfolio_slice: {
              vault_balance_a: params.vaultBalanceA || 0,
              vault_balance_b: params.vaultBalanceB || 0,
            },
          }),
        });

        if (!resp.ok) {
          const text = await resp.text();
          throw new Error(`HTTP ${resp.status}: ${text}`);
        }

        const data: AiRecommendation = await resp.json();
        setRecommendation(data);
        // Persist per-pair so the card can show the last analysis instantly on reopen.
        if (params.pairId) {
          try {
            localStorage.setItem(
              `${CACHE_PREFIX}${params.pairId}`,
              JSON.stringify({ ts: Date.now(), data })
            );
          } catch {
            // ignore quota errors
          }
        }
        return data;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        return null;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const { createTrigger } = useTriggerSigner();

  const createSuggestedTriggers = useCallback(
    async (
      rec: AiRecommendation,
      fromToken: string,
      toToken: string,
      overridePct?: number
    ): Promise<{ created: string[]; errors: string[] }> => {
      const created: string[] = [];
      const errors: string[] = [];

      for (const trigger of rec.triggers_suggestion) {
        try {
          const pct = overridePct && overridePct > 0 && overridePct <= 100
            ? overridePct
            : trigger.rebalance_pct;

          const payload = {
            direction: trigger.direction,
            metric: trigger.metric,
            type: trigger.trigger_type,
            value: trigger.value,
            fromToken: trigger.direction === "1to2" ? fromToken : toToken,
            toToken: trigger.direction === "1to2" ? toToken : fromToken,
            // Triggers without a price token watch the token being sold.
            priceToken:
              trigger.metric === "price"
                ? trigger.direction === "1to2" ? fromToken : toToken
                : undefined,
            amountMode: "percent",
            amount: Math.round(pct * 100) / 100,
          };

          const data = await createTrigger(payload);
          created.push(data.id);
        } catch (err) {
          errors.push(signerError(err));
          break; // the user cancelled or something is wrong: do not keep prompting
        }
      }
      return { created, errors };
    },
    [createTrigger]
  );

  // Load a previously persisted recommendation for a pair. Returns its age (ms)
  // so the UI can flag it as possibly outdated, or null if there's no cache.
  const loadCached = useCallback((pairId: string): number | null => {
    try {
      const raw = localStorage.getItem(`${CACHE_PREFIX}${pairId}`);
      if (!raw) return null;
      const { ts, data } = JSON.parse(raw) as { ts: number; data: AiRecommendation };
      setRecommendation(data);
      return Date.now() - ts;
    } catch {
      return null;
    }
  }, []);

  return {
    recommendation,
    loading,
    error,
    fetchRecommendation,
    createSuggestedTriggers,
    loadCached,
    clearRecommendation: () => setRecommendation(null),
  };
}
