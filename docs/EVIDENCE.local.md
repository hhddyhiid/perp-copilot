# Perp Copilot - E2E evidence (local)

- Run: 2026-12-02T23:11:57.052Z
- Cluster: local (http://127.0.0.1:8899)
- Phoenix markets: ETH@1651.40, BTC@59075.00, SOL@71.09
wallet: 7Aoqgf6wv8i51432WEXfnXMNHaaQLGPcSzaopaJdiCrN
fees: airdrop 3b29uE8LjcktU76jvQqLrD8RzhjxHJzSgokix8opEXpupEU8bzmi6QxTfoZx23zrNtj7G2jyHz6N7hcxKigPPJYi · balance 100.000 SOL
collateral mint: HxArMjgZJnqiavimboek2csJdZNSQiNcDmNz7RTy5AX1
vault account: 7PJ4JAPT3jbH5N6s2jr6NiU4EBsgo6cknDz6gyQdrKKW
mint tx: 4hVPm3XUZjHFHm38GFxB6VSurp8wjhYodPfYL7TnCYeZ64bE7nwHBAZGRmXeswKD9jV1i2D5PZCSVBkA4at5SPEp
> deposit 2500 USDC
  verdict: allow
  Deposited 2500.00 USDC to the copilot vault. On-chain balance: $2500.00.
  deposit tx: 64VqXWRLaSHcrCWfWbUePCwTXM9f5R39ovJz8wBhaB5vFCZ5e3P5HiVMyMita5Qqvj45FxwXxtpodZ8DqnzdnSiL
  vault balance: $2500.00
> long SOL 5 SOL at 3x, stop at 68
  verdict: allow
  [pass] Market live: SOL active at 71.09 (Phoenix crypto)
  [pass] Leverage <= 5x: 3.0x (venue tier allows 25x)
  [pass] Notional <= $3,000.00: $355.45
  [pass] Max 3 positions: 0 open
  [pass] Daily loss <= 5%: +0.00% today
  [pass] Free margin: Needs $14.22 of $2,500.00 free
  [pass] Stop on the protective side: A long stop at 68 sits below the mark (71.09)
  [pass] Stop 8% before liquidation: No liquidation price at this size: collateral covers the whole notional
  [pass] Risk at stop <= 1.5%: Risk $15.70 (0.6%)
  [pass] Slippage <= 60 bps: 1 bps at 71.10 for 5.000 SOL
  Long 5.0000 SOL — $355.45 notional at 3.0x (venue requires $14.22 initial margin). Stop 68.00: max loss $15.70 (0.6% of equity). No liquidation price at this size: the escrowed collateral covers the whole notional. All hard limits pass.
  Filled 5.0000 SOL @ 71.10 (1.4 bps slippage, fee $0.12). Phoenix instruction built: 10 accounts.
  attestation tx: 2ffQK8ESmUgk8tvyc1Ew14phd6n4zuad9jsu2YYeJbNVStRLdLA3rhFXG9fKrVtNPsyGNsjntBbgxa13f8ZFENLP
> long SOL 1 SOL at 3x, stop at 90   (mark is ~72, this stop is above it)
  verdict: block
  [block] Stop on the protective side: A long stop at 90 is on the wrong side of 71.09
  A long stop must sit below the mark (71.09).
> move my SOL stop to 71
  verdict: allow · Stop moved to 71 on SOL.
  attestation tx: 63kTSpybN6h7jp3di1ADanUtRwXZqKrFixB4gijgaqJoMW5ELShmBXKErhdkrPXtZmDemyEUxbFNPsRvtXhyoAPU
> close half of SOL
  verdict: allow · Closed 2.5000 SOL @ 71.09, realised $-0.02 (fee $0.06).
  attestation tx: 2pg7AHpbG9yHMLfvsjYod66ftii4qDa83AZu6oUxYxHio1uTe9K8BZB4C1hbTu7YYmbKJHabHPJzviK3rGnAkw4R
  tx 2ffQK8ESmUgk8tvy…  memo read back: PC1|397b23349bdf51cf|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.63%|allow  ✓
  tx 63kTSpybN6h7jp3d…  memo read back: PC1|b3a24a5e3c5e5f7e|SOL|LONG|5.0000|3.0x|SL=71.00|RISK=0.00%|stop_update  ✓
  tx 2pg7AHpbG9yHMLfv…  memo read back: PC1|e657dfe0ef3839e0|SOL|LONG|2.5000|3.0x|SL=71.00|RISK=0.00%|reduce  ✓
  3/3 memos verified on local
equity $2499.76 · collateral $2500.00 · positions 1
attested decisions: 3
