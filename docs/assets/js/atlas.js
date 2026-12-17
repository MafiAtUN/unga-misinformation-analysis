import { d3, load, fmt, esc, tip, seg, pick, countryHref, nameAt, formerNote, SEQ, RELEVANCE, onResize, fail } from './core.js';
import { spark, barRows } from './charts.js';

const [meta, countries, years, topo, coding] = await Promise.all([
  load('meta'), load('countries'), load('years'),
  fetch('assets/vendor/countries-50m.json').then(r => r.json()), load('s81_coding').catch(() => null),
]);
const termBy = Object.fromEntries(meta.terms.map(t => [t.id, t]));
const byM49 = new Map(Object.entries(countries).filter(([, c]) => c.m49).map(([iso, c]) => [c.m49, iso]));
const codingBy = new Map((coding?.records || []).map(r => [r.iso, r]));
const YEARS = Object.keys(years).map(Number).sort((a, b) => a - b);
const FIRST = YEARS[0], LAST = YEARS[YEARS.length - 1];
const SMALL_POINTS = { '798': [179.2, -8.52] }; // Tuvalu is absent from the 50m shapes

// ------------------------------------------------------------------ state
const qs = new URLSearchParams(location.search);
const state = {
  measure: qs.get('m') || 'expanded',
  mode: qs.get('mode') === 'window' ? 'window' : 'year',
  year: YEARS.includes(+qs.get('y')) ? +qs.get('y') : LAST,
  from: +(qs.get('from') || 2016), to: +(qs.get('to') || LAST),
};

const sel = document.getElementById('measure');
document.getElementById('term-opts').innerHTML = meta.terms.filter(t => t.speeches > 0)
  .map(t => `<option value="t:${t.id}">${esc(t.label)} (${t.speeches})</option>`).join('');
state.measure = pick(sel, state.measure, 'expanded');
sel.addEventListener('change', () => { state.measure = sel.value; update(); });
seg(document.getElementById('mode'), [['year', 'Single year'], ['window', 'Window of years']], state.mode, v => { state.mode = v; update(); });
const yr = document.getElementById('year'), yrOut = document.getElementById('year-out');
yr.min = FIRST; yr.max = LAST; yr.value = state.year;
yr.addEventListener('input', () => { state.year = +yr.value; update(); });
const wf = document.getElementById('win-from'), wt = document.getElementById('win-to');
for (const s of [wf, wt]) s.innerHTML = YEARS.map(y => `<option>${y}</option>`).join('');
state.from = +pick(wf, String(state.from), '2016'); state.to = +pick(wt, String(state.to), String(LAST));
if (state.from > state.to) [state.from, state.to] = [state.to, state.from], wf.value = state.from, wt.value = state.to;
wf.addEventListener('change', () => { state.from = Math.min(+wf.value, state.to); wf.value = state.from; update(); });
wt.addEventListener('change', () => { state.to = Math.max(+wt.value, state.from); wt.value = state.to; update(); });
let timer = null;
const play = document.getElementById('play');
play.addEventListener('click', () => {
  if (timer) { clearInterval(timer); timer = null; play.textContent = '▶'; return; }
  if (state.year >= LAST) state.year = FIRST - 1;
  play.textContent = '❚❚';
  timer = setInterval(() => {
    state.year += 1; yr.value = state.year; update();
    if (state.year >= LAST) { clearInterval(timer); timer = null; play.textContent = '▶'; }
  }, 170);
});

