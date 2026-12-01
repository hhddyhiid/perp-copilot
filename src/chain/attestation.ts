/**
 * Attestation payload, kept pure so it can be tested without a cluster.
 *
 * A Solana memo transaction carries at most 566 bytes of UTF-8; the payload is
 * deliberately short - a hash for the full record plus the numbers a reviewer
 * would want at a glance.
 */

import { createHash } from 'node:crypto';

export type AttestationPayload = {
  market: string;
  side: string;
  sizeBase: number;
  notionalUsd: number;
  leverage: number;
  riskPctEquity: number;
  stopLoss?: number;
  verdict: string;
  intentHash: string;
};

export const MEMO_MAX_BYTES = 566;

export function hashIntent(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function buildMemo(payload: AttestationPayload): string {
  const memo = [
    'PC1',
    payload.intentHash.slice(0, 16),
    payload.market,
    payload.side.toUpperCase(),
    payload.sizeBase.toFixed(4),
    `${payload.leverage.toFixed(1)}x`,
    payload.stopLoss !== undefined ? `SL=${payload.stopLoss.toFixed(2)}` : 'SL=none',
    `RISK=${payload.riskPctEquity.toFixed(2)}%`,
    payload.verdict,
  ].join('|');
  if (Buffer.byteLength(memo, 'utf8') > MEMO_MAX_BYTES) {
    throw new Error(`attestation memo is ${Buffer.byteLength(memo)} bytes, over the ${MEMO_MAX_BYTES}-byte memo limit`);
  }
  return memo;
}

/** Reads a PC1 payload out of transaction log lines. */
export function parseMemo(logs: string[]): string | undefined {
  for (const line of logs) {
    const idx = line.indexOf('PC1|');
    if (idx >= 0) return line.slice(idx).replace(/"\s*$/, '').trim();
  }
  return undefined;
}
