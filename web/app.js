/* NASA Procurement report - contracts, modifications and SAM.gov notices */
(function () {
'use strict';

const API = 'api.php';
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/* ---------------- Formatting ---------------- */
function money(v, exact) {
  if (v == null || isNaN(v)) return '—';
  if (exact) return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const a = Math.abs(v), s = v < 0 ? '-$' : '$';
  if (a >= 1e9) return s + (a / 1e9).toFixed(a >= 1e11 ? 0 : 2) + 'B';
  if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
  if (a >= 1e3) return s + (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
  return s + a.toFixed(0);
}
const num = v => (v ?? 0).toLocaleString('en-US');
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fdate(d) {
  if (!d) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : d;
}
function fmonth(ym) { const [y, m] = ym.split('-'); return m ? `${MONTHS[+m - 1]} ${y}` : y; }
function titleCase(s) {
  if (!s) return '';
  if (/[a-z]/.test(s)) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase())
    .replace(/\b(Llc|Inc|Usa|Nasa|Ii|Iii|Iv|Sls|Hls|Isa|Llp|Lp|Clps|Iss|Eus|Ula|Ppe|Halo|Spacex)\b/g, w => w.toUpperCase())
    .replace(/\bOf\b/g, 'of').replace(/\bAnd\b/g, 'and').replace(/\bThe\b(?!^)/g, 'the');
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* Search: words AND together, "quoted phrases", -exclude */
function parseQuery(q) {
  const pos = [], neg = [];
  const re = /(-?)"([^"]+)"|(-?)(\S+)/g; let m;
  while ((m = re.exec(q || ''))) {
    const negp = (m[1] || m[3]) === '-' && (m[2] || m[4].length > 1);
    const term = (m[2] || m[4] || '').toLowerCase().trim();
    if (!term || term === '-') continue;
    (negp ? neg : pos).push(term);
  }
  return { pos, neg, empty: !pos.length && !neg.length };
}
function matches(pq, hay) {
  for (const t of pq.pos) if (!hay.includes(t)) return false;
  for (const t of pq.neg) if (hay.includes(t)) return false;
  return true;
}

/* ---------------- Theme ---------------- */
const root = document.documentElement;
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : darkMQ.matches;
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
function paintThemeBtn() {
  const b = $('#themeBtn');
  b.innerHTML = isDark() ? SUN + '<span>Light</span>' : MOON + '<span>Dark</span>';
  b.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode');
}
$('#themeBtn').addEventListener('click', () => {
  const next = isDark() ? 'light' : 'dark';
  root.dataset.theme = next;
  try { localStorage.setItem('np-theme', next); } catch (e) {}
  themeChanged();
});
darkMQ.addEventListener('change', () => { if (!root.dataset.theme) themeChanged(); });
function themeChanged() {
  paintThemeBtn();
  maps.forEach(m => m.setTiles());
  rerenderCharts();
  if (cMap && lastContracts.length) renderContractMap(false);
  if (nMap && notices.data) notices.map();
}
paintThemeBtn();

/* ---------------- Charts ---------------- */
const SLOTS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'];
const slot = i => css(SLOTS[i]);
const OTHER = () => css('--text-3');
const charts = {};
const chartRenderers = {};
function chartDefaults() {
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css('--text-2');
  Chart.defaults.borderColor = css('--grid');
}
function drawChart(id, config) {
  chartDefaults();
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), config);
  return charts[id];
}
function rerenderCharts() { Object.values(chartRenderers).forEach(fn => fn && fn()); }
function tooltipBase() {
  return {
    backgroundColor: css('--surface'), titleColor: css('--text'), bodyColor: css('--text-2'), footerColor: css('--text'),
    borderColor: css('--border'), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true,
  };
}
function moneyAxis(stacked) {
  return { stacked, beginAtZero: true, grid: { color: css('--grid') }, border: { display: false },
    ticks: { callback: v => money(v), maxTicksLimit: 6 } };
}
function catAxis(stacked, labels) {
  return { stacked, grid: { display: false }, border: { color: css('--border') },
    ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 14, callback(v) { const l = labels[v]; return l && l.length === 7 ? fmonth(l) : l; } } };
}
function htmlLegend(el, items) {
  el.innerHTML = items.length > 1 ? items.map(i => `<span><i style="background:${i.color}"></i>${esc(i.label)}</span>`).join('') : '';
}

/* Build time buckets from [date, amount, seriesKey] rows */
function bucketize(rows, mode, seriesKeys) {
  const key = d => mode === 'year' ? d.slice(0, 4) : d.slice(0, 7);
  if (!rows.length) return { labels: [], data: {} };
  let first = rows[0][0], last = rows[0][0];
  for (const r of rows) { if (r[0] < first) first = r[0]; if (r[0] > last) last = r[0]; }
  const labels = [];
  if (mode === 'year') for (let y = +first.slice(0, 4); y <= +last.slice(0, 4); y++) labels.push(String(y));
  else {
    let y = +first.slice(0, 4), m = +first.slice(5, 7);
    const ly = +last.slice(0, 4), lm = +last.slice(5, 7);
    while (y < ly || (y === ly && m <= lm)) { labels.push(`${y}-${String(m).padStart(2, '0')}`); if (++m > 12) { m = 1; y++; } }
  }
  const pos = new Map(labels.map((l, i) => [l, i]));
  const data = {};
  seriesKeys.forEach(k => (data[k] = new Array(labels.length).fill(0)));
  for (const [d, amt, s] of rows) data[s][pos.get(key(d))] += amt;
  if (mode === 'cum') for (const k of seriesKeys) { let acc = 0; data[k] = data[k].map(v => (acc += v)); }
  return { labels, data };
}

/* Spending chart: series = programs, colors fixed per program (never by rank) */
function spendChart(canvasId, legendId, rows, mode, seriesDefs) {
  const keys = seriesDefs.map(s => s.key);
  const b = bucketize(rows, mode === 'cum' ? 'month' : mode, keys);
  if (mode === 'cum') for (const k of keys) { let acc = 0; b.data[k] = b.data[k].map(v => (acc += v)); }
  const stacked = true;
  const ds = seriesDefs.map(s => {
    const c = s.color();
    return mode === 'cum'
      ? { label: s.label, data: b.data[s.key], borderColor: c, backgroundColor: c + '33', fill: seriesDefs.length > 1 ? (s === seriesDefs[0] ? 'origin' : '-1') : 'origin',
          borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0, stepped: false }
      : { label: s.label, data: b.data[s.key], backgroundColor: c, borderColor: css('--surface'), borderWidth: seriesDefs.length > 1 ? { top: 1 } : 0,
          borderRadius: seriesDefs.length > 1 ? 0 : 3, borderSkipped: 'start', maxBarThickness: 28 };
  });
  htmlLegend(document.getElementById(legendId), seriesDefs.map(s => ({ label: s.label, color: s.color() })));
  const tb = tooltipBase();
  return drawChart(canvasId, {
    type: mode === 'cum' ? 'line' : 'bar',
    data: { labels: b.labels, datasets: ds },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { ...tb, itemSort: (a, b2) => Math.abs(b2.raw) - Math.abs(a.raw),
          filter: i => i.raw !== 0 || seriesDefs.length === 1,
          callbacks: {
            title: items => { const l = b.labels[items[0].dataIndex]; return l.length === 7 ? fmonth(l) : l; },
            label: i => ` ${i.dataset.label}: ${money(i.raw)}`,
            footer: items => seriesDefs.length > 1 ? `Total: ${money(items.reduce((s, i) => s + i.raw, 0))}` : '',
          } },
      },
      scales: { x: catAxis(stacked, b.labels), y: moneyAxis(stacked) },
    },
  });
}

