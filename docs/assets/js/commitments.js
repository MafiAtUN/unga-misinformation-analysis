import { d3, load, esc, tip, bindStats, seg, csv, countryHref, RELEVANCE, ADDRESSES, onResize, reveal } from './core.js';

const [meta, coding, countries] = await Promise.all([load('meta'), load('s81_coding'), load('countries')]);
const R = coding.records;
const termFam = Object.fromEntries(meta.terms.map(t => [t.id, t.family]));
const addressed = R.filter(r => ADDRESSES.has(r.relevance));
const all = addressed.flatMap(r => r.commitments.map(c => ({ ...c, r })));
const own = all.filter(c => c.type !== 'call');
bindStats({
  withc: addressed.filter(r => r.commitments.some(c => c.type !== 'call')).length, addr: addressed.length,
  ncommit: own.length, ncall: all.length - own.length,
});
const $ = id => document.getElementById(id);
const TYPES = ['action', 'pledge', 'support', 'call'];

// ------------------------------------------------------------------ tiles
$('type-tiles').innerHTML = TYPES.map(t => {
  const n = all.filter(c => c.type === t).length;
  const who = [...new Set(all.filter(c => c.type === t).map(c => c.r.country))];
  return `<div style="padding:22px 22px 24px 0;border-right:1px solid var(--rule);${t === 'action' ? '' : 'padding-left:22px'}">
    <span class="tag ${t}">${esc(coding.types[t].label)}</span>
    <div class="figure-num" style="margin:14px 0 8px">${n}</div>
    <p class="small" style="margin:0 0 8px">${esc(coding.types[t].blurb)}.</p>
    <p style="margin:0;font:400 15px/1.45 var(--serif);color:var(--ink-2)">${who.map(esc).join(', ') || '—'}</p></div>`;
}).join('');

// ------------------------------------------------------------------ ledger
let lType = 'all';
seg($('l-type'), [['all', 'All'], ['own', 'Commitments'], ['call', 'Calls']], lType, v => { lType = v; ledger(); });
const themes = Object.keys(coding.themes).filter(k => all.some(c => c.theme === k));
$('l-theme').innerHTML += themes.map(k => `<option value="${k}">${esc(coding.themes[k])}</option>`).join('');
$('l-theme').addEventListener('change', ledger);
function ledgerRows() {
  const th = $('l-theme').value;
  return all.filter(c => (lType === 'all' || (lType === 'call' ? c.type === 'call' : c.type !== 'call')) && (!th || c.theme === th));
}
function ledger() {
  const rows = ledgerRows();
  const host = $('ledger');
  if (!rows.length) { host.innerHTML = '<div class="empty">Nothing matches.</div>'; return; }
  host.innerHTML = TYPES.filter(t => rows.some(c => c.type === t)).map(t => {
    const byTheme = d3.groups(rows.filter(c => c.type === t), c => c.theme);
    return `<div class="ledger-row">
      <div><span class="tag ${t}">${esc(coding.types[t].label)}</span><div class="figure-num" style="font-size:48px;margin-top:10px">${rows.filter(c => c.type === t).length}</div></div>
      <div class="stack" style="gap:26px">${byTheme.map(([th, cs]) => `<div><p class="fig-label" style="margin:0 0 12px">${esc(coding.themes[th])}</p>
        <div class="stack" style="gap:18px">${cs.map(c => `<div class="reveal"><blockquote class="quote small" style="border-color:${t === 'call' ? 'var(--rule-2)' : 'var(--c-response)'}">${esc(c.text)}
          <cite><a href="${countryHref(c.r.iso)}" style="font-weight:600;color:var(--ink)">${esc(c.r.country)}</a> · ${esc(c.r.speaker || '')} · <a href="session81.html#${c.r.iso}">context</a></cite></blockquote></div>`).join('')}</div></div>`).join('')}</div></div>`;
  }).join('');
  reveal();
}
ledger();
$('l-csv').addEventListener('click', () => csv([['country', 'iso3', 'type', 'theme', 'commitment_verbatim', 'speaker', 'statement_url'],
  ...ledgerRows().map(c => [c.r.country, c.r.iso, coding.types[c.type].label, coding.themes[c.theme], c.text, c.r.speaker, c.r.url])], 'session81-commitments.csv'));

