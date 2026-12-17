import { d3, load, fmt, esc, bindStats, reveal, yearSeries, tip, tableTwin, RELEVANCE, ADDRESSES, fail } from './core.js';
import { timeSeries } from './charts.js';

const [meta, years, roster, hits, coding] = await Promise.all([
  load('meta'), load('years'), load('s81_roster'), load('hits'), load('s81_coding').catch(() => null),
]);
const termBy = Object.fromEntries(meta.terms.map(t => [t.id, t]));
const Y = k => years[String(k)];
const famOf = id => termBy[id].family;
const isExp = counts => Object.keys(counts).some(k => meta.index_families.includes(famOf(k)));

// ------------------------------------------------------------------ numbers used in copy
const prop1950 = (Y(1950).terms.propaganda || 0) / Y(1950).speeches;
const exp = yearSeries(years, 'expanded');
const peak = exp.reduce((a, b) => (b.share > a.share ? b : a));
const records = coding?.records || [];
const addressed = records.filter(r => ADDRESSES.has(r.relevance));
const commitments = addressed.flatMap(r => r.commitments.filter(c => c.type !== 'call'));
bindStats({
  prop1950: fmt.pct0(prop1950),
  ii: termBy.information_integrity.speeches,
  speeches: fmt.int(meta.corpus.speeches),
  s81_n: roster.length,
  s81_addr: coding ? addressed.length : '…',
  s81_commit: coding ? fmt.int(commitments.length) : '…',
});

// ------------------------------------------------------------------ Fig 1
try {
  const prec = yearSeries(years, 'precursor');
  timeSeries(document.getElementById('seismo'), {
    height: 440,
    ariaLabel: `Line chart, 1946 to 2026. Modern vocabulary peaks at ${fmt.pct(peak.share)} in ${peak.year}; propaganda vocabulary peaks at ${fmt.pct(prop1950)} in 1950.`,
    series: [
      { key: 'exp', label: 'Modern vocabulary', color: 'var(--c-core)', values: exp, area: true, width: 2.25 },
      { key: 'prec', label: 'Propaganda & order', color: 'var(--c-precursor)', values: prec },
    ],
    annotations: [
      { year: 1947, series: 'prec', text: 'GA condemns war propaganda, res. 110 (II)', short: 'Res. 110 (II)', level: 0, side: 'right' },
      { year: 1980, series: 'prec', text: 'MacBride report, “Many Voices, One World”', short: 'MacBride report', level: 1, side: 'right' },
      { year: 2019, series: 'exp', text: 'UN Strategy and Plan of Action on Hate Speech', short: 'Hate speech strategy', level: 2, side: 'left' },
      { year: 2020, series: 'exp', text: 'COVID-19 “infodemic”', short: 'Infodemic', level: 1, side: 'left' },
      { year: 2023, series: 'exp', text: 'SG policy brief on information integrity', short: 'Policy brief 8', level: 0, side: 'left' },
    ],
    tooltip: year => {
      const t = Object.entries(Y(year).terms).filter(([k]) => meta.index_families.includes(famOf(k)) || famOf(k) === 'precursor')
        .sort((a, b) => b[1] - a[1]).slice(0, 3);
      return t.length ? `<div class="t-k" style="margin-top:6px">Most used</div>${t.map(([k, n]) => `<div class="t-row"><span>${esc(termBy[k].label)}</span><b>${n}</b></div>`).join('')}` : '';
    },
  });
  tableTwin(document.getElementById('seismo-table'), 'Share of statements per year', ['Year', 'Statements', 'Modern vocabulary', 'Share', 'Propaganda & order', 'Share'],
    exp.map((d, i) => [d.year, d.total, d.n, fmt.pct(d.share), prec[i].n, fmt.pct(prec[i].share)]));
} catch (e) { fail(document.getElementById('seismo'), e); }

// ------------------------------------------------------------------ hero barcode
{
  const host = document.getElementById('barcode');
  const prec = yearSeries(years, 'precursor');
  const W = host.clientWidth || 300, H = 132, mid = 70;
  const x = d3.scaleBand().domain(exp.map(d => d.year)).range([0, W]).paddingInner(0.28);
  const up = d3.scaleLinear().domain([0, 0.5]).range([0, mid - 4]);
  const dn = d3.scaleLinear().domain([0, 0.5]).range([0, H - mid - 18]);
  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H);
  svg.selectAll('.u').data(exp).join('rect').attr('x', d => x(d.year)).attr('width', x.bandwidth())
    .attr('y', d => mid - Math.max(1, up(d.share))).attr('height', d => Math.max(1, up(d.share))).attr('fill', 'var(--c-core)');
  svg.selectAll('.d').data(prec).join('rect').attr('x', d => x(d.year)).attr('width', x.bandwidth())
    .attr('y', mid + 1).attr('height', d => Math.max(1, dn(d.share))).attr('fill', 'var(--c-precursor)');
  svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', mid + .5).attr('y2', mid + .5).attr('stroke', 'var(--ink)');
  svg.append('text').attr('x', 0).attr('y', H - 2).style('font', '500 10px var(--mono)').style('fill', 'var(--ink-3)').text('1946');
  svg.append('text').attr('x', W).attr('y', H - 2).attr('text-anchor', 'end').style('font', '500 10px var(--mono)').style('fill', 'var(--ink-3)').text('2026');
}

