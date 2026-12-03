# Perp Copilot

**A natural-language risk desk for Phoenix perpetuals on Solana.**
Say what you want in plain English (or Chinese). The copilot turns it into a
sized, stopped, margin-checked order — and commits the decision on-chain before
the market moves.

![Perp Copilot dashboard](docs/screenshots/dashboard.png)

*Left: the agent log with every hard check. Right: position, risk meters, policy,
on-chain attestations and the real Phoenix instruction. Below: the same desk after
the stop fires on its own — `docs/screenshots/dashboard-stop.png`.*

**Live demo:** <https://check.amerb.com/perp/> — no wallet, no signup, live
Phoenix prices, paper fills (hosted on a small box; see [docs/DEPLOY.md](docs/DEPLOY.md)).  
**Walkthrough (85 s):** <https://check.amerb.com/perp/demo.mp4> — the terminal demo, the
desk, and the on-chain evidence, captured from this repo's own output
(same file in the repo: [`docs/demo.mp4`](docs/demo.mp4)).

---

## The problem

Perp trading is the most dangerous surface in DeFi for a normal person: 25x
leverage is one tap away, the order form asks for size, leverage, margin, limit
price, stop and take-profit separately, and the difference between a stop and a
liquidation is a number you have to compute yourself. AI agents make this worse,
not better — an agent with a wallet and no hard limits is a liability.

**Perp Copilot is the missing layer between a sentence and a position:** the
model may *propose*, but a deterministic policy engine *decides*, using the
venue's own margin math. Every decision is written to Solana as a memo, so after
the fact you can prove what the agent committed to and when.

## What it does

- **Preview before you send.** The dashboard's `Preview` button runs the same
  parse and the same ten checks, and shows the verdict without touching the book.
- **Hard limits, not suggestions.** Leverage, notional, risk-at-stop, daily loss,
  position count, mandatory stop, stop-before-liquidation and slippage are
  enforced by code, with the numbers shown.
- **Attested decisions.** Every executed command writes one Solana memo; the
  dashboard can re-read and verify all of them in one click.
- **Monitoring that does not sleep.** Stops and take-profits are checked every
  six seconds and closed automatically, with the exit attested too.

## What the demo actually does

```
you ▸ long SOL 5 SOL at 3x, stop at 68

copilot ▸ parsed    market=SOL side=long sizeBase=5 leverage=3 stopLoss=68
        ▸ checked   market live 72.46 · leverage 3x ≤ 5x · notional $362 ≤ $3,000
                    free margin $14.49 of $2,500 · risk at stop $22.55 (0.9%)
                    stop 8% clear of liquidation · slippage 6 bps on the live book
        ▸ filled    5.0000 SOL @ 72.50 (walks the real Phoenix asks, taker fee $0.13)
        ▸ attested  memo 4hAyakZTSnn7aYnp…  PC1|46499b04…|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.90%|allow
```

Then, with nobody typing anything, the monitor loop watches the mark against
every stop, closes the position when it is hit, and writes the exit as its own
memo.

## What is real, and what is paper

Judges ask this first, so here it is before the screenshots.

| | |
|---|---|
| **Real** | Phoenix mark prices, order book depth, leverage tiers, taker fees and margin formulas, read from the venue's REST API every few seconds |
| **Real** | The Phoenix order instruction the copilot builds for each fill (official Rise SDK, 10 accounts), shown in the dashboard and in every log line |
| **Real** | The Solana memo written for every executed decision, and the SPL collateral vault read back from chain — when an RPC is configured. Real transactions on **Solana devnet**: `docs/EVIDENCE.devnet.md` (5 txs, 3/3 memos re-read from chain); the local-SVM run is in `docs/EVIDENCE.local.md` |
| **Paper** | The fill itself: it walks the *live* book at the venue's fees, but is not submitted to the exchange. Submitting needs a funded Phoenix trader account (`POST /v1/exchange/build-register-ixs`); the instruction for it is already built by `src/exec` |
| **Paper** | Position bookkeeping, PnL and liquidation math run locally against the venue's formulas; the -6% / -8% price shock used to show stops firing is a labelled demo scenario |

