"use client";

import { useQuery } from "@tanstack/react-query";
import type { Automation } from "@/lib/automation";

export function useAutomation() {
  const { data } = useQuery({
    queryKey: ["automation"],
    queryFn: async () => {
      const res = await fetch("/api/automation");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Automation;
    },
    refetchInterval: 60_000,
  });
  return data ?? { mode: "unknown" as const, maxTradeUsd: null, checkedAt: null };
}