// ------------------------------------------------------------------ findings
{
  const s = y => exp.find(d => d.year === y);
  // 2026 against 2025, split by how the 2026 text was obtained
  const by2025 = new Map(hits.filter(h => h[2] === 2025).map(h => [h[1], h[5]]));
  const split = {};
  for (const r of roster) {
    const o = split[r.source] ||= { n: 0, a: 0, b: 0 };
    o.n++; o.b += isExp(r.terms) ? 1 : 0; o.a += isExp(by2025.get(r.iso) || {}) ? 1 : 0;
  }
  const pdf = split.en_pdf || { n: 0, a: 0, b: 0 };
  const hs = y => Y(y).terms.hate_speech || 0;
  const gdc2024 = Y(2024).terms.global_digital_compact || 0;
  const resp2024 = (Y(2024).families.response || 0) / Y(2024).speeches;
  const respBase = d3.mean(d3.range(2014, 2024), y => (Y(y).families.response || 0) / Y(y).speeches);
  const cards = [
    { cls: 'signal', idx: '01', big: `${fmt.pct0(s(2018).share)} → ${fmt.pct0(peak.share)}`, h: 'Late, then all at once',
      p: `From 1946 to 2016 the modern vocabulary averaged ${fmt.pct(d3.mean(exp.filter(d => d.year <= 2016), d => d.share))} of statements a year. It reached ${fmt.pct(s(2018).share)} in 2018, ${fmt.pct(s(2019).share)} in 2019, and peaked at ${fmt.pct(peak.share)} in ${peak.year}.` },
    { cls: 'signal', idx: '02', big: fmt.int(termBy.disinformation.speeches), h: '“Disinformation” is the working word',
      p: `${fmt.int(termBy.disinformation.speeches)} statements have used it, ${Y(2026).terms.disinformation || 0} of them in 2026. “Information integrity”, the UN system’s term, appears in ${termBy.information_integrity.speeches}; “malinformation” in none. Proposals framed around integrity are speaking a language states rarely use.` },
    { cls: 'signal', idx: '03', big: `${hs(2018)} → ${hs(2019)}`, h: 'Hate speech arrived in 2019',
      p: `Statements naming hate speech went from ${hs(2018)} in 2018 to ${hs(2019)} in 2019, the year the Secretary-General launched the UN Strategy and Plan of Action on Hate Speech. It has been named in at least ${d3.min(exp.filter(d => d.year >= 2019), d => Y(d.year).terms.hate_speech || 0)} statements every year since.` },
    { cls: 'signal', idx: '04', big: `${Y(2026).expanded}<span class="of">/${Y(2026).speeches}</span>`, h: '2026: a smaller dip than it looks',
      p: `The 81st session reads lower than the 80th (${Y(2026).expanded} statements against ${Y(2025).expanded}). But among the ${pdf.n} delegations whose 2026 text is their own English document, the count fell only from ${pdf.a} to ${pdf.b}. Of the ${Y(2025).expanded - Y(2026).expanded} fewer statements overall, ${(split.mt_pdf?.a || 0) + (split.un_transcript_en?.a || 0) - (split.mt_pdf?.b || 0) - (split.un_transcript_en?.b || 0)} are among delegations whose 2026 text is a machine translation or a UN transcript.` },
    { cls: 'teal', idx: '05', big: fmt.pct0(resp2024), h: 'Responses spiked with the Pact',
      p: `In 2024, ${fmt.pct(resp2024)} of statements spoke of press freedom, journalists, literacy or frameworks, ${(resp2024 / respBase).toFixed(1)} times the 2014–2023 average of ${fmt.pct(respBase)}, as ${gdc2024} delegations named the Global Digital Compact adopted with the Pact for the Future.` },
    { cls: 'ochre', idx: '06', big: fmt.pct0(prop1950), h: 'Before disinformation, propaganda',
      p: `In 1950, ${fmt.pct(prop1950)} of statements spoke of propaganda: the early Assembly fought over war propaganda, and in the 1980s over a “new world information order”. The concern is old; the vocabulary is new.` },
  ];
  document.getElementById('findings').innerHTML = cards.map(c => `
    <article class="finding ${c.cls} reveal"><span class="idx">${c.idx}</span>
      <div class="figure-num" style="font-size:clamp(44px,4.6vw,64px)">${c.big}</div>
      <h3>${c.h}</h3><p>${c.p}</p></article>`).join('');
}

