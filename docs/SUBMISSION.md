# Submission copy

Use this for the hackathon submission form. Bracketed items are the only
placeholders left.

## Project name

Perp Copilot

## Tagline (≤ 100 chars)

Plain-language perp trading with hard risk limits and an on-chain receipt for every decision.

## One-paragraph description

Perp Copilot turns a sentence into a risk-checked Phoenix perpetuals order.
Traders type `long SOL 5 SOL at 3x, stop at 68`; a deterministic parser extracts
size, leverage and stop, and a hard risk engine re-derives margin, liquidation
distance and risk-at-stop from Phoenix's own market data before deciding to
allow, adjust or block. Orders fill against the live Phoenix order book at the
venue's fees, collateral sits in an SPL vault read back from chain, and every
executed decision is committed to Solana as a memo — so an agent can be trusted
with a position without being trusted with your rules.

## Tracks / bounties

- Main track — Perps and Prediction Markets (trading tools: bot/agent)
- Phoenix ecosystem (venue-native risk, Phoenix API + Rise SDK)
- [optional] pm-AMM / Solflare — only if the corresponding bounty fits

## What was built during the hackathon

Everything in this repository is new:

- `src/nlu` — bilingual (English/Chinese) intent parser with slot-level audit trace
- `src/risk` — 10-check hard policy engine, Phoenix margin/liquidation math, book-walking slippage
- `src/broker` — paper execution at live venue prices with fees, PnL, stops, liquidation
- `src/exec` — Phoenix order instruction construction via the official Rise SDK
- `src/chain` — SPL collateral vault + per-decision memo attestations
- `web/` — dashboard (position, risk meters, hard limits, agent log, attestations)
- `tests/` — 40 tests, including the two margin examples from Phoenix's own docs
- `scripts/` — demo, local-SVM end-to-end, devnet end-to-end, evidence generator

## Tech stack

TypeScript (Node 22), `@solana/web3.js`, `@solana/spl-token`, `@ellipsis-labs/rise`
(Phoenix SDK), Phoenix REST API, Surfpool for local SVM, `node:test`.

## Links

- **Live demo**: https://check.amerb.com/perp/ (no wallet, no signup, live Phoenix prices, paper fills)
- **Demo video (85 s)**: https://check.amerb.com/perp/demo.mp4 (also committed as `docs/demo.mp4`)
- Repository: [public repo URL]
- Evidence: `docs/EVIDENCE.devnet.md` (real Solana devnet run: 5 transactions, 3/3 memos re-read from chain) and `docs/EVIDENCE.local.md` (local SVM run); both committed
- Run locally: `npm install && npm run build && npm start`

## Judging criteria map

| Criterion | Where to look |
|---|---|
| Real users and a real problem | README §The problem; policy engine defaults; the adjust/block transcripts |
| End-to-end runnable demo | `npm run demo` (60 s), `npm run e2e:local` / `e2e:devnet` (real transactions), dashboard screenshot |
| Why it has to be Solana | README §Why Solana; memo attestations cost ~5,000 lamports; SPL collateral vault; Phoenix itself |
| Execution quality | 40 tests; Phoenix doc examples asserted; typed end-to-end; copy-on-write state; failure-mode table in ARCHITECTURE.md §7 |

## Honest limitations (state them before a judge finds them)

1. Orders are not sent to Phoenix: that needs a funded trader account, created
   through `POST /v1/exchange/build-register-ixs`. The exact instruction is
   already built by the code and shown in the dashboard.
2. The 8% price shock in the video is a labelled demo scenario; live Phoenix
   marks are untouched.
3. The parser covers the commands in `tests/parser.test.ts`; anything else is
   refused rather than guessed. An LLM adapter is the next step, behind the same
   risk engine.
