import test from 'node:test';
import assert from 'node:assert/strict';
import {
  liquidationDistancePct,
  liquidationPrice,
  maxLeverageForSize,
  positionMarginUsd,
  simulateFill,
} from '../src/risk/margin.js';
import type { MarketSpec } from '../src/types.js';

const btc: MarketSpec = {
  symbol: 'BTC',
  tickSize: 100,
  baseLotsDecimals: 4,
  takerFee: 0.00035,
  makerFee: 0.00005,
  leverageTiers: [{ maxLeverage: 40, maxSizeBaseLots: 1_000_000_000 }],
  markPrice: 62_000,
};

const sol: MarketSpec = {
  symbol: 'SOL',
  tickSize: 100,
  baseLotsDecimals: 2,
  takerFee: 0.00035,
  makerFee: 0.00005,
  leverageTiers: [
    { maxLeverage: 25, maxSizeBaseLots: 32_164_684 },
    { maxLeverage: 1, maxSizeBaseLots: 32_164_685 },
  ],
  markPrice: 140,
};

test('reproduces the Phoenix docs example: 0.1 BTC at 62k, 40x -> 155 USDC margin', () => {
  assert.equal(positionMarginUsd(0.1, 62_000, btc), 155);
});

test('reproduces the Phoenix docs example: 100 SOL at 140, 25x -> 560 USDC margin', () => {
  assert.equal(positionMarginUsd(100, 140, sol), 560);
});

test('selects the leverage tier by position size', () => {
  // 32,164,684 lots is the 25x band; one lot more drops to 1x.
  assert.equal(maxLeverageForSize(321_646.84, sol), 25); // 32,164,684 lots at 2 decimals
  assert.equal(maxLeverageForSize(321_646.85, sol), 1);
});

test('liquidation sits below entry for a long and above it for a short', () => {
  const long = liquidationPrice({ side: 'long', sizeBase: 10, entryPrice: 100, collateralUsd: 200, market: sol });
  const short = liquidationPrice({ side: 'short', sizeBase: 10, entryPrice: 100, collateralUsd: 200, market: sol });
  assert.ok(long > 0 && long < 100, `long liq ${long}`);
  assert.ok(short > 100, `short liq ${short}`);
  // 10 SOL at 100 (1,000 notional) with 200 collateral: maintenance 10p/25
  // solves to 200 + 10(p-100) = 0.4p  ->  p = 83.333.
  assert.ok(Math.abs(long - 83.3333333) < 0.001, `expected 83.333, got ${long}`);
});

test('distance to liquidation is a percentage of mark', () => {
  assert.equal(liquidationDistancePct(80, 100), 20);
});

test('market order walks the book and reports slippage', () => {
  const asks: [number, number][] = [[100, 1], [100.5, 2], [101, 10]];
  const fill = simulateFill(asks, 2, 'long', 100);
  assert.equal(fill.filledBase, 2);
  assert.ok(Math.abs(fill.avgPrice - 100.25) < 1e-9);
  assert.ok(fill.slippageBps > 20 && fill.slippageBps < 30);
});
