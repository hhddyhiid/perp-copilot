/**
 * On-chain layer.
 *
 * Two things go on-chain, both cheap and both verifiable:
 *  1. Collateral custody - a USDC-style SPL mint, a vault token account, and a
 *     real transfer when the user deposits or withdraws. The copilot's
 *     `collateralUsd` is read back from the chain, not from a local number.
 *  2. Order attestation - one memo instruction per executed command, carrying a
 *     short hash plus the order's headline numbers. The full record (parse,
 *     risk checks, fills) is stored locally and linked by that hash, so anyone
 *     can verify *after the fact* that the agent committed to a decision before
 *     the market moved.
 *
 * Works against devnet and against a local Surfpool / solana-test-validator
 * cluster; the only difference is where the SOL for fees comes from.
 */

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import { buildMemo, parseMemo, type AttestationPayload } from './attestation.js';
import {
  createMint,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transfer,
} from '@solana/spl-token';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

export type LedgerConfig = {
  rpcUrl: string;
  cluster: 'local' | 'devnet' | 'mainnet';
  dir: string;
};

export type AttestationRecord = {
  id: string;
  ts: string;
  cluster: string;
  market: string;
  side: string;
  sizeBase: number;
  notionalUsd: number;
  leverage: number;
  riskPctEquity: number;
  stopLoss?: number;
  verdict: string;
  intentHash: string;
  tx: string;
  memo: string;
};

const keypairPath = (dir: string, name: string) => join(dir, `${name}.json`);

function loadOrCreateKeypair(dir: string, name: string): Keypair {
  mkdirSync(dir, { recursive: true });
  const path = keypairPath(dir, name);
  if (existsSync(path)) {
    const secret = JSON.parse(readFileSync(path, 'utf8')) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(secret));
  }
  const kp = Keypair.generate();
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

export class OnChainLedger {
  readonly wallet: Keypair;
  readonly vaultAuthority: Keypair;
  private mint?: PublicKey;
  private vaultAta?: PublicKey;
  private userAta?: PublicKey;
  private decimals = 6;

  constructor(readonly connection: Connection, readonly cfg: LedgerConfig) {
    this.wallet = loadOrCreateKeypair(join(cfg.dir, 'keys'), 'wallet');
    this.vaultAuthority = loadOrCreateKeypair(join(cfg.dir, 'keys'), 'vault-authority');
    const meta = join(cfg.dir, 'keys', 'token.json');
    if (existsSync(meta)) {
      const m = JSON.parse(readFileSync(meta, 'utf8')) as { mint: string; vaultAta: string; userAta: string; decimals: number };
      this.mint = new PublicKey(m.mint);
      this.vaultAta = new PublicKey(m.vaultAta);
      this.userAta = new PublicKey(m.userAta);
      this.decimals = m.decimals;
    }
  }

  static create(cfg: LedgerConfig): OnChainLedger {
    return new OnChainLedger(new Connection(cfg.rpcUrl, 'confirmed'), cfg);
  }

  get address(): string {
    return this.wallet.publicKey.toBase58();
  }

  get tokenMint(): string | undefined {
    return this.mint?.toBase58();
  }

  get vaultAddress(): string | undefined {
    return this.vaultAta?.toBase58();
  }

  explorer(signature: string): string {
    if (this.cfg.cluster === 'devnet') return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
    return `local-svm://${signature}`;
  }

  async solBalance(): Promise<number> {
    return (await this.connection.getBalance(this.wallet.publicKey)) / LAMPORTS_PER_SOL;
  }

  /** Local clusters have a faucet; a public devnet wallet must be funded first. */
  /**
   * Devnet faucets hand out 0.5 SOL per claim and a full e2e run spends well
   * under 0.05, so the default floor is a fraction of a SOL rather than the
   * 2 SOL a local validator can airdrop instantly.
   */
  async ensureFeeSol(min = 0.05): Promise<{ ok: boolean; balance: number; message: string }> {
    let balance = await this.solBalance();
    if (balance >= min) return { ok: true, balance, message: 'already funded' };
    if (this.cfg.cluster === 'local') {
      try {
        const sig = await this.connection.requestAirdrop(this.wallet.publicKey, 100 * LAMPORTS_PER_SOL);
        await this.connection.confirmTransaction(sig, 'confirmed');
        balance = await this.solBalance();
        return { ok: balance > 0, balance, message: `airdrop ${sig}` };
      } catch (err) {
        return { ok: false, balance, message: `airdrop failed: ${(err as Error).message}` };
      }
    }
    return {
      ok: false,
      balance,
      message:
        'Devnet SOL is needed for fees. Get it from a web faucet (faucet.solana.com, devnetfaucet.org, pinestake.com/faucet) to the address above, then re-run.',
    };
  }