/* ---------------- Maps ---------------- */
const maps = [];
function makeMap(elId) {
  const map = L.map(elId, { scrollWheelZoom: false, worldCopyJump: true, minZoom: 2 }).setView([38.5, -96], 4);
  let tiles = null;
  const obj = {
    map, layer: L.layerGroup().addTo(map),
    setTiles() {
      if (tiles) map.removeLayer(tiles);
      // OpenStreetMap tiles; dark mode darkens them with a CSS filter on the tile pane (see style.css)
      tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
    },
  };
  obj.setTiles();
  map.on('focus', () => map.scrollWheelZoom.enable());
  map.on('blur', () => map.scrollWheelZoom.disable());
  maps.push(obj);
  return obj;
}
/* Circles sized by value; fit to points the first time / when asked */
function plotPoints(m, pts, opts) {
  m.layer.clearLayers();
  const max = Math.max(1, ...pts.map(p => p.size));
  const color = css('--brand'), ring = css('--surface');
  const sorted = pts.slice().sort((a, b) => b.size - a.size);
  for (const p of sorted) {
    const r = 5 + 25 * Math.sqrt(Math.max(0, p.size) / max);
    const c = L.circleMarker([p.lat, p.lon], { radius: r, color: ring, weight: 2, fillColor: color, fillOpacity: p.approx ? 0.35 : 0.6 });
    c.bindTooltip(p.tip, { direction: 'top', offset: [0, -r] });
    c.bindPopup(p.popup, { maxWidth: 320 });
    c.addTo(m.layer);
  }
  if (opts && opts.fit && pts.length) {
    // Frame the lower 48 when nearly everything is there, so one overseas point doesn't zoom out to the world
    const us = pts.filter(p => p.lat > 24 && p.lat < 50 && p.lon > -125 && p.lon < -66);
    const sz = a => a.reduce((s, p) => s + Math.max(1, p.size), 0);
    const use = us.length && sz(us) >= 0.9 * sz(pts) ? us : pts;
    const b = L.latLngBounds(use.map(p => [p.lat, p.lon]));
    m.map.fitBounds(b.pad(0.15), { maxZoom: 7 });
  }
}

/* ---------------- Tables ---------------- */
/* cols: {key, label, num, sort:false, render(row)}; state: {sort, dir, page, per} */
function renderTable(tableEl, pagerEl, rows, cols, st, onRow, onChange, opts = {}) {
  const per = st.per || 50;
  const total = opts.total ?? rows.length;
  const pages = Math.max(1, Math.ceil(total / per));
  if (st.page > pages) st.page = pages;
  const pageRows = opts.serverPaged ? rows : rows.slice((st.page - 1) * per, st.page * per);
  tableEl.innerHTML = `<thead><tr>${cols.map(c => {
    const sorted = st.sort === c.key;
    const aria = sorted ? ` aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    return `<th class="${c.sort === false ? '' : 'sortable'} ${c.num ? 'num' : ''}" data-k="${c.key}"${aria} scope="col"${tipAttr(c.tip ?? c.label)}><span class="lbl">${esc(c.label)}</span>${c.sort === false ? '' : `<span class="arrow">${sorted ? (st.dir === 'asc' ? '▲' : '▼') : '↕'}</span>`}</th>`;
  }).join('')}</tr></thead><tbody>${pageRows.length ? pageRows.map((r, i) =>
    `<tr data-i="${i}" tabindex="0">${cols.map(c => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.render(r)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols.length}" class="empty">Nothing matches these filters.</td></tr>`}</tbody>`;
  $$('th.sortable', tableEl).forEach(th => th.addEventListener('click', () => {
    const k = th.dataset.k;
    if (st.sort === k) st.dir = st.dir === 'asc' ? 'desc' : 'asc';
    else { st.sort = k; st.dir = cols.find(c => c.key === k).num || /date|first|last|end|posted|deadline/.test(k) ? 'desc' : 'asc'; }
    st.page = 1; onChange();
  }));
  $$('tbody tr[data-i]', tableEl).forEach(tr => {
    const open = e => { if (e.target.closest('a,button')) return; onRow(pageRows[+tr.dataset.i]); };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(e); });
  });
  const from = total ? (st.page - 1) * per + 1 : 0, to = Math.min(total, st.page * per);
  pagerEl.innerHTML = pages > 1 || total > 10 ? `<span>${num(from)}–${num(to)} of ${num(total)}</span><span class="sp"></span>
    <button class="btn" data-p="1" ${st.page <= 1 ? 'disabled' : ''}>«</button>
    <button class="btn" data-p="${st.page - 1}" ${st.page <= 1 ? 'disabled' : ''}>‹ Prev</button>
    <span>Page ${st.page} of ${num(pages)}</span>
    <button class="btn" data-p="${st.page + 1}" ${st.page >= pages ? 'disabled' : ''}>Next ›</button>
    <button class="btn" data-p="${pages}" ${st.page >= pages ? 'disabled' : ''}>»</button>` : '';
  $$('button[data-p]', pagerEl).forEach(b => b.addEventListener('click', () => { st.page = +b.dataset.p; onChange(); tableEl.closest('.card').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
}
function sortRows(rows, cols, st) {
  const col = cols.find(c => c.key === st.sort) || cols[0];
  const get = col.value || (r => r[col.key]);
  const dir = st.dir === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const x = get(a), y = get(b);
    if (x == null || x === '') return (y == null || y === '') ? 0 : 1;
    if (y == null || y === '') return -1;
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
  });
}
function csvDownload(name, header, rows) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([[header, ...rows].map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------------- App state (mirrored in the URL hash) ---------------- */
const DEFAULTS = {
  tab: 'contracts',
  q: '', program: '', recipient: '', state: '', kind: '', from: '', to: '', type: '', min: '', moddesc: '', inactive: '', loc: '',
  cs: 'last', cd: 'desc', cp: 1, ms: 'date', md: 'desc', mp: 1, cmode: 'cum', mmode: 'year', cbasis: 'r',
  nq: '', ntype: '', noffice: '', nstate: '', nset: '', nfrom: '', nto: '', nmin: '', nfull: '', nopen: '', nloc: '',
  ns: 'posted', nd: 'desc', np: 1, nper: 50, nbasis: 'pop', open: '',
};
const S = { ...DEFAULTS };
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  Object.assign(S, DEFAULTS);
  for (const k of Object.keys(DEFAULTS)) if (p.has(k)) S[k] = typeof DEFAULTS[k] === 'number' ? (+p.get(k) || DEFAULTS[k]) : p.get(k);
}
function writeHash() {
  const p = new URLSearchParams();
  for (const k of Object.keys(DEFAULTS)) if (String(S[k]) !== String(DEFAULTS[k])) p.set(k, S[k]);
  const h = p.toString();
  history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
}

/* ---------------- Tabs ---------------- */
function showTab(tab) {
  S.tab = tab;
  $$('.tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
  $('#view-contracts').hidden = tab !== 'contracts';
  $('#view-mods').hidden = tab !== 'mods';
  $('#view-notices').hidden = tab !== 'notices';
  $('#cfilters').hidden = tab === 'notices';
  $('#cchips').hidden = tab === 'notices';
  $('#f-type-wrap').hidden = tab !== 'mods';
  $('#f-min-wrap').hidden = tab !== 'mods';
  writeHash();
  renderContractsAndMods();  // also keeps the tab counts current
  if (tab === 'notices') notices.ensure();
  setTimeout(() => maps.forEach(m => m.map.invalidateSize()), 0);
}
$$('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));

/* =====================================================================
   Tracked contracts + modifications (all client-side)
   ===================================================================== */
let C = [], M = [], byId = new Map(), programs = [];

async function loadContracts() {
  const r = await fetch(`${API}?action=contracts`);
  if (!r.ok) throw new Error('contracts ' + r.status);
  const d = await r.json();
  C = d.contracts;
  C.forEach((c, i) => { c.i = i; c.children = []; c.mods = []; byId.set(c.id, c); });
  for (const c of C) {
    const p = c.parent && byId.get(c.parent);
    if (p) { p.children.push(c); c.parentObj = p; }
  }
  for (const c of C) {
    let r0 = c; const seen = new Set();
    while (r0.parentObj && !seen.has(r0)) { seen.add(r0); r0 = r0.parentObj; }
    c.root = r0;
    // Task orders are labelled "<parent name> - <PIID>: <description>"; keep the readable part
    c.short = c.parentObj && c.name && c.name.startsWith(c.parentObj.name + ' - ') ? c.name.slice(c.parentObj.name.length + 3) : c.name;
    c.kind = c.idv ? 'idv' : c.parentObj ? 'child' : 'contract';
    c.rcp = titleCase(c.recipient || '');
  }
  M = d.mods.map(a => {
    const c = C[a[0]];
    const m = { c, date: a[1] || '', amt: a[2], no: a[3], type: a[4], tdesc: d.strings[a[5]], desc: d.strings[a[6]], aware: a[7] };
    c.mods.push(m);
    return m;
  });
  for (const c of C) {
    c.total = c.mods.reduce((s, m) => s + m.amt, 0);
    c.first = c.mods.reduce((s, m) => (!s || (m.date && m.date < s) ? m.date : s), '');
    c.last = c.mods.reduce((s, m) => (m.date > s ? m.date : s), '');
    c.hay = [c.name, c.id, c.piid, c.parent_piid, c.recipient, c.parent_recipient, c.description, c.office, c.r_city, c.r_state,
      c.p_city, c.p_state, c.psc, c.naics, c.type_description, c.root.name].join(' ').toLowerCase();
    c.modHay = c.mods.map(m => m.desc).filter((v, i, a) => a.indexOf(v) === i).join(' ').toLowerCase();
  }
  // Programs = top-level contracts; colour slots go to the 7 biggest, fixed for the session
  const progMap = new Map();
  for (const c of C) progMap.set(c.root.id, (progMap.get(c.root.id) || 0) + c.total);
  programs = [...progMap.entries()].map(([id, total]) => ({ id, total, name: byId.get(id).name })).sort((a, b) => b.total - a.total);
  programs.forEach((p, i) => { p.slot = i < 7 ? i : -1; });
  $('#updated').textContent = d.updated ? `Last contract update ${fdate(d.updated)}.` : '';
  fillContractFilters();
  renderFeed();
}

/* ---------- Latest spending feed: newest actions that moved money, ignoring the filters ---------- */
const FEED_N = 8;
let feedMods = [];
function renderFeed() {
  feedMods = M.filter(m => m.amt !== 0 && m.date)
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.aware > a.aware ? 1 : b.aware < a.aware ? -1 : 0))
    .slice(0, FEED_N);
  if (!feedMods.length) return;
  $('#feed-list').innerHTML = feedMods.map((m, i) => {
    const c = m.c;
    const what = m.type ? titleCase(m.tdesc) : 'Base award';
    return `<li class="feed-item">
      <div class="top"><span class="amt${m.amt < 0 ? ' neg' : ''}" title="${esc(money(m.amt, true))}">${m.amt > 0 ? '+' : ''}${money(m.amt)}</span>
        <span class="date">${fdate(m.date)}</span></div>
      <a class="name" href="#" data-feed="${i}" title="${esc(titleCase(c.short))}">${esc(titleCase(c.short))}</a>
      <div class="s" title="${esc(c.rcp)}${c.root !== c ? ' · ' + esc(titleCase(c.root.name)) : ''}">${esc(c.rcp)}${c.root !== c ? ' · ' + esc(titleCase(c.root.name)) : ''}</div>
      <div class="s"><span${tipAttr(ACTION_TIPS[m.type || ''], true)}>${esc(what)}</span> · <a class="ext" href="https://www.usaspending.gov/award/${encodeURIComponent(c.id)}" target="_blank" rel="noopener">USAspending ↗</a></div>
    </li>`;
  }).join('');
  $('#feed-hint').textContent = `newest ${feedMods.length} funding actions by action date`;
  $('#feed').hidden = false;
}
$('#feed-list').addEventListener('click', e => {
  const a = e.target.closest('[data-feed]');
  if (!a) return;
  e.preventDefault();
  const m = feedMods[+a.dataset.feed];
  if (m) openContract(m.c, m);
});
$('#feed-all').addEventListener('click', () => {
  S.ms = 'date'; S.md = 'desc'; S.mp = 1;
  showTab('mods');
  $('#view-mods').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function fillContractFilters() {
  const opt = (v, l, n) => `<option value="${esc(v)}">${esc(l)}${n != null ? ` (${n})` : ''}</option>`;
  const count = f => C.reduce((m, c) => (m.set(f(c), (m.get(f(c)) || 0) + 1), m), new Map());
  const pc = count(c => c.root.id);
  $('#f-program').innerHTML = opt('', 'All programs') + programs.slice().sort((a, b) => a.name.localeCompare(b.name))
    .map(p => opt(p.id, titleCase(p.name), pc.get(p.id))).join('');
  const rc = count(c => c.rcp);
  $('#f-recipient').innerHTML = opt('', 'All recipients') + [...rc.keys()].filter(Boolean).sort().map(r => opt(r, r, rc.get(r))).join('');
  const sc = count(c => c.r_state);
  $('#f-state').innerHTML = opt('', 'All states') + [...sc.keys()].filter(Boolean).sort().map(s => opt(s, s, sc.get(s))).join('');
  const tc = M.reduce((m, x) => (m.set(x.type + '|' + x.tdesc, (m.get(x.type + '|' + x.tdesc) || 0) + 1), m), new Map());
  $('#f-type').innerHTML = opt('', 'All action types') + [...tc.entries()].sort((a, b) => b[1] - a[1])
    .map(([k, n]) => { const [t, dsc] = k.split('|'); return opt(t || '_', t ? titleCase(dsc) : 'Base award / no type', n); }).join('');
}

const cf = { q: '#f-q', program: '#f-program', recipient: '#f-recipient', state: '#f-state', kind: '#f-kind', from: '#f-from', to: '#f-to', type: '#f-type', min: '#f-min' };
function syncContractInputs() {
  for (const [k, sel] of Object.entries(cf)) $(sel).value = S[k];
  $('#f-moddesc').checked = !!S.moddesc;
  $('#f-inactive').checked = !!S.inactive;
  for (const [id, key] of [['c-chart-mode', 'cmode'], ['m-chart-mode', 'mmode'], ['c-map-basis', 'cbasis']])
    $$(`#${id} button`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S[key])));
}
const rerenderContractsDebounced = debounce(() => { S.cp = 1; S.mp = 1; writeHash(); renderContractsAndMods(); }, 160);
for (const [k, sel] of Object.entries(cf)) {
  $(sel).addEventListener(k === 'q' || k === 'min' ? 'input' : 'change', () => { S[k] = $(sel).value; rerenderContractsDebounced(); });
}
$('#f-moddesc').addEventListener('change', e => { S.moddesc = e.target.checked ? '1' : ''; rerenderContractsDebounced(); });
$('#f-inactive').addEventListener('change', e => { S.inactive = e.target.checked ? '1' : ''; rerenderContractsDebounced(); });
$('#f-reset').addEventListener('click', () => {
  for (const k of ['q', 'program', 'recipient', 'state', 'kind', 'from', 'to', 'type', 'min', 'moddesc', 'inactive', 'loc']) S[k] = DEFAULTS[k];
  syncContractInputs(); rerenderContractsDebounced();
});
function segment(id, key, after) {
  $$(`#${id} button`).forEach(b => b.addEventListener('click', () => {
    S[key] = b.dataset.v; $$(`#${id} button`).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    writeHash(); after();
  }));
}
segment('c-chart-mode', 'cmode', () => chartRenderers.c());
segment('m-chart-mode', 'mmode', () => chartRenderers.m());
segment('c-map-basis', 'cbasis', () => { if (S.loc) { S.loc = ''; renderContractsAndMods(); } renderContractMap(true); });

