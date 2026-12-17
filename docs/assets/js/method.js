import { load, fmt, esc, bindStats, FAMILY_HEX, RELEVANCE, ADDRESSES, reveal } from './core.js';

const [meta, years, coding, roster, countries, disc, verification] = await Promise.all([
  load('meta'), load('years'), load('s81_coding'), load('s81_roster'), load('countries'), load('discovery'),
  load('verification').catch(() => null),
]);
const $ = id => document.getElementById(id);
const fam = Object.fromEntries(meta.terms.map(t => [t.id, t.family]));
const isExp = t => Object.keys(t || {}).some(k => meta.index_families.includes(fam[k]));
const R = coding.records;
const quotes = R.reduce((a, r) => a + r.quotes.length + r.commitments.length, 0);
const Y0 = meta.corpus.first_year, Y1 = meta.corpus.last_year;
bindStats({
  speeches: fmt.int(meta.corpus.speeches), countries: meta.corpus.countries, words: `${(meta.corpus.words / 1e6).toFixed(1)} million`,
  false_raw: fmt.int(meta.notes.false_raw_speeches), quotes: fmt.int(quotes), n_terms: meta.terms.length,
  y_first: years[Y0].speeches, y_last: years[Y1].speeches, s81_n: coding.stats.statements,
  disc_n: fmt.int(disc.statements_scanned), disc_from: disc.params.from_year, disc_win: disc.params.window_chars, disc_min: disc.params.min_statements,
  tests: verification ? fmt.int(verification.passed) : '—', tests_total: verification ? fmt.int(verification.total) : '—',
  verified_at: verification ? `on ${verification.run_at}` : '—',
});

// ------------------------------------------------------------------ sources
const SRC = {
  en_pdf: ['Official English text', 'The delegation’s own English document.'],
  mt_pdf: ['Machine translation', 'The delegation’s document in another language, machine-translated into English by the capture pipeline.'],
  un_transcript_en: ['UN automatic transcript', 'The UN’s automatic transcript of the English interpretation of the speech, used when no usable document was published.'],
};
const n = meta.s81.sources;
$('sources').innerHTML = Object.entries(SRC).map(([k, [l, b]]) => `<div style="display:grid;grid-template-columns:56px 1fr;gap:14px;align-items:baseline;border-top:1px solid var(--rule);padding-top:10px">
  <b class="num" style="font:700 26px/1 var(--sans)">${n[k] || 0}</b><span style="font-size:15.5px"><b>${l}.</b> ${b}</span></div>`).join('');

// ------------------------------------------------------------------ terms
$('terms').querySelector('tbody').innerHTML = meta.terms.map(t => `<tr>
  <td style="min-width:230px"><b>${esc(t.label)}</b>${t.user ? ` <span class="chip" style="font-size:10.5px;padding:1px 6px">commissioned: “${esc(t.requested_as)}”</span>` : ''}
    <div class="mono" style="margin-top:6px;word-break:break-all;color:var(--ink-3);font-size:11.5px">${esc(t.pattern)}</div></td>
  <td style="white-space:nowrap"><span style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><i style="width:9px;height:9px;border-radius:2px;background:${FAMILY_HEX[t.family]}"></i>${esc(meta.families[t.family].short)}</span></td>
  <td class="n">${fmt.int(t.speeches)}</td><td class="n">${fmt.int(t.occurrences)}</td>
  <td class="n">${meta.firsts[t.id]?.year ?? '—'}</td><td class="small" style="max-width:420px">${esc(t.note) || (t.speeches ? '' : 'Never used in any statement.')}</td></tr>`).join('');

// ------------------------------------------------------------------ discovery
const counted = meta.terms.map(t => ({ t, rx: new RegExp(t.pattern, 'i') }));
const capLift = Math.max(...disc.top.map(r => r.lift));
const shownDisc = disc.top.filter(r => r.lift >= 2);
$('disc-seeds').textContent = disc.seeds_dropped.map(p => `“${p}”`).join(', ');
$('disc').querySelector('tbody').innerHTML = shownDisc.map(r => {
  const hit = counted.find(c => c.rx.test(r.phrase));
  const left = Object.keys(disc.candidates).find(k => k.replace(/_/g, ' ') === r.phrase);
  const out = hit ? `<span style="color:var(--ink)">Counted: ${esc(hit.t.label)}</span>` : left ? 'Measured, left out (right)' : '<span class="muted">Context, not counted</span>';
  return `<tr><td><b>${esc(r.phrase)}</b></td><td class="n">${r.statements}</td><td class="n">${r.lift >= capLift ? 'only near' : `×${Math.round(2 ** r.lift)}`}</td><td class="small">${out}</td></tr>`;
}).join('');

