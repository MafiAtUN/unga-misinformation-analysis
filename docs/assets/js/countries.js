import { d3, load, fmt, esc, tip, termRegexes, highlight, countryHref, formerNote, FAMILY_HEX, RELEVANCE, ADDRESSES, onResize, reveal } from './core.js';
import { spark } from './charts.js';

const [meta, countries, coding, kw] = await Promise.all([load('meta'), load('countries'), load('s81_coding').catch(() => null), load('kwic')]);
const rx = await termRegexes();
const termBy = Object.fromEntries(meta.terms.map(t => [t.id, t]));
const codingBy = new Map((coding?.records || []).map(r => [r.iso, r]));
const YEARS = d3.range(meta.corpus.first_year, meta.corpus.last_year + 1);
const isIdx = id => meta.index_families.includes(termBy[id].family);
const $ = id => document.getElementById(id);

const rows = Object.entries(countries).map(([iso, c]) => {
  const ys = Object.entries(c.years);
  const used = ys.filter(([, r]) => r[1] && Object.keys(r[1]).some(isIdx)).map(([y]) => +y);
  const recent = used.filter(y => y >= 2016 && y <= 2025).length;
  const recentSpoke = ys.filter(([y]) => +y >= 2016 && +y <= 2025).length;
  const mentions = Object.entries(c.totals).filter(([k]) => isIdx(k)).reduce((a, [, n]) => a + n, 0);
  const rec = codingBy.get(iso);
  return { iso, c, used, recent, recentSpoke, mentions, first: used[0] ?? null, rec, depth: rec ? RELEVANCE[rec.relevance].rank : -1,
    commits: rec ? rec.commitments.filter(x => x.type !== 'call').length : 0 };
});

const qs = new URLSearchParams(location.search);
const sel = qs.get('c');
if (sel && countries[sel]) dossier(sel); else index();

// ================================================================== index
function index() {
  $('country-list').innerHTML = rows.map(r => `<option value="${esc(r.c.name)}">`).join('');
  $('find').addEventListener('change', ev => {
    const v = ev.target.value.trim().toLowerCase();
    const hit = rows.find(r => r.c.name.toLowerCase() === v || r.iso.toLowerCase() === v) || rows.find(r => r.c.name.toLowerCase().startsWith(v));
    if (hit) location.href = countryHref(hit.iso);
  });
  $('t-cont').innerHTML += ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].map(c => `<option>${c}</option>`).join('');
  $('t-group').innerHTML += Object.entries(meta.group_labels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  const cols = [
    ['name', 'Delegation', r => r.c.name, false],
    ['region', 'Region', r => r.c.subregion || r.c.continent || '', false],
    ['spark', 'Modern vocabulary, 1946–2026', null, false],
    ['used', 'Statements using it', r => r.used.length, true],
    ['recent', '2016–25', r => r.recent, true],
    ['first', 'First', r => r.first ?? 9999, true],
    ['depth', '81st session', r => r.depth, true],
    ['commits', 'Commit.', r => r.commits, true],
  ];
  let sortKey = 'used', dir = -1;
  const thead = $('tbl').querySelector('thead');
  thead.innerHTML = `<tr>${cols.map(([k, l, , n]) => `<th class="${n ? 'n' : ''}" ${k === 'spark' ? '' : `aria-sort="none"`}>${k === 'spark' ? esc(l) : `<button data-k="${k}">${esc(l)}</button>`}</th>`).join('')}</tr>`;
  thead.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (sortKey === b.dataset.k) dir = -dir; else { sortKey = b.dataset.k; dir = cols.find(c => c[0] === sortKey)[3] ? -1 : 1; }
    draw();
  });
  for (const id of ['t-cont', 't-group', 't-rel']) $(id).addEventListener('change', draw);
  function draw() {
    const co = $('t-cont').value, gr = $('t-group').value, rel = $('t-rel').value;
    let list = rows.filter(r => (!co || r.c.continent === co) && (!gr || r.c.groups.includes(gr)) &&
      (!rel || (rel === 'addr' ? r.rec && ADDRESSES.has(r.rec.relevance) : r.rec?.relevance === rel)));
    const get = cols.find(c => c[0] === sortKey)[2];
    list.sort((a, b) => { const x = get(a), y = get(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.c.name.localeCompare(b.c.name); });
    thead.querySelectorAll('th').forEach((th, i) => th.hasAttribute('aria-sort') && th.setAttribute('aria-sort', cols[i][0] === sortKey ? (dir > 0 ? 'ascending' : 'descending') : 'none'));
    $('t-count').textContent = list.length;
    const tb = $('tbl').querySelector('tbody');
    tb.innerHTML = list.map(r => `<tr>
      <td class="cname"><a href="${countryHref(r.iso)}">${esc(r.c.name)}</a>${r.c.historical ? ' <span class="small">(historical)</span>' : ''}</td>
      <td class="small">${esc(r.c.subregion || r.c.continent || '—')}</td>
      <td><span class="sp" data-iso="${r.iso}"></span></td>
      <td class="n">${r.used.length}</td><td class="n">${r.recent}</td><td class="n">${r.first ?? '—'}</td>
      <td class="n">${r.rec ? `<span class="tag ${r.rec.relevance}">${RELEVANCE[r.rec.relevance].short}</span>` : '<span class="small">—</span>'}</td>
      <td class="n">${r.commits || ''}</td></tr>`).join('');
    tb.querySelectorAll('.sp').forEach(el => {
      const r = rows.find(x => x.iso === el.dataset.iso);
      spark(el, YEARS.map(y => ({ year: y, v: r.used.includes(y) ? 1 : 0 })), { width: 170, height: 18, domain: [YEARS[0], YEARS[YEARS.length - 1]] });
    });
  }
  draw();
}