## Quickstart (60 seconds, no keys, no funds)

```bash
npm install
npm run build
npm run demo      # terminal walkthrough against live Phoenix prices
npm start         # dashboard on http://localhost:8787
```

The paper path uses **live Phoenix prices, the live order book, the venue's
leverage tiers and taker fees**, and the venue's margin formulas. Nothing is
sent to the exchange.

## Run it on-chain

Every collateral movement and every decision can be a real Solana transaction.

```bash
# local SVM with a faucet (no real SOL needed)
bash scripts/install-surfpool.sh
npm run e2e:local        # funds a wallet, mints test USDC, deposits, trades, attests, verifies every memo

# devnet (needs a little devnet SOL for fees; a 0.5 SOL faucet claim is plenty)
npm run e2e:devnet       # prints the wallet to fund, then runs the same script
```

Both write `docs/EVIDENCE.<cluster>.md` with every signature, so a reviewer can
re-check the run without trusting this README.

Devnet run: 2026-12-03 — 5 transactions, 3 memos verified on chain.
See [docs/EVIDENCE.devnet.md](docs/EVIDENCE.devnet.md). Every one of those
signatures is a finalized devnet transaction; e.g. the order attestation
<https://explorer.solana.com/tx/2VtXahx93LeHhSYMXJEaGQDw5c87NfiyLtdoKQYxkCv2tmZAw8asczZavgQYRwszEr7rehHvsrURxcMdjvySULiH?cluster=devnet>.

## Why Solana, and why Phoenix

- **Phoenix is the venue this product needs.** It is a fully on-chain CLOB with
  published margin math, leverage tiers and a public API — the copilot can price,
  size and liquidate-check an order against the *venue's* numbers instead of
  guessing. Phoenix is also on the judging panel; this is built against its real
  API and its official SDK (`@ellipsis-labs/rise`).
- **Agents need cheap, fast, verifiable writes.** A risk decision is only
  trustworthy if it is timestamped before the outcome. A memo costs ~5,000
  lamports and confirms in under a second on Solana; the same audit trail on an
  L1 with $1+ fees would make the product uneconomical at retail sizes.
- **The collateral is already here.** USDC on Solana is the settlement asset for
  the perp; escrowing it in an SPL vault keeps custody with the user's own
  authority and leaves room for a delegated, revocable agent key.

## Architecture

![architecture](docs/architecture.svg)

| Layer | File | What it does |
|---|---|---|
| Intent parser | `src/nlu/parser.ts` | Deterministic slot filling for English + Chinese. Records every slot it filled (`trace`) so the mapping is auditable. |
| Hard risk engine | `src/risk/engine.ts` | Ten pre-trade checks, returns allow / adjust / block with the numbers behind each. |
| Phoenix margin math | `src/risk/margin.ts` | Leverage tiers, position margin, effective collateral, liquidation price, book-walking fill simulation. |
| Market data | `src/market/phoenix.ts` | Live REST client: markets, mark price, order book, funding. |
| Paper execution | `src/broker/paper.ts` | Fills at the venue's book, charges its fees, tracks PnL, stops, liquidation. |
| Order construction | `src/exec/phoenixOrders.ts` | Builds the real Phoenix `PlaceMarketOrder` instruction via the Rise SDK. |
| On-chain ledger | `src/chain/ledger.ts` | SPL collateral vault + memo attestation per decision. |
| Copilot loop | `src/agent/copilot.ts` | parse → decide → execute → attest, plus the stop monitor. |
| API + dashboard | `src/server.ts`, `web/` | Zero-framework HTTP API and a vanilla-JS dashboard. |

## The risk engine is the product

Defaults live in `src/risk/policy.ts`; the user can tighten them in plain
language (`max leverage 3`).