// ------------------------------------------------------------------ rejected candidates
const LAB = {
  information: ['Spread as information', 'var(--c-core)'], borderline: ['Borderline', 'var(--c-precursor)'], dispute: ['Dispute between governments', 'var(--c-context)'],
  sovereignty: ['Interference in internal affairs', 'var(--c-context)'], hatred: ['Religious hatred', 'var(--c-core)'], subversion_war: ['Subversion or war', 'var(--c-context)'],
};
const CAND = {
  foreign_interference: ['Foreign interference', s => `Almost always the Cold-War principle of non-interference in a state’s internal affairs. In the sample, ${s.sovereignty || 0} of ${s._n} concern that, and none concerns information. Counting it would add hundreds of statements about sovereignty to a series about information.`],
  false_claims: ['False claims, accusations, allegations', s => `In the sample, ${s.information || 0} of ${s._n} concern falsehoods spread through media, campaigns or platforms, ${s.borderline || 0} are borderline, and ${s.dispute || 0} are accusations traded between governments over territory, war or law, often a reply to another delegation. Too few concern information to count the phrase. Statements that use it were still read at the 81st session.`],
  incitement_to_violence: ['Incitement to violence', s => `Used in only ${s._n} statements in eighty years. The ${s.subversion_war || 0} before 2012 concern subversion and war, and the ${s.hatred || 0} since concern religious hatred. That is close to hate speech, but too rare to change any trend, so “hate speech” stays one exact phrase.`],
};
$('cands').innerHTML = Object.entries(CAND).map(([k, [label, why]]) => {
  const c = disc.candidates[k];
  const s = { _n: c.sample.length };
  for (const r of c.sample) s[r.label] = (s[r.label] || 0) + 1;
  const isAll = c.sample.length === c.occurrences;
  return `<div style="border-top:1px solid var(--ink);padding-top:14px">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:baseline"><h4 style="margin:0;font:600 17px/1.3 var(--sans)">${esc(label)}</h4>
      <span class="num small" style="white-space:nowrap">${fmt.int(c.statements)} statements</span></div>
    <p style="margin:8px 0 10px;font-size:15px">${why(s)}</p>
    <details><summary class="table-toggle">${isAll ? `Read all ${c.sample.length}` : `Read the sample of ${c.sample.length}, drawn at random from ${fmt.int(c.occurrences)} uses`}</summary>
      <ol style="list-style:none;margin:10px 0 0;padding:0;max-height:420px;overflow:auto">${c.sample.map(r => `<li style="padding:10px 0;border-top:1px solid var(--rule);font-size:14px;line-height:1.5">
        <div class="small" style="margin-bottom:3px"><b style="color:var(--ink)">${esc(r.country)} ${r.year}</b> · <span style="color:${LAB[r.label]?.[1] || 'inherit'}">${esc(LAB[r.label]?.[0] || 'not yet read')}</span></div>
        <span style="font-family:var(--serif)">…${esc(r.left.slice(-170))} <mark>${esc(r.match)}</mark> ${esc(r.right.slice(0, 150))}…</span></li>`).join('')}</ol></details></div>`;
}).join('');

