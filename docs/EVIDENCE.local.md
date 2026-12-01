# Perp Copilot - E2E evidence (local)

- Run: 2026-12-01T23:18:58.114Z
- Cluster: local (http://127.0.0.1:8899)
- Phoenix markets: SOL@72.57, BTC@59724.00, ETH@1663.40
wallet: 4TBj5dTssPa3a7NyLnr2y5BD8gnr5mVZtY6B5wc8QjaC
fees: airdrop 58MUUhyKnL1wMJdzGzguNaL8jMEaeKtBq8tPpBELFhEHSp89ZYbSfk2peohDmyKqvp9qqUtUuauAiNRTTY3DLHvE · balance 100.000 SOL
collateral mint: 4ZqbT75x44rANvMAB2tfhw8rv6ujRfoSXncmWn8i3P96
vault account: bqrigYnksuGF1XwvkdqHf85nB1yZ5fBzChu8gyhNrZU
mint tx: 5H2MoX5UvdP94eT12eup9xW74r3hb2qc1zh5VuojK3UuTCApkwxXAky9Ph6sFhhJ94zRPhM1dPngYFdLP3wSiXez
> deposit 2500 USDC
  verdict: allow
  Deposited 2500.00 USDC to the copilot vault. On-chain balance: $2500.00.
  deposit tx: 5r3sYCEt4wyupdmWRK4h7bcmbQZCChLsdtSMmekqWuSxjcxjmCyN7bqfe7oTscaRFU7PPaXowk4g5SDfTgcmK2ay
  vault balance: $2500.00
> long SOL 5 SOL at 3x, stop at 68
  verdict: allow
  [pass] Market live: SOL active at 72.57 (Phoenix crypto)
  [pass] Leverage <= 5x: 3.0x (venue tier allows 25x)
  [pass] Notional <= $3,000.00: $362.85
  [pass] Max 3 positions: 0 open
  [pass] Daily loss <= 5%: +0.00% today
  [pass] Free margin: Needs $14.51 of $2,500.00 free
  [pass] Stop 8% before liquidation: No liquidation price at this size: collateral covers the whole notional
  [pass] Risk at stop <= 1.5%: Risk $23.10 (0.9%)
  [pass] Slippage <= 60 bps: 1 bps at 72.58 for 5.000 SOL
  Long 5.0000 SOL — $362.85 notional at 3.0x (venue requires $14.51 initial margin). Stop 68.00: max loss $23.10 (0.9% of equity). No liquidation price at this size: the escrowed collateral covers the whole notional. All hard limits pass.
  Filled 5.0000 SOL @ 72.58 (1.4 bps slippage, fee $0.13). Phoenix instruction built: 10 accounts.
  attestation tx: 5iwpy7EgSGm5HXe8RsEB1FtnVgY8PTYGpnw93Xhy9FWDeEggt6CNs2AoGQS62vs2XwBSp8xoGUkR2woveTA945Sv
> long SOL 1 SOL at 3x, stop at 90   (mark is ~72, this stop is above it)
  verdict: block
  [block] Stop on the protective side: A long stop at 90 is on the wrong side of 72.57
  A long stop must sit below the mark (72.57).
> move my SOL stop to 71
  verdict: allow · Stop moved to 71 on SOL.
  attestation tx: 5VgPH1FquEVA5FC66rK3sQamWy9jGfS6KJfUgWxXZrR25vomnGahtoHSBKDMyvc6J8meFLbFCBXGDFZxR2dkbQmT
> close half of SOL
  verdict: allow · Closed 2.5000 SOL @ 72.55, realised $-0.08 (fee $0.06).
  attestation tx: 3yjG6UMgueNgZXiVjvrxQSvgP8MCjiSTLjFZov2JdgZcj4NmyqNZXKAJu9jNKVWZQvppMYt3dMZRTXSKCDPUbsMt
  tx 5iwpy7EgSGm5HXe8…  memo read back: PC1|5d9a647871d88c93|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.92%|allow  ✓
  tx 5VgPH1FquEVA5FC6…  memo read back: PC1|b3a24a5e3c5e5f7e|SOL|LONG|5.0000|3.0x|SL=71.00|RISK=0.00%|stop_update  ✓
  tx 3yjG6UMgueNgZXiV…  memo read back: PC1|8ce25e8ad6ac6bbb|SOL|LONG|2.5000|3.0x|SL=71.00|RISK=0.00%|reduce  ✓
  3/3 memos verified on local
equity $2499.71 · collateral $2500.00 · positions 1
attested decisions: 3