// ------------------------------------------------------------------ partner signals
const WINDOW = [2016, 2025];
const isExp = t => Object.keys(t || {}).some(k => meta.index_families.includes(termFam[k]));
function persistence(iso) {
  const c = countries[iso]; let used = 0, spoke = 0;
  for (let y = WINDOW[0]; y <= WINDOW[1]; y++) { const row = c.years[String(y)]; if (!row) continue; spoke++; if (isExp(row[1])) used++; }
  return { used, spoke };
}
const people = R.map(r => {
  const p = persistence(r.iso);
  const commits = r.commitments.filter(c => c.type !== 'call');
  const depth = r.relevance === 'central' ? 3 : r.relevance === 'substantive' ? 2 : r.relevance === 'passing' ? 1 : 0;
  let segment;
  if (commits.length) segment = 'committed';
  else if (depth >= 1 && p.used >= 3) segment = 'established';
  else if (depth >= 1) segment = 'emerging';
  else if (p.used >= 3) segment = 'quiet';
  else segment = 'none';
  return { r, ...p, depth, commits, segment };
});
const SEG = {
  committed: ['Committed in 2026', 'Made a commitment of its own on information integrity at the 81st session.', 'var(--c-response)'],
  established: ['Established voices', 'Addressed it in 2026 and in at least three of the previous ten sessions, without a commitment.', 'var(--s4)'],
  emerging: ['New voices', 'Addressed it in 2026 but in at most two of the previous ten sessions.', 'var(--s2)'],
  quiet: ['Quiet this year', 'Raised it in at least three of the previous ten sessions, not in 2026.', 'var(--rule-2)'],
};
$('p-group').innerHTML += Object.entries(meta.group_labels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
$('p-cont').innerHTML += ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].map(c => `<option>${c}</option>`).join('');
$('p-group').addEventListener('change', partners);
$('p-cont').addEventListener('change', partners);
const pRows = () => people.filter(p => (!$('p-group').value || p.r.groups.includes($('p-group').value)) && (!$('p-cont').value || p.r.continent === $('p-cont').value));

const SHORT = {
  'United Kingdom': 'UK', 'United States': 'US', 'United Arab Emirates': 'UAE', 'Marshall Islands': 'Marshall Is.', 'Solomon Islands': 'Solomon Is.',
  'North Macedonia': 'N. Macedonia', 'Bosnia and Herzegovina': 'Bosnia-Herz.', 'Trinidad and Tobago': 'Trinidad & T.',
  'Antigua and Barbuda': 'Antigua & Barb.', 'Central African Republic': 'Central Afr. Rep.', 'Dominican Republic': 'Dominican Rep.',
  'Saint Kitts and Nevis': 'St Kitts & Nevis', 'Saint Vincent and the Grenadines': 'St Vincent & G.', 'Papua New Guinea': 'Papua N. Guinea',
  'Democratic Republic of the Congo': 'DR Congo', 'Czech Republic': 'Czech Rep.', 'European Union': 'EU',
};
// fit a label to its cell: full name, then the short form, then an ellipsis. Never an ISO code.
function fitText(node, full, max) {
  node.text(full);
  if (node.node().getComputedTextLength() <= max) return;
  let t = SHORT[full] || full;
  node.text(t);
  while (node.node().getComputedTextLength() > max && t.length > 4) { t = t.slice(0, -2).trimEnd() + '…'; node.text(t); }
}
const openCells = new Set();
const FOLD = 6; // a 'not addressed' cell with more names than this shows a count until opened

