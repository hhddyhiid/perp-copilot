import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AccountState, AgentTurn } from '../types.js';

/**
 * Tiny file-backed persistence. One JSON document for the account, an
 * append-only jsonl for agent turns and on-chain attestations. No database
 * because a judge should be able to `cat` the state.
 */
export class Store {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }

  private path(name: string): string {
    return join(this.dir, name);
  }

  readJson<T>(name: string, fallback: T): T {
    const p = this.path(name);
    if (!existsSync(p)) return fallback;
    try {
      return JSON.parse(readFileSync(p, 'utf8')) as T;
    } catch {
      return fallback;
    }
  }

  writeJson(name: string, value: unknown): void {
    const p = this.path(name);
    mkdirSync(dirname(p), { recursive: true });
    const tmp = `${p}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2));
    renameSync(tmp, p);
  }

  appendJsonl(name: string, value: unknown): void {
    appendFileSync(this.path(name), `${JSON.stringify(value)}\n`);
  }

  readJsonl<T>(name: string): T[] {
    const p = this.path(name);
    if (!existsSync(p)) return [];
    return readFileSync(p, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as T;
        } catch {
          return undefined;
        }
      })
      .filter((v): v is T => Boolean(v));
  }

  loadAccount(): AccountState {
    const acc = this.readJson<AccountState>('account.json', {
      collateralUsd: 0,
      realisedPnlUsd: 0,
      positions: [],
      fills: [],
    });
    return {
      collateralUsd: acc.collateralUsd ?? 0,
      realisedPnlUsd: acc.realisedPnlUsd ?? 0,
      positions: acc.positions ?? [],
      fills: acc.fills ?? [],
      dayStartEquityUsd: acc.dayStartEquityUsd,
      dayKey: acc.dayKey,
    };
  }

  saveAccount(account: AccountState): void {
    this.writeJson('account.json', account);
  }

  appendTurn(turn: AgentTurn): void {
    this.appendJsonl('turns.jsonl', turn);
  }

  turns(limit = 50): AgentTurn[] {
    const all = this.readJsonl<AgentTurn>('turns.jsonl');
    return all.slice(-limit).reverse();
  }
}