// ------------------------------------------------------------------ unit chart
{
  const host = document.getElementById('units');
  if (!coding) {
    host.innerHTML = '<div class="empty">The close reading of the 81st session is being finalised.</div>';
  } else {
    const order = ['central', 'substantive', 'passing', 'adjacent', 'none'];
    host.innerHTML = order.map(lvl => {
      const rs = records.filter(r => r.relevance === lvl).sort((a, b) => a.country.localeCompare(b.country));
      return `<div class="unit-row"><div class="ul">${RELEVANCE[lvl].label}<small>${RELEVANCE[lvl].blurb}</small></div>
        <div class="units">${rs.map(r => `<a class="unit ${lvl}" href="session81.html#${r.iso}" data-iso="${r.iso}" aria-label="${esc(r.country)}: ${RELEVANCE[lvl].label}"></a>`).join('')}</div>
        <div class="un">${rs.length}</div></div>`;
    }).join('');
    const by = new Map(records.map(r => [r.iso, r]));
    host.addEventListener('pointerover', ev => {
      const u = ev.target.closest('.unit'); if (!u) return;
      const r = by.get(u.dataset.iso);
      tip.show(`<div class="t-h">${esc(r.country)}</div><div class="t-k">${RELEVANCE[r.relevance].label}</div>${r.summary ? `<div class="t-q">${esc(r.summary)}</div>` : ''}`, ev);
    });
    host.addEventListener('pointermove', ev => { if (ev.target.closest('.unit')) tip.move(ev); });
    host.addEventListener('pointerout', ev => { if (ev.target.closest('.unit')) tip.hide(); });
    host.addEventListener('focusin', ev => { const u = ev.target.closest('.unit'); if (u) { const r = by.get(u.dataset.iso); tip.show(`<div class="t-h">${esc(r.country)}</div><div class="t-k">${RELEVANCE[r.relevance].label}</div>`, ev); } });
    host.addEventListener('focusout', () => tip.hide());
    const inNet = records.filter(r => r.in_net).length;
    document.getElementById('units-note').innerHTML = `${inNet} statements contained a candidate passage and were read; the other ${records.length - inNet} contained none and are counted as no reference. Coding was checked mechanically (every quotation verbatim) and re-read by an independent reviewer. <a href="method.html#coding">How the reading was done</a>.`;
  }
}

// ------------------------------------------------------------------ the two questions
{
  const host = document.getElementById('questions');
  if (coding) {
    const fr = coding.framings;
    const fc = Object.keys(fr).map(k => [k, addressed.filter(r => r.framings.includes(k)).length]).sort((a, b) => b[1] - a[1]);
    const types = ['action', 'pledge', 'support', 'call'];
    const tc = Object.fromEntries(types.map(t => [t, addressed.flatMap(r => r.commitments).filter(c => c.type === t).length]));
    const withC = addressed.filter(r => r.commitments.some(c => c.type !== 'call')).length;
    host.innerHTML = `
      <article class="finding signal reveal"><span class="idx">Q1</span>
        <h3 style="font-size:28px;margin-top:4px">Which countries addressed it, and how?</h3>
        <p style="margin-bottom:18px">${addressed.length} of ${records.length} delegations addressed information integrity at the 81st session: ${records.filter(r => r.relevance === 'central').length} made it a central theme and ${records.filter(r => r.relevance === 'substantive').length} made a substantive point. The most common framings:</p>
        <div class="stack">${fc.slice(0, 5).map(([k, n]) => `<div style="display:grid;grid-template-columns:1fr 120px 28px;gap:12px;align-items:center;font-size:14.5px"><span>${esc(fr[k].label)}</span><span class="bar-inline"><i style="width:${(n / fc[0][1]) * 100}%"></i></span><b class="num" style="text-align:right">${n}</b></div>`).join('')}</div>
        <p style="margin-top:20px"><a class="btn" href="session81.html">Read the 81st session →</a></p></article>
      <article class="finding teal reveal"><span class="idx">Q2</span>
        <h3 style="font-size:28px;margin-top:4px">What did they commit to?</h3>
        <p style="margin-bottom:18px">${withC} delegations made at least one commitment of their own. Calls on others are recorded separately, so the two are never confused.</p>
        <div class="grid cols-4" style="gap:12px">${types.map(t => `<div><div class="figure-num" style="font-size:44px">${tc[t]}</div><span class="tag ${t}">${coding.types[t].label}</span></div>`).join('')}</div>
        <p style="margin-top:22px"><a class="btn" href="commitments.html">See every commitment →</a> <a class="btn ghost" href="commitments.html#partners">Partner signals</a></p></article>`;
  } else {
    host.innerHTML = '<div class="empty">Answers appear once the 81st-session coding is published.</div>';
  }
}
reveal();
