# Finishing the devnet run (one step left)

Everything else is done and runs. The devnet cluster only needs **test SOL for
transaction fees** in the demo wallet; nothing else is missing.

```
wallet: 4CzT3z835sKaJRmjpjkLUA3JdZqQhf5RTUKzZbU2J8qW
```

## Why it is not already funded

- `requestAirdrop` on `api.devnet.solana.com` is closed (HTTP 410).
- `faucet.solana.com` (2.5 SOL, no login) puts a Cloudflare human check in front
  of the request; a person has to pass it.
- `devnetfaucet.org` (20 SOL) requires a GitHub login **and** a public post on X.
- `faucet.quicknode.com` requires a wallet holding a small **mainnet** balance.
- The PoW faucet (`devnet-pow`) still needs a fee payer with SOL.
- Agave's `solana-test-validator` cannot start in this sandbox (accounts-db
  requires `io_uring`), which is why the local evidence uses Surfpool.

## How to finish (3 minutes)

1. Send ~0.5–1 devnet SOL to the wallet above, **or** complete the Cloudflare
   check on `faucet.solana.com` with that address.
2. Run:

```bash
cd build/bounties/solana-perp-copilot
E2E_WAIT_SECONDS=600 npm run e2e:devnet
```

The script waits for the balance, then performs on devnet: create the test USDC
mint and vault, deposit 2,500 USDC, open a SOL long from a plain-English
sentence, attempt an illegal stop (blocked), move the stop, close half, and read
every memo back from its transaction. It writes `docs/EVIDENCE.devnet.md` with
explorer links.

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
