'use strict';
const $ = (s) => document.querySelector(s);
// Form submissions are untrusted input: everything inserted into the page goes through esc().
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const na = (v) => (v === '' || v === null || v === undefined ? '<span class="muted">N/A</span>' : esc(v));
const fmt = (n) => Number(n).toLocaleString('en-IN');
const pct = (n, total) => (total ? `${((n / total) * 100).toFixed(n / total < 0.1 ? 1 : 0)}%` : '0%');

const PAGES = { overview: 'Executive Overview', enquiries: 'Enquiries', geography: 'Geographic Intelligence', property: 'Property Intelligence' };
const state = { filters: {}, sort: 'date', dir: 'desc', page: 1, pageSize: 25, period: 'monthly', meta: null, openId: '' };
let renderToken = 0;

async function getJson(url, options) {
  let res;
  try { res = await fetch(url, options); } catch { throw new Error('The local server is not reachable. Is "npm run dev" still running?'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(body.error || `Request failed (${res.status})`);
    error.login = res.status === 401 && body.login === true;
    throw error;
  }
  return body;
}
const query = (extra = {}) => new URLSearchParams(Object.entries({ ...state.filters, ...extra }).filter(([, v]) => v !== '' && v !== undefined)).toString();
const route = () => {
  const page = location.hash.replace(/^#\/?/, '').split('/')[0];
  return PAGES[page] ? page : 'overview';
};

/* ---------- colours: one stable colour per category value, per dimension ---------- */
const PALETTE = ['#1e7e76', '#4c6a8c', '#c99a3b', '#8a5a83', '#6f9a5a', '#c8705f', '#5b9bb5', '#a39b8b'];
const NEUTRAL = '#b6c2c0';
const registry = { type: new Map(), size: new Map(), affiliation: new Map(), city: new Map() };
function colour(dim, label) {
  if (['N/A', 'Other', 'All others'].includes(label)) return NEUTRAL;
  const map = registry[dim];
  if (!map.has(label)) map.set(label, PALETTE[map.size % PALETTE.length]);
  return map.get(label);
}

/* ---------- building blocks ---------- */
const card = (title, body, cls = '', note = '') => `<div class="card ${cls}">${title ? `<h2>${esc(title)}${note ? `<small>${esc(note)}</small>` : ''}</h2>` : ''}${body}</div>`;
const empty = (text = 'No records match these filters.') => `<div class="state">${esc(text)}</div>`;

function collapse(items, limit) {
  if (items.length <= limit) return items;
  return [...items.slice(0, limit - 1), { label: 'Other', count: items.slice(limit - 1).reduce((s, i) => s + i.count, 0), other: true }];
}

function bars(items, filterKey, limit = 12) {
  const total = items.reduce((s, i) => s + i.count, 0);
  if (!total) return empty();
  const shown = collapse(items, limit);
  const max = Math.max(...shown.map((i) => i.count));
  return shown.map((i) => `<button type="button" class="bar" ${i.other ? 'disabled' : `data-filter="${filterKey}" data-value="${esc(i.label)}"`}
    data-tip="${esc(i.label)}: ${fmt(i.count)} (${pct(i.count, total)})">
    <span class="label">${esc(i.label)}</span><span class="track"><i style="width:${(i.count / max) * 100}%;background:${colour(filterKey, i.label)}"></i></span>
    <span class="value">${fmt(i.count)} · ${pct(i.count, total)}</span></button>`).join('');
}

function donut(items, filterKey, limit = 6) {
  const total = items.reduce((s, i) => s + i.count, 0);
  if (!total) return empty();
  const shown = collapse(items, limit);
  const R = 38, C = 2 * Math.PI * R;
  let offset = 0;
  const segs = shown.map((i) => {
    const len = (i.count / total) * C;
    const seg = `<circle class="seg" cx="50" cy="50" r="${R}" stroke="${colour(filterKey, i.label)}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 50 50)" data-tip="${esc(i.label)}: ${fmt(i.count)} (${pct(i.count, total)})"/>`;
    offset += len;
    return seg;
  }).join('');
  const legend = shown.map((i) => `<button type="button" ${i.other ? 'disabled' : `data-filter="${filterKey}" data-value="${esc(i.label)}"`} data-tip="${esc(i.label)}: ${fmt(i.count)} (${pct(i.count, total)})">
    <i class="dot" style="background:${colour(filterKey, i.label)}"></i><span class="l">${esc(i.label)}</span><span class="v">${fmt(i.count)} · ${pct(i.count, total)}</span></button>`).join('');
  return `<div class="donut"><svg viewBox="0 0 100 100" role="img" aria-label="Distribution of ${total} enquiries">${segs}<text class="ctr" x="50" y="52">${fmt(total)}</text><text class="sub" x="50" y="63">enquiries</text></svg><div class="dl">${legend}</div></div>`;
}

/** Horizontal stacked bars from a cross-tab: one bar per row, segments coloured by column. */
function stacked(tab, colDim, rowDim, limit = 10) {
  if (!tab.rows.length) return empty();
  const rows = tab.rows.map((label, i) => ({ label, cells: tab.cells[i], total: tab.cells[i].reduce((a, b) => a + b, 0) })).slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const legend = tab.cols.map((c) => `<span><i style="background:${colour(colDim, c)}"></i>${esc(c)}</span>`).join('');
  return `<div class="legend">${legend}</div>${rows.map((r) => `<div class="stack"><span class="label" title="${esc(r.label)}">${esc(r.label)}</span>
    <span class="track" style="width:${(r.total / max) * 100}%">${r.cells.map((n, j) => (n ? `<i style="width:${(n / r.total) * 100}%;background:${colour(colDim, tab.cols[j])}" data-tip="${esc(r.label)} · ${esc(tab.cols[j])}: ${fmt(n)} (${pct(n, r.total)})"></i>` : '')).join('')}</span>
    <span class="value">${fmt(r.total)}</span></div>`).join('')}${tab.rows.length > limit ? `<p class="muted" style="margin:6px 0 0">Top ${limit} of ${tab.rows.length} rows shown; the table below has all of them.</p>` : ''}`;
}

function heatmap(tab) {
  if (!tab.rows.length) return empty();
  const max = Math.max(1, ...tab.cells.flat());
  const totals = tab.cols.map((_, j) => tab.cells.reduce((s, r) => s + r[j], 0));
  return `<div class="scroll"><table class="mini heat"><thead><tr><th></th>${tab.cols.map((c) => `<th class="num">${esc(c)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
    ${tab.rows.map((r, i) => `<tr><th>${esc(r)}</th>${tab.cells[i].map((n) => `<td class="num" style="background:color-mix(in srgb,var(--accent) ${Math.round((n / max) * 45)}%,transparent)">${n || ''}</td>`).join('')}<td class="num"><b>${fmt(tab.cells[i].reduce((a, b) => a + b, 0))}</b></td></tr>`).join('')}
    <tr><th>Total</th>${totals.map((n) => `<td class="num"><b>${fmt(n)}</b></td>`).join('')}<td class="num"><b>${fmt(totals.reduce((a, b) => a + b, 0))}</b></td></tr></tbody></table></div>`;
}

function columns(points) {
  if (!points.length || !points.some((p) => p.count)) return empty();
  const W = 900, H = 190, L = 34, B = 22, T = 8;
  const max = Math.max(...points.map((p) => p.count));
  const step = (W - L) / points.length;
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const ticks = [...new Set([0, Math.ceil(max / 2), max])];
  const every = Math.ceil(points.length / 10);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Enquiry trend">
    ${ticks.map((t) => `<line class="grid-line" x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join('')}
    ${points.map((p, i) => {
      const x = L + i * step;
      return `<rect class="col" x="${x + step * 0.18}" y="${y(p.count)}" width="${Math.max(step * 0.64, 0.8)}" height="${H - B - y(p.count)}" rx="1.5"/>
      <rect class="hit" x="${x}" y="${T}" width="${step}" height="${H - T - B}" data-tip="${esc(p.label)}: ${fmt(p.count)}"/>
      ${i % every === 0 ? `<text x="${x}" y="${H - 6}">${esc(p.label)}</text>` : ''}`;
    }).join('')}</svg>`;
}

const PERIOD_NAMES = { daily: 'Daily', weekly: 'Weekly (Monday start)', monthly: 'Monthly', yearly: 'Yearly' };
const trendCard = (data, cls) => card(`${PERIOD_NAMES[state.period]} enquiry trend`,
  `<div class="tabs">${Object.keys(PERIOD_NAMES).map((p) => `<button type="button" data-period="${p}" class="${p === state.period ? 'active' : ''}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}</div>${columns(data.trends[state.period])}`, cls);

const known = (items) => items.filter((i) => i.label !== 'N/A' && i.label !== 'Other');
function ranking(items, filterKey, limit = 10) {
  const total = items.reduce((s, i) => s + i.count, 0);
  const rows = known(items).slice(0, limit);
  if (!rows.length) return empty();
  const max = Math.max(...rows.map((r) => r.count));
  return `<table class="mini"><thead><tr><th class="rank">#</th><th>Location</th><th class="num">Enquiries</th><th class="num">Share</th><th style="width:28%"></th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="rowlink" data-filter="${filterKey}" data-value="${esc(r.label)}" style="cursor:pointer"><td class="rank">${i + 1}</td><td>${esc(r.label)}</td><td class="num">${fmt(r.count)}</td><td class="num">${pct(r.count, total)}</td>
    <td><span class="track"><i style="width:${(r.count / max) * 100}%;background:${colour(filterKey, r.label)}"></i></span></td></tr>`).join('')}</tbody></table>`;
}

/** Findings computed only from the loaded records. Nothing here is hard-coded. */
function insights(d) {
  const out = [];
  const total = d.kpis.total;
  if (!total) return out;
  const lead = (items, noun) => { const t = known(items)[0]; if (t) out.push(`${esc(t.label)} is the most common ${noun}: ${fmt(t.count)} of ${fmt(total)} enquiries (${pct(t.count, total)}).`); };
  lead(d.type, 'property type');
  lead(d.size, 'property size');
  lead(d.affiliation, 'property affiliation');
  const topCity = known(d.city)[0];
  if (topCity) {
    out.push(`${esc(topCity.label)} leads on location with ${fmt(topCity.count)} enquiries (${pct(topCity.count, total)}).`);
    const i = d.typeByCity.rows.indexOf(topCity.label);
    if (i >= 0) {
      const cells = d.typeByCity.cells[i].map((n, j) => ({ n, label: d.typeByCity.cols[j] })).filter((c) => c.label !== 'N/A' && c.label !== 'Other').sort((a, b) => b.n - a.n);
      if (cells[0] && cells[0].n) out.push(`In ${esc(topCity.label)}, ${esc(cells[0].label)} is the leading property type (${fmt(cells[0].n)} enquiries).`);
    }
  }
  const top3 = known(d.city).slice(0, 3);
  if (top3.length === 3) out.push(`The top 3 locations (${top3.map((c) => esc(c.label)).join(', ')}) account for ${pct(top3.reduce((s, c) => s + c.count, 0), total)} of enquiries.`);
  for (const [items, name] of [[d.city, 'City'], [d.type, 'Property type'], [d.size, 'Property size'], [d.affiliation, 'Affiliation']]) {
    const missing = items.find((i) => i.label === 'N/A');
    if (missing) out.push(`${name} is blank for ${fmt(missing.count)} of ${fmt(total)} enquiries (${pct(missing.count, total)}).`);
  }
  return out;
}
const insightList = (d) => { const list = insights(d); return list.length ? `<ul class="insights">${list.map((t) => `<li>${t}</li>`).join('')}</ul>` : empty(); };

/* ---------- pages ---------- */
const VIEWS = {
  async overview() {
    const d = await getJson(`/api/analytics?${query()}`);
    const k = d.kpis;
    const kpi = (label, value, note) => `<div class="card kpi"><span class="k-label">${label}</span><strong>${fmt(value)}</strong><span>${note}</span></div>`;
    return `<div class="kpis">${kpi('Total enquiries', k.total, k.undated ? `${k.undated} without a readable date` : 'matching the filters')}
      ${kpi('New enquiries', k.new, `last ${k.newWindowDays} days`)}${kpi('Received today', k.today, esc(d.today))}
      ${kpi('This week', k.week, 'since Monday')}${kpi('This month', k.month, 'month to date')}</div>
      <div class="grid">${trendCard(d, 'c6')}${card('Property type', donut(d.type, 'type'), 'c3')}${card('Property size', donut(d.size, 'size'), 'c3')}
      ${card('Enquiries by city', bars(d.city, 'city', 8), 'c4')}${card('Top enquiry locations', ranking(d.city, 'city', 8), 'c5')}${card('Property affiliation', donut(d.affiliation, 'affiliation'), 'c3')}</div>
      <p class="muted">New, today, week and month ignore the From/To filter.</p>`;
  },

  async enquiries() {
    const d = await getJson(`/api/enquiries?${query({ sort: state.sort, dir: state.dir, page: state.page, pageSize: state.pageSize })}`);
    state.page = d.page;
    const cols = [['enquiryId', 'Enquiry ID', 'id'], ['date', 'Received', 'mono'], ['name', 'Name', ''], ['phone', 'Phone', 'mono'], ['email', 'Email', ''], ['city', 'City', ''],
      ['propertyType', 'Property type', 'ptype'], ['propertySize', 'Property size', ''], ['affiliation', 'Affiliation', '']];
    const link = (format) => `<a class="btn" href="/api/export?${esc(query({ format, sort: state.sort, dir: state.dir }))}">Export ${format.toUpperCase()}</a>`;
    const totalAll = state.meta?.total;
    const head = `<div class="listhead"><div class="count"><b>${fmt(d.total)}</b> <span>matching ${d.total === 1 ? 'enquiry' : 'enquiries'}${totalAll !== undefined ? ` of ${fmt(totalAll)}` : ''}</span></div><span class="actions">${link('csv')}${link('xlsx')}</span></div>`;
    if (!d.total) return card('', head + empty());
    const cell = (r, [f, , kind]) => {
      const v = r[f];
      const inner = v === '' || v === null || v === undefined ? '<span class="muted">N/A</span>' : kind === 'ptype' ? `<span class="tag">${esc(v)}</span>` : esc(v);
      return `<td class="c-${f} ${kind}" ${v ? `title="${esc(v)}"` : ''}>${inner}</td>`;
    };
    return card('', `${head}
      <div class="tbl-wrap"><table class="etable"><thead><tr>${cols.map(([f, t]) => `<th><button type="button" data-sort="${f}">${t}${state.sort === f ? (state.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
      <tbody>${d.items.map((r) => `<tr tabindex="0" data-id="${esc(r.key)}">${cols.map((c) => cell(r, c)).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="pager"><label>Rows <select id="pageSize">${[10, 25, 50, 100].map((n) => `<option ${n === state.pageSize ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <button type="button" data-page="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${d.page} of ${d.pages}</span>
      <button type="button" data-page="${d.page + 1}" ${d.page >= d.pages ? 'disabled' : ''}>Next</button></div>`);
  },

  async geography() {
    const d = await getJson(`/api/analytics?${query()}`);
    return `<div class="grid">${card('City-wise enquiry distribution', bars(d.city, 'city', 14), 'c4')}${card('Top 10 enquiry locations', ranking(d.city, 'city', 10), 'c5')}${card('Share by city', donut(d.city, 'city', 7), 'c3')}
      ${card('Property type by location', stacked(d.typeByCity, 'type', 'city'), 'c6', 'top 10 locations')}${card('Property size by location', stacked(d.sizeByCity, 'size', 'city'), 'c6', 'top 10 locations')}
      <div class="card c12"><details><summary>Show exact figures (all locations)</summary><div class="grid" style="margin:8px 0 0">${card('Property type by city', heatmap(d.typeByCity), 'c6')}${card('Property size by city', heatmap(d.sizeByCity), 'c6')}</div></details>
      <p class="muted" style="margin:8px 0 0">City names are grouped ignoring case, spacing and common spellings. Source values are unchanged.</p></div></div>`;
  },

  async property() {
    const d = await getJson(`/api/analytics?${query()}`);
    return `<div class="grid">${card('Property type', donut(d.type, 'type'), 'c4')}${card('Property size', donut(d.size, 'size'), 'c4')}${card('Property affiliation', donut(d.affiliation, 'affiliation'), 'c4')}
      ${card('Property type by city', stacked(d.typeByCity, 'type', 'city'), 'c6', 'top 10 cities')}${card('Property type by affiliation', stacked(d.typeByAffiliation, 'affiliation', 'type'), 'c6')}
      ${card('Insights from the current data', insightList(d), 'c12')}
      <div class="card c12"><details><summary>Show exact figures</summary><div class="grid" style="margin:8px 0 0">${card('Property type vs affiliation', heatmap(d.typeByAffiliation), 'c6')}${card('Property type vs city', heatmap(d.typeByCity), 'c6')}</div></details></div></div>`;
  },
};

/* ---------- sign-in (only shown when the server has a password set) ---------- */
const loginCard = () => `<div class="card" style="max-width:360px;margin:40px auto"><h2>Sign in</h2>
  <form id="login" class="login"><label class="muted">Dashboard password<input type="password" name="password" autocomplete="current-password" required style="width:100%;margin-top:4px"></label>
  <p id="login-error" class="failed" style="margin:8px 0" role="alert"></p><button type="submit" class="primary">Sign in</button></form></div>`;
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'login') return;
  e.preventDefault();
  const box = $('#login-error');
  box.textContent = '';
  try {
    await getJson('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: new FormData(e.target).get('password') }) });
    load();
  } catch (error) { box.textContent = error.message; }
});

/* ---------- enquiry detail panel ---------- */
async function openDrawer(id) {
  state.openId = id;
  const drawer = $('#drawer');
  drawer.hidden = false; $('#backdrop').hidden = false;
  drawer.innerHTML = '<div class="state">Loading…</div>';
  try {
    const r = await getJson(`/api/enquiries/${encodeURIComponent(id)}`);
    if (state.openId !== id) return;
    const list = (pairs) => `<dl>${pairs.map(([t, v]) => `<dt>${t}</dt><dd>${na(v)}</dd>`).join('')}</dl>`;
    drawer.innerHTML = `<div class="d-head"><div><h2>${esc(r.name || 'Unnamed enquirer')}</h2><p>${esc(r.enquiryId || '')}${r.date ? ` · ${esc(`${r.date} ${r.time || ''}`.trim())} IST` : ''}</p></div><button type="button" data-close aria-label="Close details">Close ✕</button></div>
      <div class="d-body">
      <section class="d-sec"><h3>Contact</h3>${list([['Name', r.name], ['Phone', r.phone], ['Email', r.email]])}</section>
      <section class="d-sec"><h3>Property</h3>${list([['Location', r.city], ['Property type', r.propertyType], ['Property size', r.propertySize], ['Affiliation', r.affiliation]])}</section>
      <section class="d-sec"><h3>Enquiry</h3>${list([['Message', r.message], ['Email subject', r.emailSubject], ['Submitted (IST)', `${r.date} ${r.time}`.trim()]])}</section>
      <section class="d-sec"><h3>Reference IDs</h3>${list([['Enquiry ID', r.enquiryId], ['Gmail message ID', r.messageId], ['Gmail thread ID', r.threadId]])}</section>
      <section class="d-sec"><h3>Original email</h3>${r.originalBody ? `<pre>${esc(r.originalBody)}</pre>` : empty('No original email body stored.')}</section></div>`;
    drawer.querySelector('[data-close]').focus();
  } catch (error) {
    drawer.innerHTML = `<div class="d-head"><h2>Enquiry details</h2><button type="button" data-close>Close ✕</button></div><div class="state failed">${esc(error.message)}</div>`;
  }
}
function closeDrawer() {
  const was = state.openId;
  state.openId = '';
  $('#drawer').hidden = true; $('#backdrop').hidden = true;
  if (was) document.querySelector(`tr[data-id="${CSS.escape(was)}"]`)?.focus();
}

/* ---------- shell ---------- */
function banner() {
  const m = state.meta;
  if (!m) return '';
  const q = m.quality;
  let html = '';
  if (m.source === 'mock') html += '<div class="banner"><b>Sample data.</b> These are fictional records, not your Google Sheet.</div>';
  if (m.error) html += `<div class="banner bad">Refresh failed, showing the last loaded data. ${esc(m.error)}</div>`;
  const notes = [];
  if (q.duplicates) notes.push(`${q.duplicates} duplicate Gmail Message ID row(s) not counted`);
  if (q.undated) notes.push(`${q.undated} row(s) with an unreadable date`);
  if (q.missingMessageId) notes.push(`${q.missingMessageId} row(s) without a Gmail Message ID`);
  if (q.missingColumns.length) notes.push(`missing columns: ${q.missingColumns.join(', ')}`);
  if (notes.length) html += `<p class="muted">Data check: ${fmt(q.sourceRows)} sheet rows, ${fmt(m.total)} enquiries. ${esc(notes.join('; '))}.</p>`;
  return html;
}

async function render({ quiet = false } = {}) {
  const page = route();
  const token = ++renderToken;
  $('#title').textContent = PAGES[page];
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.hash === `#/${page}`));
  if (!quiet) $('#view').innerHTML = '<div class="state">Loading…</div>';
  $('#tooltip').hidden = true;
  try {
    const html = await VIEWS[page]();
    if (token === renderToken) $('#view').innerHTML = html;
  } catch (error) {
    if (token === renderToken && error.login) $('#view').innerHTML = loginCard();
    else if (token === renderToken) $('#view').innerHTML = `<div class="card state failed">${esc(error.message)}<p><button type="button" data-retry>Try again</button></p></div>`;
  }
}

function applyMeta(meta) {
  state.meta = meta;
  for (const [name, values] of Object.entries(meta.options)) {
    const select = $(`[name=${name}]`);
    const current = state.filters[name] || '';
    const list = current && !values.includes(current) ? [current, ...values] : values;
    select.innerHTML = `<option value="">All</option>${list.map((v) => `<option>${esc(v)}</option>`).join('')}`;
    select.value = current;
  }
  $('#banner').innerHTML = banner();
  $('#updated').textContent = `Data loaded ${new Date(meta.fetchedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
}

async function load(force = false, quiet = false) {
  $('#refresh').disabled = true;
  try {
    applyMeta(await getJson(force ? '/api/refresh' : '/api/meta', force ? { method: 'POST' } : undefined));
  } catch (error) {
    $('#banner').innerHTML = error.login ? '' : `<div class="banner bad">${esc(error.message)}</div>`;
  }
  $('#refresh').disabled = false;
  await render({ quiet });
}

function readFilters() {
  state.filters = Object.fromEntries(new FormData($('#filters')));
  state.page = 1;
  render({ quiet: true });
}

let typing;
$('#filters').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(readFilters, 250); });
$('#filters').addEventListener('reset', () => setTimeout(readFilters));
$('#filters').addEventListener('submit', (e) => e.preventDefault());

$('#view').addEventListener('click', (e) => {
  const el = e.target.closest('[data-filter],[data-sort],[data-page],[data-period],[data-id],[data-retry]');
  if (!el) return;
  const d = el.dataset;
  if (d.filter) { $(`[name=${d.filter}]`).value = d.value; return readFilters(); }
  if (d.sort) { state.dir = state.sort === d.sort && state.dir === 'asc' ? 'desc' : 'asc'; state.sort = d.sort; state.page = 1; }
  if (d.page) state.page = Number(d.page);
  if (d.period) state.period = d.period;
  if (d.id) { openDrawer(d.id); return; }
  if (d.retry !== undefined) return load(true);
  return render({ quiet: true });
});
$('#view').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.id) openDrawer(e.target.dataset.id); });
$('#view').addEventListener('change', (e) => { if (e.target.id === 'pageSize') { state.pageSize = Number(e.target.value); state.page = 1; render({ quiet: true }); } });
$('#drawer').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeDrawer(); });
$('#backdrop').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.openId) closeDrawer(); });

document.addEventListener('mousemove', (e) => {
  const target = e.target.closest?.('[data-tip]');
  const tip = $('#tooltip');
  tip.hidden = !target;
  if (!target) return;
  tip.textContent = target.getAttribute('data-tip');
  tip.style.left = `${Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`;
  tip.style.top = `${e.clientY + 14}px`;
});

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme').textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
  try { localStorage.setItem('theme', theme); } catch { /* storage blocked */ }
}
$('#theme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
let saved = 'light';
try { saved = localStorage.getItem('theme') || 'light'; } catch { /* storage blocked */ }
setTheme(saved);

$('#refresh').addEventListener('click', () => load(true, true));
window.addEventListener('hashchange', () => { closeDrawer(); render(); });

load().then(() => {
  const seconds = state.meta?.autoRefreshSeconds ?? 300;
  if (seconds > 0) setInterval(() => load(false, true), seconds * 1000);
});
