# Perp Copilot - E2E evidence (local)

- Run: 2026-12-02T22:35:14.001Z
- Cluster: local (http://127.0.0.1:8899)
- Phoenix markets: BTC@59332.00, ETH@1661.40, SOL@71.58
wallet: 7LJ6H5UCykSX9LBnyAZ97heoMJwyk4NRCmyMzicff8w2
fees: airdrop 7WBoDu58Rbdn4dpjY2rcuLG6kzvfDpgx8FRkKkWXM6D1Xv2YUcB8MyB6RzjfKQJVYWGTnsnrXwX6bCvTxJA2xUH · balance 100.000 SOL
collateral mint: 9wZbWfcEBEoidRXL6FzCn3kUWnAzMFky3Pra61vcaWsN
vault account: 37G3ZEYH4u4C4raNnrK1azEELYMswmmi8PAiFLFi4FBN
mint tx: 466hH52rBYJbUSJ8DKSQMbTV6sx5owKEBX7Jv7Zgg4LKzWd3ScjxWKbvB9GSWkdvbVmbF9otA6VYUVs6eh5haCDP
> deposit 2500 USDC
  verdict: allow
  Deposited 2500.00 USDC to the copilot vault. On-chain balance: $2500.00.
  deposit tx: 23yVKeUGC1FomQetceLPsm7PkZLpED7KTJfyAjDwew5nUKyysdxX9GpR8HjCEmMsA9SgStAhP9ykvd5gCxvWHxRm
  vault balance: $2500.00
> long SOL 5 SOL at 3x, stop at 68
  verdict: allow
  [pass] Market live: SOL active at 71.58 (Phoenix crypto)
  [pass] Leverage <= 5x: 3.0x (venue tier allows 25x)
  [pass] Notional <= $3,000.00: $357.90
  [pass] Max 3 positions: 0 open
  [pass] Daily loss <= 5%: +0.00% today
  [pass] Free margin: Needs $14.32 of $2,500.00 free
  [pass] Stop 8% before liquidation: No liquidation price at this size: collateral covers the whole notional
  [pass] Risk at stop <= 1.5%: Risk $18.15 (0.7%)
  [pass] Slippage <= 60 bps: 0 bps at 71.58 for 5.000 SOL
  Long 5.0000 SOL — $357.90 notional at 3.0x (venue requires $14.32 initial margin). Stop 68.00: max loss $18.15 (0.7% of equity). No liquidation price at this size: the escrowed collateral covers the whole notional. All hard limits pass.
  Filled 5.0000 SOL @ 71.58 (0.0 bps slippage, fee $0.13). Phoenix instruction built: 10 accounts.
  attestation tx: BFtg1YCfabLGdg4E9ThDVr6uMUSsobBHin8of16mN8Dzepnen8BCcSGd3kEyDrUqZGMPAeR5BepsBN6BVz5LGAD
> long SOL 1 SOL at 3x, stop at 90   (mark is ~72, this stop is above it)
  verdict: block
  [block] Stop on the protective side: A long stop at 90 is on the wrong side of 71.58
  A long stop must sit below the mark (71.58).
> move my SOL stop to 71
  verdict: allow · Stop moved to 71 on SOL.
  attestation tx: ZfqXHeCKrrNdy8yw8F3mdzjLPUySqWGjrsiem1zgQ2drY53HypVZ3xN69xDDGisNrh2d8mwByBoXqDn3hFb24oZ
> close half of SOL
  verdict: allow · Closed 2.5000 SOL @ 71.57, realised $-0.03 (fee $0.06).
  attestation tx: 38dtkkT3Pxe2cjTVoGpgBJAv3GaAM8hDL3GMqrwDkCTD7Lun9C7rw5PfyDTLZvfmXkVSSz43GQJ6fVZaqFnVga5A
  tx BFtg1YCfabLGdg4E…  memo read back: PC1|2d24ce97b42ef08f|SOL|LONG|5.0000|3.0x|SL=68.00|RISK=0.73%|allow  ✓
  tx ZfqXHeCKrrNdy8yw…  memo read back: PC1|b3a24a5e3c5e5f7e|SOL|LONG|5.0000|3.0x|SL=71.00|RISK=0.00%|stop_update  ✓
  tx 38dtkkT3Pxe2cjTV…  memo read back: PC1|d61ad0af31d605f1|SOL|LONG|2.5000|3.0x|SL=71.00|RISK=0.00%|reduce  ✓
  3/3 memos verified on local
equity $2499.79 · collateral $2500.00 · positions 1
attested decisions: 3
