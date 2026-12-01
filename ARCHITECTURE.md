# Architecture

```
sentence ──▶ parser ──▶ risk engine ──▶ execution ──▶ attestation ──▶ dashboard
              │             │                             │
              │             └── Phoenix market data ◀─────┘
              └── trace (audit)     (mark, book, tiers)     Solana memo + SPL vault
```

## 1. One turn, step by step

1. **Refresh** — the market store pulls Phoenix `/v1/view/exchange/markets`
   (cached 60 s, metadata) and `/v1/market/{symbol}/mark-price` (cached 2 s).
2. **Parse** — `parseCommand(text, {markets})` produces an `Intent` plus a
   `trace` of every slot it filled. No model call, no network, no ambiguity
   about *why* "5 SOL at 3x" became `sizeBase=5, leverage=3`.
3. **Decide** — `evaluate(intent, {market, account, policy, marks, book})`
   returns `allow | adjust | block` with a list of `RiskCheck`s. Adjustments
   rewrite the intent (smaller size, tighter stop) before execution.
4. **Execute** — the paper broker fills against the live order book, charging
   the venue's taker fee; positions, realised PnL and margin update.
5. **Attest** — one memo transaction commits the intent hash, size, leverage,
   stop and risk percentage to Solana.
6. **Report** — the turn (parse, checks, explanation, fill, tx) is appended to
   `state/turns.jsonl` and rendered in the dashboard.

Every step is a pure function except the network calls, which is why the test
suite can cover the entire decision surface without mocking a blockchain.

## 2. Why the parser is deterministic

An LLM in the order path is a liability: it can hallucinate a size, drop a
stop, or paraphrase "half" into "all". The prototype therefore keeps language
understanding narrow and inspectable:

- Keyword sets for actions (English + Chinese), market detection on word
  boundaries, unit-aware number extraction (`5 SOL`, `$200`, `3x`, `500 USDC`,
  `3 顆`, `一半`, `30%`).
- Ambiguity is resolved by policy, not by guessing: a bare USD amount is a
  notional; the same amount next to leverage is margin.
- Anything the parser cannot map becomes `unknown`, which the risk engine turns
  into a block with the reason shown to the user. **The agent never executes an
  interpretation it cannot show you.**

An LLM adapter can sit in front later (see README roadmap) as long as it emits
the same `Intent` and the same trace.

## 3. Risk engine invariants

The engine maintains these invariants for any accepted order:

| Invariant | Enforced by |
|---|---|
| `size × mark ≤ maxNotional` | `notional_cap` |
| `notional / marginIntent ≤ min(policy.maxLeverage, venueTier)` | `max_leverage` |
| `marginRequired(size) ≤ equity − marginUsed` | `free_margin` |
| `|entry − stop| × size + fees ≤ equity × maxRiskPerTradePct` | `risk_per_trade` |
| stop is on the protective side of the mark | `stop_side` |
| `|stop − liquidation| ≥ 8% of mark` | `liq_buffer` |
| drawdown today `> −maxDailyLossPct` | `daily_loss` |

Adjustments are applied in a fixed order (leverage → notional → margin →
stop → risk → liquidation) and the numbers are recomputed after each step, so a
resize cannot silently break an earlier check. The last recomputation always
feeds the metrics shown to the user and the ones hashed into the attestation.

## 4. Phoenix margin math

Implemented in `src/risk/margin.ts` from the published docs:

```
notional      = |size| × mark
positionMargin = notional / maxLeverage(tierFor(size))
equity        = collateral + realisedPnl + Σ uPnL
liquidation   = price where equity = |size| × price / maxLeverage(tier)
```

Two doc examples are asserted in the tests (0.1 BTC at 62k/40x → 155 USDC;
100 SOL at 140/25x → 560 USDC) so a change in the formulas fails CI rather than
drifting silently.

Known simplification: maintenance margin is taken at the same tier leverage as
initial margin, which is slightly conservative (Phoenix uses separate
maintenance parameters). This makes the liquidation price appear *closer* than
the venue's, never further, so the stop-before-liquidation check errs on the
safe side.

## 5. Execution: paper now, venue-ready

`src/broker/paper.ts` is not a toy fill engine:

- Market orders walk the real bid/ask ladder and report slippage in bps.
- Taker fees use the market's own `takerFee`.
- Positions carry margin computed with the tier of the *resulting* size, so
  adding to a position can change its margin.
- Stops and take-profits are checked against the mark on every tick (6 s in the
  server, on demand in the CLI) and closed at the first mark beyond the trigger.

`src/exec/phoenixOrders.ts` builds the matching Phoenix instruction with the
official Rise SDK (`PlaceMarketOrder` / `PlaceLimitOrder`, program
`EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`, 10 accounts). The dashboard shows
the program id, account count and payload of the last order. Sending it needs one
thing the demo deliberately does not create: a funded Phoenix trader account.

## 6. On-chain design

**Collateral.** `initCollateral()` creates a 6-decimal SPL mint (test USDC), a
vault token account owned by a dedicated vault authority, and the user's token
account. `deposit` / `withdraw` are plain SPL transfers; the dashboard's
collateral figure is read back from the vault after every movement.

**Attestations.** One memo instruction per executed decision:

```
PC1|46499b047e0d81b0|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.90%|allow
```

Hash = first 16 hex of `sha256(intent + checks + fill)`. The full record lives in
`state/turns.jsonl`; the e2e script reads each memo back from its transaction
and compares, so the evidence file cannot be manufactured by editing the log.

**Why not a program?** A custom program would store the same bytes at 100× the
cost and add an audit surface for no benefit at this stage. Memo + SPL are
battle-tested, indexable, and cheap enough to attest *every* decision rather than
just the interesting ones.

## 7. Failure modes and how they are handled

| Failure | Behaviour |
|---|---|
| Phoenix API down | Mark price unavailable → market is dropped from the store; orders on it block with "no live market". |
| Book too thin | Slippage check blocks at 3× the comfort level instead of filling at a fantasy price. |
| Wallet unfunded | Ledger reports the address and the faucet path; the copilot falls back to the paper book rather than half-executing. |
| Attestation fails | The fill still happens locally, the failure is logged as an event, and the dashboard shows the turn without a tx link — no silent "success". |
| Stop hit while the UI is closed | The server tick closes and attests; the exit appears in the agent log on next load. |
| User asks for something unsupported | `unknown` intent → block with the reason, never a guessed trade. |

## 8. Security notes

- The demo wallet lives in `state*/keys/` (gitignored). In production the
  authority would be a delegated trader key with a scoped, revocable grant —
  Phoenix supports off-curve authorities and delegated traders for exactly this.
- No private key ever leaves the process; the dashboard never receives one.
- The API binds to localhost by default and has no auth: treat it as a local
  tool, not a hosted service, until auth and rate limiting are added.
