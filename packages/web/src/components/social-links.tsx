/**
 * Public identity of the project: who builds it and where to reach them.
 *
 * This is not decoration. tokenrebalancer.com sits on MetaMask's phishing
 * blocklist, and the appeal (eth-phishing-detect#227599) was rejected with a
 * specific reason: no social presence linked from the site, no identifiable
 * team. Anonymity is indistinguishable from a scam to a reviewer, so these
 * links are part of being trustable, not marketing.
 */

export const SOCIALS = [
  { label: "X", handle: "@wardarc", href: "https://x.com/wardarc" },
  {
    label: "Farcaster",
    handle: "wardarc",
    href: "https://farcaster.xyz/wardarc",
  },
  {
    label: "GitHub",
    handle: "fotoff/rebalancer",
    href: "https://github.com/fotoff/rebalancer",
  },
] as const;

/** Discord is a username, not an address — shown as a handle, not a link. */
export const DISCORD_HANDLE = "wardarc";

/** Inline row for footers. */
export function SocialLinks({ className = "" }: { className?: string }) {
  return (
    <span className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      {SOCIALS.map((s) => (
        <a
          key={s.label}
          href={s.href}
          target="_blank"
          rel="noopener noreferrer me"
          className="hover:text-foreground hover:underline"
        >
          {s.label}
        </a>
      ))}
      <span className="text-muted-foreground/70">Discord {DISCORD_HANDLE}</span>
    </span>
  );
}

/** Named card for the landing page — states who is behind the project. */
export function BuiltBy() {
  return (
    <section className="grid gap-x-12 gap-y-6 sm:grid-cols-[1fr_1.25fr]">
      <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em]">Built in the open by @wardarc</h2>
      <div>
        <p className="text-muted-foreground">
          Every contract is verified on BaseScan, and the app, the contracts and the trading service are public on
          GitHub. Questions and bug reports are welcome.
        </p>
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
          {SOCIALS.map((s) => (
            <li key={s.label}>
              <a href={s.href} target="_blank" rel="noopener noreferrer me" className="font-medium underline decoration-border underline-offset-4 hover:decoration-current">
                {s.label} <span className="text-muted-foreground">{s.handle}</span>
              </a>
            </li>
          ))}
          <li className="font-medium">Discord <span className="text-muted-foreground">{DISCORD_HANDLE}</span></li>
        </ul>
      </div>
    </section>
  );
}
