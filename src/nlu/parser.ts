/**
 * Natural-language -> structured intent.
 *
 * Deliberately deterministic and inspectable: every slot the parser fills is
 * recorded in `trace`, so the dashboard can show *why* a sentence became an
 * order. An LLM can sit in front of this (see README "Pluggable parser"), but
 * the risk engine never sees unparsed text.
 */

import type { Intent, ParseResult, Side } from '../types.js';

export type ParseContext = {
  markets: string[];
  markPrices?: Record<string, number>;
};

const NUM = String.raw`\d+(?:[.,]\d+)?`;

const OPEN_VERBS = [
  'long',
  'short',
  'buy',
  'sell',
  'open',
  'go long',
  'go short',
  '開多',
  '开多',
  '做多',
  '開空',
  '开空',
  '做空',
  '買入',
  '买入',
  '賣出',
  '卖出',
  '開倉',
  '开仓',
];

const CLOSE_VERBS = ['close', 'exit', 'flatten', 'reduce', 'take profit on', '平倉', '平仓', '平掉', '出場', '出场', '減倉', '减仓', '止盈平'];

const STOP_VERBS = ['stop', 'stop-loss', 'stop loss', 'sl', '止損', '止损', '停損'];

const STATUS_VERBS = ['status', 'portfolio', 'positions', 'position', 'show', 'what is my', "what's my", '持倉', '持仓', '倉位', '仓位', '狀態', '状态', '查一下', '查看'];

const DEPOSIT_VERBS = ['deposit', 'fund', 'top up', '入金', '充值', '存入', '存款'];
const WITHDRAW_VERBS = ['withdraw', 'take out', '出金', '提領', '提领', '提取'];
const POLICY_VERBS = ['max leverage', 'policy', 'risk limit', '最大槓桿', '最大杠杆', '風控', '风控'];

function toHalfWidth(input: string): string {
  return input
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/[，、；：]/g, ' ')
    .replace(/[。！？]/g, ' ');
}

function parseNumber(raw: string): number {
  return Number(raw.replace(',', ''));
}