function grid(rows) {
  const host = $('grid'); host.innerHTML = '';
  const W = Math.max(host.clientWidth, 760), m = { l: 140, r: 10, t: 14, b: 44 };
  const levels = [3, 2, 1, 0];
  const cellW = (W - m.l - m.r) / 11;
  // place names in cells, stacked
  const cells = d3.group(rows.filter(p => p.depth > 0 || p.used > 0), p => `${p.depth}|${p.used}`);
  const maxStack = d3.max([...cells.values()], v => v.length) || 1;
  const lineH = 15;
  const shown = (k, v) => (+k.split('|')[0] === 0 && v.length > FOLD && !openCells.has(k) ? 1 : v.length);
  const rowH = levels.map(l => Math.max(46, d3.max([...cells.entries()].filter(([k]) => +k.split('|')[0] === l), ([k, v]) => shown(k, v)) * lineH + 14 || 46));
  const H = m.t + d3.sum(rowH) + m.b;
  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Grid of delegations by persistence and 2026 depth');
  let y0 = m.t;
  const rowY = {};
  levels.forEach((l, i) => { rowY[l] = y0; y0 += rowH[i]; });
  levels.forEach((l, i) => {
    svg.append('rect').attr('x', m.l).attr('y', rowY[l]).attr('width', W - m.l - m.r).attr('height', rowH[i]).attr('fill', i % 2 ? 'transparent' : 'var(--paper-2)').attr('opacity', .6);
    svg.append('text').attr('x', 0).attr('y', rowY[l] + 18).style('font', '600 12.5px var(--sans)').style('fill', 'var(--ink)').text(['Not addressed', 'In passing', 'Substantive', 'Central theme'][l]);
    svg.append('text').attr('x', 0).attr('y', rowY[l] + 33).style('font', '400 11px var(--sans)').style('fill', 'var(--ink-3)').text(l === 0 ? 'or adjacent only' : 'in 2026');
  });
  for (let u = 0; u <= 10; u++) {
    svg.append('line').attr('x1', m.l + u * cellW).attr('x2', m.l + u * cellW).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--rule)');
    svg.append('text').attr('x', m.l + u * cellW + cellW / 2).attr('y', H - m.b + 16).attr('text-anchor', 'middle').style('font', '500 11px var(--mono)').style('fill', 'var(--ink-3)').text(u);
  }
  svg.append('text').attr('x', m.l + (W - m.l - m.r) / 2).attr('y', H - 6).attr('text-anchor', 'middle').style('font', '500 11.5px var(--sans)').style('fill', 'var(--ink-2)').text('Sessions out of the last ten (2016–2025) using the vocabulary →');
  for (const [k, v] of cells) {
    const [d, u] = k.split('|').map(Number);
    v.sort((a, b) => b.commits.length - a.commits.length || a.r.country.localeCompare(b.r.country));
    if (d === 0 && v.length > FOLD && !openCells.has(k)) {
      const x = m.l + u * cellW + 8, y = rowY[d] + 16;
      const g = svg.append('g').attr('tabindex', 0).attr('role', 'button').attr('aria-label', `Show the ${v.length} delegations`).style('cursor', 'pointer');
      g.append('text').attr('x', x).attr('y', y).style('font', '600 11.5px var(--sans)').style('fill', 'var(--ink-2)').style('text-decoration', 'underline').text(`${v.length} delegations`);
      const open = () => { openCells.add(k); grid(rows); };
      g.on('click', open).on('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } })
        .on('pointerenter', ev => tip.show(`<div class="t-h">${v.length} delegations</div><div>${v.map(p => esc(p.r.country)).join(', ')}</div><div class="t-k" style="margin-top:6px">Click to list them</div>`, ev))
        .on('pointermove', ev => tip.move(ev)).on('pointerleave', () => tip.hide());
      continue;
    }
    v.forEach((p, j) => {
      const x = m.l + u * cellW + 8, y = rowY[d] + 16 + j * lineH;
      const g = svg.append('a').attr('href', countryHref(p.r.iso)).attr('aria-label', `${p.r.country}`);
      if (p.commits.length) g.append('circle').attr('cx', x + 3).attr('cy', y - 4).attr('r', 4.5).attr('fill', 'none').attr('stroke', 'var(--c-response)').attr('stroke-width', 2);
      else g.append('circle').attr('cx', x + 3).attr('cy', y - 4).attr('r', 2.5).attr('fill', d ? RELEVANCE_COL[d] : 'var(--rule-2)');
      const label = g.append('text').attr('x', x + 11).attr('y', y).style('font', `${p.commits.length ? 600 : 400} 11.5px var(--sans)`).style('fill', 'var(--ink)');
      fitText(label, p.r.country, cellW - 22);
      g.on('pointerenter', ev => tip.show(`<div class="t-h">${esc(p.r.country)}</div><div class="t-row"><span>2026</span><b>${RELEVANCE[p.r.relevance].label}</b></div><div class="t-row"><span>Sessions 2016–25 using it</span><b>${p.used} of ${p.spoke}</b></div>${p.commits.length ? `<div class="t-row"><span>Commitments</span><b>${p.commits.length}</b></div>` : ''}${p.r.summary ? `<div class="t-q">${esc(p.r.summary)}</div>` : ''}`, ev))
        .on('pointermove', ev => tip.move(ev)).on('pointerleave', () => tip.hide());
    });
  }
  const zero = rows.filter(p => p.depth === 0 && p.used === 0).length;
  const note = document.createElement('p');
  note.className = 'small'; note.style.margin = '10px 0 0';
  note.textContent = `${zero} delegations that neither addressed it in 2026 nor used the vocabulary in 2016–2025 are not drawn. Hover or click a count to see who is in it.`;
  host.append(note);
}
const RELEVANCE_COL = { 3: 'var(--s5)', 2: 'var(--s4)', 1: 'var(--s2)' };
function partners() {
  const rows = pRows();
  grid(rows);
  $('segments').innerHTML = Object.entries(SEG).map(([k, [label, blurb, col]]) => {
    const list = rows.filter(p => p.segment === k).sort((a, b) => b.depth - a.depth || b.used - a.used || a.r.country.localeCompare(b.r.country));
    return `<div class="finding" style="border-top-color:${col}"><span class="idx">${list.length} delegations</span><h3 style="margin-top:0">${label}</h3>
      <p class="small" style="margin:0 0 12px">${blurb}</p><p style="margin:0;font:400 15px/1.55 var(--serif)">${list.map(p => `<a href="${countryHref(p.r.iso)}">${esc(p.r.country)}</a>`).join(', ') || '—'}</p></div>`;
  }).join('');
}
partners();
$('p-csv').addEventListener('click', () => csv([['country', 'iso3', 'continent', 'groups', 'segment', 'depth_2026', 'sessions_2016_2025_using', 'sessions_2016_2025_spoke', 'commitments_2026', 'summary_2026'],
  ...pRows().map(p => [p.r.country, p.r.iso, p.r.continent, p.r.groups.map(g => meta.group_labels[g]).join('; '), SEG[p.segment]?.[0] || 'No record', p.r.relevance, p.used, p.spoke, p.commits.length, p.r.summary])], 'partner-signals.csv'));
onResize(partners);
