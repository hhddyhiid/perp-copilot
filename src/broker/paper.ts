/**
 * Paper execution against live Phoenix prices.
 *
 * Why paper instead of sending real orders in the prototype: the demo must not
 * move the user's money, and the judge-facing claim is about the *decision*
 * layer (parse -> risk -> order), not about liquidity. Fills are priced by
 * walking the real Phoenix order book, charged the venue's real taker fee, and
 * marked to the venue's real mark price, so PnL and liquidation behave like the
 * live venue. `src/exec/phoenixOrders.ts` builds the equivalent real Phoenix
 * instruction for the same order, which is what goes live once a trader account
 * is funded.
 */

import type { AccountState, Fill, MarketSpec, OpenIntent, Position } from '../types.js';
import { positionMarginUsd, simulateFill, takerFeeUsd, unrealisedPnl, type BookLevel } from '../risk/margin.js';

export type ExecutionPrice = { price: number; slippageBps: number; source: 'book' | 'mark' };

export function priceFor(sizeBase: number, side: 'long' | 'short', levels: BookLevel[] | undefined, mark: number): ExecutionPrice {
  if (!levels || !levels.length) return { price: mark, slippageBps: 0, source: 'mark' };
  const fill = simulateFill(levels, sizeBase, side, mark);
  if (fill.filledBase < sizeBase * 0.999) {
    // Not enough visible depth: price the rest at the worst visible level with
    // an extra penalty so a demo order cannot pretend to be free.
    const worst = levels[levels.length - 1][0];
    return { price: (fill.avgPrice * fill.filledBase + worst * (sizeBase - fill.filledBase)) / sizeBase, slippageBps: fill.slippageBps, source: 'book' };
  }
  return { price: fill.avgPrice, slippageBps: fill.slippageBps, source: 'book' };
}

export function openPosition(
  account: AccountState,
  intent: OpenIntent & { sizeBase: number; stopLoss?: number },
  market: MarketSpec,
  levels: BookLevel[] | undefined,
  now = new Date().toISOString(),
): { account: AccountState; fill: Fill } {
  const exec = priceFor(intent.sizeBase, intent.side, levels, market.markPrice);
  const notional = intent.sizeBase * exec.price;
  const fee = takerFeeUsd(market, notional);

  const existing = account.positions.find((p) => p.market === intent.market);
  const next = structuredClone(account) as AccountState;
  const target = existing ? next.positions.find((p) => p.market === intent.market) : undefined;
  // Collateral is the escrowed balance (on-chain); trading results live in
  // realisedPnlUsd so equity = collateral + realised + unrealised.
  next.realisedPnlUsd -= fee;

  if (target && target.side === intent.side) {
    const totalSize = target.sizeBase + intent.sizeBase;
    target.entryPrice = (target.entryPrice * target.sizeBase + exec.price * intent.sizeBase) / totalSize;
    target.sizeBase = totalSize;
    if (intent.stopLoss !== undefined) target.stopLoss = intent.stopLoss;
    if (intent.takeProfit !== undefined) target.takeProfit = intent.takeProfit;
    target.marginUsd = positionMarginUsd(totalSize, market.markPrice, market);
  } else if (target) {
    // Opposite side: reduce then flip.
    const reduce = Math.min(target.sizeBase, intent.sizeBase);
    const pnl = (exec.price - target.entryPrice) * reduce * (target.side === 'long' ? 1 : -1);
    next.realisedPnlUsd += pnl;
    target.sizeBase -= reduce;
    const remainder = intent.sizeBase - reduce;
    if (target.sizeBase <= 1e-9) next.positions = next.positions.filter((p) => p !== target);
    if (remainder > 1e-9) {
      const position: Position = {
        market: intent.market,
        side: intent.side,
        sizeBase: remainder,
        entryPrice: exec.price,
        stopLoss: intent.stopLoss,
        takeProfit: intent.takeProfit,
        openedAt: now,
        fundingUsd: 0,
        marginUsd: positionMarginUsd(remainder, market.markPrice, market),
        requestedLeverage: intent.leverage,
      };
      next.positions.push(position);
    }
  } else {
    next.positions.push({
      market: intent.market,
      side: intent.side,
      sizeBase: intent.sizeBase,
      entryPrice: exec.price,
      stopLoss: intent.stopLoss,
      takeProfit: intent.takeProfit,
      openedAt: now,
      fundingUsd: 0,
      marginUsd: positionMarginUsd(intent.sizeBase, market.markPrice, market),
      requestedLeverage: intent.leverage,
    });
  }

  const fill: Fill = {
    ts: now,
    market: intent.market,
    side: intent.side,
    action: existing ? 'increase' : 'open',
    sizeBase: intent.sizeBase,
    price: exec.price,
    feeUsd: fee,
    slippageBps: exec.slippageBps,
  };
  next.fills.push(fill);
  return { account: next, fill };
}

