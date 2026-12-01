# Perp Copilot - E2E evidence (local)

- Run: 2026-12-01T23:23:30.732Z
- Cluster: local (http://127.0.0.1:8899)
- Phoenix markets: SOL@72.47, BTC@59578.00, ETH@1660.80
wallet: 9mY1SxAaKWvmqkc6qogwsiecVFiitWE57jDGHeteEZxT
fees: airdrop 3kRZo3mvqN5evEwpK8ubyZWcMvxKmcV2ouQSVZHyaMHnpJn89DWeUNaEg1xSiPQHL9hkc5T3cpN9ZRZxHX7xkq4y · balance 100.000 SOL
collateral mint: 9G2Abcmb8EVsJeBrMQWK8ZAF5WWSA58FDVVkNNKdmeeU
vault account: 8rtJE74BborVyhZ5uLJszk4a7LQA2AEp9XcPQQXfcuHW
mint tx: 5MamtKbqvNZddQYLkLovT2mFJ93mY48vHwbXFQBin2AoXYFspvEtCG7pZwq7qni8pxDrr5Aobzk6fspVbPp1oDB1
> deposit 2500 USDC
  verdict: allow
  Deposited 2500.00 USDC to the copilot vault. On-chain balance: $2500.00.
  deposit tx: 5R5gyXkgEtwgzveDPPw8ajgTrkSFPB8UiKz2qxkbtPNdHRZT2YMzSF61LeMByQUUBJvHpuhG4psbszL41um97ftu
  vault balance: $2500.00
> long SOL 5 SOL at 3x, stop at 68
  verdict: allow
  [pass] Market live: SOL active at 72.47 (Phoenix crypto)
  [pass] Leverage <= 5x: 3.0x (venue tier allows 25x)
  [pass] Notional <= $3,000.00: $362.35
  [pass] Max 3 positions: 0 open
  [pass] Daily loss <= 5%: +0.00% today
  [pass] Free margin: Needs $14.49 of $2,500.00 free
  [pass] Stop 8% before liquidation: No liquidation price at this size: collateral covers the whole notional
  [pass] Risk at stop <= 1.5%: Risk $22.60 (0.9%)
  [pass] Slippage <= 60 bps: 4 bps at 72.50 for 5.000 SOL
  Long 5.0000 SOL — $362.35 notional at 3.0x (venue requires $14.49 initial margin). Stop 68.00: max loss $22.60 (0.9% of equity). No liquidation price at this size: the escrowed collateral covers the whole notional. All hard limits pass.
  Filled 5.0000 SOL @ 72.50 (4.1 bps slippage, fee $0.13). Phoenix instruction built: 10 accounts.
  attestation tx: 2RC6o7LR1XsbfXn56pwizjzbqhYQNErGqE6FFLVenhHpfVWXthNVgbnWB7jGZHmbicVE2WiV4NyBCoDNYbYmNTP3
> long SOL 1 SOL at 3x, stop at 90   (mark is ~72, this stop is above it)
  verdict: block
  [block] Stop on the protective side: A long stop at 90 is on the wrong side of 72.49
  A long stop must sit below the mark (72.49).
> move my SOL stop to 71
  verdict: allow · Stop moved to 71 on SOL.
  attestation tx: 41pz41qNxXemcBmH72F92bCVtsL986GbXrcMFkEe2o2fo1j3CviMvrs9zip3uc4UbzyTrH7osXYL3dn1e1yzahYg
> close half of SOL
  verdict: allow · Closed 2.5000 SOL @ 72.49, realised $-0.03 (fee $0.06).
  attestation tx: 2jQVafJPqRvcV4XaAoHaxk6qbuj5vPZqzhoSUM4Wt6F5kx2qQCBy1YX9pyGF3LVXXfRY8yjY3ouQQXZFeiDai6xY
  tx 2RC6o7LR1XsbfXn5…  memo read back: PC1|9adba509604d7a7f|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.90%|allow  ✓
  tx 41pz41qNxXemcBmH…  memo read back: PC1|b3a24a5e3c5e5f7e|SOL|LONG|5.0000|3.0x|SL=71.00|RISK=0.00%|stop_update  ✓
  tx 2jQVafJPqRvcV4Xa…  memo read back: PC1|dca0890baae12fec|SOL|LONG|2.5000|3.0x|SL=71.00|RISK=0.00%|reduce  ✓
  3/3 memos verified on local
equity $2499.76 · collateral $2500.00 · positions 1
attested decisions: 3
