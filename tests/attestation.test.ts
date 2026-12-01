import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMemo, hashIntent, parseMemo, MEMO_MAX_BYTES } from '../src/chain/attestation.js';

const base = {
  market: 'SOL',
  side: 'long',
  sizeBase: 5,
  notionalUsd: 362.3,
  leverage: 3,
  riskPctEquity: 0.9,
  stopLoss: 68,
  verdict: 'allow',
  intentHash: hashIntent({ text: 'long SOL 5 SOL at 3x, stop at 68' }),
};

test('memo carries the numbers a reviewer needs', () => {
  const memo = buildMemo(base);
  const parts = memo.split('|');
  assert.equal(parts[0], 'PC1');
  assert.equal(parts[1].length, 16);
  assert.equal(parts[2], 'SOL');
  assert.equal(parts[3], 'LONG');
  assert.equal(parts[4], '5.0000');
  assert.equal(parts[5], '3.0x');
  assert.equal(parts[6], 'SL=68.00');
  assert.equal(parts[7], 'RISK=0.90%');
  assert.equal(parts[8], 'allow');
});

test('a missing stop is explicit, not silently blank', () => {
  const memo = buildMemo({ ...base, stopLoss: undefined });
  assert.match(memo, /SL=none/);
});

test('memo stays inside the 566-byte Solana limit even at extremes', () => {
  const memo = buildMemo({
    ...base,
    market: 'A'.repeat(40),
    side: 'short',
    sizeBase: 123456789.1234,
    leverage: 25,
    riskPctEquity: 99.99,
    stopLoss: 0.01,
    verdict: 'blocked_by_policy',
  });
  assert.ok(Buffer.byteLength(memo, 'utf8') <= MEMO_MAX_BYTES);
});

test('hash is stable for the same decision and changes when it differs', () => {
  const a = hashIntent({ text: 'x' });
  const b = hashIntent({ text: 'x' });
  const c = hashIntent({ text: 'y' });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(a.length, 64);
});

test('reads the memo back from Solana log lines', () => {
  const memo = buildMemo(base);
  const logs = [
    'Program 11111111111111111111111111111111 invoke [1]',
    `Program log: Memo (len ${memo.length}): "${memo}"`,
    'Program MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr success',
  ];
  assert.equal(parseMemo(logs), memo);
  assert.equal(parseMemo(['nothing here']), undefined);
});
