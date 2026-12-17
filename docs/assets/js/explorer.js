import { d3, load, fmt, esc, tip, bindStats, seg, pick, csv, countryHref, nameAt, FAMILY_HEX, onResize } from './core.js';

const [meta, countries, kw] = await Promise.all([load('meta'), load('countries'), load('kwic')]);
const termBy = Object.fromEntries(meta.terms.map(t => [t.id, t]));
const YEARS = d3.range(meta.corpus.first_year, meta.corpus.last_year + 1);
const rows = kw.rows.map(([i, tid, left, mid, right]) => { const s = kw.speeches[i]; return { iso: s[1], year: s[2], tid, left, mid, right, name: countries[s[1]].name }; });
bindStats({ n: fmt.int(rows.length) });
const $ = id => document.getElementById(id);
const qs = new URLSearchParams(location.search);

const famOrder = ['core', 'related', 'precursor', 'security', 'response', 'context'];
$('x-term').innerHTML += famOrder.map(f => `<optgroup label="${esc(meta.families[f].short)}"><option value="f:${f}">All ${esc(meta.families[f].short.toLowerCase())}</option>${meta.terms.filter(t => t.family === f && t.occurrences).map(t => `<option value="${t.id}">${esc(t.label)} (${t.occurrences})</option>`).join('')}</optgroup>`).join('');
const isos = [...new Set(rows.map(r => r.iso))].sort((a, b) => countries[a].name.localeCompare(countries[b].name));
$('x-iso').innerHTML += isos.map(i => `<option value="${i}">${esc(countries[i].name)}</option>`).join('');
for (const s of ['x-from', 'x-to']) $(s).innerHTML = YEARS.map(y => `<option>${y}</option>`).join('');
pick($('x-from'), qs.get('from'), String(YEARS[0])); pick($('x-to'), qs.get('to'), String(YEARS[YEARS.length - 1]));
pick($('x-term'), qs.get('t'));
pick($('x-iso'), qs.get('c'));
if (qs.get('q')) $('x-q').value = qs.get('q');
let order = qs.get('o') === 'old' ? 'old' : 'new';
seg($('x-sort'), [['new', 'Newest'], ['old', 'Oldest']], order, v => { order = v; run(); });
for (const id of ['x-term', 'x-iso', 'x-from', 'x-to']) $(id).addEventListener('change', run);
let t; $('x-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 160); });

let shown = 80, current = [];
function filter() {
  const term = $('x-term').value, iso = $('x-iso').value, from = +$('x-from').value, to = +$('x-to').value;
  const words = $('x-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(r => {
    if (term && (term.startsWith('f:') ? termBy[r.tid].family !== term.slice(2) : r.tid !== term)) return false;
    if (iso && r.iso !== iso) return false;
    if (r.year < from || r.year > to) return false;
    if (words.length) { const hay = `${r.left} ${r.mid} ${r.right} ${r.name}`.toLowerCase(); if (!words.every(w => hay.includes(w))) return false; }
    return true;
  }).sort((a, b) => (order === 'new' ? b.year - a.year : a.year - b.year) || a.name.localeCompare(b.name));
}
function markWords(s, words) {
  let out = esc(s);
  for (const w of words) { if (w.length < 2) continue; out = out.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark class="teal">$1</mark>'); }
  return out;
}
function hist(list) {
  const host = $('x-hist'); host.innerHTML = '';
  const W = host.clientWidth || 1000, H = 64;
  const counts = d3.rollup(list, v => v.length, d => d.year);
  const x = d3.scaleBand().domain(YEARS).range([0, W]).paddingInner(0.2);
  const y = d3.scaleLinear().domain([0, d3.max(counts.values()) || 1]).range([H - 16, 2]);
  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Mentions by year for the current search');
  svg.selectAll('rect').data(YEARS).join('rect').attr('x', d => x(d)).attr('width', x.bandwidth()).attr('y', d => y(counts.get(d) || 0)).attr('height', d => (counts.get(d) ? H - 16 - y(counts.get(d)) : 0)).attr('fill', 'var(--c-core)').attr('rx', 1)
    .on('pointerenter', (ev, d) => tip.show(`<div class="t-k">${d}</div><div class="t-row"><span>Mentions</span><b>${counts.get(d) || 0}</b></div>`, ev)).on('pointermove', ev => tip.move(ev)).on('pointerleave', () => tip.hide());
  svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', H - 15.5).attr('y2', H - 15.5).attr('stroke', 'var(--ink)');
  [1950, 1970, 1990, 2010, 2026].forEach(yr => svg.append('text').attr('x', x(yr) + x.bandwidth() / 2).attr('y', H - 2).attr('text-anchor', 'middle').style('font', '500 10px var(--mono)').style('fill', 'var(--ink-3)').text(yr));
}
function draw() {
  const words = $('x-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  $('x-results').innerHTML = current.slice(0, shown).map(r => `<li style="display:grid;grid-template-columns:150px minmax(0,1fr);gap:24px;padding:18px 0;border-top:1px solid var(--rule)">
    <div><b class="num" style="font:700 22px/1 var(--sans)">${r.year}</b><div style="margin-top:6px"><a href="${countryHref(r.iso)}" style="font-weight:600">${esc(nameAt(r.iso, r.year, r.name))}</a></div>
      <div class="small" style="margin-top:4px"><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${FAMILY_HEX[termBy[r.tid].family]};margin-right:5px"></i>${esc(termBy[r.tid].label)}</div></div>
    <p style="margin:0;font:400 16.5px/1.6 var(--serif)">${markWords(r.left, words)} <mark>${esc(r.mid)}</mark> ${markWords(r.right, words)}</p></li>`).join('') || '<li class="empty">No mention matches this search.</li>';
  $('x-more').innerHTML = current.length > shown ? `<button class="btn ghost" id="x-next">Show ${Math.min(80, current.length - shown)} more of ${fmt.int(current.length - shown)}</button>` : '';
  $('x-next')?.addEventListener('click', () => { shown += 80; draw(); });
}
function run() {
  current = filter(); shown = 80;
  $('x-count').textContent = fmt.int(current.length);
  $('x-sub').textContent = `mentions in ${fmt.int(new Set(current.map(r => `${r.iso}${r.year}`)).size)} statements by ${new Set(current.map(r => r.iso)).size} delegations`;
  const p = new URLSearchParams();
  if ($('x-q').value) p.set('q', $('x-q').value); if ($('x-term').value) p.set('t', $('x-term').value); if ($('x-iso').value) p.set('c', $('x-iso').value);
  if (+$('x-from').value !== YEARS[0]) p.set('from', $('x-from').value); if (+$('x-to').value !== YEARS[YEARS.length - 1]) p.set('to', $('x-to').value); if (order !== 'new') p.set('o', order);
  history.replaceState(null, '', p.toString() ? `?${p}` : location.pathname);
  hist(current); draw();
}
$('x-csv').addEventListener('click', () => csv([['year', 'country', 'iso3', 'term', 'vocabulary', 'left_context', 'match', 'right_context'],
  ...current.map(r => [r.year, r.name, r.iso, termBy[r.tid].label, meta.families[termBy[r.tid].family].short, r.left, r.mid, r.right])], 'integrity-record-mentions.csv'));
run();
onResize(() => hist(current));