  /** Creates the test collateral mint and the vault, and mints the starting balance. */
  async initCollateral(amount = 10_000): Promise<{ mint: string; vault: string; user: string; sig?: string }> {
    // A local SVM is a fresh chain every time it starts, so accounts cached from
    // an earlier run no longer exist. Forget them instead of sending transfers
    // to a mint the cluster has never seen.
    if (this.mint && !(await this.connection.getAccountInfo(this.mint))) {
      this.mint = undefined;
      this.vaultAta = undefined;
      this.userAta = undefined;
      rmSync(join(this.cfg.dir, 'keys', 'token.json'), { force: true });
    }
    if (this.mint && this.vaultAta && this.userAta) {
      return { mint: this.mint.toBase58(), vault: this.vaultAta.toBase58(), user: this.userAta.toBase58() };
    }
    const mint = await createMint(this.connection, this.wallet, this.wallet.publicKey, null, this.decimals);
    const user = await getOrCreateAssociatedTokenAccount(this.connection, this.wallet, mint, this.wallet.publicKey);
    const vault = await getOrCreateAssociatedTokenAccount(this.connection, this.wallet, mint, this.vaultAuthority.publicKey);
    const sig = await mintTo(
      this.connection,
      this.wallet,
      mint,
      user.address,
      this.wallet,
      Math.round(amount * 10 ** this.decimals),
    );
    this.mint = mint;
    this.userAta = user.address;
    this.vaultAta = vault.address;
    writeFileSync(
      join(this.cfg.dir, 'keys', 'token.json'),
      JSON.stringify(
        { mint: mint.toBase58(), vaultAta: vault.address.toBase58(), userAta: user.address.toBase58(), decimals: this.decimals },
        null,
        2,
      ),
    );
    return { mint: mint.toBase58(), vault: vault.address.toBase58(), user: user.address.toBase58(), sig };
  }

  private requireToken(): { mint: PublicKey; vault: PublicKey; user: PublicKey } {
    if (!this.mint || !this.vaultAta || !this.userAta) throw new Error('Collateral not initialised: run initCollateral() first');
    return { mint: this.mint, vault: this.vaultAta, user: this.userAta };
  }

  async vaultBalance(): Promise<number> {
    const { vault } = this.requireToken();
    const acct = await getAccount(this.connection, vault);
    return Number(acct.amount) / 10 ** this.decimals;
  }

  async userBalance(): Promise<number> {
    const { user } = this.requireToken();
    const acct = await getAccount(this.connection, user);
    return Number(acct.amount) / 10 ** this.decimals;
  }

  async deposit(amountUsd: number): Promise<string> {
    const { mint, vault, user } = this.requireToken();
    return transfer(this.connection, this.wallet, user, vault, this.wallet, Math.round(amountUsd * 10 ** this.decimals));
  }

  async withdraw(amountUsd: number): Promise<string> {
    const { mint, vault, user } = this.requireToken();
    return transfer(this.connection, this.vaultAuthority, vault, user, this.vaultAuthority, Math.round(amountUsd * 10 ** this.decimals));
  }

  async sendSol(to: string, sol: number): Promise<string> {
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: this.wallet.publicKey, toPubkey: new PublicKey(to), lamports: Math.round(sol * LAMPORTS_PER_SOL) }),
    );
    return sendAndConfirmTransaction(this.connection, tx, [this.wallet]);
  }

  /** Commits one order's headline numbers to the chain, returns the memo tx. */
  async attest(payload: AttestationPayload): Promise<AttestationRecord> {
    const id = randomUUID();
    const memo = buildMemo(payload);

    const ix = new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: this.wallet.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(memo, 'utf8'),
    });
    const tx = new Transaction().add(ix);
    const sig = await sendAndConfirmTransaction(this.connection, tx, [this.wallet], { commitment: 'confirmed' });

    return {
      id,
      ts: new Date().toISOString(),
      cluster: this.cfg.cluster,
      market: payload.market,
      side: payload.side,
      sizeBase: payload.sizeBase,
      notionalUsd: payload.notionalUsd,
      leverage: payload.leverage,
      riskPctEquity: payload.riskPctEquity,
      stopLoss: payload.stopLoss,
      verdict: payload.verdict,
      intentHash: payload.intentHash,
      tx: sig,
      memo,
    };
  }

  /** Reads the attestation back from the chain - used by the E2E test. */
  async readMemo(signature: string): Promise<string | undefined> {
    return parseMemo(await this.rawLogs(signature));
  }

  async rawLogs(signature: string): Promise<string[]> {
    const tx = await this.connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    return tx?.meta?.logMessages ?? [];
  }
}

export { hashIntent } from './attestation.js';
