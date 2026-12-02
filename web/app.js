/* Perp Copilot dashboard - dependency-free vanilla JS. */

const $ = (id) => document.getElementById(id);
const fmtUsd = (n, d = 2) =>
  (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtNum = (n, d = 2) => (n === undefined || n === null || Number.isNaN(n) ? '—' : Number(n).toFixed(d));
const fmtPct = (n, d = 2) => (n === undefined || n === null ? '—' : `${n > 0 ? '+' : ''}${Number(n).toFixed(d)}%`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (s, n = 8) => (s && s.length > n * 2 ? `${s.slice(0, n)}…${s.slice(-4)}` : s);

const CHIPS = [
  'long SOL 5 SOL at 3x, stop at 68',
  'short SOL $600 notional 4x',
  '開多 SOL 3 顆 2 倍，停損 70',
  'close half of SOL',
  'move my SOL stop to 72',
  'show status',
  'max leverage 3',
];

let lastState = null;
let markHistory = { SOL: [] };
let knownTurnIds = new Set();

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

async function getState() {
  const res = await fetch('api/state', { cache: 'no-store' });
  if (!res.ok) throw new Error('state failed');
  return res.json();
}

/* ---------------------------------------------------------------- render */

function renderTicker(state) {
  const symbols = Object.keys(state.markPrices || {});
  $('ticker').innerHTML = symbols
    .slice(0, 3)
    .map((s) => {
      const hist = markHistory[s] || [];
      const v = state.markPrices[s];
      const prev = hist.length > 1 ? hist[hist.length - 2] : v;
      const chg = prev ? ((v - prev) / prev) * 100 : 0;
      return `<div class="tick"><span class="sym">${esc(s)}-PERP</span><span>${fmtNum(v)}</span><span class="chg ${chg >= 0 ? 'up' : 'down'}">${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(2)}%</span></div>`;
    })
    .join('');
  const pill = $('cluster-pill');
  const onChain = state.attestedOnChain > 0;
  const paper = !state.wallet;
  pill.textContent = paper
    ? 'paper \u00b7 live phoenix data'
    : `${state.cluster}${onChain ? ' \u00b7 attested' : ' \u00b7 0 attested'}`;
  pill.className = `pill${paper || onChain ? '' : ' warn'}`;
}

function positionCard(p, state) {
  const pnlClass = p.uPnlUsd >= 0 ? 'up' : 'down';
  const hasLiq = p.liquidationPrice > 0;
  const anchors = [p.markPrice, p.stopLoss ?? p.markPrice].concat(hasLiq ? [p.liquidationPrice] : []);
  const lo = Math.min(...anchors) * 0.997;
  const hi = Math.max(...anchors) * 1.003;
  const left = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  return `<div class="position">
      <div class="pos-head">
        <span class="side-badge ${p.side}">${p.side.toUpperCase()}</span>
        <span class="pos-market">${esc(p.market)}-PERP</span>
        <span class="pos-size">${fmtNum(p.sizeBase, 4)} ${esc(p.market)}</span>
      </div>
      <div class="kv">
        <div class="item"><div class="k">Entry</div><div class="v">${fmtNum(p.entryPrice)}</div></div>
        <div class="item"><div class="k">Mark</div><div class="v">${fmtNum(p.markPrice)}</div></div>
        <div class="item"><div class="k">Unrealised</div><div class="v ${pnlClass}">${fmtUsd(p.uPnlUsd)}</div></div>
        <div class="item"><div class="k">Margin</div><div class="v">${fmtUsd(p.marginUsd)}</div></div>
        <div class="item"><div class="k">Stop</div><div class="v">${p.stopLoss ? fmtNum(p.stopLoss) : '—'}</div></div>
        <div class="item"><div class="k">Liquidation</div><div class="v ${hasLiq ? 'down' : ''}">${hasLiq ? `${fmtNum(p.liquidationPrice)} <span class="muted">(${fmtNum(p.liquidationDistancePct, 1)}%)</span>` : '<span class="muted">none at this size</span>'}</div></div>
      </div>
      <div class="bar-wrap">
        <div class="bar">
          ${hasLiq ? `<div class="marker liq" style="left:${left(p.liquidationPrice)}%" title="liquidation"></div>` : ''}
          ${p.stopLoss ? `<div class="marker stop" style="left:${left(p.stopLoss)}%" title="stop"></div>` : ''}
          <div class="marker" style="left:${left(p.markPrice)}%" title="mark"></div>
        </div>
        <div class="bar-labels"><span>${hasLiq ? `liq ${fmtNum(p.liquidationPrice)}` : 'no liq risk'}</span><span>mark ${fmtNum(p.markPrice)}</span></div>
      </div>
      <div class="muted" style="font-size:11px">${p.leverage ? `${fmtNum(p.leverage, 1)}x · ` : ''}${hasLiq ? `liquidation ${fmtNum(p.liquidationDistancePct, 1)}% away` : 'collateral covers the notional, no liquidation price'}</div>
    </div>`;
}

function renderPosition(state) {
  const box = $('position');
  const positions = state.positions || [];
  $('pos-mark').textContent = positions.length
    ? positions.map((p) => `${p.market} ${fmtNum(p.markPrice)}`).join(' · ')
    : Object.keys(state.markPrices || {}).length
      ? `SOL mark ${fmtNum(state.markPrices.SOL)}`
      : '';
  if (!positions.length) {
    box.innerHTML = `<div class="empty">Flat · ${fmtUsd(state.equityUsd)} equity available</div>`;
    return;
  }
  box.innerHTML = positions.map((p) => positionCard(p, state)).join('<div style="height:14px"></div>');
}

function meter(label, value, detail, ratio, dangerAt = 0.75) {
  const pct = Math.max(0, Math.min(100, ratio * 100));
  const cls = pct >= 95 ? 'danger' : pct >= dangerAt * 100 ? 'warn' : '';
  return `<div class="meter">
    <div class="meter-top"><span>${esc(label)}</span><b>${detail}</b></div>
    <div class="track"><div class="fill ${cls}" style="width:${pct}%"></div></div>
    <div class="muted" style="font-size:10.5px">${esc(value)}</div>
  </div>`;
}

function renderRisk(state) {
  const policy = state.policy;
  const exposureRatio = state.exposureUsd / Math.max(policy.maxNotionalUsd, 1);
  const lossRatio = Math.max(0, -state.dayPnlPct) / policy.maxDailyLossPct;
  const marginRatio = state.marginUsedUsd / Math.max(state.equityUsd, 1);
  $('risk-hint').textContent = `${fmtUsd(state.equityUsd)} equity`;
  $('risk').innerHTML = [
    meter('Exposure', `${fmtUsd(state.exposureUsd)} of ${fmtUsd(policy.maxNotionalUsd)} cap`, fmtPct(exposureRatio * 100, 0), exposureRatio),
    meter('Daily loss', `${fmtPct(state.dayPnlPct)} of -${policy.maxDailyLossPct}% stop`, `${fmtNum(lossRatio * 100, 0)}% used`, lossRatio, 0.6),
    meter('Margin used', `${fmtUsd(state.marginUsedUsd)} of ${fmtUsd(state.equityUsd)} equity`, fmtPct(marginRatio * 100, 0), marginRatio),
    `<div class="kv" style="margin-top:2px">
      <div class="item"><div class="k">Collateral</div><div class="v">${fmtUsd(state.collateralUsd)}</div></div>
      <div class="item"><div class="k">Free margin</div><div class="v">${fmtUsd(state.freeMarginUsd)}</div></div>
    </div>`,
  ].join('');
}

function renderPolicy(state) {
  const p = state.policy;
  const rows = [
    ['Max leverage', `${p.maxLeverage}x`],
    ['Max notional', fmtUsd(p.maxNotionalUsd, 0)],
    ['Risk per trade', `${p.maxRiskPerTradePct}%`],
    ['Daily loss stop', `${p.maxDailyLossPct}%`],
    ['Max positions', p.maxOpenPositions],
    ['Stop required', p.requireStopLoss ? 'yes' : 'no'],
    ['Stop-to-liq buffer', `${p.minStopToLiqBufferPct ?? p.minStopToLiquidationBufferPct}%`],
    ['Max slippage', `${p.maxSlippageBps} bps`],
  ];
  $('policy').innerHTML = rows.map(([k, v]) => `<div class="prow"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
}

function renderAttestations(state) {
  const events = (state.events || []).filter((e) => e.kind === 'attest');
  $('attest-count').textContent = `${state.attestedOnChain} on chain`;
  if (!state.wallet) {
    $('attest-count').textContent = 'no RPC on this instance';
    $('attest').innerHTML = `<div class="empty">This hosted instance runs without a Solana RPC, so it writes no memos — it is the paper view of the desk. Run <code>npm run e2e:local</code> (or <code>e2e:devnet</code>) to see real memo transactions read back from chain: <code>docs/EVIDENCE.local.md</code>.</div>`;
    return;
  }
  if (!events.length) {
    $('attest').innerHTML = `<div class="empty">Nothing attested yet. Each executed command writes one memo transaction.</div>`;
    return;
  }
  $('attest').innerHTML = events
    .slice(0, 5)
    .map((e) => {
      const memo = (e.text || '').split(': ').slice(1).join(': ');
      const link = state.explorerBase ? `${state.explorerBase}/tx/${e.tx}?cluster=devnet` : undefined;
      return `<div class="att">
        <div class="memo">${esc(memo)}</div>
        <div class="meta"><span>${new Date(e.ts).toLocaleTimeString()}</span>
        ${link ? `<a class="txlink" href="${link}" target="_blank" rel="noreferrer">${short(e.tx, 6)}</a>` : `<span>${short(e.tx, 6)}</span>`}</div>
      </div>`;
    })
    .join('');
}

function renderSystemEvents(state) {
  const box = $('transcript');
  const events = (state.events || []).filter((e) => e.kind === 'exit');
  let row = document.getElementById('sys-events');
  if (!events.length) { if (row) row.remove(); return; }
  if (!row) {
    row = document.createElement('div');
    row.id = 'sys-events';
    row.className = 'turn';
    const empty = box.querySelector('.empty');
    if (empty) empty.remove();
    box.prepend(row);
  }
  row.innerHTML = `<div class="turn-user"><span class="who" style="color:var(--amber)">COPILOT</span><span>Automatic exit - no command needed</span></div>
    <div class="turn-body"><div class="checks">${events
      .map((e) => `<div class="check adjusted"><span class="ic">!</span><span><b>${esc(e.text)}</b></span></div>`)
      .join('')}</div>
    <div class="verdict adjust">The monitor loop watches mark price against every stop and take profit every few seconds and closes the position itself, then writes the exit as its own on-chain memo.</div></div>`;
}

function renderPhoenixIx(state) {
  const ix = state.phoenixOrder;
  if (!ix) {
    $('ix').innerHTML = 'No order built yet.';
    return;
  }
  $('ix-source').textContent = ix.ok ? 'built via Rise SDK' : 'unavailable';
  $('ix').innerHTML = ix.ok
    ? `<div><b>program</b> ${esc(ix.programId)}</div>
       <div><b>accounts</b> ${ix.accountCount} · <b>data</b> ${Math.round(((ix.dataBase64 || '').length * 3) / 4)} bytes · <b>lots</b> ${ix.baseLots}</div>
       <div style="margin-top:4px"><b>payload</b> ${esc((ix.dataBase64 || '').slice(0, 96))}…</div>
       <div class="muted" style="margin-top:4px;font-size:10px">${esc(ix.note)}</div>`
    : `<div class="muted">${esc(ix.note)}</div>`;
}

function icon(status) {
  return { pass: '✓', adjusted: '~', warn: '!', block: '✕' }[status] ?? '·';
}

function renderTurn(turn, prepend = false) {
  const el = document.createElement('div');
  el.className = 'turn';
  const d = turn.decision || {};
  const tags = [];
  const intent = turn.parse?.intent || {};
  tags.push(`<span class="tag k">${esc(intent.kind || '?')}</span>`);
  for (const [k, v] of Object.entries(intent)) {
    if (['kind', 'raw', 'reason'].includes(k) || v === undefined || v === null) continue;
    tags.push(`<span class="tag">${esc(k)}=${esc(typeof v === 'number' ? Number(v.toFixed(4)) : v)}</span>`);
  }
  const checks = (d.checks || [])
    .map((c) => `<div class="check ${c.status}"><span class="ic">${icon(c.status)}</span><span><b>${esc(c.label)}</b> — ${esc(c.detail)}</span></div>`)
    .join('');
  const exec = turn.execution
    ? `<div class="exec">▸ ${esc(turn.execution.message)}${turn.execution.attestationTx ? ` <a class="txlink" href="${state0Explorer(turn.execution.attestationTx)}" target="_blank" rel="noreferrer">memo ${short(turn.execution.attestationTx, 6)}</a>` : ''}</div>`
    : '';
  el.innerHTML = `
    <div class="turn-user"><span class="who">YOU</span><span>${esc(turn.userText)}</span></div>
    <div class="turn-body">
      <div class="parse">${tags.join('')}</div>
      ${(turn.parse?.trace || []).length ? `<details class="why"><summary>why this parse</summary><div>${turn.parse.trace.map((t) => esc(t)).join('<br>')}</div></details>` : ''}
      <div class="checks">${checks}</div>
      <div class="verdict ${esc(d.verdict)}">${esc(d.explanation)}</div>
      ${exec}
    </div>`;
  const box = $('transcript');
  const empty = box.querySelector('.empty');
  if (empty) empty.remove();
  if (prepend) box.prepend(el);
  else box.append(el);
  box.scrollTop = 0;
}

function state0Explorer(tx) {
  const st = lastState;
  if (st && st.explorerBase) return `${st.explorerBase}/tx/${tx}?cluster=devnet`;
  return `#`;
}

/* ---------------------------------------------------------------- actions */

async function sendCommand(text) {
  const btn = $('cmd-send');
  btn.disabled = true;
  try {
    const res = await fetch('api/command', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderTurn(data.turn, true);
    $('latency-hint').textContent = `${data.turn.latencyMs} ms round trip`;
    await refresh();
    if (data.turn.execution?.ok) toast('Executed and attested');
  } catch (err) {
    toast(`Command failed: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

async function refresh() {
  try {
    const state = await getState();
    // Track marks for the ticker delta.
    for (const [s, v] of Object.entries(state.markPrices || {})) {
      markHistory[s] = [...(markHistory[s] || []), v].slice(-30);
    }
    lastState = state;
    renderTicker(state);
    const banner = $('demo-banner');
    if (state.demoShock) {
      banner.classList.add('show');
      banner.classList.remove('info');
      banner.textContent = `Simulated price scenario (${(state.demoShock * 100).toFixed(1)}%) - demo only. Live Phoenix marks are untouched; this drives the paper book to show the stop and liquidation logic firing.`;
    } else if (!state.wallet) {
      banner.classList.add('show', 'info');
      banner.textContent = 'Public demo: Phoenix mark prices, book depth and fees are real; the fills are paper and nothing here is sent to an exchange. Type a command below, or press a chip.';
    } else {
      banner.classList.remove('show', 'info');
    }
    renderPosition(state);
    renderRisk(state);
    renderPolicy(state);
    renderAttestations(state);
    renderSystemEvents(state);
    renderPhoenixIx(state);
    const age = state.marksUpdatedAt ? Math.max(0, Math.round((Date.now() - new Date(state.marksUpdatedAt).getTime()) / 1000)) : null;
    $('foot-left').textContent = `Data: Phoenix REST API · marks ${age === null ? 'not loaded' : `${age}s ago`}${state.marksStale ? ' (stale)' : ''} · Execution: paper book · Risk: local policy engine`;
    $('foot-right').textContent = `wallet ${short(state.wallet || 'not connected', 6)} · vault ${short(state.vault || '—', 4)} · ${state.attestedOnChain} memos`;
    if (!knownTurnIds.size) {
      (state.turns || []).slice().reverse().forEach((t) => {
        renderTurn(t);
        knownTurnIds.add(t.id);
      });
    }
  } catch (err) {
    console.error(err);
  }
}

function init() {
  $('chips').innerHTML = CHIPS.map((c) => `<button class="chip" type="button">${esc(c)}</button>`).join('');
  $('chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    $('cmd-input').value = chip.textContent;
    $('cmd-input').focus();
  });
  $('verify-btn').addEventListener('click', async () => {
    const btn = $('verify-btn');
    const out = $('verify-result');
    btn.disabled = true;
    out.textContent = 'reading each memo back from its transaction…';
    try {
      const res = await fetch('api/verify', { cache: 'no-store' });
      const data = await res.json();
      if (!data.onChainAvailable) {
        out.innerHTML = '<span class="bad">no ledger connected</span> — start with SOLANA_RPC_URL to verify on chain';
      } else {
        out.innerHTML = `<span class="${data.verified === data.total ? 'ok' : 'bad'}">${data.verified}/${data.total} memos re-read and matched</span>` +
          data.items.map((i) => `<div>${i.ok ? '✓' : '✗'} ${i.kind ?? 'memo'} · ${i.tx.slice(0, 10)}…</div>`).join('');
      }
    } catch (err) {
      out.innerHTML = `<span class="bad">verify failed: ${esc(err.message)}</span>`;
    } finally {
      btn.disabled = false;
    }
  });
  $('cmd-preview').addEventListener('click', async () => {
    const text = $('cmd-input').value.trim() || $('chips').firstElementChild?.textContent || '';
    if (!text) return;
    const out = $('latency-hint');
    try {
      const res = await fetch('api/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      const data = await res.json();
      out.textContent = `preview · ${data.decision.verdict}`;
      renderTurn({ id: `preview-${Date.now()}`, ts: new Date().toISOString(), userText: `${text}  (preview, nothing executed)`, parse: data.parse, decision: data.decision, latencyMs: 0 }, true);
    } catch (err) {
      toast(`Preview failed: ${err.message}`);
    }
  });
  $('cmd-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('cmd-input').value.trim();
    if (!text) return;
    $('cmd-input').value = '';
    sendCommand(text);
  });
  refresh();
  setInterval(refresh, 3000);
}

init();
