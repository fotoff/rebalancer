"use client";

import Image from "next/image";
import { useState } from "react";
import { useTokenMeta } from "@/hooks/use-token-meta";

export function TokenLogo({ address, symbol, size = 28, src: given }: {
  address: string;
  symbol: string;
  size?: number;
  /** Lists load all logos in one request and pass them in. */
  src?: string | null;
}) {
  const { data } = useTokenMeta(given === undefined ? [address] : []);
  const src = given ?? data?.[address.toLowerCase()]?.logoURI;
  const [broken, setBroken] = useState<string | null>(null);
  // The letter stays underneath, so a slow or dead image never leaves a hole.
  return (
    <span
      aria-hidden
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-secondary font-semibold text-muted-foreground"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {symbol.charAt(0).toUpperCase()}
      {src && src !== broken && (
        <Image src={src} alt="" width={size} height={size} unoptimized onError={() => setBroken(src)} className="absolute inset-0 h-full w-full object-cover" />
      )}
    </span>
  );
}