// ------------------------------------------------------------------ measures
function termsFor(measure) {
  if (measure.startsWith('t:')) return [measure.slice(2)];
  const fams = measure === 'expanded' ? meta.index_families : [measure];
  return meta.terms.filter(t => fams.includes(t.family)).map(t => t.id);
}
function label(measure) {
  if (measure.startsWith('t:')) return `“${termBy[measure.slice(2)].label}”`;
  return { expanded: 'the modern vocabulary', core: 'the commissioned list', related: 'the related terms', precursor: 'propaganda & information-order vocabulary', response: 'response vocabulary', security: '“information security”', context: 'social media & platforms' }[measure];
}
function yearValue(iso, y, ids) {
  const row = countries[iso].years[String(y)];
  if (!row) return null; // did not speak
  const t = row[1] || {};
  let n = 0; for (const id of ids) n += t[id] || 0;
  return n;
}
function compute() {
  const ids = termsFor(state.measure);
  const out = new Map();
  for (const iso of Object.keys(countries)) {
    if (state.mode === 'year') {
      const v = yearValue(iso, state.year, ids);
      if (v !== null) out.set(iso, { v, spoke: 1, used: v > 0 ? 1 : 0 });
    } else {
      let spoke = 0, used = 0, v = 0, yrs = [];
      for (let y = state.from; y <= state.to; y++) {
        const val = yearValue(iso, y, ids);
        if (val === null) continue;
        spoke++; if (val > 0) { used++; v += val; yrs.push(y); }
      }
      if (spoke) out.set(iso, { v, spoke, used, yrs });
    }
  }
  return { ids, out };
}
// bins: single year = mentions in the statement; window = sessions in which it was used
const BINS = { year: [[1, 1], [2, 2], [3, 4], [5, Infinity]], window: [[1, 1], [2, 3], [4, 6], [7, Infinity]] };
const BIN_LABEL = { year: ['1 mention', '2', '3–4', '5+'], window: ['1 session', '2–3', '4–6', '7+'] };
function colorFor(rec) {
  if (!rec) return 'url(#hatch)';
  const k = state.mode === 'year' ? rec.v : rec.used;
  if (!k) return SEQ[0];
  const i = BINS[state.mode].findIndex(([a, b]) => k >= a && k <= b);
  return SEQ[i + 2] || SEQ[5];
}

// ------------------------------------------------------------------ map
const host = document.getElementById('map');
let paths, dots, svg;
function drawMap() {
  host.innerHTML = '';
  const W = host.clientWidth, H = Math.round(W / 2.05);
  const land = topojson.feature(topo, topo.objects.countries);
  land.features = land.features.filter(f => f.id !== '010');
  const projection = d3.geoEqualEarth().fitExtent([[4, 4], [W - 4, H - 4]], { type: 'Sphere' });
  const path = d3.geoPath(projection);
  svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'World map');
  const defs = svg.append('defs');
  const pat = defs.append('pattern').attr('id', 'hatch').attr('patternUnits', 'userSpaceOnUse').attr('width', 5).attr('height', 5).attr('patternTransform', 'rotate(135)');
  pat.append('rect').attr('width', 5).attr('height', 5).attr('fill', '#EFEADF');
  pat.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 5).attr('stroke', '#CFC6B4').attr('stroke-width', 1.6);
  svg.append('path').datum({ type: 'Sphere' }).attr('d', path).attr('fill', '#EEE9DE').attr('stroke', 'var(--rule-2)').attr('stroke-width', .8);
  svg.append('path').datum(d3.geoGraticule10()).attr('d', path).attr('fill', 'none').attr('stroke', '#DED7C8').attr('stroke-width', .5);
  const g = svg.append('g');
  const feats = land.features.map(f => ({ f, iso: byM49.get(f.id), area: path.area(f), c: path.centroid(f) }));
  paths = g.selectAll('path').data(feats).join('path')
    .attr('d', d => path(d.f)).attr('stroke', 'var(--paper)').attr('stroke-width', .55).attr('stroke-linejoin', 'round')
    .attr('tabindex', d => (d.iso ? 0 : null)).attr('role', d => (d.iso ? 'button' : null))
    .style('cursor', d => (d.iso ? 'pointer' : 'default'));
  const small = feats.filter(d => d.iso && d.area < 22 && Number.isFinite(d.c[0]));
  for (const [m49, ll] of Object.entries(SMALL_POINTS)) { const iso = byM49.get(m49); if (iso) small.push({ iso, c: projection(ll), area: 0, f: null }); }
  dots = svg.append('g').selectAll('circle').data(small).join('circle')
    .attr('cx', d => d.c[0]).attr('cy', d => d.c[1]).attr('r', W < 700 ? 2.6 : 3.6)
    .attr('stroke', 'var(--ink)').attr('stroke-width', .8).attr('tabindex', 0).attr('role', 'button').style('cursor', 'pointer');
  for (const sel of [paths, dots]) {
    sel.on('pointerenter focus', (ev, d) => d.iso && hover(ev, d.iso))
      .on('pointermove', ev => tip.move(ev))
      .on('pointerleave blur', () => tip.hide())
      .on('click', (ev, d) => d.iso && openDrawer(d.iso))
      .on('keydown', (ev, d) => { if (d.iso && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openDrawer(d.iso); } });
  }
  paint();
}
let current = compute();
function paint() {
  if (!paths) return;
  const fill = d => (d.iso ? colorFor(current.out.get(d.iso)) : '#E9E4D8');
  paths.attr('fill', fill).attr('aria-label', d => d.iso ? `${countries[d.iso].name}: ${describe(d.iso)}` : null);
  dots.attr('fill', fill).attr('aria-label', d => `${countries[d.iso].name}: ${describe(d.iso)}`);
}
function describe(iso) {
  const r = current.out.get(iso);
  if (!r) return state.mode === 'year' ? `no statement in ${state.year}` : `no statement ${state.from}–${state.to}`;
  return state.mode === 'year' ? `${r.v} mention${r.v === 1 ? '' : 's'}` : `used in ${r.used} of ${r.spoke} sessions`;
}
function hover(ev, iso) {
  const c = countries[iso], r = current.out.get(iso);
  let body = `<div class="t-h">${esc(state.mode === 'year' ? nameAt(iso, state.year, c.name) : c.name)}</div><div class="t-k">${state.mode === 'year' ? state.year : `${state.from}–${state.to}`}</div>`;
  if (!r) body += `<div style="margin-top:4px">No statement in this ${state.mode === 'year' ? 'year' : 'period'}.</div>`;
  else if (state.mode === 'year') {
    const t = (c.years[String(state.year)][1]) || {};
    const used = current.ids.filter(id => t[id]).map(id => `<div class="t-row"><span>${esc(termBy[id].label)}</span><b>${t[id]}</b></div>`).join('');
    body += used || '<div style="margin-top:4px">Spoke; did not use this vocabulary.</div>';
  } else {
    body += `<div class="t-row"><span>Sessions using it</span><b>${r.used} of ${r.spoke}</b></div><div class="t-row"><span>Mentions</span><b>${r.v}</b></div>`;
    if (r.yrs.length) body += `<div class="t-q" style="font-style:normal;font-family:var(--mono);font-size:11px">${r.yrs.join(' · ')}</div>`;
  }
  tip.show(body, ev);
}