// ================================================================== dossier
function dossier(iso) {
  $('view-index').hidden = true;
  const host = $('view-dossier'); host.hidden = false;
  const r = rows.find(x => x.iso === iso), c = r.c, rec = r.rec;
  document.title = `${c.name} · The Integrity Record`;
  const mine = kw.rows.map(k => ({ k, s: kw.speeches[k[0]] })).filter(o => o.s[1] === iso).sort((a, b) => b.s[2] - a.s[2]);
  const fams = ['core', 'related', 'precursor', 'security', 'response', 'context'];
  const totals = Object.entries(c.totals).sort((a, b) => b[1] - a[1]);
  host.innerHTML = `
  <section class="hero" style="padding-bottom:20px"><div class="wrap hero-grid"><div>
    <p class="kicker"><a href="countries.html" style="text-decoration:none">Countries</a> / ${esc(c.continent || '')}${c.subregion ? ' · ' + esc(c.subregion) : ''}</p>
    <h1 style="font-size:clamp(40px,6vw,88px)">${esc(c.name)}</h1>
    <p class="lede">${c.n} General Debate statements, ${c.first}–${c.last}. The modern vocabulary appears in <b>${r.used.length}</b> of them${r.first ? `, first in <b>${r.first}</b>` : ''}.${c.historical ? ' A historical delegation, not mappable to today’s borders.' : ''}${formerNote(iso, c.name) ? ' ' + esc(formerNote(iso, c.name)) : ''}</p>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:18px">${c.groups.map(g => `<span class="chip">${esc(meta.group_labels[g])}</span>`).join('')}</div></div>
    <aside class="hero-aside"><dl>
      <div><dt>Statements using it</dt><dd>${r.used.length}<small>of ${c.n}</small></dd></div>
      <div><dt>Sessions 71–80</dt><dd>${r.recent}<small>of ${r.recentSpoke}, 2016–2025</small></dd></div>
      <div><dt>81st session</dt><dd style="font-size:20px">${rec ? `<span class="tag ${rec.relevance}">${RELEVANCE[rec.relevance].label}</span>` : '<span class="small">Did not speak</span>'}</dd></div>
    </dl></aside></div></section>
  <section class="section first" style="padding-top:12px"><div class="wrap">
    <figure class="fig"><div class="fig-head"><div><p class="fig-label">Every statement, 1946–2026</p>
      <h2 class="fig-title">Mentions per statement, by vocabulary</h2>
      <p class="fig-sub">One column per session. A hatched column means no statement that year.</p></div>
      <div class="legend">${fams.map(f => `<span class="key"><i class="sw" style="background:${FAMILY_HEX[f]}"></i>${esc(meta.families[f].short)}</span>`).join('')}</div></div>
      <div class="chart" id="d-strip"></div></figure>
  </div></section>
  ${rec ? `<section class="section"><div class="wrap">
    <div class="section-head"><div><p class="kicker">81st session, 2026</p><h2>${rec.relevance === 'none' ? 'No reference in its statement' : 'How it addressed the subject'}</h2></div>
      <p class="lede">${esc(rec.speaker || '')}${rec.post ? ', ' + esc(rec.post) : ''}. <a href="${esc(rec.url)}">Statement at gadebate.un.org ↗</a></p></div>
    ${rec.summary ? `<div style="margin-bottom:34px;max-width:70ch"><p class="fig-label" style="margin-bottom:8px">In summary (the coder’s words, not the delegation’s)</p><p class="lede" style="max-width:none;margin:0">${esc(rec.summary)}</p></div>` : ''}
    <div class="grid cols-2" style="gap:40px;align-items:start">
      <div class="stack" style="gap:20px">${rec.quotes.map(q => `<blockquote class="quote">${highlight(q.text, Object.values(rx))}</blockquote>`).join('') || '<p class="small">No quotation: nothing in the statement concerned information integrity.</p>'}</div>
      <div class="stack" style="gap:18px">
        ${rec.framings.length ? `<div><p class="fig-label" style="margin-bottom:10px">Framings</p><div style="display:flex;flex-wrap:wrap;gap:6px">${rec.framings.map(f => `<a class="chip" href="session81.html?frame=${f}" style="text-decoration:none">${esc(coding.framings[f].label)}</a>`).join('')}</div></div>` : ''}
        ${rec.commitments.length ? `<div><p class="fig-label" style="margin-bottom:10px">Commitments and calls</p><div class="stack">${rec.commitments.map(cm => `<div><span class="tag ${cm.type}">${esc(coding.types[cm.type].label)}</span> <span class="small">${esc(coding.themes[cm.theme])}</span><blockquote class="quote small" style="margin-top:8px;border-color:var(--c-response)">${esc(cm.text)}</blockquote></div>`).join('')}</div></div>` : ''}
        ${rec.attributed_to?.length ? `<div><p class="fig-label" style="margin-bottom:6px">Names as the source</p><p style="margin:0">${rec.attributed_to.map(a => `“${esc(a)}”`).join('; ')}</p></div>` : ''}
        <p class="small">Review: ${esc(rec.review.verdict)}${rec.review.changes?.length ? ' — ' + rec.review.changes.map(esc).join(' ') : ''}</p>
      </div></div></div></section>` : ''}
  <section class="section"><div class="wrap">
    <div class="section-head"><div><p class="kicker">Every mention</p><h2>${mine.length} mentions in context</h2></div>
      <div><div class="legend" style="margin-bottom:14px">${totals.slice(0, 8).map(([k, n]) => `<span class="key"><i class="sw" style="background:${FAMILY_HEX[termBy[k].family]}"></i>${esc(termBy[k].label)} · ${n}</span>`).join('')}</div>
      <label class="ctl"><span>Vocabulary</span><select id="d-fam"><option value="">All</option>${fams.map(f => `<option value="${f}">${esc(meta.families[f].short)}</option>`).join('')}</select></label></div></div>
    <ol id="d-mentions" style="list-style:none;margin:0;padding:0"></ol>
    <p id="d-more" style="margin-top:18px"></p>
  </div></section>`;

  // strip chart
  const drawStrip = () => {
    const el = $('d-strip'); el.innerHTML = '';
    const W = el.clientWidth || 1000, H = 150, m = { t: 8, b: 22, l: 30, r: 4 };
    const x = d3.scaleBand().domain(YEARS).range([m.l, W - m.r]).paddingInner(0.18);
    const stacks = YEARS.map(y => { const row = c.years[String(y)]; const t = row?.[1] || {}; const o = { year: y, spoke: !!row }; for (const f of fams) o[f] = 0; for (const [k, n] of Object.entries(t)) o[termBy[k].family] += n; return o; });
    const maxV = d3.max(stacks, s => d3.sum(fams, f => s[f])) || 1;
    const y = d3.scaleLinear().domain([0, maxV]).nice().range([H - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', `Mentions per statement for ${c.name}`);
    const defs = svg.append('defs'); const p = defs.append('pattern').attr('id', 'h2').attr('patternUnits', 'userSpaceOnUse').attr('width', 4).attr('height', 4).attr('patternTransform', 'rotate(135)');
    p.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 4).attr('stroke', '#D8D0C0').attr('stroke-width', 1.4);
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickSize(-(W - m.l - m.r)).tickFormat(''));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l - 4},0)`).call(d3.axisLeft(y).ticks(3).tickSize(0).tickFormat(d3.format('d'))).call(g => g.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(YEARS.filter(y => y % 10 === 0)).tickSize(3)).call(g => g.select('.domain').attr('stroke', 'var(--ink)'));
    for (const s of stacks) {
      const g = svg.append('g');
      if (!s.spoke) { g.append('rect').attr('x', x(s.year)).attr('width', x.bandwidth()).attr('y', m.t).attr('height', H - m.b - m.t).attr('fill', 'url(#h2)'); continue; }
      let acc = 0;
      for (const f of fams) { if (!s[f]) continue; g.append('rect').attr('x', x(s.year)).attr('width', x.bandwidth()).attr('y', y(acc + s[f]) + 1).attr('height', Math.max(1, y(acc) - y(acc + s[f]) - 1)).attr('fill', FAMILY_HEX[f]); acc += s[f]; }
      g.append('rect').attr('x', x(s.year) - 1).attr('width', x.bandwidth() + 2).attr('y', m.t).attr('height', H - m.b - m.t).attr('fill', 'transparent')
        .on('pointerenter', ev => { const t = c.years[String(s.year)]?.[1] || {}; tip.show(`<div class="t-k">${s.year} · session ${s.year - 1945}</div>${Object.keys(t).length ? Object.entries(t).map(([k, n]) => `<div class="t-row"><span>${esc(termBy[k].label)}</span><b>${n}</b></div>`).join('') : '<div>Spoke; no tracked term.</div>'}`, ev); })
        .on('pointermove', ev => tip.move(ev)).on('pointerleave', () => tip.hide());
    }
  };
  drawStrip(); onResize(drawStrip);

  // mentions list
  let shown = 60;
  const drawMentions = () => {
    const f = $('d-fam').value;
    const list = mine.filter(o => !f || termBy[o.k[1]].family === f);
    $('d-mentions').innerHTML = list.slice(0, shown).map(({ k, s }) => {
      const [, tid, left, mid, right] = k;
      return `<li style="display:grid;grid-template-columns:90px minmax(0,1fr);gap:20px;padding:16px 0;border-top:1px solid var(--rule)">
        <div><b class="num" style="font:700 22px/1 var(--sans)">${s[2]}</b><div class="small" style="margin-top:4px"><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${FAMILY_HEX[termBy[tid].family]};margin-right:5px"></i>${esc(termBy[tid].label)}</div></div>
        <p style="margin:0;font:400 16.5px/1.55 var(--serif)">${esc(left)} <mark>${esc(mid)}</mark> ${esc(right)}</p></li>`;
    }).join('') || '<li class="empty">No mentions.</li>';
    $('d-more').innerHTML = list.length > shown ? `<button class="btn ghost" id="more">Show ${Math.min(60, list.length - shown)} more of ${list.length - shown}</button>` : '';
    $('more')?.addEventListener('click', () => { shown += 60; drawMentions(); });
  };
  $('d-fam').addEventListener('change', () => { shown = 60; drawMentions(); });
  drawMentions();
  reveal();
}
