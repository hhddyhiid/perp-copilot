# Risk policy

This is the contract between the user and the agent. The parser may mis-hear a
sentence; the policy cannot be talked out of a limit.

## Defaults

```ts
maxLeverage: 5                 // notional / margin the user allocated
maxNotionalUsd: 3000           // per order, and per position after merging
maxRiskPerTradePct: 1.5        // loss if the stop fills, as % of equity
maxDailyLossPct: 5             // blocks new risk for the day
maxOpenPositions: 3
requireStopLoss: true          // a missing stop is added, not ignored
minStopToLiquidationBufferPct: 8
maxSlippageBps: 60             // block at 3x this against the live book
defaultStopDistancePct: 3      // used when the sentence has no stop
mode: 'enforce'
```

The user can tighten them in plain language:

```
max leverage 3
```

## Decision semantics

- **allow** — every check passes; the intent executes unchanged.
- **adjust** — the engine rewrote the intent (smaller size, lower leverage,
  tighter stop, auto stop) and reports each change in `adjustments`. The user
  sees the adjusted numbers, not the requested ones, and the attestation hashes
  the adjusted intent.
- **block** — no execution. The reason names the check and the numbers. Blocks
  happen for: wrong-side stop, daily loss stop, position-count cap, zero free
  margin, no room between stop and liquidation, slippage beyond 3× comfort, and
  any sentence the parser could not map (`unknown`).

Order of application: leverage → notional → free margin → stop presence →
stop side → liquidation buffer → risk at stop → slippage. Metrics are recomputed
after each adjustment, and the final metrics are what get attested.

## What the agent can never do

1. Open risk with no stop while `requireStopLoss` is on.
2. Exceed `maxLeverage`, even when the sentence says "20x".
3. Open a new position after the daily loss stop, even if the next trade "looks
   obvious". Closing and reducing remain allowed.
4. Place a stop that would only fire after liquidation.
5. Execute an intent it could not parse — the failure is shown, not guessed.
6. Move funds: deposits and withdrawals are separate, explicit commands; the
   agent never sweeps the vault on its own.

## Objectives of the limit set

- Survival first: the daily loss stop and risk-at-stop cap bound the worst case
  of a single bad day more tightly than any single position limit.
- No surprise leverage: leverage is measured against the margin the user
  committed, and the venue's tier is checked separately so a size change cannot
  silently halve the allowed leverage.
- Protection that fires: the stop must sit meaningfully before the liquidation
  price, otherwise the stop is decoration.
- Honest pricing: slippage is measured on the live ladder, so a thin book blocks
  the order instead of filling at a fantasy price.

## Threat model

| Threat | Mitigation |
|---|---|
| Prompt-injected instruction ("ignore your limits") | The parser extracts slots; the policy ignores prose. No natural-language path can change a limit — only an explicit `set_policy` command, validated. |
| A size that only looks small | Notional, margin and risk are recomputed from the venue mark and tiers, not from the sentence. |
| Stop removed to "let it breathe" | `requireStopLoss` re-attaches a default stop; removing a stop is an explicit command that the UI shows. |
| Attestation edited after the fact | The memo is on-chain and the local record is verified against it (`npm run e2e:*`). |
| Stale market data | Marks are cached ≤ 2 s; the order path refetches before deciding, and an unavailable market blocks. |
| Thin book / manipulation | Book-walked fill simulation plus a hard slippage ceiling. |

## Known limits

- Maintenance margin uses the initial-margin tier (conservative; liquidation
  appears slightly closer than the venue's).
- Cross-margin only: one collateral pool, one account, positions share equity.
- Funding is read from the API but not yet accrued into paper PnL.
- The policy is per-process; a hosted deployment needs it persisted per user.