function inRange(d) { return (!S.from || d >= S.from) && (!S.to || d <= S.to); }
const ranged = () => !!(S.from || S.to);

/* Contracts passing the shared filters (text match on contract, or on its mods if asked) */
function filteredContracts() {
  const pq = parseQuery(S.q);
  return C.filter(c => {
    if (!S.inactive && !c.active) return false;
    if (S.program && c.root.id !== S.program) return false;
    if (S.recipient && c.rcp !== S.recipient) return false;
    if (S.state && c.r_state !== S.state) return false;
    if (S.kind && c.kind !== S.kind) return false;
    if (S.loc) { const [la, lo] = S.loc.split(','); const ll = locOf(c); if (!ll || ll[0] !== la || ll[1] !== lo) return false; }
    if (!pq.empty && !matches(pq, S.moddesc ? c.hay + ' ' + c.modHay : c.hay)) return false;
    if (ranged() && !c.mods.some(m => inRange(m.date))) return false;
    return true;
  });
}
function locOf(c) {
  const la = S.cbasis === 'p' ? c.p_lat : c.r_lat, lo = S.cbasis === 'p' ? c.p_lon : c.r_lon;
  return la == null ? null : [la.toFixed(2), lo.toFixed(2)];
}
/* Modifications passing the filters (contract filters + mod-level type, amount, date, text) */
function filteredMods(cs) {
  const set = new Set(cs);
  const pq = parseQuery(S.q);
  const min = S.min === '' ? null : +S.min;
  return M.filter(m => {
    if (!set.has(m.c)) return false;
    if (!inRange(m.date)) return false;
    if (S.type && (m.type || '_') !== S.type) return false;
    if (min != null && Math.abs(m.amt) < min) return false;
    // Contract-level text already matched; with mod-description search on, each mod must match too
    if (S.moddesc && !pq.empty && !matches(pq, m.c.hay + ' ' + (m.desc || '').toLowerCase() + ' ' + m.no.toLowerCase() + ' ' + m.tdesc.toLowerCase())) return false;
    return true;
  });
}

