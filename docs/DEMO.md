# Demo script (the recorded cut runs 85 s)

The recorded file is `docs/demo.mp4` (85 s, 720p, 3.8 MB) and is served at
<https://check.amerb.com/perp/demo.mp4>; `scripts/make-demo-video.py`
regenerates it from the repo's own output.

Record at 1440×900 (the dashboard is responsive but the wide layout shows the
three-column story best). Terminal font ≥ 14 pt. Everything on screen is real;
the only scripted element is the 8% price shock at 0:52, which is labelled on
screen as a demo scenario.

## Shot list

| Time | Screen | Action | Voiceover |
|---|---|---|---|
| 0:00–0:06 | Dashboard, empty state | Static | "Perp trading is the most dangerous screen in DeFi. One tap is 25x leverage, and the difference between a stop and a liquidation is a number most people never compute." |
| 0:06–0:14 | Dashboard header + tickers | Pan across | "This is Perp Copilot — a natural-language desk for Phoenix perpetuals on Solana. It reads a sentence, sizes the trade, and refuses what your own rules forbid." |
| 0:14–0:26 | Command bar | Type `deposit 2500 USDC`, send | "You fund through a normal Solana transaction. The copilot holds the USDC in an SPL vault, so the collateral on the dashboard is the chain's number, not ours." |
| 0:26–0:40 | Agent log | Type `long SOL 5 SOL at 3x, stop at 68` | "Now the interesting part. It parses size, leverage and stop, then checks ten hard limits against Phoenix's own market data: leverage tier, notional cap, free margin, risk at the stop, and the distance between the stop and liquidation." |
| 0:40–0:50 | Agent log, point at the memo link | Hover the fill line | "The fill walks the real Phoenix order book and pays the venue's taker fee. And the whole decision — size, stop, risk percentage — is committed on-chain in a memo before the market moves." |
| 0:50–0:58 | Command bar | Type `long SOL 20 SOL at 12x` | "Ask for 12x and it pushes back: shrinks the order to your 5x cap, attaches the policy stop, and tells you exactly what it changed and why." |
| 0:58–1:10 | Risk panel + position card | Point at the meters | "Every limit is visible: exposure, daily loss against the stop, margin used. This is the part an agent without rules would get wrong." |
| 1:10–1:24 | Banner appears, position closes | Click nothing; the monitor fires | "Now a demo-only 8% drop. No command, no click: the monitor sees the mark cross the stop, closes the position, and writes the exit as its own on-chain memo." |
| 1:24–1:30 | Attestations panel + terminal | Show the memo list, then `node dist/scripts/e2e-local.js` tail | "Every decision is readable back from the chain. Run the end-to-end script yourself and it re-verifies each memo — 3 of 3." |

## On-screen callouts

- 0:32 — highlight the check list; label: **"10 hard checks, every number from Phoenix"**
- 0:44 — highlight the memo tx; label: **"decision attested before the outcome"**
- 0:52 — highlight "Adjusted"; label: **"the agent negotiates down to your policy"**
- 1:16 — highlight "Automatic exit"; label: **"protection runs without the UI open"**

## Voiceover (clean take, ~150 words)

> Perp trading is the most dangerous screen in DeFi. One tap is 25x leverage, and
> the gap between a stop and a liquidation is a number most people never compute.
> Perp Copilot is a natural-language desk for Phoenix on Solana: you say what you
> want, and a hard risk engine decides what is actually allowed. It parses the
> sentence, prices it against Phoenix's live market data, checks leverage,
> notional, free margin, risk at the stop and the distance to liquidation — then
> fills against the real order book and commits the decision to Solana as a memo
> before the market moves. Ask for 12x and it shrinks the order to your 5x limit
> and tells you why. If the price falls through your stop while nobody is
> watching, it closes the position and attests the exit too. The collateral is an
> SPL vault, so the balance you see is the chain's. Every receipt is verifiable,
> which is the difference between an agent you can leave alone and one you can't.

## B-roll / stills to capture

1. `docs/screenshots/dashboard.png` (full page)
2. `docs/screenshots/dashboard-mobile.png` (responsive)
3. Terminal: `npm run demo` output through step 5 (stop fires)
4. Terminal: `npm run e2e:local` verification section (`3/3 memos verified`)
5. Phoenix instruction panel close-up (program id + account count)
