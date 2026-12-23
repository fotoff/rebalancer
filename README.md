# Rebalancer

**Non-custodial token rebalancing on Base L2.**

Write one rule, such as "when WETH rises to $1,650, move 25% of my WETH into USDC", or give your own agent a spending limit. The swap happens inside a vault contract only you can withdraw from.

## Features

- **Your own vault** — A contract per user. The service can only swap pairs you allow, in the direction you allow; only your wallet can withdraw.
- **Rules** — One sentence: which price to watch, the target, how much to move, from which token into which. Each rule is signed by its owner and runs once.
- **Agent vault** — A separate vault for trading agents, with a limit per trade, a limit per day, an end date and one-click revoke, all enforced by the contract.
- **Advisor** — When two tokens drift apart, replays the same rebalance on that pair's recent price history, net of estimated costs, and suggests it only if it beat holding. A Claude model can review a proposed trade and veto it.
- **Best DEX Routing** — Swaps are executed via [LI.FI](https://li.fi) aggregator for optimal rates across multiple DEXes.
- **Base L2** — Built on Base for fast, cheap transactions with sub-cent gas fees.
- **Policy Guardrails** — Built-in safety checks: max slippage, minimum edge, cooldowns, and liquidity verification.

## Architecture

```
packages/
├── web/              # Next.js 15 frontend + API
├── trigger-checker/  # Node.js trigger monitoring service
└── contracts/        # Solidity smart contracts (RebalancerVault V3)
```

> **AI Advisor** — a proprietary Python/FastAPI service behind the recommendations. Not included in this repository.

### Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 15, React, Tailwind CSS, RainbowKit, wagmi, viem |
| Backend API | Next.js API Routes, SQLite (better-sqlite3) |
| AI Advisor | Proprietary (Python/FastAPI) |
| Smart Contract | Solidity, Hardhat, Base Mainnet |
| Swap Routing | LI.FI API |
| Market Data | DexScreener, CoinGecko |
| Automation | PM2 process manager, Nginx reverse proxy |

## How It Works

1. **Write the rule** — No wallet needed to try it
2. **Create a vault and add the token** — Once per wallet; ETH is wrapped on the way in
3. **Allow the pair** — One direction only, with a slippage limit checked against an oracle where one exists
4. **Sign** — The service checks prices every 5 minutes and trades once when the condition is met

Agents follow the same steps on the Agent page, with limits instead of a price.

## Getting Started

### Prerequisites

- Node.js 18+
- Python 3.12+ (for AI Advisor)
- npm

### Setup

```bash
# Install root dependencies
npm install

# Setup web package
cd packages/web
cp ../../.env.example .env.local
# Fill in your API keys in .env.local
npm install
npm run dev

```

### Environment Variables

Copy `.env.example` to `.env.local` (web) or `.env` (ai-advisor) and fill in:

| Variable | Required | Description |
|----------|----------|-------------|
| `ALCHEMY_API_KEY` | Yes | Alchemy API key for token balance scanning |
| `NEXT_PUBLIC_VAULT_ADDRESS` | Yes | Deployed RebalancerVault contract address |
| `INTERNAL_API_KEY` | Yes | Shared secret for trigger-checker authentication |
| `GOPLUS_API_KEY` | No | GoPlus Security for scam token detection |
| `AI_ADVISOR_URL` | No | URL of AI Advisor service (default: http://127.0.0.1:8000) |
| `AI_SERVICE_SECRET` | No | HMAC shared secret between web and AI Advisor |

## Smart Contract

**RebalancerVault V3** — deployed on Base Mainnet.

- Multi-token vault with per-user accounting
- Owner-controlled executor for automated swaps
- Deposit, withdraw, and rebalance functions
- No admin access to user funds

## Deployment

The project runs on a VDS with PM2 process manager:

```bash
# Web (Next.js)
pm2 start npm --name rebalancer-web -- start

# Trigger Checker (Node.js)
pm2 start checker.mjs --name trigger-checker  # in packages/trigger-checker/
```

## License

Private. All rights reserved.

---

Built on [Base](https://base.org) | Swaps via [LI.FI](https://li.fi)
