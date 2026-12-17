// Shared runtime: data, formatting, tooltip, highlighting, small UI helpers.
const cache = new Map();
export const d3 = window.d3;
const DATA_V = document.querySelector('meta[name="data-version"]')?.content || '';

export function load(name) {
  if (!cache.has(name)) {
    cache.set(name, fetch(`data/${name}.json${DATA_V ? `?v=${DATA_V}` : ''}`).then(r => {
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json();
    }));
  }
  return cache.get(name);
}

export const fmt = {
  int: n => (n ?? 0).toLocaleString('en-GB'),
  pct: (n, d = 1) => `${(n * 100).toFixed(d)}%`,
  pct0: n => `${Math.round(n * 100)}%`,
};

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FAMILY_COLOR = {
  core: 'var(--c-core)', related: 'var(--c-related)', precursor: 'var(--c-precursor)',
  security: 'var(--c-security)', response: 'var(--c-response)', context: 'var(--c-context)',
};
export const FAMILY_HEX = {
  core: '#D23A1F', related: '#B8467A', precursor: '#B07A10', security: '#4B4FA6', response: '#00876F', context: '#6E7781',
};
export const SEQ = ['#E4DDCD', '#F2C9B1', '#E99D7B', '#DB6E4A', '#C14420', '#8C2A10'];

export const RELEVANCE = {
  central: { label: 'Central theme', short: 'Central', rank: 4, blurb: 'A dedicated passage, or returned to repeatedly' },
  substantive: { label: 'Substantive', short: 'Substantive', rank: 3, blurb: 'At least one sentence making a specific point' },
  passing: { label: 'In passing', short: 'Passing', rank: 2, blurb: 'Named in a list or a clause' },
  adjacent: { label: 'Adjacent only', short: 'Adjacent', rank: 1, blurb: 'Related subject (journalists, press freedom, online scams) but not information integrity' },
  none: { label: 'No reference', short: 'None', rank: 0, blurb: 'Nothing on the subject' },
};
export const ADDRESSES = new Set(['central', 'substantive', 'passing']);

// Term regexes compiled from the pipeline's own patterns (ASCII \b, case-insensitive), so
// what the site highlights is exactly what the pipeline counted.
let _rx = null;
export async function termRegexes() {
  if (_rx) return _rx;
  const meta = await load('meta');
  _rx = Object.fromEntries(meta.terms.map(t => [t.id, new RegExp(t.pattern, 'gi')]));
  return _rx;
}

export function highlight(text, regexes, cls = '') {
  // mark every span matched by any regex; overlapping spans merge
  const spans = [];
  for (const rx of regexes) {
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(text))) { if (!m[0].length) { rx.lastIndex++; continue; } spans.push([m.index, m.index + m[0].length]); }
  }
  if (!spans.length) return esc(text);
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [spans[0]];
  for (const s of spans.slice(1)) { const l = merged[merged.length - 1]; if (s[0] <= l[1]) l[1] = Math.max(l[1], s[1]); else merged.push(s); }
  let out = '', i = 0;
  for (const [a, b] of merged) { out += esc(text.slice(i, a)) + `<mark${cls ? ` class="${cls}"` : ''}>${esc(text.slice(a, b))}</mark>`; i = b; }
  return out + esc(text.slice(i));
}

// ------------------------------------------------------------------ tooltip
const tipEl = () => document.getElementById('tip');
export const tip = {
  show(html, ev) {
    const t = tipEl(); if (!t) return;
    t.innerHTML = html; t.classList.add('on');
    tip.move(ev);
  },
  move(ev) {
    const t = tipEl(); if (!t || !ev) return;
    let x, y;
    if (ev.clientX !== undefined && ev.type !== 'focus' && ev.type !== 'focusin') { x = ev.clientX; y = ev.clientY; }
    else { const r = ev.target.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top; }
    const w = t.offsetWidth, h = t.offsetHeight, pad = 14;
    let left = x + pad, top = y - h - pad;
    if (left + w > window.innerWidth - 8) left = x - w - pad;
    if (top < 8) top = y + pad + 6;
    t.style.left = `${Math.max(8, left)}px`; t.style.top = `${top}px`;
  },
  hide() { tipEl()?.classList.remove('on'); },
};

