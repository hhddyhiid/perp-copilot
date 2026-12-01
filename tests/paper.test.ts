import test from 'node:test';
import assert from 'node:assert/strict';
import { closePosition, openPosition, setStop, triggeredExits } from '../src/broker/paper.js';
import type { AccountState, MarketSpec } from '../src/types.js';

const sol: MarketSpec = {
  symbol: 'SOL',
  tickSize: 100,
  baseLotsDecimals: 2,
  takerFee: 0.00035,
  makerFee: 0.00005,
  leverageTiers: [{ maxLeverage: 20, maxSizeBaseLots: 32_164_684 }],
  markPrice: 100,
};

const empty = (): AccountState => ({ collateralUsd: 1_000, realisedPnlUsd: 0, positions: [], fills: [] });

test('opens at the book price, charges the taker fee', () => {
  const { account, fill } = openPosition(empty(), { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 2, stopLoss: 95 }, sol, [[100.1, 10]]);
  assert.equal(account.positions.length, 1);
  assert.equal(fill.price, 100.1);
  assert.ok(Math.abs(fill.feeUsd - 2 * 100.1 * 0.00035) < 1e-9);
  assert.ok(account.realisedPnlUsd < 0);
  assert.equal(account.collateralUsd, 1_000);
});

test('averages entries when adding to the same side', () => {
  const first = openPosition(empty(), { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 2 }, sol, [[100, 10]]);
  const second = openPosition(first.account, { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 2 }, sol, [[110, 10]]);
  const pos = second.account.positions[0];
  assert.equal(pos.sizeBase, 4);
  assert.equal(pos.entryPrice, 105);
});

test('realises PnL on a half close', () => {
  const opened = openPosition(empty(), { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 4 }, sol, [[100, 10]]);
  const closed = closePosition(opened.account, sol, 0.5, [[120, 10]]);
  assert.equal(closed.fill.sizeBase, 2);
  assert.ok(Math.abs(closed.realisedPnl - 40) < 1e-9);
  assert.equal(closed.account.positions[0].sizeBase, 2);
});

test('a short makes money when price falls', () => {
  const opened = openPosition(empty(), { kind: 'open', market: 'SOL', side: 'short', orderType: 'market', sizeBase: 3 }, sol, [[100, 10]]);
  const closed = closePosition(opened.account, sol, 1, [[90, 10]]);
  assert.ok(Math.abs(closed.realisedPnl - 30) < 1e-9);
  assert.equal(closed.account.positions.length, 0);
});

test('stop and take-profit trigger from the live mark', () => {
  const opened = openPosition(empty(), { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 2, stopLoss: 96, takeProfit: 110 }, sol, undefined);
  assert.deepEqual(triggeredExits(opened.account, { SOL: 100 }), []);
  assert.deepEqual(triggeredExits(opened.account, { SOL: 95 }), [{ market: 'SOL', reason: 'stop' }]);
  assert.deepEqual(triggeredExits(opened.account, { SOL: 111 }), [{ market: 'SOL', reason: 'take_profit' }]);
});

test('stop updates are stored on the position', () => {
  const opened = openPosition(empty(), { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 2, stopLoss: 96 }, sol, undefined);
  const updated = setStop(opened.account, 'SOL', 98);
  assert.equal(updated.positions[0].stopLoss, 98);
  // original account is untouched (copy-on-write)
  assert.equal(opened.account.positions[0].stopLoss, 96);
});
