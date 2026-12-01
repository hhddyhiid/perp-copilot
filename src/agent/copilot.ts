/**
 * The copilot loop: sentence -> intent -> hard risk decision -> execution ->
 * on-chain attestation -> dashboard state.
 */

import { randomUUID } from 'node:crypto';
import type {
  AccountState,
  AccountStateSummary,
  AgentTurn,
  Decision,
  Intent,
  MarketSpec,
  RiskPolicy,
} from '../types.js';
import { parseCommand } from '../nlu/parser.js';
import { DEFAULT_POLICY, mergePolicy, validatePolicy } from '../risk/policy.js';
import { evaluate, positionLiquidation, summariseAccount, accountEquityUsd } from '../risk/engine.js';
import { MarketStore } from '../market/phoenix.js';
import { Store } from '../state/store.js';
import { clearStop, closePosition, openPosition, setStop, triggeredExits } from '../broker/paper.js';
import { OnChainLedger, hashIntent, type AttestationRecord } from '../chain/ledger.js';
import { buildPhoenixOrder, type PhoenixOrder } from '../exec/phoenixOrders.js';

export type CopilotOptions = {
  store: Store;
  markets: MarketStore;
  ledger?: OnChainLedger;
  cluster: string;
  policy?: RiskPolicy;
};

export class Copilot {
  private account: AccountState;
  private policy: RiskPolicy;
  private lastPhoenixOrder?: PhoenixOrder;
  private events: { ts: string; kind: string; text: string; tx?: string }[] = [];

  constructor(private readonly opts: CopilotOptions) {
    this.account = opts.store.loadAccount();
    this.policy = opts.policy ?? DEFAULT_POLICY;
    // Without a chain to escrow into, start the paper book with a clearly
    // labelled balance so the product can be tried in one command.
    if (!opts.ledger && this.account.collateralUsd === 0) {
      const seed = Number(process.env.PAPER_BALANCE ?? 2_500);
      if (seed > 0) {
        this.account.collateralUsd = seed;
        this.account.dayStartEquityUsd = seed;
        opts.store.saveAccount(this.account);
      }
    }
  }

  get currentPolicy(): RiskPolicy {
    return this.policy;
  }

  get accountState(): AccountState {
    return this.account;
  }

  get recentEvents() {
    return this.events.slice(-20).reverse();
  }

  private lastMarketError?: string;

  private async refresh(): Promise<void> {
    try {
      await this.opts.markets.refresh();
      this.lastMarketError = undefined;
    } catch (err) {
      this.lastMarketError = (err as Error).message;
      this.pushEvent('market-error', `Phoenix market data unavailable: ${this.lastMarketError}`);
    }
  }

  private marketFor(symbol: string): MarketSpec | undefined {
    return this.opts.markets.get(symbol);
  }

  private ensureDay(): void {
    const dayKey = new Date().toISOString().slice(0, 10);
    const equity = accountEquityUsd({ account: this.account, marks: this.opts.markets.marks() });
    if (this.account.dayKey !== dayKey) {
      this.account.dayKey = dayKey;
      this.account.dayStartEquityUsd = equity;
    }
    // A fresh account (equity 0 at start of day) takes its baseline from the
    // first funded point, so a deposit never shows up as profit.
    if (!this.account.dayStartEquityUsd && equity > 0) {
      this.account.dayStartEquityUsd = equity;
    }
  }

  summary(): AccountStateSummary {
    const marks = this.opts.markets.marks();
    const s = summariseAccount(this.account, marks, Object.fromEntries(this.opts.markets.all().map((m) => [m.symbol, m])), this.policy);
    const attestations = this.opts.store.readJsonl<AttestationRecord>('attestations.jsonl');
    const positions = this.account.positions.map((p) => {
      const market = this.marketFor(p.market);
      const mark = marks[p.market] ?? p.entryPrice;
      const liq = market
        ? positionLiquidation({ side: p.side, sizeBase: p.sizeBase, entryPrice: p.entryPrice }, s.equityUsd, market)
        : 0;
      return {
        market: p.market,
        side: p.side,
        sizeBase: p.sizeBase,
        entryPrice: p.entryPrice,
        markPrice: mark,
        uPnlUsd: (mark - p.entryPrice) * p.sizeBase * (p.side === 'long' ? 1 : -1),
        liquidationPrice: liq,
        liquidationDistancePct: mark > 0 ? (Math.abs(mark - liq) / mark) * 100 : 0,
        marginUsd: p.marginUsd,
        stopLoss: p.stopLoss,
        takeProfit: p.takeProfit,
      };
    });
    const last = attestations[attestations.length - 1];
    return {
      ...s,
      positions,
      markPrices: marks,
      policy: this.policy,
      cluster: this.opts.cluster,
      attestedOnChain: attestations.length,
      demoShock: this.opts.markets.shock || undefined,
      lastAttestation: last ? { tx: last.tx, ts: last.ts, summary: last.memo } : undefined,
    };
  }

