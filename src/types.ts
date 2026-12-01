/**
 * Core domain types for Perp Copilot.
 *
 * Everything the agent does is expressed as an Intent (what the user asked for),
 * a Decision (what the risk engine allowed), and an Execution (what actually
 * happened on the paper book and on-chain attestation).
 */

export type Side = 'long' | 'short';
export type OrderType = 'market' | 'limit';

export type MarketSpec = {
  symbol: string;
  marketPubkey?: string;
  /** price increment in ticks; tickSize=100 means 0.01 USD when price is in ticks */
  tickSize: number;
  /** base lots -> human units (10^decimals) */
  baseLotsDecimals: number;
  takerFee: number;
  makerFee: number;
  leverageTiers: { maxLeverage: number; maxSizeBaseLots: number; limitOrderRiskFactor?: number }[];
  markPrice: number;
  bestBid?: number;
  bestAsk?: number;
  status?: string;
  assetClass?: string;
};

export type Position = {
  market: string;
  side: Side;
  /** human units, always > 0 */
  sizeBase: number;
  entryPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  openedAt: string;
  /** realised funding paid by this position (negative = received) */
  fundingUsd: number;
  /** margin this position is holding, computed with Phoenix tier math */
  marginUsd: number;
  /** leverage the user asked for at open time (for display) */
  requestedLeverage?: number;
};

export type Fill = {
  ts: string;
  market: string;
  side: Side;
  action: 'open' | 'increase' | 'reduce' | 'close';
  sizeBase: number;
  price: number;
  feeUsd: number;
  slippageBps?: number;
  tx?: string;
};

export type AccountState = {
  /** USDC collateral that is actually escrowed on-chain (vault) in the local/devnet ledger */
  collateralUsd: number;
  /** realised trading PnL, fees and funding since inception */
  realisedPnlUsd: number;
  positions: Position[];
  fills: Fill[];
  /** first equity reading of the UTC day, used for max daily loss */
  dayStartEquityUsd?: number;
  dayKey?: string;
};

export type OpenIntent = {
  kind: 'open';
  market: string;
  side: Side;
  orderType: OrderType;
  limitPrice?: number;
  /** the user may specify any two of: base size, notional, margin, leverage */
  sizeBase?: number;
  notionalUsd?: number;
  marginUsd?: number;
  leverage?: number;
  stopLoss?: number;
  takeProfit?: number;
};

export type CloseIntent = {
  kind: 'close';
  market: string;
  /** 1 = full close */
  fraction: number;
  orderType: OrderType;
};

export type StopIntent = {
  kind: 'set_stop';
  market: string;
  stopLoss?: number;
  takeProfit?: number;
  /** clear the existing stop */
  clear?: boolean;
};

export type DepositIntent = { kind: 'deposit'; amountUsd: number };
export type WithdrawIntent = { kind: 'withdraw'; amountUsd: number };
export type StatusIntent = { kind: 'status'; market?: string };
export type PolicyIntent = {
  kind: 'set_policy';
  maxLeverage?: number;
  maxNotionalUsd?: number;
  maxRiskPerTradePct?: number;
  requireStopLoss?: boolean;
};
export type UnknownIntent = { kind: 'unknown'; raw: string; reason: string };

export type Intent =
  | OpenIntent
  | CloseIntent
  | StopIntent
  | DepositIntent
  | WithdrawIntent
  | StatusIntent
  | PolicyIntent
  | UnknownIntent;

export type ParseResult = {
  intent: Intent;
  /** every slot the parser filled, so a reviewer can audit the language -> order mapping */
  trace: string[];
  confidence: number;
};

export type CheckStatus = 'pass' | 'adjusted' | 'block' | 'warn';

export type RiskCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  /** numbers behind the check, shown in the dashboard */
  data?: Record<string, number | string | boolean>;
};

export type RiskMetrics = {
  markPrice: number;
  notionalUsd: number;
  leverage: number;
  marginRequiredUsd: number;
  liquidationPrice: number;
  liquidationDistancePct: number;
  /** USD lost if the stop is hit */
  riskAtStopUsd: number;
  riskAtStopPctEquity: number;
  feeEstimateUsd: number;
  maxLeverageForSize: number;
};

export type Decision = {
  verdict: 'allow' | 'adjust' | 'block' | 'info';
  intent: Intent;
  checks: RiskCheck[];
  metrics?: RiskMetrics;
  /** plain-language explanation the agent shows the user */
  explanation: string;
  adjustments: string[];
};

export type ExecutionResult = {
  ok: boolean;
  fills: Fill[];
  tx?: string;
  attestationTx?: string;
  message: string;
  error?: string;
};

export type AgentTurn = {
  id: string;
  ts: string;
  userText: string;
  parse: ParseResult;
  decision: Decision;
  execution?: ExecutionResult;
  accountAfter?: AccountStateSummary;
  latencyMs: number;
};

export type AccountStateSummary = {
  collateralUsd: number;
  equityUsd: number;
  unrealisedPnlUsd: number;
  marginUsedUsd: number;
  freeMarginUsd: number;
  exposureUsd: number;
  leverage: number;
  dayPnlPct: number;
  positions: {
    market: string;
    side: Side;
    sizeBase: number;
    entryPrice: number;
    markPrice: number;
    uPnlUsd: number;
    liquidationPrice: number;
    liquidationDistancePct: number;
    marginUsd: number;
    stopLoss?: number;
    takeProfit?: number;
  }[];
  markPrices: Record<string, number>;
  policy: RiskPolicy;
  cluster: string;
  attestedOnChain: number;
  demoShock?: number;
  lastAttestation?: { tx: string; ts: string; summary: string };
};

export type RiskPolicy = {
  maxLeverage: number;
  maxNotionalUsd: number;
  maxRiskPerTradePct: number;
  maxDailyLossPct: number;
  maxOpenPositions: number;
  requireStopLoss: boolean;
  /** minimum distance between the stop and the liquidation price, in % of mark */
  minStopToLiquidationBufferPct: number;
  maxSlippageBps: number;
  mode: 'enforce' | 'advisory';
  /** used when the user gives no stop and the policy requires one */
  defaultStopDistancePct: number;
};
