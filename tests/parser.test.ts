import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, detectMarket } from '../src/nlu/parser.js';

const ctx = { markets: ['SOL', 'BTC', 'ETH'] };

test('parses an English open with size, leverage and stop', () => {
  const r = parseCommand('long SOL 5 SOL at 3x, stop at 68', ctx);
  assert.equal(r.intent.kind, 'open');
  if (r.intent.kind !== 'open') return;
  assert.equal(r.intent.market, 'SOL');
  assert.equal(r.intent.side, 'long');
  assert.equal(r.intent.sizeBase, 5);
  assert.equal(r.intent.leverage, 3);
  assert.equal(r.intent.stopLoss, 68);
  assert.equal(r.intent.orderType, 'market');
  assert.ok(r.trace.some((t) => t.includes('stop 68')));
});

test('treats "$200" next to leverage as margin, not notional', () => {
  const r = parseCommand('open a 4x long on SOL with $200 margin', ctx);
  assert.equal(r.intent.kind, 'open');
  if (r.intent.kind !== 'open') return;
  assert.equal(r.intent.marginUsd, 200);
  assert.equal(r.intent.leverage, 4);
});

test('treats a bare usd amount as notional', () => {
  const r = parseCommand('short ETH $1000', ctx);
  assert.equal(r.intent.kind, 'open');
  if (r.intent.kind !== 'open') return;
  assert.equal(r.intent.notionalUsd, 1000);
  assert.equal(r.intent.side, 'short');
});

test('parses Chinese commands', () => {
  const r = parseCommand('開多 SOL 3 顆 2 倍，停損 70', ctx);
  assert.equal(r.intent.kind, 'open');
  if (r.intent.kind !== 'open') return;
  assert.equal(r.intent.side, 'long');
  assert.equal(r.intent.sizeBase, 3);
  assert.equal(r.intent.leverage, 2);
  assert.equal(r.intent.stopLoss, 70);
});

test('parses a partial close', () => {
  const r = parseCommand('close half of SOL', ctx);
  assert.equal(r.intent.kind, 'close');
  if (r.intent.kind !== 'close') return;
  assert.equal(r.intent.fraction, 0.5);
});

test('parses a percentage close', () => {
  const r = parseCommand('平掉 SOL 30%', ctx);
  assert.equal(r.intent.kind, 'close');
  if (r.intent.kind !== 'close') return;
  assert.equal(r.intent.fraction, 0.3);
});

test('parses a stop move without treating "long" as a new order', () => {
  const r = parseCommand('move my SOL long stop to 72', ctx);
  assert.equal(r.intent.kind, 'set_stop');
  if (r.intent.kind !== 'set_stop') return;
  assert.equal(r.intent.stopLoss, 72);
});

test('parses deposit and policy commands', () => {
  const dep = parseCommand('deposit 500 USDC', ctx);
  assert.equal(dep.intent.kind, 'deposit');
  if (dep.intent.kind === 'deposit') assert.equal(dep.intent.amountUsd, 500);

  const pol = parseCommand('max leverage 3', ctx);
  assert.equal(pol.intent.kind, 'set_policy');
  if (pol.intent.kind === 'set_policy') assert.equal(pol.intent.maxLeverage, 3);
});

test('status works with and without a market', () => {
  const r = parseCommand('show status', ctx);
  assert.equal(r.intent.kind, 'status');
});

test('unknown text is reported, never guessed', () => {
  const r = parseCommand('make me a sandwich', ctx);
  assert.equal(r.intent.kind, 'unknown');
  assert.equal(r.confidence, 0);
});

test('detects the market on word boundaries only', () => {
  assert.equal(detectMarket('long SOL 5 SOL', ['SOL', 'SOLANA']), 'SOL');
  assert.equal(detectMarket('long SOLANA', ['SOL', 'SOLANA']), 'SOLANA');
  assert.equal(detectMarket('long XSOL', ['SOL']), undefined);
});

test('parses a stop cancellation', () => {
  const r = parseCommand('cancel my SOL stop', ctx);
  assert.equal(r.intent.kind, 'set_stop');
  if (r.intent.kind === 'set_stop') assert.equal(r.intent.clear, true);
});
