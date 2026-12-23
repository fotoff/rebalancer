import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BuiltBy } from "@/components/social-links";

const STEPS = [
  ["Create a vault", "Your own contract on Base, made once."],
  ["Add the token you want to move", "ETH works too. It is wrapped on the way in."],
  ["Allow one pair, one direction", "The service cannot swap anything else."],
  ["Sign the rule", "Free. After that you can close the page."],
];

const FACTS = [
  ["Withdrawing", "Only your wallet can, at any time, even if the service is paused or gone."],
  ["Where swapped tokens go", "Back into your vault. A trade that sends them anywhere else fails."],
  ["Bad prices", "For pairs with a price oracle, the contract refuses anything more than 1% worse. For pairs without one, it relies on our quote, and you are asked before allowing it."],
  ["Changes on our side", "New exchanges or price sources take effect 48 hours after they are announced on-chain. That leaves time to withdraw if you disagree."],
  ["Not audited yet", "The contracts are tested and their code is public, but no outside firm has reviewed them. Trades are limited in size during the beta."],
];

export function HowItWorks() {
  return (
    <div className="space-y-20 pt-10">
      <section className="grid gap-x-12 gap-y-6 sm:grid-cols-[1fr_1.25fr]">
        <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em]">Or give the job to your agent</h2>
        <div>
          <p className="text-xl font-medium leading-relaxed tracking-tight">
            Let agent <span className="chip">0x4f…a1</span> sell up to <span className="chip">10</span> <span className="chip chip-sell">USDC</span> per trade and <span className="chip">50</span> a day for <span className="chip chip-buy">WETH</span>, for <span className="chip">7 days</span>.
          </p>
          <p className="mt-4 text-muted-foreground">
            The contract holds the agent to those numbers. It gets no keys and no way to withdraw, and you can revoke it at any moment.
          </p>
          <Link href="/agent-vault" className="mt-5 inline-flex items-center gap-1.5 font-semibold text-primary hover:underline hover:underline-offset-4">
            Set limits for an agent <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="grid gap-x-12 gap-y-6 sm:grid-cols-[1fr_1.25fr]">
        <div>
          <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em]">Your first rule</h2>
          <p className="mt-3 max-w-[32ch] text-muted-foreground">Four or five confirmations in your wallet. The next rule for the same pair takes one signature.</p>
        </div>
        <ol className="space-y-5">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="flex gap-4">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold">{i + 1}</span>
              <div>
                <h3 className="font-semibold leading-7">{t}</h3>
                <p className="text-muted-foreground">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-x-12 gap-y-6 sm:grid-cols-[1fr_1.25fr]">
        <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em]">What to know before you put money in</h2>
        <dl className="divide-y divide-border">
          {FACTS.map(([t, d]) => (
            <div key={t} className="py-4 first:pt-0">
              <dt className="font-semibold">{t}</dt>
              <dd className="mt-1 text-muted-foreground">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      <BuiltBy />
    </div>
  );
}