  private pushEvent(kind: string, text: string, tx?: string): void {
    this.events.push({ ts: new Date().toISOString(), kind, text, tx });
    if (this.events.length > 200) this.events.shift();
  }

  async refreshMarkets(): Promise<void> {
    await this.refresh();
  }

  /** Runs stop / take-profit checks against the live marks; used by the server timer. */
  async tick(): Promise<{ market: string; reason: 'stop' | 'take_profit'; fill?: number; tx?: string }[]> {
    await this.refresh();
    const marks = this.opts.markets.marks();
    const hits = triggeredExits(this.account, marks);
    const done: { market: string; reason: 'stop' | 'take_profit'; fill?: number; tx?: string }[] = [];
    for (const hit of hits) {
      const market = this.marketFor(hit.market);
      if (!market) continue;
      const position = this.account.positions.find((p) => p.market === hit.market)!;
      // Closing a long sells into bids; closing a short buys from asks. On a
      // simulated shock the book is stale, so the exit prices at the shocked mark.
      const levels = this.opts.markets.shock
        ? undefined
        : await this.opts.markets.levelsFor(hit.market, position.side === 'long' ? 'short' : 'long');
      const { account, fill } = closePosition(this.account, market, 1, levels);
      this.account = account;
      this.account.positions = this.account.positions.filter((p) => p.market !== hit.market || p.sizeBase > 1e-9);
      const attestation = await this.attest('auto_exit', {
        market: hit.market,
        side: position.side,
        sizeBase: fill.sizeBase,
        notionalUsd: fill.sizeBase * fill.price,
        leverage: position.requestedLeverage ?? 0,
        riskPctEquity: 0,
        stopLoss: position.stopLoss,
        verdict: hit.reason,
        intentHash: hashIntent({ reason: hit.reason, fill, stop: position.stopLoss }),
      });
      this.opts.store.saveAccount(this.account);
      this.pushEvent('exit', `${hit.reason === 'stop' ? 'Stop' : 'Target'} hit on ${hit.market}: closed at ${fill.price.toFixed(2)}`, attestation?.tx);
      done.push({ market: hit.market, reason: hit.reason, fill: fill.price, tx: attestation?.tx });
    }
    return done;
  }

  private async attest(kind: string, payload: Parameters<OnChainLedger['attest']>[0]): Promise<AttestationRecord | undefined> {
    if (!this.opts.ledger) {
      this.pushEvent('attest-skip', `${kind}: no on-chain ledger configured`);
      return undefined;
    }
    try {
      const record = await this.opts.ledger.attest(payload);
      this.opts.store.appendJsonl('attestations.jsonl', { ...record, kind });
      this.pushEvent('attest', `${kind}: ${record.memo}`, record.tx);
      return record;
    } catch (err) {
      this.pushEvent('attest-error', `${kind}: attestation failed (${(err as Error).message})`);
      return undefined;
    }
  }

  /** Dry run: parse and decide, execute nothing, store nothing. */
  async preview(text: string): Promise<{ parse: ReturnType<typeof parseCommand>; decision: Decision }> {
    await this.refresh();
    const available = this.opts.markets.symbolsAvailable();
    const parse = parseCommand(text, { markets: available.length ? available : ['SOL', 'BTC', 'ETH'], markPrices: this.opts.markets.marks() });
    const intent = parse.intent;
    const symbol: string = ('market' in intent ? intent.market : undefined) ?? 'SOL';
    const market = this.marketFor(symbol) ?? (this.opts.markets.all()[0] as MarketSpec);
    const decision = evaluate(intent, {
      market,
      account: this.account,
      policy: this.policy,
      marks: this.opts.markets.marks(),
      book: 'side' in intent ? await this.opts.markets.levelsFor(symbol, intent.side) : undefined,
    });
    return { parse, decision };
  }

