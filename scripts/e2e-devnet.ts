/**
 * Same flow as e2e-local, pointed at devnet.
 *
 * Devnet needs a funded wallet before the first transaction: the public faucet
 * is closed to the RPC and gated behind a web/GitHub claim, so the script funds
 * nothing itself. It prints the wallet address, then runs the identical command
 * sequence once SOL is present.
 */
process.env.E2E_MODE = 'devnet';
await import('./e2e-local.js');
