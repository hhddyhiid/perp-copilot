import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../src/risk/engine.js';
import { DEFAULT_POLICY } from '../src/risk/policy.js';
import type { AccountState, MarketSpec } from '../src/types.js';

const sol: MarketSpec = {
  symbol: 'SOL',
  tickSize: 100,
  baseLotsDecimals: 2,
  takerFee: 0.00035,
  makerFee: 0.00005,
  leverageTiers: [{ maxLeverage: 25, maxSizeBaseLots: 32_164_684 }],
  markPrice: 100,
  status: 'active',
  assetClass: 'crypto',
};

const flat = (collateral = 1_000): AccountState => ({ collateralUsd: collateral, realisedPnlUsd: 0, positions: [], fills: [] });

const ctx = (account: AccountState, patch = {}) => ({
  market: sol,
  account,
  policy: { ...DEFAULT_POLICY, ...patch },
  marks: { SOL: 100 },
});

test('clamps leverage above the policy cap and reports it', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 5, leverage: 10, stopLoss: 95 },
    ctx(flat()),
  );
  assert.equal(d.verdict, 'adjust');
  const lev = d.checks.find((c) => c.id === 'max_leverage');
  assert.equal(lev?.status, 'adjusted');
  // 10x asked, 5x allowed -> size halves from 5 to 2.5
  assert.ok(Math.abs((d.intent as { sizeBase?: number }).sizeBase! - 2.5) < 1e-9);
});

test('caps notional at the policy ceiling', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 100, stopLoss: 95 },
    ctx(flat()),
  );
  const check = d.checks.find((c) => c.id === 'notional_cap');
  assert.equal(check?.status, 'adjusted');
  assert.ok(d.metrics!.notionalUsd <= 3_000 + 1e-6);
});

test('attaches a default stop when the policy requires one', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 5 },
    ctx(flat()),
  );
  assert.equal(d.verdict, 'adjust');
  const stopCheck = d.checks.find((c) => c.id === 'stop_required');
  assert.equal(stopCheck?.status, 'adjusted');
  assert.ok(d.metrics!.markPrice > 0);
  const intent = d.intent as { stopLoss?: number };
  assert.ok(intent.stopLoss && Math.abs(intent.stopLoss - 97) < 1e-9);
});

test('shrinks size so the stop risks no more than the per-trade limit', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 10, stopLoss: 97 },
    ctx(flat()),
  );
  assert.ok(d.metrics!.riskAtStopPctEquity <= DEFAULT_POLICY.maxRiskPerTradePct + 1e-9, `risk ${d.metrics!.riskAtStopPctEquity}`);
  assert.equal(d.checks.find((c) => c.id === 'risk_per_trade')?.status, 'adjusted');
});

test('blocks a stop on the wrong side of the mark', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 1, stopLoss: 105 },
    ctx(flat()),
  );
  assert.equal(d.verdict, 'block');
  assert.equal(d.checks.find((c) => c.id === 'stop_side')?.status, 'block');
});

test('blocks new risk after the daily loss limit', () => {
  const account = flat(900);
  account.dayStartEquityUsd = 1_000;
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 1, stopLoss: 95 },
    ctx(account),
  );
  assert.equal(d.verdict, 'block');
  assert.equal(d.checks.find((c) => c.id === 'daily_loss')?.status, 'block');
});

test('refuses a new market when the position count limit is reached', () => {
  const account: AccountState = {
    collateralUsd: 1_000,
    realisedPnlUsd: 0,
    positions: ['BTC', 'ETH', 'APT'].map((market) => ({
      market,
      side: 'long' as const,
      sizeBase: 0.01,
      entryPrice: 100,
      openedAt: new Date().toISOString(),
      fundingUsd: 0,
      marginUsd: 1,
    })),
    fills: [],
  };
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 1, stopLoss: 95 },
    ctx(account),
  );
  assert.equal(d.verdict, 'block');
});

test('tightens a stop that sits past the liquidation buffer', () => {
  // 20 SOL at 100 = 2,000 notional against 300 collateral: liquidation sits
  // near 88.5, so a stop at 70 would only fire after the venue had already
  // liquidated the position.
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 20, stopLoss: 70 },
    ctx(flat(300)),
  );
  const buffer = d.checks.find((c) => c.id === 'liq_buffer');
  assert.ok(buffer, 'liq buffer check present');
  assert.equal(buffer!.status, 'adjusted');
  const stop = (d.intent as { stopLoss?: number }).stopLoss!;
  assert.ok(stop > 70, `stop moved from 70 to ${stop}`);
});

test('blocks when free margin is exhausted', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 50, stopLoss: 90 },
    ctx(flat(50)),
  );
  assert.equal(d.verdict, 'block');
});

test('closing does not require free margin and never opens risk', () => {
  const account: AccountState = {
    collateralUsd: 200,
    realisedPnlUsd: 0,
    positions: [{
      market: 'SOL', side: 'long', sizeBase: 5, entryPrice: 100, openedAt: new Date().toISOString(), fundingUsd: 0, marginUsd: 100,
    }],
    fills: [],
  };
  const d = evaluate({ kind: 'close', market: 'SOL', fraction: 0.5, orderType: 'market' }, ctx(account));
  assert.equal(d.verdict, 'allow');
});

test('a check that passes is still reported, with its number', () => {
  const d = evaluate(
    { kind: 'open', market: 'SOL', side: 'long', orderType: 'market', sizeBase: 5, leverage: 3, stopLoss: 98 },
    ctx(flat()),
  );
  assert.equal(d.verdict, 'allow', JSON.stringify(d.checks.map((c) => [c.id, c.status])));
  const stopSide = d.checks.find((c) => c.id === 'stop_side');
  assert.ok(stopSide, 'stop_side check must be reported even when it passes');
  assert.equal(stopSide.status, 'pass');
  assert.match(stopSide.detail, /below the mark/);
  // Every policy line the docs promise is present in the log.
  assert.deepEqual(
    d.checks.map((c) => c.id),
    // No order book in this fixture, so the slippage line is not part of it.
    ['market', 'max_leverage', 'notional_cap', 'position_count', 'daily_loss', 'free_margin', 'stop_side', 'liq_buffer', 'risk_per_trade'],
  );
});
