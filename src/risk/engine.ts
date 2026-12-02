/**
 * The hard risk layer.
 *
 * The agent may *propose*; this module decides. Every check is returned with a
 * status and the numbers behind it, so the dashboard can show exactly which
 * limit fired and why - the difference between "an AI told me it was fine" and
 * "an auditable policy approved this order".
 */

import type {
  AccountState,
  Decision,
  Intent,
  MarketSpec,
  RiskCheck,
  RiskMetrics,
  RiskPolicy,
} from '../types.js';
import {
  liquidationDistancePct,
  liquidationPrice,
  maxLeverageForSize,
  notionalUsd,
  positionMarginUsd,
  simulateFill,
  takerFeeUsd,
  unrealisedPnl,
  type BookLevel,
} from './margin.js';

export type RiskContext = {
  market: MarketSpec;
  account: AccountState;
  policy: RiskPolicy;
  marks: Record<string, number>;
  book?: BookLevel[];
};

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n.toFixed(1)}%`;

export function accountEquityUsd(ctx: Pick<RiskContext, 'account' | 'marks'>): number {
  return ctx.account.positions.reduce(
    (eq, p) => eq + unrealisedPnl(p, ctx.marks[p.market] ?? p.entryPrice),
    ctx.account.collateralUsd + (ctx.account.realisedPnlUsd ?? 0),
  );
}

export function marginUsedUsd(ctx: Pick<RiskContext, 'account' | 'marks'>): number {
  return ctx.account.positions.reduce((sum, p) => sum + p.marginUsd, 0);
}

function infoDecision(intent: Intent, explanation: string, checks: RiskCheck[] = []): Decision {
  return { verdict: 'info', intent, checks, explanation, adjustments: [] };
}

export function evaluate(intent: Intent, ctx: RiskContext): Decision {
  const { market, policy, account, marks } = ctx;
  const checks: RiskCheck[] = [];
  const adjustments: string[] = [];

  if (intent.kind === 'unknown') {
    return {
      verdict: 'block',
      intent,
      checks: [{ id: 'parse', label: 'Understand the command', status: 'block', detail: intent.reason }],
      explanation: `I could not turn that into an order. ${intent.reason}`,
      adjustments: [],
    };
  }

  if (intent.kind === 'status') {
    return infoDecision(intent, 'Position and risk snapshot.', [
      { id: 'status', label: 'Snapshot', status: 'pass', detail: 'Read-only' },
    ]);
  }

  if (intent.kind === 'deposit' || intent.kind === 'withdraw') {
    const ok = intent.kind === 'deposit' || intent.amountUsd <= account.collateralUsd;
    return {
      verdict: ok ? 'allow' : 'block',
      intent,
      checks: [
        {
          id: 'collateral_available',
          label: intent.kind === 'deposit' ? 'Deposit into the vault' : 'Collateral available',
          status: ok ? 'pass' : 'block',
          detail: ok
            ? intent.kind === 'deposit'
              ? `${usd(intent.amountUsd)} moves on-chain; the vault will hold ${usd(account.collateralUsd + intent.amountUsd)}`
              : `${usd(intent.amountUsd)} of ${usd(account.collateralUsd)} escrowed`
            : `Only ${usd(account.collateralUsd)} is escrowed`,
        },
      ],
      explanation: ok
        ? `${intent.kind === 'deposit' ? 'Deposit' : 'Withdraw'} ${usd(intent.amountUsd)} USDC.`
        : `Cannot withdraw ${usd(intent.amountUsd)}: only ${usd(account.collateralUsd)} is escrowed.`,
      adjustments,
    };
  }

  if (intent.kind === 'set_policy') {
    return infoDecision(intent, 'Policy update requested.', []);
  }

  const position = account.positions.find((p) => p.market === intent.market);
  const mark = marks[intent.market] ?? market.markPrice;

  if (intent.kind === 'set_stop') {
    if (!position) {
      return {
        verdict: 'block',
        intent,
        checks: [{ id: 'position_exists', label: 'Open position', status: 'block', detail: `No ${intent.market} position` }],
        explanation: `You have no open ${intent.market} position to protect.`,
        adjustments,
      };
    }
    if (intent.stopLoss !== undefined) {
      const wrongSide = position.side === 'long' ? intent.stopLoss >= mark : intent.stopLoss <= mark;
      checks.push({
        id: 'stop_side',
        label: 'Stop on the protective side',
        status: wrongSide ? 'block' : 'pass',
        detail: wrongSide
          ? `A ${position.side} stop at ${intent.stopLoss} is on the wrong side of the mark (${mark.toFixed(2)})`
          : `${intent.stopLoss} is ${((Math.abs(mark - intent.stopLoss) / mark) * 100).toFixed(1)}% from mark`,
      });
      if (wrongSide) {
        return {
          verdict: 'block',
          intent,
          checks,
          explanation: `A ${position.side} position cannot be stopped out at ${intent.stopLoss} while mark is ${mark.toFixed(2)}. Use a price ${position.side === 'long' ? 'below' : 'above'} the mark.`,
          adjustments,
        };
      }
    }
    checks.push({ id: 'stop_ok', label: 'Stop update', status: 'pass', detail: 'Attached to the position and to the on-chain ticket' });
    return {
      verdict: 'allow',
      intent,
      checks,
      explanation: intent.stopLoss !== undefined
        ? `Stop moved to ${intent.stopLoss}.`
        : 'Stop removed.',
      adjustments,
    };
  }

  if (intent.kind === 'close') {
    if (!position) {
      return {
        verdict: 'block',
        intent,
        checks: [{ id: 'position_exists', label: 'Open position', status: 'block', detail: `No ${intent.market} position` }],
        explanation: `You have no open ${intent.market} position to close.`,
        adjustments,
      };
    }
    const sizeBase = position.sizeBase * Math.min(Math.max(intent.fraction, 0), 1);
    const fill = ctx.book ? simulateFill(ctx.book, sizeBase, position.side === 'long' ? 'short' : 'long', mark) : undefined;
    checks.push({
      id: 'close_size',
      label: 'Close size',
      status: 'pass',
      detail: `${sizeBase.toFixed(4)} ${intent.market} (${(intent.fraction * 100).toFixed(0)}% of ${position.sizeBase.toFixed(4)})`,
    });
    if (fill && fill.slippageBps > policy.maxSlippageBps) {
      checks.push({
        id: 'slippage',
        label: 'Slippage',
        status: 'warn',
        detail: `${fill.slippageBps.toFixed(0)} bps on the visible book, above the ${policy.maxSlippageBps} bps comfort level`,
      });
    }
    return { verdict: 'allow', intent, checks, explanation: `Close ${(intent.fraction * 100).toFixed(0)}% of the ${intent.market} ${position.side}.`, adjustments };
  }

  // ---- open ---------------------------------------------------------------
  if (intent.kind !== 'open') {
    return infoDecision(intent, 'Nothing to execute.');
  }

  if (!market || market.markPrice <= 0) {
    return {
      verdict: 'block',
      intent,
      checks: [{ id: 'market', label: 'Market available', status: 'block', detail: `No live ${intent.market} market` }],
      explanation: `${intent.market} is not available right now.`,
      adjustments,
    };
  }

  checks.push({
    id: 'market',
    label: 'Market live',
    status: 'pass',
    detail: `${intent.market} ${market.status ?? 'active'} at ${mark.toFixed(2)} (Phoenix ${market.assetClass ?? 'perp'})`,
    data: { mark },
  });

  const venueMax = maxLeverageForSize(Math.abs(intent.sizeBase ?? ((intent.notionalUsd ?? (intent.marginUsd ?? 1) * (intent.leverage ?? policy.maxLeverage)) / market.markPrice)), market);
  const requestedLeverage = intent.leverage ?? (intent.marginUsd && intent.notionalUsd ? intent.notionalUsd / intent.marginUsd : policy.maxLeverage);

  let notional: number | undefined;
  if (intent.sizeBase !== undefined) notional = intent.sizeBase * mark;
  else if (intent.notionalUsd !== undefined) notional = intent.notionalUsd;
  else if (intent.marginUsd !== undefined) notional = intent.marginUsd * requestedLeverage;

  if (!notional || notional <= 0) {    return {
      verdict: 'block',
      intent,
      checks: [{ id: 'size', label: 'Order size', status: 'block', detail: 'No size, notional or margin given' }],
      explanation: 'I need a size: base units, a notional, or a margin amount with leverage.',
      adjustments,
    };
  }

  const initialNotional = notional;
  const marginIntent = intent.marginUsd ?? (intent.leverage ? initialNotional / intent.leverage : undefined);

  // Leverage cap: policy and venue.
  const levCap = Math.min(policy.maxLeverage, venueMax);
  if (requestedLeverage > levCap + 1e-9) {
    const capped = levCap;
    if (intent.marginUsd !== undefined) {
      notional = intent.marginUsd * capped;
      adjustments.push(`Notional reduced to ${usd(notional)} so ${capped}x becomes the effective leverage (asked ${requestedLeverage}x).`);
    } else {
      notional = notional * (capped / requestedLeverage);
      adjustments.push(`Size reduced to keep ${capped}x instead of ${requestedLeverage}x.`);
    }
    checks.push({
      id: 'max_leverage',
      label: `Leverage <= ${policy.maxLeverage}x`,
      status: 'adjusted',
      detail: `Asked ${requestedLeverage}x; venue tier allows ${venueMax}x, policy allows ${policy.maxLeverage}x -> ${capped}x`,
      data: { requested: requestedLeverage, applied: capped, venueMax },
    });
  } else {
    checks.push({
      id: 'max_leverage',
      label: `Leverage <= ${policy.maxLeverage}x`,
      status: 'pass',
      detail: `${requestedLeverage.toFixed(1)}x (venue tier allows ${venueMax}x)`,
      data: { requested: requestedLeverage, applied: requestedLeverage, venueMax },
    });
  }

  let sizeBase = notional / mark;

  // Notional cap.
  if (notional > policy.maxNotionalUsd) {
    const scale = policy.maxNotionalUsd / notional;
    sizeBase *= scale;
    notional = policy.maxNotionalUsd;
    adjustments.push(`Size capped at ${usd(policy.maxNotionalUsd)} notional by policy.`);
    checks.push({
      id: 'notional_cap',
      label: `Notional <= ${usd(policy.maxNotionalUsd)}`,
      status: 'adjusted',
      detail: `Shrunk to ${usd(notional)}`,
      data: { cap: policy.maxNotionalUsd },
    });
  } else {
    checks.push({
      id: 'notional_cap',
      label: `Notional <= ${usd(policy.maxNotionalUsd)}`,
      status: 'pass',
      detail: usd(notional),
      data: { cap: policy.maxNotionalUsd },
    });
  }

  // Position count.
  const isNewMarket = !account.positions.some((p) => p.market === intent.market);
  if (isNewMarket && account.positions.length >= policy.maxOpenPositions) {
    checks.push({
      id: 'position_count',
      label: `Max ${policy.maxOpenPositions} positions`,
      status: 'block',
      detail: `${account.positions.length} already open`,
    });
    return {
      verdict: 'block',
      intent,
      checks,
      explanation: `You already hold ${account.positions.length} positions, the limit you set. Close one first.`,
      adjustments,
    };
  }
  checks.push({
    id: 'position_count',
    label: `Max ${policy.maxOpenPositions} positions`,
    status: 'pass',
    detail: `${account.positions.length} open`,
  });

  // Daily loss guard.
  const equityBefore = accountEquityUsd({ account, marks });
  const dayStart = account.dayStartEquityUsd ?? equityBefore;
  const dayPnlPct = dayStart > 0 ? ((equityBefore - dayStart) / dayStart) * 100 : 0;
  if (dayPnlPct <= -policy.maxDailyLossPct) {
    checks.push({
      id: 'daily_loss',
      label: `Daily loss <= ${policy.maxDailyLossPct}%`,
      status: 'block',
      detail: `Down ${pct(Math.abs(dayPnlPct))} from ${usd(dayStart)}`,
    });
    return {
      verdict: 'block',
      intent,
      checks,
      explanation: `You are down ${pct(Math.abs(dayPnlPct))} today, past the ${policy.maxDailyLossPct}% daily stop. New risk is locked until tomorrow (closing is still allowed).`,
      adjustments,
    };
  }
  checks.push({
    id: 'daily_loss',
    label: `Daily loss <= ${policy.maxDailyLossPct}%`,
    status: 'pass',
    detail: `${dayPnlPct >= 0 ? '+' : ''}${dayPnlPct.toFixed(2)}% today`,
  });

  // Free margin: Phoenix requires notional / tier leverage.
  let freeMargin = equityBefore - marginUsedUsd({ account, marks });
  let marginRequired = positionMarginUsd(sizeBase, mark, market);
  if (marginRequired > freeMargin) {
    if (freeMargin <= 0) {
      checks.push({
        id: 'free_margin',
        label: 'Free margin',
        status: 'block',
        detail: `No free margin (${usd(freeMargin)})`,
      });
      return {
        verdict: 'block',
        intent,
        checks,
        explanation: `No free margin: ${usd(marginUsedUsd({ account, marks }))} of your ${usd(equityBefore)} equity is already committed.`,
        adjustments,
      };
    }
    const scale = freeMargin / marginRequired;
    sizeBase *= scale * 0.999;
    notional = sizeBase * mark;
    marginRequired = positionMarginUsd(sizeBase, mark, market);
    adjustments.push(`Size shrunk to fit the remaining ${usd(freeMargin)} of free margin.`);
    checks.push({
      id: 'free_margin',
      label: 'Free margin',
      status: 'adjusted',
      detail: `Margin required ${usd(marginRequired)} of ${usd(freeMargin)} free`,
      data: { freeMargin, marginRequired },
    });
  } else {
    checks.push({
      id: 'free_margin',
      label: 'Free margin',
      status: 'pass',
      detail: `Needs ${usd(marginRequired)} of ${usd(freeMargin)} free`,
      data: { freeMargin, marginRequired },
    });
  }

  // Stop loss: required by policy, and it has to sit before liquidation.
  let stop = intent.stopLoss;
  if (stop !== undefined) {
    const wrongSide = intent.side === 'long' ? stop >= mark : stop <= mark;
    if (wrongSide) {
      checks.push({
        id: 'stop_side',
        label: 'Stop on the protective side',
        status: 'block',
        detail: `A ${intent.side} stop at ${stop} is on the wrong side of ${mark.toFixed(2)}`,
      });
      return {
        verdict: 'block',
        intent,
        checks,
        explanation: `A ${intent.side} stop must sit ${intent.side === 'long' ? 'below' : 'above'} the mark (${mark.toFixed(2)}).`,
        adjustments,
      };
    }
    checks.push({
      id: 'stop_side',
      label: 'Stop on the protective side',
      status: 'pass',
      detail: `A ${intent.side} stop at ${stop} sits ${intent.side === 'long' ? 'below' : 'above'} the mark (${mark.toFixed(2)})`,
    });
  } else if (policy.requireStopLoss) {
    const distance = mark * (policy.defaultStopDistancePct / 100);
    stop = intent.side === 'long' ? mark - distance : mark + distance;
    adjustments.push(`No stop in the command, so I attached the policy default ${policy.defaultStopDistancePct}% stop at ${stop.toFixed(2)}.`);
    checks.push({
      id: 'stop_required',
      label: 'Stop loss required',
      status: 'adjusted',
      detail: `Auto stop at ${stop.toFixed(2)} (${policy.defaultStopDistancePct}% from mark)`,
    });
  } else {
    checks.push({ id: 'stop_required', label: 'Stop loss', status: 'warn', detail: 'No stop attached (policy allows it)' });
  }

  // Liquidation buffer: the stop must fire before the venue liquidates.
  let liquidation = liquidationPrice({
    side: intent.side,
    sizeBase,
    entryPrice: mark,
    collateralUsd: equityBefore,
    market,
  });
  let bufferPct = liquidationDistancePct(liquidation, mark);
  if (liquidation <= 0) {
    checks.push({
      id: 'liq_buffer',
      label: `Stop ${policy.minStopToLiquidationBufferPct}% before liquidation`,
      status: 'pass',
      detail: 'No liquidation price at this size: collateral covers the whole notional',
    });
  } else if (stop !== undefined) {
    const stopDistance = Math.abs(mark - stop) / mark * 100;
    if (stopDistance + policy.minStopToLiquidationBufferPct > bufferPct) {
      const safeStop = intent.side === 'long'
        ? Math.max(stop, liquidation * (1 + policy.minStopToLiquidationBufferPct / 100))
        : Math.min(stop, liquidation * (1 - policy.minStopToLiquidationBufferPct / 100));
      if ((intent.side === 'long' && safeStop >= mark) || (intent.side === 'short' && safeStop <= mark)) {
        checks.push({
          id: 'liq_buffer',
          label: `Stop ${policy.minStopToLiquidationBufferPct}% before liquidation`,
          status: 'block',
          detail: `Position size leaves no room: liquidation ${liquidation.toFixed(2)}, stop ${stop.toFixed(2)}`,
        });
        return {
          verdict: 'block',
          intent,
          checks,
          explanation: `At ${sizeBase.toFixed(4)} ${intent.market} the liquidation price (${liquidation.toFixed(2)}) is too close to your stop (${stop.toFixed(2)}). Reduce size or widen the stop.`,
          adjustments,
        };
      }
      adjustments.push(`Stop tightened to ${safeStop.toFixed(2)} to keep ${policy.minStopToLiquidationBufferPct}% between the stop and liquidation.`);
      checks.push({
        id: 'liq_buffer',
        label: `Stop ${policy.minStopToLiquidationBufferPct}% before liquidation`,
        status: 'adjusted',
        detail: `Stop ${stop.toFixed(2)} -> ${safeStop.toFixed(2)} (liquidation ${liquidation.toFixed(2)})`,
      });
      stop = safeStop;
    } else {
      checks.push({
        id: 'liq_buffer',
        label: `Stop ${policy.minStopToLiquidationBufferPct}% before liquidation`,
        status: 'pass',
        detail: `Stop ${stop.toFixed(2)}, liquidation ${liquidation.toFixed(2)} (${bufferPct.toFixed(1)}% away)`,
      });
    }
  }

  // Risk per trade at the stop.
  let riskAtStop = stop !== undefined
    ? Math.abs(mark - stop) * sizeBase + takerFeeUsd(market, notional) * 2
    : takerFeeUsd(market, notional) * 2;
  let riskPctEquity = equityBefore > 0 ? (riskAtStop / equityBefore) * 100 : 100;

  if (riskPctEquity > policy.maxRiskPerTradePct) {
    const scale = (policy.maxRiskPerTradePct / riskPctEquity) * 0.995;
    sizeBase *= scale;
    notional = sizeBase * mark;
    marginRequired = positionMarginUsd(sizeBase, mark, market);
    riskAtStop = Math.abs(mark - (stop ?? mark)) * sizeBase + takerFeeUsd(market, notional) * 2;
    riskPctEquity = equityBefore > 0 ? (riskAtStop / equityBefore) * 100 : 100;
    liquidation = liquidationPrice({ side: intent.side, sizeBase, entryPrice: mark, collateralUsd: equityBefore, market });
    bufferPct = liquidationDistancePct(liquidation, mark);
    adjustments.push(`Size cut to ${sizeBase.toFixed(4)} ${intent.market} so the stop risks ${pct(riskPctEquity)} of equity, under your ${policy.maxRiskPerTradePct}% limit.`);
    checks.push({
      id: 'risk_per_trade',
      label: `Risk at stop <= ${policy.maxRiskPerTradePct}%`,
      status: 'adjusted',
      detail: `Scaled to risk ${usd(riskAtStop)} (${pct(riskPctEquity)})`,
      data: { riskAtStop, riskPctEquity },
    });
  } else {
    checks.push({
      id: 'risk_per_trade',
      label: `Risk at stop <= ${policy.maxRiskPerTradePct}%`,
      status: 'pass',
      detail: `Risk ${usd(riskAtStop)} (${pct(riskPctEquity)})`,
      data: { riskAtStop, riskPctEquity },
    });
  }

  // Slippage on the live book.
  if (ctx.book && ctx.book.length) {
    const fill = simulateFill(ctx.book, sizeBase, intent.side, mark);
    if (fill.slippageBps > policy.maxSlippageBps * 3) {
      checks.push({
        id: 'slippage',
        label: `Slippage <= ${policy.maxSlippageBps} bps`,
        status: 'block',
        detail: `${fill.slippageBps.toFixed(0)} bps on the visible book - too thin to fill`,
      });
      return {
        verdict: 'block',
        intent,
        checks,
        explanation: `The book cannot absorb ${sizeBase.toFixed(3)} ${intent.market} without ${fill.slippageBps.toFixed(0)} bps of slippage. Split the order.`,
        adjustments,
      };
    }
    checks.push({
      id: 'slippage',
      label: `Slippage <= ${policy.maxSlippageBps} bps`,
      status: fill.slippageBps > policy.maxSlippageBps ? 'warn' : 'pass',
      detail: `${fill.slippageBps.toFixed(0)} bps at ${fill.avgPrice.toFixed(2)} for ${fill.filledBase.toFixed(3)} ${intent.market}`,
      data: { slippageBps: fill.slippageBps },
    });
  }

  const executionIntent: Intent = intent;

  const appliedLeverage = marginIntent
    ? notional / marginIntent
    : marginRequired > 0
      ? notional / marginRequired
      : 0;

  const metrics: RiskMetrics = {
    markPrice: mark,
    notionalUsd: notional,
    leverage: appliedLeverage,
    marginRequiredUsd: marginRequired,
    liquidationPrice: liquidation,
    liquidationDistancePct: bufferPct,
    riskAtStopUsd: riskAtStop,
    riskAtStopPctEquity: riskPctEquity,
    feeEstimateUsd: takerFeeUsd(market, notional),
    maxLeverageForSize: maxLeverageForSize(sizeBase, market),
  };

  const finalIntent = {
    ...(executionIntent as Record<string, unknown>),
    sizeBase: Number(sizeBase.toFixed(9)),
    notionalUsd: notional,
    ...(stop !== undefined ? { stopLoss: Number(stop.toFixed(6)) } : {}),
  } as Intent;

  const verdict = adjustments.length ? 'adjust' : 'allow';
  const liqSentence = liquidation <= 0
    ? 'No liquidation price at this size: the escrowed collateral covers the whole notional.'
    : bufferPct > 90
      ? `Liquidation ${liquidation.toFixed(2)} - effectively out of reach at this size (${bufferPct.toFixed(0)}% away).`
      : `Liquidation ${liquidation.toFixed(2)} (${bufferPct.toFixed(1)}% away).`;
  const parts = [
    `${intent.side === 'long' ? 'Long' : 'Short'} ${sizeBase.toFixed(4)} ${intent.market} — ${usd(notional)} notional at ${appliedLeverage.toFixed(1)}x (venue requires ${usd(marginRequired)} initial margin).`,
    stop !== undefined ? `Stop ${stop.toFixed(2)}: max loss ${usd(riskAtStop)} (${pct(riskPctEquity)} of equity).` : 'No stop attached.',
    liqSentence,
    adjustments.length ? `Adjusted: ${adjustments.join(' ')}` : 'All hard limits pass.',
  ];

  return { verdict, intent: finalIntent, checks, metrics, explanation: parts.join(' '), adjustments };
}

/** Recompute the dashboard summary from account + live marks. */
export function summariseAccount(
  account: AccountState,
  marks: Record<string, number>,
  markets: Record<string, MarketSpec>,
  policy: RiskPolicy,
): {
  collateralUsd: number;
  equityUsd: number;
  unrealisedPnlUsd: number;
  marginUsedUsd: number;
  freeMarginUsd: number;
  exposureUsd: number;
  leverage: number;
  dayPnlPct: number;
} {
  const uPnl = account.positions.reduce((s, p) => s + unrealisedPnl(p, marks[p.market] ?? p.entryPrice), 0);
  const equity = account.collateralUsd + (account.realisedPnlUsd ?? 0) + uPnl;
  const used = account.positions.reduce((s, p) => s + p.marginUsd, 0);
  const exposure = account.positions.reduce((s, p) => s + Math.abs(notionalUsd(p.sizeBase, marks[p.market] ?? p.entryPrice)), 0);
  const dayStart = account.dayStartEquityUsd ?? equity;
  return {
    collateralUsd: account.collateralUsd,
    equityUsd: equity,
    unrealisedPnlUsd: uPnl,
    marginUsedUsd: used,
    freeMarginUsd: equity - used,
    exposureUsd: exposure,
    leverage: equity > 0 ? exposure / equity : 0,
    dayPnlPct: dayStart > 0 ? ((equity - dayStart) / dayStart) * 100 : 0,
  };
}

export function positionLiquidation(
  position: { side: 'long' | 'short'; sizeBase: number; entryPrice: number },
  equity: number,
  market: MarketSpec,
): number {
  return liquidationPrice({
    side: position.side,
    sizeBase: position.sizeBase,
    entryPrice: position.entryPrice,
    collateralUsd: equity,
    market,
  });
}
