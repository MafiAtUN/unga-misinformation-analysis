import { d3, load, fmt, esc, tip, bindStats, pick, termRegexes, highlight, countryHref, RELEVANCE, ADDRESSES, onResize, reveal } from './core.js';

const [meta, coding] = await Promise.all([load('meta'), load('s81_coding')]);
const rx = Object.values(await termRegexes());
const R = coding.records;
const FR = coding.framings;
const st = coding.stats;
bindStats({
  kw: st.keyword_expanded, addr: st.addressed,
  central: st.relevance.central || 0, substantive: st.relevance.substantive || 0, passing: st.relevance.passing || 0,
});
const SOURCE = { en_pdf: 'Official English text', mt_pdf: 'Machine translation of the delegation’s text', un_transcript_en: 'UN automatic transcript of the English interpretation' };
const RANK = r => RELEVANCE[r.relevance].rank;
const frameOrder = Object.keys(FR).sort((a, b) => (st.framings[b] || 0) - (st.framings[a] || 0));

// ------------------------------------------------------------------ filters
const $ = id => document.getElementById(id);
$('f-frame').innerHTML += frameOrder.map(k => `<option value="${k}">${esc(FR[k].label)} (${st.framings[k] || 0})</option>`).join('');
$('f-cont').innerHTML += ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].map(c => `<option>${c}</option>`).join('');
$('f-group').innerHTML += Object.entries(meta.group_labels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
const qs = new URLSearchParams(location.search);
pick($('f-frame'), qs.get('frame'));
pick($('f-group'), qs.get('group'));
for (const id of ['f-rel', 'f-frame', 'f-cont', 'f-group']) $(id).addEventListener('change', render);
$('f-q').addEventListener('input', render);

function filtered(includeAdjacent = false) {
  const rel = $('f-rel').value, fr = $('f-frame').value, co = $('f-cont').value, gr = $('f-group').value, q = $('f-q').value.trim().toLowerCase();
  return R.filter(r => {
    if (rel === 'addr' ? !(ADDRESSES.has(r.relevance) || (includeAdjacent && r.relevance === 'adjacent')) : r.relevance !== rel) return false;
    if (fr && !r.framings.includes(fr)) return false;
    if (co && r.continent !== co) return false;
    if (gr && !r.groups.includes(gr)) return false;
    if (q && !(r.country.toLowerCase().includes(q) || r.summary.toLowerCase().includes(q) || r.quotes.some(x => x.text.toLowerCase().includes(q)))) return false;
    return true;
  }).sort((a, b) => RANK(b) - RANK(a) || a.country.localeCompare(b.country));
}

// ------------------------------------------------------------------ matrix
function matrix(rows) {
  const host = $('matrix');
  host.innerHTML = '';
  const addr = rows.filter(r => ADDRESSES.has(r.relevance));
  if (!addr.length) { host.innerHTML = '<div class="empty">No delegation matches these filters.</div>'; return; }
  const W = Math.max(host.clientWidth, 720), labelW = 190, colW = Math.min(64, (W - labelW - 30) / frameOrder.length), rowH = 22, headH = 218;
  const H = headH + addr.length * rowH + 10;
  const svg = d3.select(host).append('svg').attr('width', labelW + colW * frameOrder.length + 170).attr('height', H).attr('role', 'img')
    .attr('aria-label', `Matrix of ${addr.length} delegations by framing`);
  const counts = Object.fromEntries(frameOrder.map(k => [k, addr.filter(r => r.framings.includes(k)).length]));
  const maxC = d3.max(Object.values(counts)) || 1;
  frameOrder.forEach((k, i) => {
    const cx = labelW + i * colW + colW / 2;
    const h = (counts[k] / maxC) * 34;
    svg.append('rect').attr('x', cx - 7).attr('width', 14).attr('y', headH - 12 - h).attr('height', h).attr('fill', 'var(--ink)').attr('rx', 2);
    svg.append('text').attr('x', cx).attr('y', headH - 16 - h).attr('text-anchor', 'middle').style('font', '600 11px var(--mono)').style('fill', 'var(--ink)').text(counts[k]);
    svg.append('text').attr('transform', `translate(${cx + 3},${headH - 62}) rotate(-38)`).style('font', '500 11.5px var(--sans)').style('fill', 'var(--ink-2)')
      .text(FR[k].label).append('title').text(`${FR[k].label}: ${FR[k].blurb}`);
    if (i % 2 === 0) svg.append('rect').attr('x', labelW + i * colW).attr('y', headH - 4).attr('width', colW).attr('height', addr.length * rowH + 6).attr('fill', 'var(--paper-2)').attr('opacity', .5);
  });
  const col = { central: 'var(--s5)', substantive: 'var(--s4)', passing: 'var(--s2)' };
  addr.forEach((r, j) => {
    const y = headH + j * rowH;
    const g = svg.append('g').attr('transform', `translate(0,${y})`).style('cursor', 'pointer').attr('tabindex', 0).attr('role', 'link')
      .attr('aria-label', `${r.country}: ${r.framings.map(f => FR[f].label).join(', ')}`)
      .on('click', () => document.getElementById(`c-${r.iso}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
      .on('keydown', ev => { if (ev.key === 'Enter') document.getElementById(`c-${r.iso}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    g.append('line').attr('x1', 0).attr('x2', labelW + colW * frameOrder.length).attr('y1', rowH).attr('y2', rowH).attr('stroke', 'var(--rule)');
    g.append('rect').attr('x', 0).attr('y', 6).attr('width', 4).attr('height', rowH - 10).attr('fill', col[r.relevance]);
    g.append('text').attr('x', 12).attr('y', rowH / 2 + 4).style('font', '600 12.5px var(--sans)').style('fill', 'var(--ink)').text(r.country.length > 24 ? r.country.slice(0, 23) + '…' : r.country);
    frameOrder.forEach((k, i) => {
      if (!r.framings.includes(k)) return;
      const cx = labelW + i * colW + colW / 2;
      const q = r.quotes.find(x => (r.framing_evidence[k] || []).includes(x.id));
      g.append('circle').attr('cx', cx).attr('cy', rowH / 2).attr('r', 6).attr('fill', col[r.relevance]).attr('stroke', 'var(--ink)').attr('stroke-width', .6)
        .on('pointerenter', ev => tip.show(`<div class="t-h">${esc(r.country)}</div><div class="t-k">${esc(FR[k].label)}</div>${q ? `<div class="t-q">“${highlight(q.text, rx)}”</div>` : ''}`, ev))
        .on('pointermove', ev => tip.move(ev)).on('pointerleave', () => tip.hide());
    });
  });
}

// ------------------------------------------------------------------ attribution
function attribution() {
  const rows = R.filter(r => ADDRESSES.has(r.relevance) && r.attributed_to?.length).sort((a, b) => a.country.localeCompare(b.country));
  $('attrib').querySelector('tbody').innerHTML = rows.length ? rows.map(r => `<tr><td class="cname"><a href="#c-${r.iso}">${esc(r.country)}</a></td>
    <td>${r.attributed_to.map(a => `“${esc(a)}”`).join('; ')}</td><td class="small">${r.framings.includes('targeted') ? 'Presents itself as a target' : ''}</td></tr>`).join('')
    : '<tr><td colspan="3" class="muted">No statement names a source.</td></tr>';
}

// ------------------------------------------------------------------ cards
function card(r) {
  const comm = r.commitments;
  const verdict = { confirmed: 'Confirmed by the reviewer', revised: 'Revised at review', pending: 'Awaiting review' }[r.review.verdict] || '';
  return `<article class="card reveal" id="c-${r.iso}">
    <div class="card-head"><div><h3><a href="${countryHref(r.iso)}">${esc(r.country)}</a></h3>
      <div class="who">${esc(r.speaker || '')}${r.post ? ', ' + esc(r.post) : ''}</div></div>
      <span class="tag ${r.relevance}">${RELEVANCE[r.relevance].short}</span></div>
    <p class="summary">${esc(r.summary)}</p>
    ${r.quotes[0] ? `<blockquote class="quote small">${highlight(r.quotes[0].text, rx)}</blockquote>` : ''}
    <div class="framings">${r.framings.map(f => `<span class="chip">${esc(FR[f].label)}</span>`).join('')}</div>
    ${comm.length ? `<div class="small" style="color:var(--ink-2)">${comm.filter(c => c.type !== 'call').length} commitment${comm.filter(c => c.type !== 'call').length === 1 ? '' : 's'} · ${comm.filter(c => c.type === 'call').length} call${comm.filter(c => c.type === 'call').length === 1 ? '' : 's'} on others</div>` : ''}
    <details><summary>Every quotation, commitment and the review</summary><div>
      ${r.quotes.slice(1).map(q => `<blockquote class="quote small">${highlight(q.text, rx)}</blockquote>`).join('')}
      ${comm.map(c => `<div style="display:grid;gap:6px"><span><span class="tag ${c.type}">${esc(coding.types[c.type].label)}</span> <span class="small">${esc(coding.themes[c.theme])}</span></span><blockquote class="quote small" style="border-color:var(--c-response)">${esc(c.text)}</blockquote></div>`).join('')}
      <dl class="kv"><dt>Text</dt><dd>${esc(SOURCE[r.source] || r.source)}</dd>
        <dt>Review</dt><dd>${esc(verdict)}${r.review.changes?.length ? `<ul style="margin:6px 0 0;padding-left:18px">${r.review.changes.map(c => `<li class="small">${esc(c)}</li>`).join('')}</ul>` : ''}</dd>
        ${r.notes ? `<dt>Note</dt><dd class="small">${esc(r.notes)}</dd>` : ''}
        <dt>Statement</dt><dd><a href="${esc(r.url)}" rel="noopener">gadebate.un.org ↗</a></dd></dl>
    </div></details></article>`;
}
function render() {
  const rows = filtered();
  $('f-count').textContent = rows.length;
  matrix(rows);
  const main = rows.filter(r => ADDRESSES.has(r.relevance) || $('f-rel').value === 'adjacent');
  $('cards').innerHTML = main.length ? main.map(card).join('') : '<div class="empty">No delegation matches these filters.</div>';
  const adj = filtered(true).filter(r => r.relevance === 'adjacent');
  $('adjacent').innerHTML = $('f-rel').value === 'addr' && adj.length ? `<p class="kicker" style="margin-top:8px">Adjacent only</p>
    <h3 style="margin-bottom:8px">${adj.length} statements touched a related subject without addressing information integrity</h3>
    <p class="small" style="max-width:70ch;margin:0 0 18px">Journalists killed in a war, press freedom in general, online scams, children’s safety online. Recorded so the line between them and the cards above can be inspected.</p>
    <div class="table-wrap"><table class="data"><thead><tr><th>Delegation</th><th>What it said</th></tr></thead><tbody>${adj.map(r => `<tr><td class="cname" style="width:200px"><a href="${countryHref(r.iso)}">${esc(r.country)}</a></td><td><span class="small">${esc(r.summary)}</span>${r.quotes[0] ? `<div class="small" style="margin-top:4px;font-family:var(--serif);font-size:14.5px;color:var(--ink-2)">“${highlight(r.quotes[0].text, rx)}”</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
  reveal();
  if (location.hash) document.querySelector(location.hash)?.querySelector('details')?.setAttribute('open', '');
}
attribution();
render();
onResize(() => matrix(filtered()));
if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView({ block: 'center' }), 50);