// ------------------------------------------------------------------ helpers
export function countryHref(iso) { return `countries.html?c=${encodeURIComponent(iso)}`; }

export function bindStats(stats) {
  document.querySelectorAll('[data-stat]').forEach(el => {
    const v = stats[el.dataset.stat];
    if (v !== undefined) el.textContent = v;
  });
}

export function reveal() {
  const els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach(e => io.observe(e));
}

export function csv(rows, filename) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = rows.map(r => r.map(q).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function el(tag, attrs = {}, html = '') {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v !== undefined && v !== null) e.setAttribute(k, v); }
  if (html) e.innerHTML = html;
  return e;
}

// The corpus files the Soviet Union's statements under RUS and the two Soviet republics' under their present names.
// Read off the texts: "USSR"/"Soviet Union" through 1991 and "Russian Federation" from 1992; "Ukrainian SSR" and
// "Byelorussian" through 1990, "Ukraine" and "Belarus" from 1991. A quote is attributed to whoever delivered it.
const FORMER = { RUS: [1991, 'USSR', 'the Soviet Union'], UKR: [1990, 'Ukrainian SSR', 'the Ukrainian SSR'], BLR: [1990, 'Byelorussian SSR', 'the Byelorussian SSR'] };
export function nameAt(iso, year, name) { const f = FORMER[iso]; return f && +year <= f[0] ? f[1] : name; }
export function formerNote(iso, name) {
  const f = FORMER[iso];
  return f ? `Statements up to ${f[0]} were delivered by ${f[2]}; the corpus files them under ${name}.` : '';
}

// set a <select> from a URL parameter; a value it has no option for falls back rather than blanking the control
export function pick(select, value, fallback = '') {
  select.value = value ?? fallback;
  if (select.selectedIndex < 0) select.value = fallback;
  return select.value;
}

export function seg(container, options, value, onChange) {
  container.innerHTML = '';
  container.classList.add('seg');
  container.setAttribute('role', 'group');
  for (const [v, label] of options) {
    const b = el('button', { type: 'button', 'aria-pressed': String(v === value) }, esc(label));
    b.addEventListener('click', () => {
      container.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
      onChange(v);
    });
    container.append(b);
  }
}

// table-view twin for a chart: a <details> holding a plain table
export function tableTwin(host, caption, headers, rows) {
  const d = el('details', { class: 'twin' });
  d.innerHTML = `<summary class="table-toggle">Show the numbers as a table</summary>`;
  const wrap = el('div', { class: 'table-wrap', style: 'margin-top:12px;max-height:420px;overflow:auto' });
  wrap.innerHTML = `<table class="data"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${headers.map((h, i) => `<th class="${i ? 'n' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${i ? 'n' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  d.append(wrap);
  host.append(d);
  return d;
}

export function onResize(fn) {
  let w = window.innerWidth, t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (window.innerWidth !== w) { w = window.innerWidth; fn(); } }, 150); });
}

// derived per-year shares
export function yearSeries(years, key) {
  return Object.entries(years).map(([y, d]) => {
    const n = key === 'core' || key === 'expanded' ? d[key] : (d.families[key] || 0);
    return { year: +y, n, total: d.speeches, share: d.speeches ? n / d.speeches : 0 };
  }).sort((a, b) => a.year - b.year);
}

export function termSeries(years, termId) {
  return Object.entries(years).map(([y, d]) => ({ year: +y, n: d.terms[termId] || 0, total: d.speeches, share: (d.terms[termId] || 0) / d.speeches }))
    .sort((a, b) => a.year - b.year);
}

export function fail(host, err) {
  console.error(err);
  host.innerHTML = `<div class="empty">This section could not load its data (${esc(err.message)}).</div>`;
}
