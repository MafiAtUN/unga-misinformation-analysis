import { d3, load, fmt, esc, tip, bindStats, yearSeries, termRegexes, highlight, countryHref, nameAt, FAMILY_HEX, SEQ, tableTwin, onResize, reveal } from './core.js';

const [meta, years, countries, kw] = await Promise.all([load('meta'), load('years'), load('countries'), load('kwic')]);
const rx = await termRegexes();
const termBy = Object.fromEntries(meta.terms.map(t => [t.id, t]));
const YEARS = Object.keys(years).map(Number).sort((a, b) => a - b);
bindStats({
  n_terms: meta.terms.length,
  n_zero: meta.terms.filter(t => !t.speeches).length,
  mentions: fmt.int(kw.rows.length),
});

// ------------------------------------------------------------------ small multiples
const FAMS = ['core', 'related', 'precursor', 'security', 'response', 'context'];
const fam = Object.fromEntries(FAMS.map(f => [f, yearSeries(years, f)]));
function multiples() {
  const host = document.getElementById('multiples');
  host.innerHTML = '';
  const yMax = d3.max(FAMS, f => d3.max(fam[f], d => d.share));
  for (const f of FAMS) {
    const box = document.createElement('div');
    const s = fam[f], peak = s.reduce((a, b) => (b.share > a.share ? b : a));
    const last = s[s.length - 1];
    box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline;border-top:2px solid ${FAMILY_HEX[f]};padding-top:10px">
      <h3 style="font:600 15px/1.25 var(--sans);margin:0;max-width:24ch">${esc(meta.families[f].short)}</h3>
      <span class="small num">peak ${fmt.pct(peak.share)} · ${peak.year}</span></div>
      <p class="small" style="margin:4px 0 6px;min-height:3.2em;font-size:12.5px">${esc(meta.families[f].blurb.split('. ')[0])}.</p><div class="chart"></div>
      <p class="small num" style="margin:4px 0 0">2026: <b style="color:var(--ink)">${fmt.pct(last.share)}</b> (${last.n} of ${last.total})</p>`;
    host.append(box);
    const c = box.querySelector('.chart');
    const W = c.clientWidth || 360, H = 150, m = { t: 6, r: 6, b: 22, l: 30 };
    const x = d3.scaleLinear().domain([YEARS[0], YEARS[YEARS.length - 1]]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, yMax]).nice().range([H - m.b, m.t]);
    const svg = d3.select(c).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', `${meta.families[f].short}: peaks at ${fmt.pct(peak.share)} in ${peak.year}`);
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickSize(-(W - m.l - m.r)).tickFormat(''));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l - 4},0)`).call(d3.axisLeft(y).ticks(3).tickSize(0).tickFormat(v => `${Math.round(v * 100)}%`)).call(g => g.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues([1950, 1970, 1990, 2010, 2026]).tickFormat(d3.format('d')).tickSize(3)).call(g => g.select('.domain').attr('stroke', 'var(--ink)'));
    svg.append('path').datum(s).attr('fill', FAMILY_HEX[f]).attr('fill-opacity', .12)
      .attr('d', d3.area().x(d => x(d.year)).y0(y(0)).y1(d => y(d.share)).curve(d3.curveMonotoneX));
    svg.append('path').datum(s).attr('fill', 'none').attr('stroke', FAMILY_HEX[f]).attr('stroke-width', 1.75)
      .attr('d', d3.line().x(d => x(d.year)).y(d => y(d.share)).curve(d3.curveMonotoneX));
    const dot = svg.append('circle').attr('r', 4).attr('fill', FAMILY_HEX[f]).attr('stroke', 'var(--paper)').attr('stroke-width', 2).style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', ev => {
        const yr = Math.round(x.invert(d3.pointer(ev)[0])); const d = s.find(v => v.year === yr); if (!d) return;
        dot.style('display', null).attr('cx', x(yr)).attr('cy', y(d.share));
        tip.show(`<div class="t-k">${yr}</div><div class="t-h">${esc(meta.families[f].short)}</div><div class="t-row"><span>Share</span><b>${fmt.pct(d.share)}</b></div><div class="t-row"><span>Statements</span><b>${d.n} of ${d.total}</b></div>`, ev);
      })
      .on('pointerleave', () => { dot.style('display', 'none'); tip.hide(); });
  }
}
multiples();
tableTwin(document.getElementById('multiples-table'), 'Share of statements by vocabulary and year', ['Year', ...FAMS.map(f => meta.families[f].short)],
  YEARS.map((y, i) => [y, ...FAMS.map(f => fmt.pct(fam[f][i].share))]));

