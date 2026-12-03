# Perp Copilot - E2E evidence (devnet)

- Run: 2026-12-03T04:26:20.561Z
- Cluster: devnet (https://api.devnet.solana.com)
- Phoenix markets: ETH@1657.80, SOL@71.07, BTC@59112.00
wallet: ApXJT23jw7KTAgbfiskX7j5pXjhSanEvSWeTz4bRTTu4
fees: already funded · balance 0.500 SOL
collateral mint: 6iB6rGmPCwimrHg79DV6k6q1c7UgsULjJL7YVjCWvNQd
vault account: KL36WZNYQ5x7YGH7QSGBECMM3puUasqsC9VsYbG1D6G
mint tx: 2RgrrZzaTiJnscmip1aoS9vzUyMCrtu5A2x7LBrm9ynjdgk41C144XvJuSZYVuxAZeqN9CMVSWEGg5AQ4JYBV3f1
> deposit 2500 USDC
  verdict: allow
  Deposited 2500.00 USDC to the copilot vault. On-chain balance: $2500.00.
  deposit tx: 5mTCYUT73pBVRrXPYcnFbgvhLw9oRAqTwnhfikPMsqJBn8iDKPS6KgLGrWS16mEfiRZVm3HRheQfmrYpCuiCtRuY
  vault balance: $2500.00
> long SOL 5 SOL at 3x, stop at 68
  verdict: allow
  [pass] Market live: SOL active at 71.07 (Phoenix crypto)
  [pass] Leverage <= 5x: 3.0x (venue tier allows 25x)
  [pass] Notional <= $3,000.00: $355.35
  [pass] Max 3 positions: 0 open
  [pass] Daily loss <= 5%: +0.00% today
  [pass] Free margin: Needs $14.21 of $2,500.00 free
  [pass] Stop on the protective side: A long stop at 68 sits below the mark (71.07)
  [pass] Stop 8% before liquidation: No liquidation price at this size: collateral covers the whole notional
  [pass] Risk at stop <= 1.5%: Risk $15.60 (0.6%)
  [pass] Slippage <= 60 bps: 3 bps at 71.09 for 5.000 SOL
  Long 5.0000 SOL — $355.35 notional at 3.0x (venue requires $14.21 initial margin). Stop 68.00: max loss $15.60 (0.6% of equity). No liquidation price at this size: the escrowed collateral covers the whole notional. All hard limits pass.
  Filled 5.0000 SOL @ 71.09 (2.8 bps slippage, fee $0.12). Phoenix instruction built: 10 accounts.
  attestation tx: 2VtXahx93LeHhSYMXJEaGQDw5c87NfiyLtdoKQYxkCv2tmZAw8asczZavgQYRwszEr7rehHvsrURxcMdjvySULiH
> long SOL 1 SOL at 3x, stop at 90   (mark is ~72, this stop is above it)
  verdict: block
  [block] Stop on the protective side: A long stop at 90 is on the wrong side of 71.09
  A long stop must sit below the mark (71.09).
> move my SOL stop to 71
  verdict: allow · Stop moved to 71 on SOL.
  attestation tx: DYYUrRucoTRzgjamXpbpr2DDHUTz2RJQhAeRw5Z76zF6KiNLqimvJXNf23v9H6Hy11aRbfnpgeoB8tXx7rw7V1p
> close half of SOL
  verdict: allow · Closed 2.5000 SOL @ 71.09, realised $0.00 (fee $0.06).
  attestation tx: sZK9hWrCNTT3xtXuTnLcjxqWQ1ANdrWNkvNDduyefjVKywMkAtZsDPU2AeHEhFLmFfyybocnC918zcm7WYvG6Jx
  tx 2VtXahx93LeHhSYM…  memo read back: PC1|7d4fd57c49413abe|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.62%|allow  ✓
  tx DYYUrRucoTRzgjam…  memo read back: PC1|b3a24a5e3c5e5f7e|SOL|LONG|5.0000|3.0x|SL=71.00|RISK=0.00%|stop_update  ✓
  tx sZK9hWrCNTT3xtXu…  memo read back: PC1|794a6d358f9541d9|SOL|LONG|2.5000|3.0x|SL=71.00|RISK=0.00%|reduce  ✓
  3/3 memos verified on devnet
equity $2499.81 · collateral $2500.00 · positions 1
attested decisions: 3