function has(text: string, words: string[]): string | undefined {
  for (const w of words) {
    if (text.includes(w)) return w;
  }
  return undefined;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Returns the first market symbol mentioned, matched case-insensitively on token boundaries. */
export function detectMarket(text: string, markets: string[]): string | undefined {
  const upper = text.toUpperCase();
  let best: { symbol: string; index: number } | undefined;
  for (const m of markets) {
    const symbol = m.toUpperCase();
    const re = new RegExp(`(^|[^A-Z0-9])${escapeRe(symbol)}([^A-Z0-9]|$)`);
    const match = re.exec(upper);
    if (match) {
      const index = match.index + match[1].length;
      if (!best || index < best.index) best = { symbol, index };
    }
  }
  return best?.symbol;
}

type AmountSlot = {
  value: number;
  unit: 'base' | 'usd' | 'leverage';
  index: number;
  raw: string;
};

function extractAmounts(text: string, symbol: string | undefined): AmountSlot[] {
  const slots: AmountSlot[] = [];
  const sym = symbol ? escapeRe(symbol.toLowerCase()) : null;
  const lower = text.toLowerCase();

  // leverage: 3x / 3x / 3 倍
  for (const m of lower.matchAll(new RegExp(`(${NUM})\\s*(?:x|×|倍)(?![a-z])`, 'g'))) {
    slots.push({ value: parseNumber(m[1]), unit: 'leverage', index: m.index ?? 0, raw: m[0] });
  }

  // usd amounts: $200 / 200 usd / 200 usdc / 200 美金 / 200 刀 / 200 美元
  for (const m of lower.matchAll(new RegExp(`(\\$)\\s*(${NUM})|(${NUM})\\s*(usd|usdc|u\\$|美金|美元|刀|塊美金)`, 'g'))) {
    const value = parseNumber(m[2] ?? m[3]);
    slots.push({ value, unit: 'usd', index: m.index ?? 0, raw: m[0].trim() });
  }

  // base units tied to the market symbol: 5 SOL / 0.5 sol
  if (sym) {
    for (const m of lower.matchAll(new RegExp(`(${NUM})\\s*(?:${sym})(?:\\b|$)`, 'g'))) {
      const value = parseNumber(m[1]);
      // "5 SOL" inside "5 SOL-PERP" is fine; do not treat "5000 USDC" as base
      slots.push({ value, unit: 'base', index: m.index ?? 0, raw: m[0].trim() });
    }
  }

  // Chinese counters used as base size: "3 顆 SOL" / "3 個 SOL" / "三手"
  if (!slots.some((s) => s.unit === 'base')) {
    for (const m of lower.matchAll(new RegExp(`(${NUM})\\s*(?:顆|颗|个|個|枚|手)`, 'g'))) {
      slots.push({ value: parseNumber(m[1]), unit: 'base', index: m.index ?? 0, raw: m[0].trim() });
    }
  }

  slots.sort((a, b) => a.index - b.index);
  return slots;
}

function extractPrice(text: string, keywords: string[]): number | undefined {
  for (const k of keywords) {
    const re = new RegExp(`${escapeRe(k)}\\D{0,14}(${NUM})`, 'i');
    const m = re.exec(text);
    if (m) return parseNumber(m[1]);
  }
  return undefined;
}

function extractFraction(text: string): number | undefined {
  const pct = new RegExp(`(${NUM})\\s*%`).exec(text);
  if (pct) return Math.min(1, parseNumber(pct[1]) / 100);

  if (/(half|一半|半數|半数)/i.test(text)) return 0.5;
  if (/(all|everything|full|全部|全部平|全平|整筆|整笔)/i.test(text)) return 1;
  const frac = new RegExp(`(${NUM})\\s*/\\s*(${NUM})`).exec(text);
  if (frac) {
    const a = parseNumber(frac[1]);
    const b = parseNumber(frac[2]);
    if (b > 0) return Math.min(1, a / b);
  }
  return undefined;
}

export function parseCommand(input: string, ctx: ParseContext): ParseResult {
  const trace: string[] = [];
  const text = ` ${toHalfWidth(input).trim()} `;
  const lower = text.toLowerCase();

  const market = detectMarket(text, ctx.markets);
  const openVerb = has(lower, OPEN_VERBS);
  const closeVerb = has(lower, CLOSE_VERBS);
  const stopVerb = has(lower, STOP_VERBS);
  const statusVerb = has(lower, STATUS_VERBS);
  const depositVerb = has(lower, DEPOSIT_VERBS);
  const withdrawVerb = has(lower, WITHDRAW_VERBS);
  const policyVerb = has(lower, POLICY_VERBS);

  const explicitOpen = /(^|\s)(open|buy|sell)\b|開多|开多|做多|開空|开空|做空|買入|买入|賣出|卖出/.test(lower);
  const closeWins = Boolean(closeVerb) && !explicitOpen;
  const probeAmounts = market ? extractAmounts(text, market) : [];
  const hasSizing = probeAmounts.some((a) => a.unit === 'leverage' || a.unit === 'usd' || a.unit === 'base');

  const unknown = (reason: string): ParseResult => ({
    intent: { kind: 'unknown', raw: input, reason },
    trace: [...trace, reason],
    confidence: 0,
  });

  if (!text.trim()) return unknown('Empty command.');

  // --- policy ---------------------------------------------------------------
  if (policyVerb && !closeVerb && !openVerb) {
    const lev = new RegExp(`(?:max(?:imum)?\\s+leverage|最大槓桿|最大杠杆)\\D{0,10}(${NUM})`).exec(lower);
    const notional = new RegExp(`(?:max(?:imum)?\\s+notional|最大倉位|最大仓位)\\D{0,10}(${NUM})`).exec(lower);
    if (lev || notional) {
      trace.push(`policy keyword "${policyVerb}"`);
      return {
        intent: {
          kind: 'set_policy',
          maxLeverage: lev ? parseNumber(lev[1]) : undefined,
          maxNotionalUsd: notional ? parseNumber(notional[1]) : undefined,
        },
        trace,
        confidence: 0.9,
      };
    }
  }

  // --- collateral -----------------------------------------------------------
  if (depositVerb || withdrawVerb) {
    const amounts = extractAmounts(text, market).filter((a) => a.unit === 'usd');
    if (!amounts.length) return unknown('Collateral amount missing (e.g. "deposit 500 USDC").');
    trace.push(`${depositVerb ? 'deposit' : 'withdraw'} verb "${depositVerb ?? withdrawVerb}"`);
    trace.push(`amount ${amounts[0].value} USDC`);
    return {
      intent: { kind: depositVerb ? 'deposit' : 'withdraw', amountUsd: amounts[0].value },
      trace,
      confidence: 0.95,
    };
  }

  // --- close ---------------------------------------------------------------
  if (closeWins) {
    if (!market) return unknown('Which market should I close? e.g. "close half of SOL".');
    const fraction = extractFraction(text) ?? 1;
    trace.push(`close verb "${closeVerb}"`);
    trace.push(`market ${market}`);
    trace.push(fraction === 1 ? 'fraction 100% (full close)' : `fraction ${(fraction * 100).toFixed(0)}%`);
    return {
      intent: { kind: 'close', market, fraction, orderType: 'market' },
      trace,
      confidence: 0.95,
    };
  }

  // --- stop management (only when no open verb) ----------------------------
  if (stopVerb && !explicitOpen && !hasSizing) {
    if (!market) return unknown('Which market should the stop apply to?');
    const stop = extractPrice(text, ['stop-loss', 'stop loss', 'stop', '止損', '止损', '停損']);
    const target = extractPrice(text, ['take-profit', 'take profit', 'target', 'tp', '止盈']);
    if (!stop && !target && !/(cancel|remove|clear|取消|移除|撤)/i.test(text)) {
      return unknown('Stop price missing (e.g. "move my SOL stop to 70").');
    }
    const clear = /(cancel|remove|clear|delete|取消|移除|撤銷|撤销|撤)/i.test(lower);
    trace.push(`stop verb "${stopVerb}"`);
    trace.push(`market ${market}`);
    if (stop) trace.push(`stop price ${stop}`);
    if (target) trace.push(`take profit ${target}`);
    if (clear) trace.push('clear existing stop');
    return {
      intent: { kind: 'set_stop', market, stopLoss: stop, takeProfit: target, clear },
      trace,
      confidence: 0.9,
    };
  }

  // --- open ---------------------------------------------------------------
  if (openVerb || (market && hasSizing)) {
    if (!market) return unknown('Which market? e.g. "long SOL 5 SOL at 3x".');
    const side: Side =
      /(short|sell|開空|开空|做空|賣出|卖出)/i.test(lower) ? 'short' : 'long';
    trace.push(openVerb ? `open verb "${openVerb}" -> ${side}` : `no verb, sizing present -> default ${side}`);

    const amounts = extractAmounts(text, market);
    const leverage = amounts.find((a) => a.unit === 'leverage')?.value;
    const usd = amounts.find((a) => a.unit === 'usd')?.value;
    const base = amounts.find((a) => a.unit === 'base')?.value;

    const stop = extractPrice(text, ['stop-loss', 'stop loss', 'stop', 'sl', '止損', '止损', '停損']);
    const target = extractPrice(text, ['take-profit', 'take profit', 'target', 'tp', '止盈']);
    const limit = extractPrice(text, ['limit', '限價', '限价']);

    // Distinguish "margin $200" from "notional $1000"
    const marginWord = /(margin|抵押|保證金|保证金)/i.test(lower);
    const notionalWord = /(notional|名目|倉位價值|仓位价值|部位)/i.test(lower);

    let marginUsd: number | undefined;
    let notionalUsd: number | undefined;
    if (usd !== undefined) {
      if (notionalWord && !marginWord) notionalUsd = usd;
      else if (marginWord || leverage !== undefined) marginUsd = usd;
      else notionalUsd = usd;
    }

    if (leverage !== undefined) trace.push(`leverage ${leverage}x`);
    if (usd !== undefined) trace.push(`usd amount ${usd} -> ${marginUsd !== undefined ? 'margin' : 'notional'}`);
    if (base !== undefined) trace.push(`base size ${base} ${market}`);
    if (stop !== undefined) trace.push(`stop ${stop}`);
    if (limit !== undefined) trace.push(`limit price ${limit}`);

    if (base === undefined && usd === undefined) {
      return unknown('Size missing: give base units (5 SOL), notional ($1000) or margin ($200) plus leverage.');
    }

    const intent: Intent = {
      kind: 'open',
      market,
      side,
      orderType: limit !== undefined ? 'limit' : 'market',
      limitPrice: limit,
      sizeBase: base,
      notionalUsd,
      marginUsd,
      leverage,
      stopLoss: stop,
      takeProfit: target,
    };
    return { intent, trace, confidence: 0.95 };
  }

  // --- status --------------------------------------------------------------
  if (statusVerb) {
    trace.push(`status verb "${statusVerb}"`);
    return { intent: { kind: 'status', market }, trace, confidence: 0.85 };
  }

  return unknown('I could not map that to an order, a stop, a close, or a status check.');
}
