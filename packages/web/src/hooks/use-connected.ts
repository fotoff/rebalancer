"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";

/**
 * A returning wallet can reconnect before React has taken over the page, and the
 * server never knows about it. Until then, render what the server rendered.
 */
export function useConnected() {
  const { isConnected } = useAccount();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted && isConnected;
}