// ------------------------------------------------------------------ legend, kpis, lists
function legend() {
  const L = BIN_LABEL[state.mode];
  document.getElementById('map-legend').innerHTML =
    `<span class="key"><i class="sw hatch"></i>No statement</span>
     <span class="key"><i class="sw" style="background:${SEQ[0]}"></i>Spoke, did not use it</span>
     ${L.map((l, i) => `<span class="key"><i class="sw" style="background:${SEQ[i + 2]}"></i>${l}</span>`).join('')}`;
}
function kpis() {
  const used = [...current.out.values()].filter(r => r.used > 0).length;
  const spoke = current.out.size;
  document.getElementById('kpi-label').textContent = state.mode === 'year' ? `Delegations using it, ${state.year}` : `Delegations using it, ${state.from}–${state.to}`;
  document.getElementById('kpi-n').innerHTML = `${used}<small>of ${spoke} that spoke · ${label(state.measure)}</small>`;
  const tot = {};
  for (const [iso] of current.out) {
    for (let y = state.mode === 'year' ? state.year : state.from; y <= (state.mode === 'year' ? state.year : state.to); y++) {
      const row = countries[iso].years[String(y)]; if (!row || !row[1]) continue;
      for (const id of current.ids) if (row[1][id]) tot[id] = (tot[id] || 0) + row[1][id];
    }
  }
  const top = Object.entries(tot).sort((a, b) => b[1] - a[1])[0];
  document.getElementById('kpi-term').innerHTML = top ? `${esc(termBy[top[0]].label)}<small>${top[1]} mentions</small>` : '—<small>no mentions</small>';
  const note = document.getElementById('map-note');
  note.textContent = state.mode === 'year'
    ? `Shading counts mentions in that year’s statement. ${state.year === 2026 ? '2026 texts come from three sources (official English PDF, machine translation, UN transcript); see Method.' : ''}`
    : 'Shading counts the sessions in the window in which the delegation used the vocabulary at least once.';
}
function ranked() {
  const rows = [...current.out.entries()].filter(([, r]) => r.v > 0)
    .sort((a, b) => (state.mode === 'year' ? b[1].v - a[1].v : b[1].used - a[1].used || b[1].v - a[1].v) || countries[a[0]].name.localeCompare(countries[b[0]].name))
    .slice(0, 20)
    .map(([iso, r]) => ({ label: countries[iso].name, value: state.mode === 'year' ? r.v : r.used, sub: state.mode === 'year' ? null : `${r.v} mentions`, href: countryHref(iso) }));
  document.getElementById('rank-title').textContent = state.mode === 'year' ? `Mentions in ${state.year}` : `Sessions using it, ${state.from}–${state.to}`;
  const host = document.getElementById('rank');
  if (!rows.length) host.innerHTML = '<div class="empty">No delegation used this vocabulary in the selected period.</div>';
  else barRows(host, rows, { labelWidth: 200 });
}
function regions() {
  const conts = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'];
  const agg = Object.fromEntries(conts.map(c => [c, { spoke: 0, used: 0 }]));
  for (const [iso, r] of current.out) {
    const c = countries[iso].continent; if (!agg[c]) continue;
    agg[c].spoke += r.spoke; agg[c].used += r.used;
  }
  barRows(document.getElementById('regions'), conts.map(c => ({ label: c, value: agg[c].spoke ? agg[c].used / agg[c].spoke : 0, sub: `${agg[c].used} of ${agg[c].spoke} statements` })),
    { format: v => fmt.pct(v), max: Math.max(0.01, ...conts.map(c => (agg[c].spoke ? agg[c].used / agg[c].spoke : 0))), labelWidth: 170 });
  document.getElementById('region-title').textContent = state.mode === 'year' ? `Share of each region’s statements, ${state.year}` : `Share of each region’s statements, ${state.from}–${state.to}`;
}

