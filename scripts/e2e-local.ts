/**
 * End-to-end run on a real Solana SVM cluster.
 *
 *   npm run e2e:local    -> boots Surfpool (local SVM + faucet) and runs the
 *                           whole flow: fund wallet -> create USDC-style mint
 *                           and vault -> deposit collateral -> open a position
 *                           with a natural-language command -> attest on chain
 *                           -> move the stop -> close -> verify every memo.
 *   npm run e2e:devnet   -> same flow against devnet (needs a funded wallet).
 *
 * Every signature it prints is a real confirmed transaction on the cluster it
 * targeted. The script writes docs/EVIDENCE.generated.md so the submission
 * always carries the run's own proof.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Copilot } from '../src/agent/copilot.js';
import { MarketStore, PhoenixClient } from '../src/market/phoenix.js';
import { OnChainLedger } from '../src/chain/ledger.js';
import { Store } from '../src/state/store.js';

const ROOT = process.cwd();
const MODE = process.env.E2E_MODE === 'devnet' || process.argv.includes('--devnet') ? 'devnet' : 'local';
const RPC = process.env.SOLANA_RPC_URL ?? (MODE === 'devnet' ? 'https://api.devnet.solana.com' : 'http://127.0.0.1:8899');
const DATA_DIR = join(ROOT, MODE === 'devnet' ? 'state-devnet' : 'state-local');

// The local cluster is a fresh chain on every boot: start from a clean slate so
// a second run does not try to spend collateral the new chain has never seen.
if (MODE === 'local' && !process.env.KEEP_STATE) {
  rmSync(DATA_DIR, { recursive: true, force: true });
}

async function rpcHealth(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }),
      signal: AbortSignal.timeout(2500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function findSurfpool(): string | undefined {
  const candidates = [
    process.env.SURFPOOL_BIN,
    join(ROOT, 'tools/surfpool/surfpool'),
    '/usr/local/bin/surfpool',
    'surfpool',
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (c === 'surfpool' || existsSync(c)) return c;
  }
  return undefined;
}

async function bootLocalCluster(): Promise<ChildProcess | undefined> {
  if (await rpcHealth(RPC)) return undefined;
  const bin = findSurfpool();
  if (!bin) {
    console.error('Surfpool not found. Run scripts/install-surfpool.sh or set SURFPOOL_BIN.');
    console.error('(Solana Agave 4.x cannot run here: the accounts-db needs io_uring.)');
    process.exit(2);
  }
  console.log(`booting Surfpool: ${bin} start --no-tui --offline --port 8899`);
  const child = spawn(bin, ['start', '--no-tui', '--offline', '--port', '8899'], { stdio: 'ignore', detached: false });
  for (let i = 0; i < 60; i++) {
    if (await rpcHealth(RPC)) return child;
    await sleep(500);
  }
  child.kill();
  throw new Error('local cluster did not start');
}

function line(s = ''): void {
  console.log(s);
}

function rule(title: string): void {
  line(`\n${'─'.repeat(72)}\n${title}\n${'─'.repeat(72)}`);
}

async function main(): Promise<void> {
  const child = MODE === 'local' ? await bootLocalCluster() : undefined;
  const evidence: string[] = [];
  const push = (s: string) => {
    console.log(s);
    evidence.push(s);
  };

  try {
    const store = new Store(DATA_DIR);
    const markets = new MarketStore(new PhoenixClient());
    await markets.refresh(true);
    push(`# Perp Copilot - E2E evidence (${MODE})`);
    push('');
    push(`- Run: ${new Date().toISOString()}`);
    push(`- Cluster: ${MODE} (${RPC})`);
    push(`- Phoenix markets: ${markets.all().map((m) => `${m.symbol}@${m.markPrice.toFixed(2)}`).join(', ')}`);

    const ledger = OnChainLedger.create({ rpcUrl: RPC, cluster: MODE, dir: DATA_DIR });
    rule(`WALLET & COLLATERAL (${MODE})`);
    push(`wallet: ${ledger.address}`);
    let funded = await ledger.ensureFeeSol();
    if (!funded.ok && MODE === 'devnet') {
      const waitSeconds = Number(process.env.E2E_WAIT_SECONDS ?? 0);
      push('');
      push(`Fund this wallet with any devnet SOL (a 0.5 SOL faucet claim is plenty), then the script continues by itself:`);
      push(`  wallet: ${ledger.address}`);
      push(`  faucet: https://faucet.solana.com (devnet, any amount)`);
      if (waitSeconds > 0) {
        push(`  waiting up to ${waitSeconds}s for the balance to appear...`);
        const started = Date.now();
        while (Date.now() - started < waitSeconds * 1000) {
          await sleep(5_000);
          funded = await ledger.ensureFeeSol();
          if (funded.ok) break;
        }
      }
    }
    push(`fees: ${funded.message} · balance ${funded.balance.toFixed(3)} SOL`);
    if (!funded.ok) {
      push('');
      push('No SOL for fees: on-chain steps were skipped, nothing was submitted.');
      throw new Error('wallet has no SOL for fees');
    }

    const token = await ledger.initCollateral(10_000);
    push(`collateral mint: ${token.mint}`);
    push(`vault account: ${token.vault}`);
    if (token.sig) push(`mint tx: ${token.sig}`);

    const copilot = new Copilot({ store, markets, ledger, cluster: `${MODE}-svm` });

    rule('1. DEPOSIT COLLATERAL ON CHAIN');
    const deposit = await copilot.handle('deposit 2500 USDC');
    push(`> deposit 2500 USDC`);
    push(`  verdict: ${deposit.decision.verdict}`);
    push(`  ${deposit.execution?.message ?? deposit.decision.explanation}`);
    push(`  deposit tx: ${deposit.execution?.tx}`);
    push(`  vault balance: $${(await ledger.vaultBalance()).toFixed(2)}`);

    rule('2. NATURAL LANGUAGE ORDER');
    const order = await copilot.handle('long SOL 5 SOL at 3x, stop at 68');
    push('> long SOL 5 SOL at 3x, stop at 68');
    push(`  verdict: ${order.decision.verdict}`);
    for (const c of order.decision.checks) push(`  [${c.status}] ${c.label}: ${c.detail}`);
    push(`  ${order.decision.explanation}`);
    if (order.execution) push(`  ${order.execution.message}`);
    if (order.execution?.attestationTx) push(`  attestation tx: ${order.execution.attestationTx}`);

    rule('3. HARD BLOCK: A STOP ON THE WRONG SIDE');
    const blocked = await copilot.handle('long SOL 1 SOL at 3x, stop at 90');
    push('> long SOL 1 SOL at 3x, stop at 90   (mark is ~72, this stop is above it)');
    push(`  verdict: ${blocked.decision.verdict}`);
    for (const c of blocked.decision.checks.filter((c) => c.status === 'block')) push(`  [${c.status}] ${c.label}: ${c.detail}`);
    push(`  ${blocked.decision.explanation}`);

    rule('4. MOVE THE STOP');
    const move = await copilot.handle('move my SOL stop to 71');
    push('> move my SOL stop to 71');
    push(`  verdict: ${move.decision.verdict} · ${move.execution?.message ?? move.decision.explanation}`);
    if (move.execution?.attestationTx) push(`  attestation tx: ${move.execution.attestationTx}`);

    rule('5. CLOSE HALF');
    const half = await copilot.handle('close half of SOL');
    push('> close half of SOL');
    push(`  verdict: ${half.decision.verdict} · ${half.execution?.message ?? half.decision.explanation}`);
    if (half.execution?.attestationTx) push(`  attestation tx: ${half.execution.attestationTx}`);

    rule('6. VERIFY THE ATTESTATIONS ON CHAIN');
    const attestations = store.readJsonl<{ tx: string; memo: string }>('attestations.jsonl');
    let verified = 0;
    for (const a of attestations) {
      const memo = await ledger.readMemo(a.tx);
      if (memo === a.memo) verified += 1;
      push(`  tx ${a.tx.slice(0, 16)}…  memo read back: ${memo ?? 'NOT FOUND'}  ${memo === a.memo ? '✓' : '✗'}`);
      if (!memo) {
        const logs = await ledger.rawLogs(a.tx);
        push(`  (no memo in logs; raw: ${logs.slice(0, 6).join(' | ') || 'transaction not available'})`);
      }
    }
    push(`  ${verified}/${attestations.length} memos verified on ${MODE}`);
    if (verified !== attestations.length) {
      push('  WARNING: attestation verification incomplete.');
    }

    const summary = copilot.summary();
    rule('FINAL STATE');
    push(`equity $${summary.equityUsd.toFixed(2)} · collateral $${summary.collateralUsd.toFixed(2)} · positions ${summary.positions.length}`);
    push(`attested decisions: ${summary.attestedOnChain}`);

    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(join(ROOT, 'docs'), { recursive: true });
    writeFileSync(join(ROOT, 'docs', `EVIDENCE.${MODE}.md`), `${evidence.join('\n')}\n`);
    line(`\nwritten docs/EVIDENCE.${MODE}.md`);
  } finally {
    if (child) {
      child.kill('SIGTERM');
      await sleep(500);
    }
  }
}

main().catch((err) => {
  console.error(`\nE2E failed: ${(err as Error).message}`);
  process.exit(1);
});