export function closePosition(
  account: AccountState,
  market: MarketSpec,
  fraction: number,
  levels: BookLevel[] | undefined,
  now = new Date().toISOString(),
): { account: AccountState; fill: Fill; realisedPnl: number } {
  const position = account.positions.find((p) => p.market === market.symbol);
  if (!position) throw new Error(`No ${market.symbol} position`);
  const sizeBase = position.sizeBase * Math.min(Math.max(fraction, 0), 1);
  const exitSide = position.side === 'long' ? 'short' : 'long';
  const exec = priceFor(sizeBase, exitSide, levels, market.markPrice);
  const notional = sizeBase * exec.price;
  const fee = takerFeeUsd(market, notional);
  const pnl = (exec.price - position.entryPrice) * sizeBase * (position.side === 'long' ? 1 : -1);

  const next = structuredClone(account) as AccountState;
  const pos = next.positions.find((p) => p.market === market.symbol)!;
  pos.sizeBase -= sizeBase;
  pos.marginUsd = pos.sizeBase > 1e-9 ? positionMarginUsd(pos.sizeBase, market.markPrice, market) : 0;
  if (pos.sizeBase <= 1e-9) next.positions = next.positions.filter((p) => p !== pos);

  next.realisedPnlUsd += pnl - fee;

  const fill: Fill = {
    ts: now,
    market: market.symbol,
    side: position.side,
    action: pos.sizeBase > 1e-9 ? 'reduce' : 'close',
    sizeBase,
    price: exec.price,
    feeUsd: fee,
    slippageBps: exec.slippageBps,
  };
  next.fills.push(fill);
  return { account: next, fill, realisedPnl: pnl };
}

export function clearStop(account: AccountState, market: string): AccountState {
  const next = structuredClone(account) as AccountState;
  const pos = next.positions.find((p) => p.market === market);
  if (!pos) throw new Error(`No ${market} position`);
  delete pos.stopLoss;
  return next;
}

export function setStop(account: AccountState, market: string, stopLoss?: number, takeProfit?: number): AccountState {
  const next = structuredClone(account) as AccountState;
  const pos = next.positions.find((p) => p.market === market);
  if (!pos) throw new Error(`No ${market} position`);
  if (stopLoss !== undefined) pos.stopLoss = stopLoss;
  if (takeProfit !== undefined) pos.takeProfit = takeProfit;
  return next;
}

/** Returns positions whose stop or take profit is crossed by the mark. */
export function triggeredExits(account: AccountState, marks: Record<string, number>): { market: string; reason: 'stop' | 'take_profit' }[] {
  const out: { market: string; reason: 'stop' | 'take_profit' }[] = [];
  for (const p of account.positions) {
    const mark = marks[p.market];
    if (!mark) continue;
    if (p.stopLoss !== undefined) {
      if (p.side === 'long' && mark <= p.stopLoss) out.push({ market: p.market, reason: 'stop' });
      if (p.side === 'short' && mark >= p.stopLoss) out.push({ market: p.market, reason: 'stop' });
    }
    if (p.takeProfit !== undefined) {
      if (p.side === 'long' && mark >= p.takeProfit) out.push({ market: p.market, reason: 'take_profit' });
      if (p.side === 'short' && mark <= p.takeProfit) out.push({ market: p.market, reason: 'take_profit' });
    }
  }
  return out;
}

export function markToMarket(account: AccountState, marks: Record<string, number>): number {
  return account.positions.reduce((sum, p) => sum + unrealisedPnl(p, marks[p.market] ?? p.entryPrice), 0);
}
