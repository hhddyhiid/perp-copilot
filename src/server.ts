/**
 * HTTP API + dashboard host. No framework: three routes and a static file
 * handler are enough, and one less dependency is one less thing a judge has to
 * install.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Copilot } from './agent/copilot.js';
import { PhoenixClient, MarketStore } from './market/phoenix.js';
import { Store } from './state/store.js';
import { OnChainLedger } from './chain/ledger.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const WEB_ROOT = join(__dirname, '..', '..', 'web');

const PORT = Number(process.env.PORT ?? 8787);
const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), 'state');
const CLUSTER = (process.env.CLUSTER ?? 'mainnet-data') as string;
const RPC_URL = process.env.SOLANA_RPC_URL ?? '';

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(payload);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
};

function serveStatic(pathname: string, res: ServerResponse, range?: string): boolean {
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const rel = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(WEB_ROOT, rel);
  if (!file.startsWith(WEB_ROOT) || !existsSync(file)) return false;
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  // Video players seek with byte ranges; everything else here is small enough
  // to send whole.
  if (range) {
    const size = statSync(file).size;
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    const start = m && m[1] ? Number(m[1]) : 0;
    const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (!m || Number.isNaN(start) || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      res.end();
      return true;
    }
    res.writeHead(206, {
      'content-type': type,
      'content-range': `bytes ${start}-${end}/${size}`,
      'accept-ranges': 'bytes',
      'content-length': String(end - start + 1),
      'cache-control': 'public, max-age=300',
    });
    createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(statSync(file).size),
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
  });
  res.end(readFileSync(file));
  return true;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8').slice(0, 8_000);
}

async function main(): Promise<void> {
  const store = new Store(DATA_DIR);
  const markets = new MarketStore(new PhoenixClient());
  await markets.refresh(true);

  let ledger: OnChainLedger | undefined;
  if (RPC_URL) {
    ledger = OnChainLedger.create({ rpcUrl: RPC_URL, cluster: (process.env.CLUSTER as 'local' | 'devnet' | 'mainnet') ?? 'local', dir: DATA_DIR });
    const funded = await ledger.ensureFeeSol();
    if (funded.ok) {
      await ledger.initCollateral();
      const onChain = await ledger.vaultBalance();
      const account = store.loadAccount();
      account.collateralUsd = onChain;
      store.saveAccount(account);
      console.log(`ledger ready ${ledger.address} vault=${ledger.vaultAddress} balance=${onChain}`);
    } else {
      console.warn(`ledger unavailable: ${funded.message}`);
      ledger = undefined;
    }
  }

  const copilot = new Copilot({ store, markets, ledger, cluster: CLUSTER });

  // Keep marks fresh and enforce stops even when nobody is typing.
  setInterval(async () => {
    try {
      await copilot.tick();
    } catch (err) {
      console.error('tick failed', (err as Error).message);
    }
  }, 6_000).unref();

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
      if (req.method === 'GET' && url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/state') {
          return json(res, 200, {
            ...copilot.summary(),
            events: copilot.recentEvents,
            turns: store.turns(12),
            phoenixOrder: copilot.phoenixOrder(),
            token: ledger?.tokenMint,
            vault: ledger?.vaultAddress,
            wallet: ledger?.address,
            explorerBase: CLUSTER === 'devnet' ? 'https://explorer.solana.com' : undefined,
            now: new Date().toISOString(),
            marksUpdatedAt: markets.updatedAt ? new Date(markets.updatedAt).toISOString() : undefined,
            marksStale: markets.isStale(),
          });
        }
        if (url.pathname === '/api/markets') {
          await markets.refresh();
          return json(res, 200, markets.all());
        }
        if (url.pathname === '/api/verify') {
          const attestations = store.readJsonl<{ tx: string; memo: string; kind?: string; ts: string }>('attestations.jsonl');
          const items = [];
          for (const a of attestations) {
            const onChain = ledger ? await ledger.readMemo(a.tx) : undefined;
            items.push({ tx: a.tx, kind: a.kind, ts: a.ts, memo: a.memo, onChain, ok: Boolean(onChain) && onChain === a.memo });
          }
          const verified = items.filter((i) => i.ok).length;
          return json(res, 200, {
            cluster: CLUSTER,
            onChainAvailable: Boolean(ledger),
            verified,
            total: items.length,
            items: items.reverse(),
          });
        }
        if (url.pathname === '/api/turns') {
          return json(res, 200, store.turns(50));
        }
        if (url.pathname === '/api/health') {
          return json(res, 200, { ok: true, markets: markets.symbolsAvailable() });
        }
        return json(res, 404, { error: 'not_found' });
      }
      if (req.method === 'POST' && url.pathname === '/api/demo/shock') {
        if (process.env.DEMO_MODE !== '1') return json(res, 403, { error: 'demo_mode_disabled' });
        const body = await readBody(req);
        const pct = Number((JSON.parse(body || '{}') as { pct?: number }).pct ?? -0.06);
        const total = markets.applyShock(pct);
        const events = await copilot.tick();
        return json(res, 200, { shock: total, events, state: copilot.summary() });
      }
      if (req.method === 'POST' && url.pathname === '/api/preview') {
        const body = await readBody(req);
        const text = (JSON.parse(body || '{}') as { text?: string }).text ?? '';
        const result = await copilot.preview(text);
        return json(res, 200, result);
      }
      if (req.method === 'POST' && url.pathname === '/api/command') {
        const body = await readBody(req);
        const text = (JSON.parse(body || '{}') as { text?: string }).text ?? '';
        const turn = await copilot.handle(text);
        return json(res, 200, { turn, state: copilot.summary() });
      }
      if (req.method === 'GET' && serveStatic(url.pathname, res, req.headers.range)) return;
      json(res, 404, { error: 'not_found' });
    } catch (err) {
      console.error('request failed', err);
      json(res, 500, { error: (err as Error).message });
    }
  });

  server.listen(PORT, () => {
    console.log(`Perp Copilot dashboard on http://localhost:${PORT} (cluster=${CLUSTER}, data=${DATA_DIR})`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