// ------------------------------------------------------------------ term strip
const used = meta.terms.filter(t => t.speeches > 0);
const firstYear = id => meta.firsts[id]?.year ?? 9999;
const famOrder = ['core', 'related', 'precursor', 'security', 'response', 'context'];
used.sort((a, b) => famOrder.indexOf(a.family) - famOrder.indexOf(b.family) || firstYear(a.id) - firstYear(b.id));
function strip() {
  const host = document.getElementById('strip');
  host.innerHTML = '';
  const W = Math.max(host.clientWidth, 760), labelW = W < 900 ? 170 : 250, rowH = 17, top = 26;
  const cw = (W - labelW - 46) / YEARS.length;
  const H = top + used.length * rowH + 8 + famOrder.length * 6;
  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Heat strip of term use by year');
  const maxN = d3.max(used, t => d3.max(YEARS, y => years[y].terms[t.id] || 0));
  const bins = [1, 2, 4, 8, 16];
  const color = n => (n ? SEQ[Math.min(5, 1 + bins.filter(b => n >= b).length - 1)] : null);
  [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].forEach(y => {
    const xx = labelW + (y - YEARS[0]) * cw;
    svg.append('line').attr('x1', xx).attr('x2', xx).attr('y1', top - 6).attr('y2', H).attr('stroke', 'var(--rule)');
    svg.append('text').attr('x', xx).attr('y', top - 10).attr('text-anchor', 'middle').attr('class', 'axis').style('font-family', 'var(--mono)').style('font-size', '10px').text(y);
  });
  let yy = top, prevFam = null;
  for (const t of used) {
    if (t.family !== prevFam) { if (prevFam) yy += 6; prevFam = t.family; }
    const g = svg.append('g').attr('transform', `translate(0,${yy})`);
    g.append('rect').attr('x', 0).attr('y', 3).attr('width', 3).attr('height', rowH - 6).attr('fill', FAMILY_HEX[t.family]);
    const a = g.append('a').attr('href', `explorer.html?t=${t.id}`);
    a.append('text').attr('x', 10).attr('y', rowH / 2 + 4).style('font-size', '12px').style('fill', 'var(--ink-2)').text(t.label.length > (W < 900 ? 24 : 36) ? t.label.slice(0, W < 900 ? 23 : 35) + '…' : t.label);
    g.append('rect').attr('x', labelW).attr('y', 1).attr('width', W - labelW - 46).attr('height', rowH - 2).attr('fill', 'var(--paper-2)').attr('opacity', .55);
    for (const y of YEARS) {
      const n = years[y].terms[t.id] || 0; if (!n) continue;
      g.append('rect').attr('x', labelW + (y - YEARS[0]) * cw + .5).attr('y', 1.5).attr('width', Math.max(1, cw - 1)).attr('height', rowH - 3)
        .attr('fill', color(n)).attr('rx', 1)
        .on('pointerenter', ev => tip.show(`<div class="t-k">${y}</div><div class="t-h">${esc(t.label)}</div><div class="t-row"><span>Statements</span><b>${n} of ${years[y].speeches}</b></div>`, ev))
        .on('pointermove', ev => tip.move(ev)).on('pointerleave', () => tip.hide());
    }
    g.append('text').attr('x', W - 4).attr('y', rowH / 2 + 4).attr('text-anchor', 'end').style('font-family', 'var(--mono)').style('font-size', '10.5px').style('fill', 'var(--ink-3)').text(t.speeches);
    yy += rowH;
  }
  svg.append('text').attr('x', W - 4).attr('y', top - 10).attr('text-anchor', 'end').style('font-family', 'var(--mono)').style('font-size', '9.5px').style('fill', 'var(--ink-3)').text('TOTAL');
  document.getElementById('strip-legend').innerHTML = `<span class="small">Statements in the year:</span>` +
    ['1', '2–3', '4–7', '8–15', '16+'].map((l, i) => `<span class="key"><i class="sw" style="background:${SEQ[i + 1]}"></i>${l}</span>`).join('');
}
strip();