  async handle(text: string): Promise<AgentTurn> {
    const started = Date.now();
    await this.refresh();
    this.ensureDay();

    const available = this.opts.markets.symbolsAvailable();
    const parse = parseCommand(text, { markets: available.length ? available : ['SOL', 'BTC', 'ETH'], markPrices: this.opts.markets.marks() });
    const intent = parse.intent;

    if (intent.kind === 'set_policy') {
      const patch: Partial<RiskPolicy> = {};
      if (intent.maxLeverage !== undefined) patch.maxLeverage = intent.maxLeverage;
      if (intent.maxNotionalUsd !== undefined) patch.maxNotionalUsd = intent.maxNotionalUsd;
      const next = mergePolicy(this.policy, patch);
      const errors = validatePolicy(next);
      const decision: Decision = errors.length
        ? { verdict: 'block', intent, checks: [{ id: 'policy', label: 'Policy', status: 'block', detail: errors.join('; ') }], explanation: `I cannot apply that: ${errors.join('; ')}`, adjustments: [] }
        : { verdict: 'allow', intent, checks: [{ id: 'policy', label: 'Policy updated', status: 'pass', detail: JSON.stringify(patch) }], explanation: `Policy updated: ${JSON.stringify(patch)}`, adjustments: [] };
      if (decision.verdict === 'allow') this.policy = next;
      return this.finishTurn(started, text, parse, decision);
    }

    if (intent.kind === 'status' || intent.kind === 'unknown') {
      const market = intent.kind === 'status' ? this.marketFor(intent.market ?? 'SOL') : undefined;
      const decision = intent.kind === 'unknown'
        ? evaluate(intent, { market: market ?? (this.opts.markets.all()[0] as MarketSpec), account: this.account, policy: this.policy, marks: this.opts.markets.marks() })
        : { verdict: 'info' as const, intent, checks: [], explanation: this.statusSentence(), adjustments: [] };
      return this.finishTurn(started, text, parse, decision);
    }

    const marketSymbol = 'market' in intent ? intent.market : 'SOL';
    const market = this.marketFor(marketSymbol);
    if (!market && this.lastMarketError) {
      const decision: Decision = {
        verdict: 'block',
        intent,
        checks: [{ id: 'market_data', label: 'Market data', status: 'block', detail: this.lastMarketError }],
        explanation: `Phoenix market data is unavailable right now (${this.lastMarketError}), so I will not size an order against a stale price.`,
        adjustments: [],
      };
      return this.finishTurn(started, text, parse, decision);
    }
    if (!market) {
      const decision: Decision = {
        verdict: 'block',
        intent,
        checks: [{ id: 'market', label: 'Market', status: 'block', detail: `${marketSymbol} is not one of ${available.join(', ')}` }],
        explanation: `I do not have a live ${marketSymbol} market. I support ${available.join(', ')}.`,
        adjustments: [],
      };
      return this.finishTurn(started, text, parse, decision);
    }

    const closePos = this.account.positions.find((p) => p.market === marketSymbol);
    const levels = intent.kind === 'open'
      ? await this.opts.markets.levelsFor(marketSymbol, intent.side)
      : intent.kind === 'close'
        ? await this.opts.markets.levelsFor(marketSymbol, closePos?.side === 'long' ? 'short' : 'long')
        : undefined;

    const decision = evaluate(intent, {
      market,
      account: this.account,
      policy: this.policy,
      marks: this.opts.markets.marks(),
      book: levels,
    });

    if (decision.verdict === 'block' || decision.verdict === 'info') {
      return this.finishTurn(started, text, parse, decision);
    }

    // Execute on the paper book.
    let execution;
    try {
      if (decision.intent.kind === 'open') {
        const sized = decision.intent as Extract<Intent, { kind: 'open' }> & { sizeBase: number };
        const result = openPosition(this.account, sized, market, levels);
        this.account = result.account;
        const phoenix = await buildPhoenixOrder({
          authority: this.opts.ledger?.address ?? '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
          symbol: marketSymbol,
          side: sized.side,
          sizeBase: sized.sizeBase,
          orderType: sized.orderType,
          limitPrice: sized.limitPrice,
          priceForOrder: market.markPrice,
        });
        this.lastPhoenixOrder = phoenix;
        const attestation = await this.attest('open', {
          market: marketSymbol,
          side: sized.side,
          sizeBase: result.fill.sizeBase,
          notionalUsd: result.fill.sizeBase * result.fill.price,
          leverage: decision.metrics?.leverage ?? 0,
          riskPctEquity: decision.metrics?.riskAtStopPctEquity ?? 0,
          stopLoss: sized.stopLoss,
          verdict: decision.verdict,
          intentHash: hashIntent({ text, intent, decision: decision.checks, fill: result.fill }),
        });
        execution = {
          ok: true,
          fills: [result.fill],
          attestationTx: attestation?.tx,
          message: `Filled ${result.fill.sizeBase.toFixed(4)} ${marketSymbol} @ ${result.fill.price.toFixed(2)} (${(result.fill.slippageBps ?? 0).toFixed(1)} bps slippage, fee $${result.fill.feeUsd.toFixed(2)}). ${phoenix.ok ? `Phoenix instruction built: ${phoenix.accountCount} accounts.` : ''}`.trim(),
        };
        this.pushEvent('open', execution.message, attestation?.tx);
      } else if (decision.intent.kind === 'close') {
        const result = closePosition(this.account, market, decision.intent.fraction, levels);
        this.account = result.account;
        const closed = this.account.positions.find((p) => p.market === marketSymbol);
        const attestation = await this.attest('close', {
          market: marketSymbol,
          side: result.fill.side,
          sizeBase: result.fill.sizeBase,
          notionalUsd: result.fill.sizeBase * result.fill.price,
          leverage: closePos?.requestedLeverage ?? 0,
          riskPctEquity: 0,
          stopLoss: closePos?.stopLoss,
          verdict: closed ? 'reduce' : 'close',
          intentHash: hashIntent({ text, intent, fill: result.fill }),
        });
        execution = {
          ok: true,
          fills: [result.fill],
          attestationTx: attestation?.tx,
          message: `Closed ${result.fill.sizeBase.toFixed(4)} ${marketSymbol} @ ${result.fill.price.toFixed(2)}, realised $${result.realisedPnl.toFixed(2)} (fee $${result.fill.feeUsd.toFixed(2)}).`,
        };
        this.pushEvent('close', execution.message, attestation?.tx);
      } else if (decision.intent.kind === 'set_stop') {
        this.account = decision.intent.clear
          ? clearStop(this.account, marketSymbol)
          : setStop(this.account, marketSymbol, decision.intent.stopLoss, decision.intent.takeProfit);
        const position = this.account.positions.find((p) => p.market === marketSymbol)!;
        const attestation = await this.attest('stop', {
          market: marketSymbol,
          side: position.side,
          sizeBase: position.sizeBase,
          notionalUsd: position.sizeBase * market.markPrice,
          leverage: position.requestedLeverage ?? 0,
          riskPctEquity: 0,
          stopLoss: decision.intent.stopLoss,
          verdict: 'stop_update',
          intentHash: hashIntent({ text, intent }),
        });
        execution = {
          ok: true,
          fills: [],
          attestationTx: attestation?.tx,
          message: decision.intent.clear
            ? `Stop removed on ${marketSymbol} (no stop is now attached).`
            : `Stop moved to ${decision.intent.stopLoss} on ${marketSymbol}.`,
        };
        this.pushEvent('stop', execution.message, attestation?.tx);
      } else if (decision.intent.kind === 'deposit' || decision.intent.kind === 'withdraw') {
        execution = await this.moveCollateral(decision.intent.kind, decision.intent.amountUsd);
      }
    } catch (err) {
      return this.finishTurn(started, text, parse, {
        ...decision,
        verdict: 'block',
        explanation: `Execution failed: ${(err as Error).message}`,
      });
    }

    this.opts.store.saveAccount(this.account);
    return this.finishTurn(started, text, parse, decision, execution);
  }

