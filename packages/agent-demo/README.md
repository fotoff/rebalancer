# Reference rebalancing agent

An autonomous agent that trades on Base without holding anyone's funds.

It buys a rebalancing decision over [x402](https://tokenrebalancer.com/agents)
(HTTP 402, $0.01 in USDC, no signup), then executes through an **AgentVault**
owned by someone else. The vault enforces every limit on-chain, so the agent's
own code is not what keeps the owner safe — the contract is.

What the agent **cannot** do, regardless of what this file says:

- withdraw — only the vault owner can;
- accept a bad price on a pair with an oracle — the minimum output comes from the
  oracle, is measured as a balance change on the vault, and the agent's own
  `agentMinOut` can only raise it;
- exceed the grant — per-trade notional, a rolling 24h budget, a cooldown and an
  expiry are all checked in `agentTrade`.

Pairs **without** an oracle are different: the contract has no price to compare
with and takes the agent's minimum. A dishonest agent could keep most of a trade
there, up to the daily limit, so the owner should allow such a pair only to an
agent they run themselves.

## Setup

The **vault owner** does this once, at
[tokenrebalancer.com/agent-vault](https://tokenrebalancer.com/agent-vault):

1. Deploy an agent vault.
2. Add the token to be sold (USDC by default).
3. Authorise the agent's address for a pair, with a per-trade cap, a daily
   budget and an expiry. The page then shows the three settings the agent needs.

The **agent operator** then:

```bash
git clone --depth 1 https://github.com/fotoff/rebalancer
cd rebalancer/packages/agent-demo
npm install --ignore-scripts --workspaces=false   # this package only, not the whole repo
cp .env.example .env    # fill in AGENT_PRIVATE_KEY and the settings from the page
```

Needs Node.js 20.12 or newer.

The agent wallet needs a little ETH on Base for gas — and USDC only if you run
with `--pay`. It never holds the traded funds.

## Running

```bash
node agent.mjs --once          # one cycle, free signal, nothing broadcast
node agent.mjs --execute       # live: real trades, on a loop
```

**Nothing is broadcast without `--execute`.** A dry run does the full decision
path — preflight, signal, route — and prints the transaction it would have sent.
Start there.

### Paid signal (optional)

`--pay` buys the signal for $0.01 over x402. It needs one more package, which is
not installed by default because it brings hundreds of others with it, about
650 MB:

```bash
npm install --ignore-scripts --workspaces=false --no-save x402-fetch@1.2.0
node agent.mjs --once --pay
```

## What one cycle does

1. **`canTrade(agent, from, to, amountIn)`** — asks the vault whether this trade
   is permitted right now. Cheaper than a reverted transaction, and it answers
   with a reason: `not permitted`, `expired`, `cooldown`, `budget exceeded`,
   `notional too large`, `insufficient balance`, `protocol paused`.
2. **Signal** — with `--pay`, first the free `POST /api/x402/probe`; only if it
   says there is a trade, `POST /api/x402/signal` ($0.01). The paid signal replays
   a 24h-divergence rule on the pair's own recent history and names the token to
   sell. Without `--pay` it uses the free `/api/ai/analyze-pair`, a different
   analysis: cointegration, spread z-score, half-life and a threshold-rebalancing
   backtest. Either way the agent trades only when the token to sell is its
   `FROM_TOKEN`.
3. **Route** — LI.FI quote with the *vault* as both sender and recipient.
4. **`agentTrade(...)`** — submit. The vault takes the higher of our min-out and
   the oracle floor.

The agent holds when the signal doesn't favour rebalancing. On the free route
that means requiring the backtest to beat holding *and* the spread to be
stretched past 1.5σ — most cycles will correctly do nothing, which is the point.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `AGENT_PRIVATE_KEY` | — | the agent's wallet (gas + optional x402 payments) |
| `AGENT_VAULT_ADDRESS` | — | the vault you were granted permission on |
| `FROM_TOKEN` / `TO_TOKEN` | USDC / WETH | the authorised pair direction |
| `TRADE_FRACTION` | `0.25` | share of the vault's `FROM` balance per trade, never above the owner's limits |
| `INTERVAL_MS` | `900000` | 15 minutes between cycles |
| `BASE_RPC_URL` | public Base RPC | use your own for anything sustained |

## Contracts

| | |
|---|---|
| AgentVaultFactory | [`0xcE7328D01cD32114CF0da856588b891b06d3D2b9`](https://basescan.org/address/0xcE7328D01cD32114CF0da856588b891b06d3D2b9#code) |
| AgentVault implementation | [`0x36839b4d9C9a1d3Ee034B835bC1fc9d06E01Ee50`](https://basescan.org/address/0x36839b4d9C9a1d3Ee034B835bC1fc9d06E01Ee50#code) |

Both verified on BaseScan. They are covered by automated tests but **have not
been audited** — start with small budgets.