// ------------------------------------------------------------------ firsts
{
  const ids = meta.terms.filter(t => ['core', 'related', 'security', 'response'].includes(t.family) && meta.firsts[t.id]).map(t => t.id);
  ids.sort((a, b) => meta.firsts[a].year - meta.firsts[b].year);
  document.getElementById('firsts').innerHTML = ids.map(id => {
    const f = meta.firsts[id], t = termBy[id];
    const text = `${f.left} ${f.match} ${f.right}`;
    return `<li class="reveal first-row">
      <div><div class="figure-num" style="font-size:44px">${f.year}</div><div class="small mono" style="margin-top:6px">Session ${f.session}</div></div>
      <div><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><span class="chip"><i class="dot" style="background:${FAMILY_HEX[t.family]}"></i>${esc(t.label)}</span>
        <a href="${countryHref(f.iso)}" style="font-weight:600">${esc(nameAt(f.iso, f.year, f.name))}</a><span class="small">· ${t.speeches} statements since</span></div>
        <p class="quote small">${highlight(text, [rx[id]])}</p></div></li>`;
  }).join('');
}

// ------------------------------------------------------------------ regions
function regions() {
  const conts = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'];
  const yrs = YEARS.filter(y => y >= 2000);
  const isExp = t => Object.keys(t || {}).some(k => meta.index_families.includes(termBy[k].family));
  const data = Object.fromEntries(conts.map(c => [c, yrs.map(y => {
    let n = 0, tot = 0;
    for (const co of Object.values(countries)) {
      if (co.continent !== c) continue;
      const row = co.years[String(y)]; if (!row) continue;
      tot++; if (isExp(row[1])) n++;
    }
    return { year: y, n, total: tot, share: tot ? n / tot : 0 };
  })]));
  const yMax = d3.max(conts, c => d3.max(data[c], d => d.share));
  const host = document.getElementById('regions');
  host.innerHTML = '';
  for (const c of conts) {
    const box = document.createElement('div');
    const last = data[c][data[c].length - 1];
    box.innerHTML = `<h3 style="font:600 14px/1 var(--sans);border-top:2px solid var(--ink);padding-top:10px;margin:0 0 6px">${c}</h3><div class="chart"></div><p class="small num" style="margin:2px 0 0">2026: <b style="color:var(--ink)">${fmt.pct(last.share)}</b> <span>(${last.n}/${last.total})</span></p>`;
    host.append(box);
    const el = box.querySelector('.chart');
    const W = el.clientWidth || 200, H = 130, m = { t: 6, r: 14, b: 20, l: 28 };
    const x = d3.scaleLinear().domain([2000, 2026]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, yMax]).nice().range([H - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickSize(-(W - m.l - m.r)).tickFormat(''));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l - 4},0)`).call(d3.axisLeft(y).ticks(3).tickSize(0).tickFormat(v => `${Math.round(v * 100)}%`)).call(g => g.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues([2000, 2013, 2026]).tickFormat(d3.format('d')).tickSize(3)).call(g => g.select('.domain').attr('stroke', 'var(--ink)'));
    svg.append('path').datum(data[c]).attr('fill', 'var(--c-core)').attr('fill-opacity', .12).attr('d', d3.area().x(d => x(d.year)).y0(y(0)).y1(d => y(d.share)).curve(d3.curveMonotoneX));
    svg.append('path').datum(data[c]).attr('fill', 'none').attr('stroke', 'var(--c-core)').attr('stroke-width', 1.75).attr('d', d3.line().x(d => x(d.year)).y(d => y(d.share)).curve(d3.curveMonotoneX));
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', ev => { const yr = Math.round(x.invert(d3.pointer(ev)[0])); const d = data[c].find(v => v.year === yr); if (d) tip.show(`<div class="t-k">${c} · ${yr}</div><div class="t-row"><span>Share</span><b>${fmt.pct(d.share)}</b></div><div class="t-row"><span>Statements</span><b>${d.n} of ${d.total}</b></div>`, ev); })
      .on('pointerleave', () => tip.hide());
  }
  return data;
}
const reg = regions();
tableTwin(document.getElementById('regions-table'), 'Share of each region’s statements using the modern vocabulary', ['Year', 'Africa', 'Americas', 'Asia', 'Europe', 'Oceania'],
  reg.Africa.map((d, i) => [d.year, ...['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].map(c => `${fmt.pct(reg[c][i].share)} (${reg[c][i].n}/${reg[c][i].total})`)]));
onResize(() => { multiples(); strip(); regions(); });
reveal();
