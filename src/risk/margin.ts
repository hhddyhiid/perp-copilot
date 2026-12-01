/**
 * Phoenix margin math.
 *
 * Mirrors the published formulas (docs.phoenix.trade/phoenix/margin-and-risk):
 *   position notional = |size| * mark
 *   position margin   = notional / maxLeverage(tier of resulting size)
 *   effective collateral = USDC + uPnL (positive uPnL credit assumed 100%, as in
 *                          the docs' fallback-parameter example)
 * Liquidation is solved as the price where equity equals maintenance margin,
 * with maintenance margin taken at the same tier leverage (conservative).
 */

import type { MarketSpec, Position, Side } from '../types.js';

export function baseLots(sizeBase: number, market: MarketSpec): number {
  return Math.round(sizeBase * 10 ** market.baseLotsDecimals);
}

export function maxLeverageForSize(sizeBase: number, market: MarketSpec): number {
  const lots = baseLots(sizeBase, market);
  const tiers = [...market.leverageTiers].sort((a, b) => a.maxSizeBaseLots - b.maxSizeBaseLots);
  for (const tier of tiers) {
    if (lots <= tier.maxSizeBaseLots) return tier.maxLeverage;
  }
  return tiers.length ? tiers[tiers.length - 1].maxLeverage : 1;
}

export function notionalUsd(sizeBase: number, price: number): number {
  return Math.abs(sizeBase) * price;
}

export function positionMarginUsd(sizeBase: number, price: number, market: MarketSpec): number {
  const lev = maxLeverageForSize(sizeBase, market);
  return notionalUsd(sizeBase, price) / lev;
}

export function unrealisedPnl(position: Position, mark: number): number {
  const direction = position.side === 'long' ? 1 : -1;
  return (mark - position.entryPrice) * position.sizeBase * direction;
}

export function equityUsd(collateralUsd: number, positions: Position[], marks: Record<string, number>): number {
  return positions.reduce((eq, p) => eq + unrealisedPnl(p, marks[p.market] ?? p.entryPrice), collateralUsd);
}

/**
 * Price at which the account hits maintenance margin, assuming a single
 * position and cross collateral. Returns 0 when the position is already past
 * the point of no return (undefined risk) - callers treat 0 as "no distance".
 */
export function liquidationPrice(input: {
  side: Side;
  sizeBase: number;
  entryPrice: number;
  collateralUsd: number;
  market: MarketSpec;
}): number {
  const { side, sizeBase, entryPrice, collateralUsd, market } = input;
  const size = Math.abs(sizeBase);
  if (size <= 0) return 0;
  const lev = Math.max(1, maxLeverageForSize(size, market));

  if (side === 'long') {
    const denom = size * (1 - 1 / lev);
    if (denom <= 0) return 0;
    return Math.max(0, (entryPrice * size - collateralUsd) / denom);
  }
  const denom = size * (1 + 1 / lev);
  if (denom <= 0) return 0;
  return Math.max(0, (collateralUsd + entryPrice * size) / denom);
}

export function liquidationDistancePct(liqPrice: number, mark: number): number {
  if (!isFinite(liqPrice) || liqPrice <= 0 || mark <= 0) return 0;
  return (Math.abs(mark - liqPrice) / mark) * 100;
}

export type BookLevel = [price: number, sizeBase: number];

/** Walk the book to price a market order; returns VWAP and slippage vs. mid. */
export function simulateFill(
  levels: BookLevel[],
  sizeBase: number,
  side: Side,
  mid: number,
): { avgPrice: number; filledBase: number; slippageBps: number; notional: number } {
  // A long lifts asks (ascending), a short hits bids (descending).
  const sorted = [...levels].sort((a, b) => (side === 'long' ? a[0] - b[0] : b[0] - a[0]));
  let remaining = Math.abs(sizeBase);
  let cost = 0;
  let filled = 0;
  for (const [price, size] of sorted) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, size);
    cost += take * price;
    filled += take;
    remaining -= take;
  }
  if (filled <= 0) return { avgPrice: mid, filledBase: 0, slippageBps: 0, notional: 0 };
  const avgPrice = cost / filled;
  const slippageBps = mid > 0 ? Math.abs(avgPrice - mid) / mid * 10_000 : 0;
  return { avgPrice, filledBase: filled, slippageBps, notional: cost };
}

export function takerFeeUsd(market: MarketSpec, notional: number): number {
  return notional * market.takerFee;
}
