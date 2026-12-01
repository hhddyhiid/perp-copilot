/**
 * The demo run, in one command: `npm run demo`.
 *
 * It prints the same story the 90-second video tells:
 *   deposit -> plain-English order -> the risk engine negotiating -> a position
 *   -> a price shock that hits the stop -> automatic exit, every step attested
 *   on chain.
 *
 * With SOLANA_RPC_URL set (local Surfpool or devnet) the collateral moves and
 * the attestations land as real transactions; without it, the same flow runs
 * against the paper book and skips only the on-chain writes.
 */

import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Copilot } from '../src/agent/copilot.js';
import { MarketStore, PhoenixClient } from '../src/market/phoenix.js';
import { OnChainLedger } from '../src/chain/ledger.js';
import { Store } from '../src/state/store.js';

const ROOT = process.cwd();
const DATA_DIR = process.env.DATA_DIR ?? join(ROOT, 'state-demo');
const RPC = process.env.SOLANA_RPC_URL;

const W = 78;
const rule = (t: string) => console.log(`\n${'━'.repeat(W)}\n${t}\n${'━'.repeat(W)}`);
const say = (s: string) => console.log(s);

async function main(): Promise<void> {
  const store = new Store(DATA_DIR);
  const markets = new MarketStore(new PhoenixClient());
  await markets.refresh(true);

  let ledger: OnChainLedger | undefined;
  if (RPC) {
    ledger = OnChainLedger.create({ rpcUrl: RPC, cluster: (process.env.CLUSTER as 'local' | 'devnet' | 'mainnet') ?? 'local', dir: DATA_DIR });
    const funded = await ledger.ensureFeeSol();
    if (funded.ok) {
      await ledger.initCollateral();
      const onChain = await ledger.vaultBalance();
      const account = store.loadAccount();
      account.collateralUsd = onChain;
      store.saveAccount(account);
      say(`on-chain ledger ready · wallet ${ledger.address} · vault ${ledger.vaultAddress} · ${onChain.toFixed(2)} USDC escrowed`);
    } else {
      say(`on-chain ledger unavailable (${funded.message}) - running the paper path only`);
      ledger = undefined;
    }
  } else {
    say('no SOLANA_RPC_URL set: paper path only (no on-chain collateral or attestations)');
  }

  const copilot = new Copilot({ store, markets, ledger, cluster: ledger ? `${RPC?.includes('devnet') ? 'devnet' : 'local'}-svm` : 'paper' });

  const marks = markets.marks();
  say(`live Phoenix marks: ${Object.entries(marks).map(([s, p]) => `${s} ${p.toFixed(2)}`).join(' · ')}`);

  rule('THE SETUP');
  say('A trader opens a chat with the copilot and sets a hard policy. Nothing below');
  say('can exceed: 5x leverage, $3,000 notional, 1.5% of equity at the stop,');
  say('mandatory stop, 8% cushion before liquidation.');

  rule('1 · FUND');
  const dep = await copilot.handle(ledger ? 'deposit 2500 USDC' : 'show status');
  say(`> ${dep.userText}`);
  say(`  ${dep.execution?.message ?? dep.decision.explanation}`);

  rule('2 · A PLAIN-ENGLISH ORDER');
  const order = await copilot.handle('long SOL 5 SOL at 3x, stop at 68');
  say('> long SOL 5 SOL at 3x, stop at 68');
  for (const c of order.decision.checks) say(`  [${c.status.padEnd(8)}] ${c.label} — ${c.detail}`);
  say(`  ${order.decision.explanation}`);
  if (order.execution) say(`  ${order.execution.message}`);

  rule('3 · THE ENGINE PUSHES BACK');
  const greedy = await copilot.handle('long SOL 20 SOL at 12x');
  say('> long SOL 20 SOL at 12x');
  for (const c of greedy.decision.checks.filter((c) => c.status !== 'pass')) say(`  [${c.status.padEnd(8)}] ${c.label} — ${c.detail}`);
  say(`  ${greedy.decision.explanation}`);

  rule('4 · WHAT THE DESK LOOKS LIKE NOW');
  const s = copilot.summary();
  for (const p of s.positions) {
    say(`  ${p.side.toUpperCase()} ${p.sizeBase.toFixed(3)} ${p.market} @ ${p.entryPrice.toFixed(2)} · mark ${p.markPrice.toFixed(2)} · uPnL $${p.uPnlUsd.toFixed(2)} · stop ${p.stopLoss ?? '—'} · liq ${p.liquidationPrice > 0 ? p.liquidationPrice.toFixed(2) : 'none'}`);
  }
  say(`  equity $${s.equityUsd.toFixed(2)} · exposure $${s.exposureUsd.toFixed(2)} · margin used $${s.marginUsedUsd.toFixed(2)} · attested ${s.attestedOnChain}`);

  rule('5 · A 6% DROP: THE STOP FIRES WITHOUT BEING ASKED');
  const shock = markets.applyShock(-0.06);
  say(`  mark moved ${(shock * 100).toFixed(1)}% (demo scenario; live Phoenix marks are untouched)`);
  await sleep(300);
  const exits = await copilot.tick();
  for (const e of exits) say(`  ${e.reason} hit on ${e.market}: closed at ${e.fill?.toFixed(2)} · attestation ${e.tx ?? 'none'}`);
  const after = copilot.summary();
  say(`  equity $${after.equityUsd.toFixed(2)} · positions ${after.positions.length} · attested ${after.attestedOnChain}`);

  rule('6 · THE RECEIPT');
  const attestations = store.readJsonl<{ memo: string; tx: string }>('attestations.jsonl');
  if (!attestations.length) {
    say('  (paper path: no on-chain attestations - start with SOLANA_RPC_URL set to write them)');
  } else {
    for (const a of attestations) say(`  ${a.memo}\n    ${a.tx}`);
    say(`\n  ${attestations.length} memos written; run the e2e script to re-read each one from its transaction`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