function seriesFor(cs) {
  // Programs present in this result, in global size order (so a program keeps its slot as filters narrow);
  // one series if only one program (title names it); past 7, the rest fold into "All other programs"
  const present = new Set(cs.map(c => c.root.id));
  const ps = programs.filter(p => present.has(p.id));
  if (ps.length <= 1) return { defs: [{ key: 'all', label: ps[0] ? titleCase(ps[0].name) : 'Obligations', color: () => slot(0) }], keyOf: () => 'all' };
  const shown = ps.length <= 8 ? ps : ps.slice(0, 7);
  const defs = shown.map((p, i) => ({ key: p.id, label: titleCase(p.name), color: () => slot(i) }));
  if (ps.length > shown.length) defs.push({ key: 'other', label: `All other programs (${ps.length - shown.length})`, color: OTHER });
  const top = new Set(shown.map(p => p.id));
  return { defs, keyOf: c => (top.has(c.root.id) ? c.root.id : 'other') };
}

function renderContractsAndMods() {
  if (!C.length) return;
  const cs = filteredContracts();
  const ms = filteredMods(cs);
  renderChips();
  $('#tc-contracts').textContent = num(cs.length);
  $('#tc-mods').textContent = num(ms.length);
  if (S.tab === 'contracts') renderContracts(cs);
  if (S.tab === 'mods') renderMods(cs, ms);
}

function renderChips() {
  const chips = [];
  const lab = { q: 'Search', program: 'Program', recipient: 'Recipient', state: 'State', kind: 'Kind', from: 'From', to: 'To', type: 'Action', min: '|Amount| ≥', loc: 'Location', moddesc: 'Mod descriptions', inactive: 'Paused included' };
  for (const k of Object.keys(lab)) {
    if (!S[k]) continue;
    if ((k === 'type' || k === 'min') && S.tab !== 'mods') continue;
    let v = S[k];
    if (k === 'program') v = titleCase(byId.get(v)?.name || v);
    if (k === 'kind') v = $('#f-kind').selectedOptions[0]?.textContent;
    if (k === 'type') v = $('#f-type').selectedOptions[0]?.textContent;
    if (k === 'min') v = money(+v);
    if (k === 'loc') v = S.locLabel || v;
    if (k === 'moddesc' || k === 'inactive') v = 'on';
    chips.push(`<span class="chip">${esc(lab[k])}: <b>${esc(v)}</b><button data-k="${k}" aria-label="Remove ${esc(lab[k])} filter">×</button></span>`);
  }
  $('#cchips').innerHTML = chips.join('');
  $$('#cchips button').forEach(b => b.addEventListener('click', () => { S[b.dataset.k] = ''; syncContractInputs(); rerenderContractsDebounced(); }));
}

function kpis(el, items) {
  el.innerHTML = items.map(k => `<div class="kpi"><div class="label"${tipAttr(k.tip ?? k.label)}${GLOSSARY[k.tip ?? k.label] ? ' tabindex="0"' : ''}>${esc(k.label)}</div><div class="value">${k.value}</div>${k.note ? `<div class="note">${k.note}</div>` : ''}</div>`).join('');
}

/* ---------- Contracts tab ---------- */
const cCols = [
  { key: 'name', label: 'Contract', value: c => c.short, cls: 'title-cell', render: c => `<div class="t" title="${esc(titleCase(c.short))}">${esc(clip(titleCase(c.short), 110))}</div>
      <div class="s">${esc(c.piid || c.id)} ${c.kind === 'idv' ? '<span class="badge idv">IDV</span>' : c.kind === 'child' ? '<span class="badge">Order</span>' : ''} ${c.active ? '' : '<span class="badge off">Paused</span>'}</div>` },
  { key: 'program', label: 'Program', value: c => c.root.name, render: c => c.root === c ? '<span class="muted">—</span>' : esc(titleCase(c.root.name)) },
  { key: 'recipient', label: 'Recipient', value: c => c.rcp, render: c => esc(c.rcp) || '<span class="muted">—</span>' },
  { key: 'loc', label: 'Location', value: c => (c.r_state || '') + (c.r_city || ''), cls: 'nowrap', render: c => c.r_city ? esc(titleCase(c.r_city) + ', ' + c.r_state) : '<span class="muted">—</span>' },
  { key: 'obl', label: 'Obligated', tip: 'col:Obligated', num: true, value: c => c.rangeTotal, render: c => `<span class="${c.rangeTotal < 0 ? 'neg' : ''}">${money(c.rangeTotal)}</span>${c.kind === 'idv' && c.childTotal ? `<div class="muted" style="font-size:12px">+${money(c.childTotal)} in orders</div>` : ''}` },
  { key: 'ceiling', label: 'Ceiling', num: true, value: c => c.ceiling, render: c => money(c.ceiling) },
  { key: 'nmods', label: 'Mods', num: true, value: c => c.rangeMods, render: c => num(c.rangeMods) },
  { key: 'first', label: 'First action', cls: 'nowrap', render: c => fdate(c.first) },
  { key: 'last', label: 'Latest action', cls: 'nowrap', render: c => fdate(c.last) },
  { key: 'end', label: 'Ends', cls: 'nowrap', value: c => c.potential_end || c.end, render: c => fdate(c.potential_end || c.end) },
];
let lastContracts = [];
function renderContracts(cs) {
  for (const c of cs) {
    const mm = ranged() ? c.mods.filter(m => inRange(m.date)) : c.mods;
    c.rangeTotal = mm.reduce((s, m) => s + m.amt, 0);
    c.rangeMods = mm.length;
    c.childTotal = c.children.reduce((s, ch) => s + (ranged() ? ch.mods.filter(m => inRange(m.date)) : ch.mods).reduce((a, m) => a + m.amt, 0), 0);
  }
  lastContracts = cs;
  const total = cs.reduce((s, c) => s + c.rangeTotal, 0);
  const nm = cs.reduce((s, c) => s + c.rangeMods, 0);
  const latest = cs.reduce((s, c) => (c.last > s ? c.last : s), '');
  const latestC = cs.find(c => c.last === latest);
  const recips = new Set(cs.map(c => c.rcp).filter(Boolean));
  kpis($('#c-kpis'), [
    { label: 'Contracts', value: num(cs.length), note: `${cs.filter(c => c.kind === 'idv').length} IDVs · ${cs.filter(c => c.kind === 'child').length} task orders` },
    { label: 'Obligated', value: money(total), note: ranged() ? `between ${fdate(S.from) || 'start'} and ${fdate(S.to) || 'today'}` : 'all tracked modifications' },
    { label: 'Modifications', value: num(nm), note: `${recips.size} recipients` },
    { label: 'Latest action', value: latest ? fdate(latest) : '—', note: latestC ? esc(clip(titleCase(latestC.short), 70)) : '' },
  ]);
  const st = { sort: S.cs, dir: S.cd, page: S.cp, per: 50 };
  const sorted = sortRows(cs, cCols, st);
  renderTable($('#c-table'), $('#c-pager'), sorted, cCols, st, c => openContract(c), () => { S.cs = st.sort; S.cd = st.dir; S.cp = st.page; writeHash(); renderContracts(cs); });
  $('#c-count').textContent = `${num(cs.length)} of ${num(C.length)} · click a row for its history`;
  chartRenderers.c = () => {
    const { defs, keyOf } = seriesFor(cs);
    const rows = [];
    for (const c of cs) for (const m of c.mods) if (m.date && inRange(m.date)) rows.push([m.date, m.amt, keyOf(c)]);
    spendChart('c-chart', 'c-legend', rows, S.cmode, defs);
    $('#c-chart-hint').textContent = defs.length > 1 ? 'stacked by program' : '';
  };
  chartRenderers.c();
  renderContractMap(false);
}

