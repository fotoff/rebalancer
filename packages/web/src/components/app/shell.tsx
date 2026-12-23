"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { cn } from "@/lib/utils";
import { FACTORY_ADDRESS } from "@/lib/constants";
import { SocialLinks } from "@/components/social-links";

const NAV = [
  { href: "/", label: "Automatic" },
  { href: "/agent-vault", label: "Agent" },
  { href: "/tools", label: "Tools" },
] as const;

/** Two bars out of line: a pair that has drifted and is about to be moved. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("h-6 w-6", className)}>
      <rect x="2" y="5" width="13" height="6" rx="3" className="fill-sell" />
      <rect x="9" y="13" width="13" height="6" rx="3" className="fill-buy" />
    </svg>
  );
}

export function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  const path = usePathname();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-[17px] font-bold tracking-tight">
            <Mark />
            Rebalancer
          </Link>
          <nav aria-label="Main" className="order-3 -mx-2 flex w-full sm:order-none sm:mx-0 sm:w-auto">
            {NAV.map((n) => {
              const on = path === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    on ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span className={cn("border-b-2 pb-0.5", on ? "border-foreground" : "border-transparent")}>
                    {n.label}
                  </span>
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto">
            <ConnectButton
              accountStatus={{ smallScreen: "avatar", largeScreen: "address" }}
              chainStatus="none"
              showBalance={false}
              label="Connect wallet"
            />
          </div>
        </div>
      </header>
      <main className={cn("mx-auto w-full flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-10", wide ? "max-w-5xl" : "max-w-3xl")}>
        {children}
      </main>
      <Footer />
    </div>
  );
}

export function Footer() {
  const link = "hover:text-foreground";
  return (
    <footer className="border-t border-border">
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8 text-xs leading-relaxed text-muted-foreground sm:px-6">
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/agents" className={link}>Agent docs</Link>
          <Link href="/stats" className={link}>Stats</Link>
          <a href="https://github.com/fotoff/rebalancer" target="_blank" rel="noopener noreferrer" className={link}>Source code</a>
          <a href={`https://basescan.org/address/${FACTORY_ADDRESS}#code`} target="_blank" rel="noopener noreferrer" className={link}>
            Contract on BaseScan
          </a>
          <a href="https://li.fi" target="_blank" rel="noopener noreferrer" className={link}>Swaps by LI.FI</a>
          <SocialLinks className="sm:ml-auto" />
        </div>
        <p>
          Closed beta on Base. The contracts are tested but have not been independently audited, so start
          small. Not financial advice.
        </p>
      </div>
    </footer>
  );
}