// ------------------------------------------------------------------ drawer
const drawer = document.getElementById('drawer');
document.getElementById('drawer-close').addEventListener('click', closeDrawer);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeDrawer(); });
let lastFocus = null;
function closeDrawer() { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); lastFocus?.focus?.(); }
function openDrawer(iso) {
  lastFocus = document.activeElement;
  const c = countries[iso];
  const ids = termsFor(state.measure);
  const series = YEARS.map(y => ({ year: y, v: (() => { const v = yearValue(iso, y, ids); return v || 0; })() }));
  const yearsUsed = series.filter(d => d.v > 0).length;
  const tot = Object.entries(c.totals).filter(([id]) => ids.includes(id)).sort((a, b) => b[1] - a[1]);
  const rec = codingBy.get(iso);
  document.getElementById('drawer-body').innerHTML = `
    <p class="kicker">${esc(c.continent || '')}${c.subregion ? ' · ' + esc(c.subregion) : ''}</p>
    <h2 style="font-size:36px">${esc(c.name)}</h2>
    <p class="small" style="margin:8px 0 18px">${c.n} statements, ${c.first}–${c.last}${c.groups.length ? ' · ' + c.groups.map(g => meta.group_labels[g]).join(' · ') : ''}${formerNote(iso, c.name) ? '. ' + esc(formerNote(iso, c.name)) : ''}</p>
    <p class="fig-label" style="margin-bottom:8px">${esc(label(state.measure))}, by year</p>
    <div id="dr-spark"></div>
    <div style="display:flex;justify-content:space-between" class="ramp-labels"><span>${FIRST}</span><span>${LAST}</span></div>
    <p style="margin:14px 0 4px;font-size:14px">Used in <b>${yearsUsed}</b> of ${c.n} statements.</p>
    ${tot.length ? `<dl class="kv" style="margin-top:12px">${tot.slice(0, 6).map(([id, n]) => `<dt>${esc(termBy[id].label)}</dt><dd class="num">${n}</dd>`).join('')}</dl>` : ''}
    ${rec ? `<hr class="thin"><p class="fig-label" style="margin-bottom:10px">81st session, 2026 <span class="tag ${rec.relevance}" style="margin-left:6px">${RELEVANCE[rec.relevance].short}</span></p>
      ${rec.summary ? `<p class="prose" style="font-size:16.5px">${esc(rec.summary)}</p>` : '<p class="small">No reference to the subject in its statement.</p>'}` : ''}
    <p style="margin-top:22px"><a class="btn" href="${countryHref(iso)}">Full country record →</a></p>`;
  spark(document.getElementById('dr-spark'), series, { width: Math.min(388, drawer.clientWidth - 52), height: 54, domain: [FIRST, LAST] });
  drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
  document.getElementById('drawer-close').focus();
}

// ------------------------------------------------------------------ update
function update() {
  current = compute();
  yrOut.textContent = state.year;
  document.getElementById('year-ctl').hidden = state.mode !== 'year';
  document.getElementById('win-ctl').hidden = state.mode !== 'window';
  const p = new URLSearchParams({ m: state.measure, mode: state.mode, ...(state.mode === 'year' ? { y: state.year } : { from: state.from, to: state.to }) });
  history.replaceState(null, '', `?${p}`);
  paint(); legend(); kpis(); ranked(); regions();
}
try { drawMap(); update(); onResize(drawMap); } catch (e) { fail(host, e); }