| Check | Default | Behaviour when violated |
|---|---|---|
| Max leverage | 5x | Auto-shrinks the order to the cap and says so |
| Max notional | $3,000 | Shrinks to the cap |
| Risk at stop | 1.5% of equity | Shrinks size until the stop risks ≤ 1.5% |
| Daily loss stop | 5% | **Blocks** new risk for the rest of the day (closing still allowed) |
| Max open positions | 3 | **Blocks** a new market |
| Stop required | yes | Attaches a policy-default stop when the sentence has none |
| Stop on the protected side | — | **Blocks** a long stop above the mark (and vice versa) |
| Stop ↔ liquidation buffer | 8% | Tightens the stop, or **blocks** if there is no room |
| Free margin | — | Shrinks to fit, **blocks** at zero |
| Slippage vs live book | 60 bps | Warns above the level, **blocks** at 3× |

The engine never trusts the sentence for these numbers: it re-derives size,
margin and liquidation from the venue's mark price and leverage tiers, and
recomputes after every adjustment.

## On-chain receipts

Each executed decision writes one memo instruction:

```
PC1|<sha256(intent+checks+fill)[0:16]>|<market>|<side>|<size>|<leverage>|SL=<price>|RISK=<pct>|<verdict>
```

The full record (parse trace, every check, the fill) is stored in
`state/turns.jsonl` and linked by that hash. A verifier can therefore show that
the agent committed to a specific size, stop and risk budget *before* the
outcome was known — the thing that separates a trading agent you can leave alone
from one you cannot.

Collateral is held in an SPL token vault owned by a dedicated vault authority, so
`collateralUsd` in the dashboard is read back from the chain, not from a local
number.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Dashboard/API port |
| `DATA_DIR` | `./state` | Where account, turns and keys live (gitignored) |
| `SOLANA_RPC_URL` | *(unset)* | Set to a devnet/local RPC to enable real collateral and attestations; unset = paper only |
| `CLUSTER` | `mainnet-data` | Label shown in the UI (`local`, `devnet`, …) |
| `PHOENIX_API_URL` | `https://perp-api.phoenix.trade` | Market data endpoint |
| `DEMO_MODE` | *(unset)* | `1` enables `POST /api/demo/shock` for the video scenario |
| `PAPER_BALANCE` | `2500` | Starting paper collateral when no chain is connected |

## Tests

```bash
npm test        # 40 tests, node:test, no test framework dependency
```

Covered: English/Chinese parsing (including "close half", percentage closes,
stop moves without a new order), Phoenix margin examples straight from the docs
(0.1 BTC at 40x → $155; 100 SOL at 25x → $560), tier selection at the boundary,
liquidation price and distance, book-walking VWAP/slippage, every risk check
including the adjust and block paths, paper fills, averaged entries, realised
PnL, and stop/take-profit triggering.

## Repository map

```
src/            TypeScript sources (server, copilot, parser, risk, market, chain)
web/            dashboard (HTML/CSS/vanilla JS, no build step)
tests/          node:test suites
scripts/        demo, e2e-local, e2e-devnet, surfpool installer, screenshot tool
docs/           architecture.svg, screenshots, demo script, submission notes, evidence
state*/         runtime state written by the app (gitignored; keys never committed)
```

## Roadmap

1. **Send the order for real.** `src/exec/phoenixOrders.ts` already produces the
   exact instruction; the remaining step is a funded Phoenix trader account
   (onboarding is `POST /v1/exchange/build-register-ixs` + a local signature).
2. **Delegated, revocable agent key.** Phoenix supports off-curve trader
   authorities and delegated traders; the copilot should hold a scoped delegation
   that the user can revoke in one transaction.
3. **Native conditional orders.** Phoenix has position stop-loss and bracket
   instructions — mirror the local monitor into venue-native orders so protection
   survives the copilot being offline.
4. **Portfolio risk across markets.** Correlation-aware exposure caps instead of
   per-order notional.
5. **LLM parser adapter.** The deterministic parser is the safe default; an LLM
   can handle messier phrasing and hand structured slots to the same engine.

## Disclosure

Built for the Solana "Perps and Prediction Markets" hackathon. AI-assisted
development, disclosed as such. No user funds, no exchange accounts, and no real
orders are created by this repository. Test SOL and test USDC only.