let cMap, cMapFitted = '';
function renderContractMap(refit) {
  if (!cMap) cMap = makeMap('c-map');
  const groups = new Map();
  for (const c of lastContracts) {
    const ll = locOf(c);
    if (!ll) continue;
    const k = ll.join(',');
    if (!groups.has(k)) groups.set(k, { lat: +ll[0], lon: +ll[1], cs: [], amt: 0 });
    const g = groups.get(k);
    g.cs.push(c); g.amt += c.rangeTotal ?? c.total;
  }
  const pts = [...groups.entries()].map(([k, g]) => {
    const c0 = g.cs[0];
    const place = S.cbasis === 'p' ? `${titleCase(c0.p_city || '')}, ${c0.p_state || ''}` : `${titleCase(c0.r_city || '')}, ${c0.r_state || ''}`;
    const recips = [...new Set(g.cs.map(c => c.rcp))];
    const list = g.cs.slice().sort((a, b) => b.rangeTotal - a.rangeTotal).slice(0, 12)
      .map(c => `<li><a href="#" data-open="${esc(c.id)}">${esc(clip(titleCase(c.short), 70))}</a> <span class="muted">${money(c.rangeTotal)}</span></li>`).join('');
    return {
      lat: g.lat, lon: g.lon, size: Math.abs(g.amt),
      tip: `${esc(place)}: ${money(g.amt)} · ${g.cs.length} contract${g.cs.length > 1 ? 's' : ''}`,
      popup: `<div class="pop-title">${esc(place)}</div><div>${esc(recips.slice(0, 3).join(', '))}${recips.length > 3 ? '…' : ''}</div>
        <div>${money(g.amt)} obligated · ${g.cs.length} contract${g.cs.length > 1 ? 's' : ''}</div><ul>${list}</ul>
        ${g.cs.length > 12 ? `<div class="muted">and ${g.cs.length - 12} more</div>` : ''}
        <button class="btn pop-btn" data-loc="${k}" data-label="${esc(place)}">Show only this location</button>`,
    };
  });
  const sig = S.cbasis + pts.length + pts.map(p => p.lat).join();
  plotPoints(cMap, pts, { fit: refit || cMapFitted !== sig });
  cMapFitted = sig;
  const missing = lastContracts.filter(c => !locOf(c)).length;
  $('#c-map-hint').textContent = `${pts.length} locations${missing ? ` · ${missing} without one` : ''}`;
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-open]');
  if (a) { e.preventDefault(); const c = byId.get(a.dataset.open); if (c) openContract(c); return; }
  const b = e.target.closest('[data-loc]');
  if (b && b.closest('#c-map')) { S.loc = b.dataset.loc; S.locLabel = b.dataset.label; cMap.map.closePopup(); rerenderContractsDebounced(); return; }
  if (b && b.closest('#n-map')) { S.nloc = b.dataset.loc; S.nlocLabel = b.dataset.label; nMap.map.closePopup(); S.np = 1; notices.load(); }
});

