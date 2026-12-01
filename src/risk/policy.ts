import type { RiskPolicy } from '../types.js';

/**
 * Default hard limits. These are the numbers the agent is *not* allowed to
 * cross, no matter how the sentence was phrased. The dashboard shows them and
 * the user can tighten them in plain language ("max leverage 3").
 */
export const DEFAULT_POLICY: RiskPolicy = {
  maxLeverage: 5,
  maxNotionalUsd: 3_000,
  maxRiskPerTradePct: 1.5,
  maxDailyLossPct: 5,
  maxOpenPositions: 3,
  requireStopLoss: true,
  minStopToLiquidationBufferPct: 8,
  maxSlippageBps: 60,
  mode: 'enforce',
  defaultStopDistancePct: 3,
};

export function mergePolicy(base: RiskPolicy, patch: Partial<RiskPolicy>): RiskPolicy {
  const next = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    (next as Record<string, unknown>)[key] = value;
  }
  return next;
}

export function validatePolicy(p: RiskPolicy): string[] {
  const errors: string[] = [];
  if (p.maxLeverage < 1 || p.maxLeverage > 50) errors.push('maxLeverage must be between 1 and 50');
  if (p.maxNotionalUsd <= 0) errors.push('maxNotionalUsd must be positive');
  if (p.maxRiskPerTradePct <= 0 || p.maxRiskPerTradePct > 100) errors.push('maxRiskPerTradePct must be in (0, 100]');
  if (p.maxOpenPositions < 1) errors.push('maxOpenPositions must be at least 1');
  if (p.defaultStopDistancePct <= 0) errors.push('defaultStopDistancePct must be positive');
  return errors;
}