  private async moveCollateral(kind: 'deposit' | 'withdraw', amountUsd: number) {
    if (!this.opts.ledger) {
      return { ok: false, fills: [], message: 'No on-chain ledger: collateral movements are disabled.' };
    }
    const sig = kind === 'deposit' ? await this.opts.ledger.deposit(amountUsd) : await this.opts.ledger.withdraw(amountUsd);
    const onChain = await this.opts.ledger.vaultBalance();
    this.account.collateralUsd = onChain;
    if (!this.account.dayStartEquityUsd) this.account.dayStartEquityUsd = accountEquityUsd({ account: this.account, marks: this.opts.markets.marks() });
    this.pushEvent(kind, `${kind} ${amountUsd} USDC - vault now ${onChain.toFixed(2)}`, sig);
    return {
      ok: true,
      fills: [],
      tx: sig,
      message: `${kind === 'deposit' ? 'Deposited' : 'Withdrew'} ${amountUsd.toFixed(2)} USDC to the copilot vault. On-chain balance: $${onChain.toFixed(2)}.`,
    };
  }

  private statusSentence(): string {
    const s = this.summary();
    if (!s.positions.length) return `Flat. Equity $${s.equityUsd.toFixed(2)}, ${s.attestedOnChain} attested decisions on chain.`;
    return s.positions
      .map((p) => `${p.side} ${p.sizeBase.toFixed(4)} ${p.market} @ ${p.entryPrice.toFixed(2)} (mark ${p.markPrice.toFixed(2)}, uPnL $${p.uPnlUsd.toFixed(2)}, liq ${p.liquidationPrice.toFixed(2)})`)
      .join('; ');
  }

  private finishTurn(started: number, userText: string, parse: ReturnType<typeof parseCommand>, decision: Decision, execution?: AgentTurn['execution']): AgentTurn {
    const turn: AgentTurn = {
      id: randomUUID(),
      ts: new Date().toISOString(),
      userText,
      parse,
      decision,
      execution,
      accountAfter: this.summary(),
      latencyMs: Date.now() - started,
    };
    this.opts.store.appendTurn(turn);
    return turn;
  }

  phoenixOrder(): PhoenixOrder | undefined {
    return this.lastPhoenixOrder;
  }
}