/* ---------- Modifications tab ---------- */
const mCols = [
  { key: 'date', label: 'Action date', cls: 'nowrap', value: m => m.date, render: m => fdate(m.date) },
  { key: 'contract', label: 'Contract', cls: 'title-cell', value: m => m.c.short, render: m => `<div class="t">${esc(clip(titleCase(m.c.short), 90))}</div><div class="s">${esc(m.c.rcp)}${m.c.root !== m.c ? ' · ' + esc(titleCase(m.c.root.name)) : ''}</div>` },
  { key: 'no', label: 'Mod', cls: 'nowrap', render: m => esc(m.no === '0' || m.no === '' ? 'Base' : m.no) },
  { key: 'tdesc', label: 'Action type', render: m => `<span${tipAttr(ACTION_TIPS[m.type || ''], true)}>${esc(m.type ? titleCase(m.tdesc) : 'Base award')}</span>` },
  { key: 'amt', label: 'Obligation', num: true, render: m => `<span class="${m.amt < 0 ? 'neg' : m.amt === 0 ? 'muted' : ''}">${money(m.amt, true)}</span>` },
  { key: 'desc', label: 'Description', value: m => m.desc, render: m => `<span class="muted" style="font-size:12.5px">${esc((m.desc || '').length > 180 ? m.desc.slice(0, 180) + '…' : m.desc)}</span>` },
  { key: 'aware', label: 'Seen by bot', cls: 'nowrap', render: m => fdate(m.aware) },
];
let lastMods = [];
function renderMods(cs, ms) {
  lastMods = ms;
  const total = ms.reduce((s, m) => s + m.amt, 0);
  const pos = ms.filter(m => m.amt > 0), neg = ms.filter(m => m.amt < 0);
  const big = ms.reduce((b, m) => (!b || m.amt > b.amt ? m : b), null);
  kpis($('#m-kpis'), [
    { label: 'Modifications', value: num(ms.length), note: `across ${new Set(ms.map(m => m.c)).size} contracts` },
    { label: 'Net obligation', value: money(total), note: `${money(pos.reduce((s, m) => s + m.amt, 0))} added · ${money(neg.reduce((s, m) => s + m.amt, 0))} removed` },
    { label: 'Largest single action', value: big ? money(big.amt) : '—', note: big ? `${esc(clip(titleCase(big.c.short), 60))}, ${fdate(big.date)}` : '' },
    { label: 'Funding actions', value: num(ms.filter(m => m.amt !== 0).length), note: `${num(ms.filter(m => m.amt === 0).length)} with no money attached` },
  ]);
  const st = { sort: S.ms, dir: S.md, page: S.mp, per: 100 };
  renderTable($('#m-table'), $('#m-pager'), sortRows(ms, mCols, st), mCols, st, m => openContract(m.c, m),
    () => { S.ms = st.sort; S.md = st.dir; S.mp = st.page; writeHash(); renderMods(cs, ms); });
  $('#m-count').textContent = `${num(ms.length)} of ${num(M.length)} · click a row to open its contract`;
  chartRenderers.m = () => {
    const { defs, keyOf } = seriesFor([...new Set(ms.map(m => m.c))]);
    spendChart('m-chart', 'm-legend', ms.filter(m => m.date).map(m => [m.date, m.amt, keyOf(m.c)]), S.mmode, defs);
    // Action types: single series, horizontal bars of counts
    const tc = new Map();
    const codeOf = new Map();
    for (const m of ms) { const k = m.type ? titleCase(m.tdesc) : 'Base award'; tc.set(k, (tc.get(k) || 0) + 1); codeOf.set(k, m.type || ''); }
    const entries = [...tc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    drawChart('m-types', {
      type: 'bar',
      data: { labels: entries.map(e => e[0]), datasets: [{ label: 'Modifications', data: entries.map(e => e[1]), backgroundColor: slot(0), borderRadius: 3, borderSkipped: 'start', maxBarThickness: 18 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false }, tooltip: { ...tooltipBase(), callbacks: { label: i => ` ${num(i.raw)} modifications`, afterBody: it => { const t = ACTION_TIPS[codeOf.get(entries[it[0].dataIndex][0])]; return t ? ['', ...tipLines(t)] : []; } } } },
        scales: { x: { beginAtZero: true, grid: { color: css('--grid') }, border: { display: false }, ticks: { maxTicksLimit: 5 } },
          y: { grid: { display: false }, ticks: { callback(v) { const l = entries[v][0]; return l.length > 34 ? l.slice(0, 33) + '…' : l; } } } } },
    });
  };
  chartRenderers.m();
}

$('#c-csv').addEventListener('click', () => csvDownload('nasa-contracts.csv',
  ['Contract', 'Award ID', 'PIID', 'Kind', 'Program', 'Recipient', 'City', 'State', 'Obligated (tracked mods)', 'USAspending total obligation', 'Ceiling', 'Modifications', 'First action', 'Latest action', 'End', 'USAspending link'],
  sortRows(lastContracts, cCols, { sort: S.cs, dir: S.cd }).map(c => [c.short, c.id, c.piid, c.kind, c.root.name, c.rcp, c.r_city, c.r_state, c.rangeTotal.toFixed(2), c.total_obligation, c.ceiling, c.rangeMods, c.first, c.last, c.potential_end || c.end, `https://www.usaspending.gov/award/${c.id}`])));
$('#m-csv').addEventListener('click', () => csvDownload('nasa-contract-modifications.csv',
  ['Action date', 'Contract', 'Award ID', 'Recipient', 'Program', 'Modification', 'Action type', 'Obligation', 'Description', 'Seen by bot'],
  sortRows(lastMods, mCols, { sort: S.ms, dir: S.md }).map(m => [m.date, m.c.short, m.c.id, m.c.rcp, m.c.root.name, m.no, m.type ? m.tdesc : 'Base award', m.amt.toFixed(2), m.desc, m.aware])));

/* ---------- Contract detail ---------- */
const dlg = $('#detail');
$('#d-close').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener('close', () => { S.open = ''; writeHash(); delete chartRenderers.d; ['d-cum', 'd-bars'].forEach(id => { if (charts[id]) { charts[id].destroy(); delete charts[id]; } }); });
function meta(items) {
  return `<div class="meta">${items.filter(i => i[1] != null && i[1] !== '').map(([k, v]) => `<div><div class="k"${tipAttr(k)}${GLOSSARY[k] ? ' tabindex="0"' : ''}>${esc(k)}</div><div class="v">${v}</div></div>`).join('')}</div>`;
}
function openContract(c, focusMod) {
  S.open = 'c:' + c.id; writeHash();
  $('#d-title').textContent = titleCase(c.short);
  $('#d-sub').innerHTML = `${esc(c.piid || '')} · <span${tipAttr(CONTRACT_TYPE_TIPS[c.type_description] || '', true)}>${esc(c.type_description ? titleCase(c.type_description) : c.kind)}</span>${c.parentObj ? ` · under <a href="#" data-open="${esc(c.parentObj.id)}">${esc(titleCase(c.parentObj.name))}</a>` : ''}`;
  const hasKids = c.children.length > 0;
  const own = c.mods.reduce((s, m) => s + m.amt, 0);
  const kidsTotal = c.children.reduce((s, k) => s + k.total, 0);
  const loc = (city, st, zip) => city ? esc(`${titleCase(city)}, ${st || ''} ${zip || ''}`) : null;
  const body = $('#d-body');
  body.innerHTML = `
    <div class="d-links"><a class="btn" href="https://www.usaspending.gov/award/${encodeURIComponent(c.id)}" target="_blank" rel="noopener">Open on USAspending ↗</a>
      <button class="btn" type="button" id="d-filter">Show its modifications</button>
      ${hasKids ? `<button class="btn" type="button" id="d-kids">Show its ${c.children.length} task orders</button>` : ''}</div>
    ${meta([
      ['Recipient', esc(c.rcp) + (c.parent_recipient && titleCase(c.parent_recipient) !== c.rcp ? `<div class="muted">parent: ${esc(titleCase(c.parent_recipient))}</div>` : '')],
      ['Recipient location', loc(c.r_city, c.r_state, c.r_zip)],
      ['Place of performance', loc(c.p_city, c.p_state, c.p_zip)],
      ['Awarding office', esc(titleCase(c.office || ''))],
      ['Obligated (tracked mods)', money(own, true)],
      hasKids ? ['Obligated in task orders', money(kidsTotal, true)] : ['', ''],
      ['USAspending total obligation', c.total_obligation != null ? money(c.total_obligation, true) : null],
      ['Outlays', c.total_outlay != null ? money(c.total_outlay, true) : null],
      ['Ceiling (base + all options)', c.ceiling ? money(c.ceiling, true) : null],
      ['Signed', fdate(c.date_signed)],
      ['Period of performance', c.start ? `${fdate(c.start)} – ${fdate(c.potential_end || c.end)}` : null],
      ['Modifications', num(c.mods.length)],
      ['Product / service', esc(titleCase(c.psc || ''))],
      ['NAICS', esc(c.naics || '')],
      ['Tracking since', fdate(c.aware)],
      ['Status', c.active ? 'Watched hourly' : 'Paused'],
    ])}
    ${c.description ? `<div class="desc">${esc(c.description)}</div>` : ''}
    <div class="card-h" style="padding:16px 0 0"><h2${tipAttr('Spending history')}>Spending history</h2>
      ${hasKids ? `<div class="right"><label class="check"><input type="checkbox" id="d-incl" checked> Include task orders</label></div>` : ''}</div>
    <div class="grid2" style="margin-top:8px">
      <div><div class="muted" style="font-size:12px;margin-bottom:4px">Cumulative obligations</div><div class="chart-box" style="height:220px"><canvas id="d-cum"></canvas></div></div>
      <div><div class="muted" style="font-size:12px;margin-bottom:4px">Each action</div><div class="chart-box" style="height:220px"><canvas id="d-bars"></canvas></div></div>
    </div>
    <div class="card-h" style="padding:16px 0 6px"><h2${tipAttr('Modifications')}>Modifications</h2><span class="hint" id="d-mcount"></span>
      <div class="right"><label class="field search" style="min-width:220px"><input id="d-mq" type="search" placeholder="Filter these modifications"></label></div></div>
    <div class="table-wrap" style="max-height:460px;overflow:auto"><table class="data" id="d-mtable"></table></div>
    <div class="pager" id="d-mpager"></div>
    ${hasKids ? `<div class="card-h" style="padding:16px 0 6px"><h2${tipAttr('Task / delivery orders')}>Task / delivery orders</h2><span class="hint">${c.children.length} tracked</span></div>
      <div class="table-wrap" style="max-height:420px;overflow:auto"><table class="data" id="d-kids-table"></table></div><div class="pager" id="d-kpager"></div>` : ''}`;

  const allMods = () => (hasKids && $('#d-incl')?.checked ? [c, ...c.children] : [c]).flatMap(x => x.mods);
  const dcols = [mCols[0], { ...mCols[1], label: 'Order', render: m => esc(m.c === c ? 'This contract' : (m.c.piid || titleCase(m.c.short))) }, mCols[2], mCols[3], mCols[4],
    { key: 'desc', label: 'Description', value: m => m.desc, render: m => `<span style="font-size:12.5px">${esc(m.desc)}</span>` }];
  const dst = { sort: 'date', dir: 'desc', page: 1, per: 200 };
  const drawMods = () => {
    const pq = parseQuery($('#d-mq').value);
    const mods = allMods().filter(m => pq.empty || matches(pq, [m.desc, m.no, m.tdesc, m.c.piid, m.c.short, m.date].join(' ').toLowerCase()));
    const cols = hasKids && $('#d-incl')?.checked ? dcols : dcols.filter(x => x.label !== 'Order');
    renderTable($('#d-mtable'), $('#d-mpager'), sortRows(mods, cols, dst), cols, dst, () => {}, drawMods);
    $('#d-mcount').textContent = `${num(mods.length)} actions · ${money(mods.reduce((s, m) => s + m.amt, 0))}`;
    if (focusMod) { const i = sortRows(mods, cols, dst).indexOf(focusMod); if (i >= 0 && i < dst.per) { const tr = $(`#d-mtable tbody tr[data-i="${i}"]`); if (tr) { tr.style.background = 'var(--surface-2)'; setTimeout(() => tr.scrollIntoView({ block: 'center' }), 50); } } focusMod = null; }
  };
  const drawCharts = () => {
    const mods = allMods().filter(m => m.date).sort((a, b) => (a.date < b.date ? -1 : 1));
    let acc = 0;
    const pts = mods.map(m => ({ x: Date.parse(m.date), y: (acc += m.amt), m }));
    const tb = tooltipBase();
    const xAxis = { type: 'linear', grid: { display: false }, border: { color: css('--border') },
      ticks: { maxTicksLimit: 7, callback: v => { const d = new Date(v); return short ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; } } };
    const today = Date.parse(new Date().toISOString().slice(0, 10));
    const lastX = pts.length ? Math.max(today, pts[pts.length - 1].x) : today;
    const pad = pts.length ? Math.max(86400000 * 15, (lastX - pts[0].x) * 0.02) : 0;
    const short = pts.length && lastX - pts[0].x < 86400000 * 400 && new Date(pts[0].x).getUTCFullYear() === new Date(lastX).getUTCFullYear();
    if (pts.length) {
      xAxis.min = pts[0].x - pad; xAxis.max = lastX + pad;
      // Start the step line at $0 and carry the running total to today, so even one action draws a line
      pts.unshift({ x: pts[0].x - pad, y: 0, m: null });
      pts.push({ x: lastX, y: pts[pts.length - 1].y, m: null });
    }
    const titleOf = items => { const m = items[0].raw.m; if (!m) return fdate(new Date(items[0].raw.x).toISOString()); return `${fdate(m.date)} · ${m.no === '0' || !m.no ? 'Base award' : 'Mod ' + m.no}${m.c !== c ? ' · ' + (m.c.piid || '') : ''}`; };
    drawChart('d-cum', { type: 'line',
      data: { datasets: [{ label: 'Cumulative', data: pts, borderColor: slot(0), backgroundColor: slot(0) + '26', fill: 'origin', stepped: 'before', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: { legend: { display: false }, tooltip: { ...tb, callbacks: { title: titleOf, label: i => ` Cumulative ${money(i.raw.y)}`, afterLabel: i => (i.raw.m ? ` This action ${money(i.raw.m.amt)}` : '') } } },
        scales: { x: xAxis, y: moneyAxis(false) } } });
    const bars = mods.filter(m => m.amt !== 0).map(m => ({ x: Date.parse(m.date), y: m.amt, m }));
    drawChart('d-bars', { type: 'bar',
      data: { datasets: [{ label: 'Obligation', data: bars, backgroundColor: bars.map(b => (b.y < 0 ? css('--neg') : slot(0))), barThickness: 4, borderRadius: 2, borderSkipped: false }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: { legend: { display: false }, tooltip: { ...tb, callbacks: { title: titleOf, label: i => ` ${money(i.raw.y, true)}`, afterLabel: i => ` ${titleCase(i.raw.m.tdesc || '')}` } } },
        scales: { x: { ...xAxis }, y: { ...moneyAxis(false), beginAtZero: true } } } });
  };
  chartRenderers.d = drawCharts;
  $('#d-mq').addEventListener('input', debounce(() => { dst.page = 1; drawMods(); }, 150));
  $('#d-incl')?.addEventListener('change', () => { drawCharts(); drawMods(); });
  $('#d-filter').addEventListener('click', () => {
    dlg.close(); Object.assign(S, { program: c.root.id, q: c.piid || '', kind: '', recipient: '', state: '', loc: '' });
    syncContractInputs(); showTab('mods');
  });
  $('#d-kids')?.addEventListener('click', () => $('#d-kids-table').scrollIntoView({ behavior: 'smooth' }));
  if (hasKids) {
    const kst = { sort: 'last', dir: 'desc', page: 1, per: 500 };
    const kcols = [cCols[0], { key: 'obl', label: 'Obligated', tip: 'order:Obligated', num: true, value: k => k.total, render: k => money(k.total) },
      { key: 'nmods', label: 'Mods', num: true, value: k => k.mods.length, render: k => num(k.mods.length) }, cCols[7], cCols[8], cCols[9]];
    const drawKids = () => renderTable($('#d-kids-table'), $('#d-kpager'), sortRows(c.children, kcols, kst), kcols, kst, k => openContract(k), drawKids);
    drawKids();
  }
  if (!dlg.open) dlg.showModal();
  body.scrollTop = 0; dlg.scrollTop = 0;
  drawCharts(); drawMods();
}

/* =====================================================================
   SAM.gov notices (server-side search)
   ===================================================================== */
let nMap;
const TYPE_ORDER = [];
const notices = {
  loaded: false, meta: null, data: null, seq: 0,
  async ensure(metaOnly) {
    if (!this.meta) {
      const r = await fetch(`${API}?action=opp_meta`);
      this.meta = await r.json();
      Object.keys(this.meta.types).forEach(t => TYPE_ORDER.push(t));
      const opt = (v, l, n) => `<option value="${esc(v)}">${esc(l)}${n != null ? ` (${num(n)})` : ''}</option>`;
      $('#n-type').innerHTML = opt('', 'All types') + Object.entries(this.meta.types).map(([v, n]) => opt(v, v, n)).join('');
      $('#n-office').innerHTML = opt('', 'All offices') + Object.entries(this.meta.offices).map(([v, n]) => opt(v, titleCase(v), n)).join('');
      $('#n-state').innerHTML = opt('', 'All states') + Object.entries(this.meta.states).map(([v, n]) => opt(v, v, n)).join('');
      $('#n-setaside').innerHTML = opt('', 'Any') + Object.entries(this.meta.setasides).map(([v, n]) => opt(v, SETASIDE[v] || v, n)).join('');
      $('#tc-notices').textContent = num(this.meta.range.n);
      syncNoticeInputs();
    }
    if (metaOnly) return;
    if (!this.loaded) { this.loaded = true; await this.load(); }
    else setTimeout(() => nMap && nMap.map.invalidateSize(), 0);
  },
  params() {
    const p = new URLSearchParams({ action: 'opps', sort: S.ns, dir: S.nd, page: S.np, per: S.nper, basis: S.nbasis });
    const add = (k, v) => { if (v) p.append(k, v); };
    add('q', S.nq); add('type[]', S.ntype); add('office[]', S.noffice); add('state[]', S.nstate); add('setaside[]', S.nset);
    add('from', S.nfrom); add('to', S.nto); add('min', S.nmin); add('fulltext', S.nfull); add('open', S.nopen); add('loc', S.nloc);
    return p;
  },
  async load() {
    const seq = ++this.seq;
    writeHash();
    $('#view-notices').classList.add('loading');
    try {
      const r = await fetch(`${API}?${this.params()}`);
      const d = await r.json();
      if (seq !== this.seq) return;
      if (d.error) throw new Error(d.error);
      this.data = d;
      this.render();
    } catch (e) {
      $('#n-table').innerHTML = `<tbody><tr><td class="empty">Couldn't load notices (${esc(e.message)}). Try again in a moment.</td></tr></tbody>`;
    } finally { if (seq === this.seq) $('#view-notices').classList.remove('loading'); }
  },
  render() {
    const d = this.data;
    renderNoticeChips();
    kpis($('#n-kpis'), [
      { label: 'Notices', value: num(d.total), note: d.first ? `${fdate(d.first)} – ${fdate(d.last)}` : '' },
      { label: 'Award notices', value: num(d.awards), note: 'in these results' },
      { label: 'Award dollars announced', value: money(d.amount), note: 'sum of award notice amounts' },
      { label: 'Locations', value: num(d.points.length), note: S.nbasis === 'office' ? 'contracting offices' : 'places of performance' },
    ]);
    const st = { sort: S.ns, dir: S.nd, page: S.np, per: +S.nper };
    renderTable($('#n-table'), $('#n-pager'), d.rows, nCols, st, row => openNotice(row.id), () => {
      S.ns = st.sort; S.nd = st.dir; S.np = st.page; this.load();
    }, { serverPaged: true, total: d.total });
    $('#n-count').textContent = `${num(d.total)} notices · click a row for the full text`;
    chartRenderers.n = () => this.charts();
    this.charts();
    this.map();
  },
  charts() {
    const d = this.data;
    const types = TYPE_ORDER.filter(t => d.months.some(m => m.t === t));
    const rows = d.months.map(m => [m.m + '-01', m.n, m.t]);
    const b = bucketize(rows, 'month', types);
    const ds = types.map(t => ({ label: t, data: b.data[t], backgroundColor: slot(TYPE_ORDER.indexOf(t) % 8), borderColor: css('--surface'), borderWidth: types.length > 1 ? { top: 1 } : 0, borderSkipped: 'start', maxBarThickness: 22 }));
    htmlLegend($('#n-legend'), types.map(t => ({ label: t, color: slot(TYPE_ORDER.indexOf(t) % 8) })));
    const tb = tooltipBase();
    drawChart('n-chart', { type: 'bar', data: { labels: b.labels, datasets: ds },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { ...tb, filter: i => i.raw > 0, itemSort: (x, y) => y.raw - x.raw,
          callbacks: { title: it => fmonth(b.labels[it[0].dataIndex]), label: i => ` ${i.dataset.label}: ${num(i.raw)}`, footer: it => `Total: ${num(it.reduce((s, i) => s + i.raw, 0))}` } } },
        scales: { x: catAxis(true, b.labels), y: { stacked: true, beginAtZero: true, grid: { color: css('--grid') }, border: { display: false }, ticks: { maxTicksLimit: 5 } } } } });
    const ab = bucketize(d.months.map(m => [m.m + '-01', +m.amt, 'a']), 'month', ['a']);
    drawChart('n-awards', { type: 'bar', data: { labels: ab.labels, datasets: [{ label: 'Award $', data: ab.data.a, backgroundColor: slot(0), borderRadius: 2, borderSkipped: 'start', maxBarThickness: 22 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { ...tb, callbacks: { title: it => fmonth(ab.labels[it[0].dataIndex]), label: i => ` ${money(i.raw)} in award notices` } } },
        scales: { x: catAxis(false, ab.labels), y: moneyAxis(false) } } });
  },
  map() {
    if (!nMap) nMap = makeMap('n-map');
    const d = this.data;
    const pts = d.points.map(([lat, lon, n, amt, label, approx]) => ({
      lat, lon, size: n, approx,
      tip: `${esc(titleCase(label || ''))}: ${num(n)} notice${n > 1 ? 's' : ''}${amt ? ` · ${money(amt)} awarded` : ''}${approx ? ' (approximate)' : ''}`,
      popup: `<div class="pop-title">${esc(titleCase(label || 'Unknown'))}</div><div>${num(n)} notice${n > 1 ? 's' : ''}${amt ? ` · ${money(amt)} in awards` : ''}</div>
        ${approx ? '<div class="muted">Some locations are approximate (state or office only).</div>' : ''}
        <button class="btn pop-btn" data-loc="${lat},${lon}" data-label="${esc(titleCase(label || ''))}">Show only this location</button>`,
    }));
    const sig = S.nbasis + pts.length + (pts[0] ? pts[0].lat : '');
    plotPoints(nMap, pts, { fit: this.mapSig !== sig && !S.nloc });
    this.mapSig = sig;
    $('#n-map-hint').textContent = `${num(pts.length)} locations · circle size = notice count`;
  },
};
const SETASIDE = { SBA: 'Total small business', SBP: 'Partial small business', '8A': '8(a) set-aside', '8AN': '8(a) sole source', HZC: 'HUBZone set-aside',
  HZS: 'HUBZone sole source', WOSB: 'Women-owned small business', WOSBSS: 'WOSB sole source', EDWOSB: 'Economically disadvantaged WOSB',
  SDVOSBC: 'Service-disabled veteran-owned', SDVOSBS: 'SDVOSB sole source', NONE: 'No set-aside', LAS: 'Local area set-aside', VSA: 'Veteran set-aside' };
const nCols = [
  { key: 'posted', label: 'Posted', cls: 'nowrap', render: r => fdate(r.posted) },
  { key: 'title', label: 'Title', cls: 'title-cell', render: r => `<div class="t">${esc(r.title)}</div><div class="s">${esc(r.sol || '')}</div>` },
  { key: 'type', label: 'Type', render: r => `<span class="badge"${tipAttr(NOTICE_TYPE_TIPS[r.type] || '', true)}>${esc(r.type)}</span>` },
  { key: 'office', label: 'Office', render: r => esc(titleCase(r.office)) },
  { key: 'place', label: 'Performance', cls: 'nowrap', render: r => r.p_city || r.p_state ? esc([r.p_city, r.p_state].filter(Boolean).join(', ')) : '<span class="muted">—</span>' },
  { key: 'awardee', label: 'Awardee', render: r => esc(r.awardee ? titleCase(r.awardee) : '') },
  { key: 'amount', label: 'Award', num: true, render: r => (r.amount ? money(r.amount) : '<span class="muted">—</span>') },
  { key: 'deadline', label: 'Responses due', cls: 'nowrap', render: r => {
    if (!r.deadline) return '<span class="muted">—</span>';
    const open = r.deadline.slice(0, 10) >= new Date().toISOString().slice(0, 10);
    return `${fdate(r.deadline)}${open ? ' <span class="badge open">Open</span>' : ''}`;
  } },
  { key: 'setaside', label: 'Set-aside', render: r => `<span${tipAttr(SETASIDE_TIPS[r.setaside] || '', true)}>${esc(SETASIDE[r.setaside] || r.setaside || '')}</span>` },
];
const nf = { nq: '#n-q', ntype: '#n-type', noffice: '#n-office', nstate: '#n-state', nset: '#n-setaside', nfrom: '#n-from', nto: '#n-to', nmin: '#n-min', nper: '#n-per' };
function syncNoticeInputs() {
  for (const [k, sel] of Object.entries(nf)) $(sel).value = S[k];
  $('#n-fulltext').checked = !!S.nfull; $('#n-open').checked = !!S.nopen;
  $$('#n-map-basis button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.nbasis)));
}
const loadNoticesDebounced = debounce(() => { S.np = 1; notices.load(); }, 300);
for (const [k, sel] of Object.entries(nf)) {
  $(sel).addEventListener(k === 'nq' || k === 'nmin' ? 'input' : 'change', () => { S[k] = $(sel).value; loadNoticesDebounced(); });
}
$('#n-fulltext').addEventListener('change', e => { S.nfull = e.target.checked ? '1' : ''; loadNoticesDebounced(); });
$('#n-open').addEventListener('change', e => { S.nopen = e.target.checked ? '1' : ''; loadNoticesDebounced(); });
$('#n-reset').addEventListener('click', () => {
  for (const k of ['nq', 'ntype', 'noffice', 'nstate', 'nset', 'nfrom', 'nto', 'nmin', 'nfull', 'nopen', 'nloc']) S[k] = DEFAULTS[k];
  syncNoticeInputs(); loadNoticesDebounced();
});
segment('n-map-basis', 'nbasis', () => { S.nloc = ''; notices.load(); });
function renderNoticeChips() {
  const lab = { nq: 'Search', ntype: 'Type', noffice: 'Office', nstate: 'State', nset: 'Set-aside', nfrom: 'From', nto: 'To', nmin: 'Award ≥', nfull: 'Full text', nopen: 'Open only', nloc: 'Location' };
  $('#nchips').innerHTML = Object.keys(lab).filter(k => S[k]).map(k => {
    let v = S[k];
    if (k === 'nmin') v = money(+v);
    if (k === 'nfull' || k === 'nopen') v = 'on';
    if (k === 'nloc') v = S.nlocLabel || v;
    if (k === 'nset') v = SETASIDE[v] || v;
    return `<span class="chip">${esc(lab[k])}: <b>${esc(v)}</b><button data-k="${k}" aria-label="Remove ${esc(lab[k])} filter">×</button></span>`;
  }).join('');
  $$('#nchips button').forEach(b => b.addEventListener('click', () => { S[b.dataset.k] = ''; syncNoticeInputs(); loadNoticesDebounced(); }));
}

async function openNotice(id) {
  S.open = 'n:' + id; writeHash();
  $('#d-title').textContent = 'Loading…'; $('#d-sub').textContent = ''; $('#d-body').innerHTML = '';
  if (!dlg.open) dlg.showModal();
  let n;
  try { const r = await fetch(`${API}?action=opp&id=${encodeURIComponent(id)}`); n = await r.json(); if (n.error) throw new Error(n.error); }
  catch (e) { $('#d-title').textContent = 'Could not load this notice'; return; }
  $('#d-title').textContent = n.title;
  $('#d-sub').innerHTML = `<span${tipAttr(NOTICE_TYPE_TIPS[n.type] || '', true)}>${esc(n.type)}</span> · ${esc(n.sol || n.id)} · posted ${esc(fdate(n.posted))}`;
  // Notice text is plain text from SAM.gov; a couple contain HTML, so reduce those to text
  let text = n.text || '';
  if (/<\w+[^>]*>/.test(text)) text = new DOMParser().parseFromString(text, 'text/html').body.textContent;
  const poc = (name, email, phone) => name ? `${esc(name)}${email ? `<br><a href="mailto:${esc(email)}">${esc(email)}</a>` : ''}${phone ? `<br>${esc(phone)}` : ''}` : null;
  $('#d-body').innerHTML = `
    <div class="d-links">${n.link ? `<a class="btn primary" href="${esc(n.link)}" target="_blank" rel="noopener">Open on SAM.gov ↗</a>` : ''}
      ${n.sol ? `<button class="btn" type="button" id="d-sol">All notices for ${esc(n.sol)}</button>` : ''}</div>
    ${meta([
      ['Office', esc(titleCase(n.office))],
      ['Office location', n.office_city ? esc(`${titleCase(n.office_city)} ${n.office_zip || ''}`) : null],
      ['Place of performance', n.p_city || n.p_state_name ? esc([n.p_city, n.p_state_name].filter(Boolean).join(', ')) : null],
      ['Awardee', n.awardee ? esc(titleCase(n.awardee)) : null],
      ['Award amount', n.amount ? money(n.amount, true) : null],
      ['Award date', n.award_date ? fdate(n.award_date) : null],
      ['Set-aside', n.setaside ? esc(SETASIDE[n.setaside] || n.setaside) : null],
      ['Responses due', n.deadline ? fdate(n.deadline) + ' ' + esc(n.deadline.slice(11, 16)) : null],
      ['Primary contact', poc(n.poc1, n.poc1_email, n.poc1_phone)],
      ['Secondary contact', poc(n.poc2, n.poc2_email, n.poc2_phone)],
      ['Seen by bot', fdate(n.added)],
    ])}
    ${text ? `<div class="desc">${esc(text)}</div>` : '<div class="muted">No description text was captured for this notice.</div>'}`;
  $('#d-sol')?.addEventListener('click', () => {
    dlg.close(); for (const k of ['ntype', 'noffice', 'nstate', 'nset', 'nfrom', 'nto', 'nmin', 'nfull', 'nopen', 'nloc']) S[k] = DEFAULTS[k];
    S.nq = n.sol; syncNoticeInputs(); S.np = 1; notices.load();
  });
}

/* Back/forward or an edited URL: re-read the hash and redraw */
window.addEventListener('hashchange', () => {
  readHash(); syncContractInputs();
  if (notices.meta) syncNoticeInputs();
  showTab(S.tab);
  if (S.tab === 'notices' && notices.loaded) notices.load();
});

/* ---------------- Boot ---------------- */
(async function boot() {
  readHash();
  syncContractInputs();
  try {
    await loadContracts();
  } catch (e) {
    $('#c-table').innerHTML = `<tbody><tr><td class="empty">Couldn't load contract data. Please try again shortly.</td></tr></tbody>`;
  }
  syncContractInputs();
  showTab(['contracts', 'mods', 'notices'].includes(S.tab) ? S.tab : 'contracts');
  if (S.tab !== 'notices') notices.ensure(true).catch(() => {});  // just the tab count until the tab is opened
  const open = S.open;
  if (open.startsWith('c:') && byId.get(open.slice(2))) openContract(byId.get(open.slice(2)));
  else if (open.startsWith('n:')) openNotice(open.slice(2));
})();

})();
