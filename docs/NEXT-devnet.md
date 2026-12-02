# Finishing the devnet run (one step left)

Everything else is done and runs. The devnet cluster only needs **test SOL for
transaction fees** in the demo wallet; nothing else is missing.

```
wallet: ApXJT23jw7KTAgbfiskX7j5pXjhSanEvSWeTz4bRTTu4
```

(2026-12-03: the keypair lives in `state-devnet/keys/wallet.json`, which is
git-ignored. The earlier address `4CzT3z83…` was from a state directory that has
since been deleted — its key is gone, so fund the address above, not that one.)

## Why it is not already funded (re-checked 2026-12-03, all routes)

| Route | Result |
|---|---|
| `requestAirdrop` on `api.devnet.solana.com` | HTTP 410 — "The RPC faucet is closed on this cluster" |
| `devnet.rpcpool.com` (Triton public) | Same 410 |
| `faucet.solana.com` | Cloudflare Turnstile; the page itself tells AI agents **not** to use it |
| `devnet-pow` (PoW faucet, the route that page recommends) | Needs a fee payer that already holds SOL — useless for an empty wallet |
| solfaucet.com / solfate.com / Stakely | All proxy the same closed RPC → "request failed" |
| jumpbit.io (0.1 SOL, no login) | "The faucet is empty right now" |
| Pine Stake | "Confirm & Send" stays disabled (its Turnstile widget never renders here) |
| ZalalenA faucet (0.025 SOL) | Cloudflare Turnstile **and** hCaptcha in front of the claim |
| QuickNode / Alchemy / Chainstack / Helius | Require a mainnet balance, an account, or a paid plan |
| devnetfaucet.org / solanadevnetfaucet.com | GitHub login, and for the first one also a public post on X |
| Local validator | Agave's `solana-test-validator` cannot start in this sandbox (accounts-db needs `io_uring`); Surfpool is used instead and is already in the evidence |

So the last step needs **one human tap** on a faucet, or a transfer from any
wallet that already has devnet SOL.

## How to finish (60 seconds)

1. Fund the address above with ~0.025–0.5 devnet SOL:
   - `https://faucet.solana.com` — paste the address, tick the box, confirm; or
   - any other devnet faucet you can pass; or
   - send devnet SOL from a wallet that has some.
2. Run:

```
cd build/bounties/solana-perp-copilot
npm run e2e:devnet
```

A scheduled action (`🚰 Perp Copilot devnet 領幣後自動補跑`) also watches this
address every 15 minutes and runs the command by itself once the balance arrives,
so step 2 can be skipped if that watch is registered.

The script performs on devnet: create the test USDC mint and vault, deposit 2,500
USDC, open a SOL long from a plain-English sentence, attempt an illegal stop
(blocked), move the stop, close half, and read every memo back from its
transaction. It writes `docs/EVIDENCE.devnet.md` with explorer links.

3. Add the devnet section to `README.md`:

```markdown
Devnet run: [date] — [n] transactions, [m] memos verified.
See docs/EVIDENCE.devnet.md.
```

## What the devnet run will prove

- The collateral vault and the SPL transfers work on a public cluster.
- Each decision is a real, explorer-visible memo transaction.
- The same code path that ran on the local SVM runs unchanged against devnet —
  only `SOLANA_RPC_URL` and `CLUSTER` change.
