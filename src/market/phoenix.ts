/**
 * Thin, dependency-free client for the public Phoenix perpetuals API.
 *
 *   REST  https://perp-api.phoenix.trade
 *   WS    wss://perp-api.phoenix.trade/v1/ws   (not needed for the prototype;
 *         the dashboard polls mark price and the book on a short timer)
 *
 * Every value the copilot shows about a market comes from here - size tiers,
 * taker fees, tick size, mark price and book depth - so the risk engine is
 * using the venue's own numbers rather than hard-coded guesses.
 */

import type { MarketSpec } from '../types.js';
import type { BookLevel } from '../risk/margin.js';

const DEFAULT_API = 'https://perp-api.phoenix.trade';

type RawMarket = {
  symbol: string;
  assetId?: number;
  marketStatus?: string;
  marketPubkey?: string;
  tickSize: number;
  baseLotsDecimals: number;
  takerFee: number;
  makerFee: number;
  leverageTiers?: { maxLeverage: number; maxSizeBaseLots: number; limitOrderRiskFactor?: number }[];
  metadata?: { assetClass?: string; name?: string };
};

type CacheEntry<T> = { value: T; at: number };

export class PhoenixClient {
  private cache = new Map<string, CacheEntry<unknown>>();
  constructor(
    private readonly apiUrl: string = process.env.PHOENIX_API_URL ?? DEFAULT_API,
    private readonly ttlMs: number = 4_000,
  ) {}

  private async get<T>(path: string, ttl = this.ttlMs): Promise<T> {
    const hit = this.cache.get(path);
    if (hit && Date.now() - hit.at < ttl) return hit.value as T;
    const res = await fetch(`${this.apiUrl}${path}`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`Phoenix ${path} -> HTTP ${res.status}`);
    const json = (await res.json()) as T;
    this.cache.set(path, { value: json, at: Date.now() });
    return json;
  }

  async listMarkets(): Promise<MarketSpec[]> {
    const raw = await this.get<RawMarket[]>('/v1/view/exchange/markets', 60_000);
    const markets: MarketSpec[] = raw
      .filter((m) => m.symbol)
      .map((m) => ({
        symbol: m.symbol,
        marketPubkey: m.marketPubkey,
        tickSize: m.tickSize,
        baseLotsDecimals: m.baseLotsDecimals,
        takerFee: m.takerFee,
        makerFee: m.makerFee,
        leverageTiers: (m.leverageTiers ?? [{ maxLeverage: 1, maxSizeBaseLots: Number.MAX_SAFE_INTEGER }]).map((t) => ({
          maxLeverage: t.maxLeverage,
          maxSizeBaseLots: t.maxSizeBaseLots,
          limitOrderRiskFactor: t.limitOrderRiskFactor,
        })),
        markPrice: 0,
        status: m.marketStatus,
        assetClass: m.metadata?.assetClass,
      }));
    return markets;
  }

  async markPrice(symbol: string): Promise<number> {
    const raw = await this.get<{ markPrice?: { price?: number } }>(`/v1/market/${symbol}/mark-price`, 2_000);
    const price = raw.markPrice?.price;
    if (typeof price !== 'number' || price <= 0) throw new Error(`No mark price for ${symbol}`);
    return price;
  }

  async orderbook(symbol: string): Promise<{ bids: BookLevel[]; asks: BookLevel[] }> {
    const raw = await this.get<{ bids?: [number, number][]; asks?: [number, number][] }>(`/v1/view/orderbook/${symbol}`, 1_500);
    const toLevels = (rows?: [number, number][]): BookLevel[] => (rows ?? []).map(([p, s]) => [p, s] as BookLevel);
    return { bids: toLevels(raw.bids), asks: toLevels(raw.asks) };
  }

  async fundingRates(symbol: string): Promise<{ rate: number; nextFundingTime?: string } | undefined> {
    try {
      const raw = await this.get<{ rates?: { rate: number; fundingTimestamp?: string }[] }>(`/v1/funding/${symbol}/rates`, 30_000);
      const last = raw.rates?.[raw.rates.length - 1];
      if (!last) return undefined;
      return { rate: last.rate, nextFundingTime: last.fundingTimestamp };
    } catch {
      return undefined;
    }
  }
}

/** Keeps a small market snapshot (symbols the copilot supports) fresh. */
export class MarketStore {
  private markets = new Map<string, MarketSpec>();
  private books = new Map<string, { bids: BookLevel[]; asks: BookLevel[] }>();
  private lastRefresh = 0;
  private shockPct = 0;

  constructor(private readonly client: PhoenixClient, readonly symbols = ['SOL', 'BTC', 'ETH']) {}

  /** Demo-only: shift every mark by a percentage so the paper book can be driven through a stop. */
  applyShock(pct: number): number {
    for (const m of this.markets.values()) m.markPrice = Number((m.markPrice * (1 + pct)).toFixed(6));
    this.shockPct = (1 + this.shockPct) * (1 + pct) - 1;
    return this.shockPct;
  }

  get shock(): number {
    return this.shockPct;
  }

  get updatedAt(): number {
    return this.lastRefresh;
  }

  async refresh(force = false): Promise<void> {
    if (this.shockPct !== 0 && !force) return;
    if (!force && Date.now() - this.lastRefresh < 3_000 && this.markets.size) return;
    const all = await this.client.listMarkets();
    const wanted = all.filter((m) => this.symbols.includes(m.symbol));
    await Promise.all(
      wanted.map(async (m) => {
        try {
          m.markPrice = await this.client.markPrice(m.symbol);
        } catch {
          m.markPrice = 0;
        }
        this.markets.set(m.symbol, m);
      }),
    );
    this.lastRefresh = Date.now();
  }

  /** True when the last successful refresh is older than the tolerance. */
  isStale(maxAgeMs = 30_000): boolean {
    return !this.lastRefresh || Date.now() - this.lastRefresh > maxAgeMs;
  }

  get(symbol: string): MarketSpec | undefined {
    return this.markets.get(symbol.toUpperCase());
  }

  all(): MarketSpec[] {
    return [...this.markets.values()];
  }

  symbolsAvailable(): string[] {
    return [...this.markets.keys()];
  }

  marks(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [s, m] of this.markets) out[s] = m.markPrice;
    return out;
  }

  async book(symbol: string): Promise<{ bids: BookLevel[]; asks: BookLevel[] } | undefined> {
    const key = symbol.toUpperCase();
    const cached = this.books.get(key);
    if (cached && Date.now() - (cached as { at?: number }).at! < 1_500) return cached;
    try {
      const b = await this.client.orderbook(key);
      this.books.set(key, { ...b, at: Date.now() } as { bids: BookLevel[]; asks: BookLevel[] });
      return b;
    } catch {
      return cached;
    }
  }

  /** Levels to price a market order: asks for a buy, bids for a sell. */
  async levelsFor(symbol: string, side: 'long' | 'short'): Promise<BookLevel[] | undefined> {
    const b = await this.book(symbol);
    if (!b) return undefined;
    return side === 'long' ? b.asks : b.bids;
  }
}