// ------------------------------------------------------------------ steps
const st = coding.stats, rv = st.review || {};
const harmonised = R.filter(r => r.review.changes?.some(c => c.startsWith('Harmonisation'))).length;
const steps = [
  ['A wide net', `${st.in_net} of ${st.statements} statements held at least one candidate passage: a counted term, or a recall cue such as “lies”, “manipulate”, “fake”, “narratives”, “AI-generated” or “online harms”. The rest were coded as not addressing the subject.`],
  ['A recall check', 'The statements the net missed were searched again for information, media, online and truth. That pass found Germany’s “information that appears real but is, in fact, fake”, and the cues were widened before any coding began.'],
  ['AI coding', 'Four AI coders each read a quarter of the passages against the codebook: depth, twelve framings, verbatim quotations, and every commitment typed as action, pledge, endorsement or call. A script rejected any quotation not found verbatim in the statement.'],
  ['Independent review', `Four further AI reviewers, which had not coded, re-read every record with the full statement and six consistency rules: ${rv.confirmed || 0} confirmed, ${rv.revised || 0} revised. A final pass aligned ${harmonised} decisions across batches. Every change is logged on the country’s card.`],
];
$('steps').innerHTML = steps.map(([h, p], i) => `<li class="finding"><span class="idx">STEP ${i + 1}</span><h3 style="margin-top:0">${h}</h3><p style="font-size:15.5px">${p}</p></li>`).join('');

// ------------------------------------------------------------------ reconciliation
$('recon').querySelector('tbody').innerHTML = [...coding.reconciliation].sort((a, b) => a.keyword - b.keyword || a.country.localeCompare(b.country)).map(r => `<tr>
  <td class="cname"><a href="countries.html?c=${r.iso}">${esc(r.country)}</a></td>
  <td class="small">${r.keyword ? r.terms.map(esc).join(', ') : 'none'}</td>
  <td><span class="tag ${r.reading}">${RELEVANCE[r.reading].short}</span></td>
  <td class="small">${esc(r.reason)}</td></tr>`).join('');

// ------------------------------------------------------------------ by source
const pct = (a, b) => (b ? (100 * a) / b : 0);
const srcRows = Object.keys(SRC).map(k => {
  const rs = roster.filter(r => r.source === k);
  const had25 = rs.filter(r => countries[r.iso].years['2025']);
  const a25 = had25.filter(r => isExp(countries[r.iso].years['2025'][1])).length;
  const a26 = rs.filter(r => isExp(r.terms)).length;
  const addr = R.filter(r => r.source === k && ADDRESSES.has(r.relevance)).length;
  return { k, n: rs.length, n25: had25.length, a25, a26, addr, p25: pct(a25, had25.length), p26: pct(a26, rs.length), pr: pct(addr, rs.length) };
});
const cell = (a, b, p) => `${a} <span class="small">of ${b} · ${Math.round(p)}%</span>`;
$('bysource').querySelector('tbody').innerHTML = srcRows.map(s => `<tr><td>${SRC[s.k][0]}</td><td class="n">${s.n}</td>
  <td class="n">${cell(s.a25, s.n25, s.p25)}</td><td class="n">${cell(s.a26, s.n, s.p26)}</td><td class="n">${cell(s.addr, s.n, s.pr)}</td></tr>`).join('');
const SHORT_SRC = { en_pdf: 'own English text', mt_pdf: 'machine translation', un_transcript_en: 'UN transcript' };
const drop = Object.fromEntries(srcRows.map(s => [s.k, s.p25 - s.p26]));
const allFell = srcRows.every(s => s.p26 < s.p25);
const ownFellLeast = drop.en_pdf < drop.mt_pdf && drop.en_pdf < drop.un_transcript_en;
$('bysource-note').textContent = `${allFell ? 'Keyword use fell in every group' : 'Keyword use did not fall in every group'} between 2025 and 2026 (${srcRows.map(s => `${SHORT_SRC[s.k]} ${s.p25 > s.p26 ? '−' : '+'}${Math.abs(s.p25 - s.p26).toFixed(0)} percentage points`).join(', ')}). ${ownFellLeast ? 'It fell least where the delegation published its own English text, so part of the fall may come from how the text was obtained rather than what was said. ' : ''}That is one reason the session was read as well as counted.`;

// ------------------------------------------------------------------ checks
$('checks').querySelector('tbody').innerHTML = verification ? verification.checks.map(c => `<tr>
  <td><b>${esc(c.name)}</b></td><td class="small">${esc(c.proves)}</td>
  <td class="n" style="white-space:nowrap"><span class="tag ${c.ok ? 'ok' : 'bad'}">${c.ok ? 'Pass' : 'Fail'}</span> <span class="small">${esc(c.detail || '')}</span></td></tr>`).join('')
  : '<tr><td colspan="3" class="muted">Verification results have not been published.</td></tr>';
reveal();
