// Reusable charts. Thin marks, hairline grid, one axis, crosshair + tooltip, keyboard reachable.
import { d3, tip, esc, fmt, onResize } from './core.js';

/**
 * timeSeries(el, {series, annotations, height, yMax, yFormat, tooltip})
 *  series: [{key, label, color, values:[{year, share, n, total}], area?:bool, width?:number}]
 *  annotations: [{year, text, side?:'left'|'right', level?:0..3, series?: key}]
 */
export function timeSeries(host, opts) {
  const draw = () => {
    host.innerHTML = '';
    const W = host.clientWidth || 900;
    const H = opts.height || 380;
    const narrow = W < 640;
    const m = { top: opts.annotations?.length ? (narrow ? 86 : 74) : 16, right: narrow ? 16 : 120, bottom: 30, left: 44 };
    const all = opts.series.flatMap(s => s.values);
    const x = d3.scaleLinear().domain(d3.extent(all, d => d.year)).range([m.left, W - m.right]);
    const yMax = opts.yMax ?? (d3.max(all, d => d.share) * 1.08);
    const y = d3.scaleLinear().domain([0, yMax]).nice().range([H - m.bottom, m.top]);
    const yf = opts.yFormat || (v => `${Math.round(v * 100)}%`);
    const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', opts.ariaLabel || 'Time series chart');

    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.left},0)`)
      .call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.left - m.right)).tickFormat(''));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.left - 8},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat(yf).tickSize(0)).call(g => g.select('.domain').remove());
    const xt = narrow ? 5 : 9;
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.bottom})`)
      .call(d3.axisBottom(x).ticks(xt).tickFormat(d3.format('d')).tickSize(5)).call(g => g.select('.domain').attr('stroke', 'var(--ink)'));

    // annotations (behind data)
    const ann = svg.append('g').attr('class', 'annot');
    (opts.annotations || []).forEach((a, i) => {
      const s = opts.series.find(s => s.key === (a.series || opts.series[0].key));
      const v = s.values.find(d => d.year === a.year);
      if (!v) return;
      const level = a.level ?? (i % 3);
      const ty = 12 + level * 21;
      const ax = x(a.year);
      const right = (a.side || (ax > W * 0.62 ? 'left' : 'right')) === 'right';
      ann.append('line').attr('x1', ax).attr('x2', ax).attr('y1', ty + 5).attr('y2', y(v.share) - 6).attr('stroke-width', 1);
      const t = ann.append('text').attr('x', ax + (right ? 6 : -6)).attr('y', ty).attr('text-anchor', right ? 'start' : 'end');
      t.append('tspan').attr('class', 'yr').text(`${a.year}  `);
      t.append('tspan').text(narrow && a.short ? a.short : a.text);
      ann.append('circle').attr('cx', ax).attr('cy', ty + 5).attr('r', 2).attr('fill', 'var(--ink-2)');
    });

    const line = d3.line().x(d => x(d.year)).y(d => y(d.share)).curve(d3.curveMonotoneX);
    const area = d3.area().x(d => x(d.year)).y0(y(0)).y1(d => y(d.share)).curve(d3.curveMonotoneX);
    for (const s of opts.series) {
      if (s.area) svg.append('path').datum(s.values).attr('d', area).attr('fill', s.color).attr('fill-opacity', 0.11);
      svg.append('path').datum(s.values).attr('d', line).attr('fill', 'none').attr('stroke', s.color)
        .attr('stroke-width', s.width || 2).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round');
    }
    // end labels with leader lines when close
    if (!narrow) {
      const ends = opts.series.map(s => ({ s, v: s.values[s.values.length - 1] })).map(o => ({ ...o, y: y(o.v.share) }));
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 30) ends[i].y = ends[i - 1].y + 30;
      const g = svg.append('g');
      for (const e of ends) {
        const ex = x(e.v.year);
        g.append('circle').attr('cx', ex).attr('cy', y(e.v.share)).attr('r', 4).attr('fill', e.s.color).attr('stroke', 'var(--paper)').attr('stroke-width', 2);
        g.append('path').attr('d', `M${ex + 6},${y(e.v.share)} L${ex + 14},${e.y}`).attr('stroke', 'var(--rule-2)').attr('fill', 'none');
        const t = g.append('text').attr('x', ex + 18).attr('y', e.y - 2);
        t.append('tspan').attr('class', 'label-strong').attr('x', ex + 18).text(yf(e.v.share));
        t.append('tspan').attr('x', ex + 18).attr('dy', 14).text(e.s.label);
      }
    }

    // hover layer
    const focus = svg.append('g').style('display', 'none');
    focus.append('line').attr('y1', m.top - 4).attr('y2', H - m.bottom).attr('stroke', 'var(--ink)').attr('stroke-width', 1);
    const dots = opts.series.map(s => focus.append('circle').attr('r', 4.5).attr('fill', s.color).attr('stroke', 'var(--paper)').attr('stroke-width', 2));
    const years = opts.series[0].values.map(d => d.year);
    let cur = years[years.length - 1];
    const show = (year, ev) => {
      cur = year;
      focus.style('display', null);
      const xx = x(year);
      focus.select('line').attr('x1', xx).attr('x2', xx);
      opts.series.forEach((s, i) => { const v = s.values.find(d => d.year === year); dots[i].attr('cx', xx).attr('cy', v ? y(v.share) : -99); });
      const rows = opts.series.map(s => { const v = s.values.find(d => d.year === year); return v ? `<div class="t-row"><span><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${s.color};margin-right:6px"></i>${esc(s.label)}</span><b>${yf(v.share)}</b></div><div class="t-row" style="color:#A79F90;font-size:12px;margin:-1px 0 4px 15px"><span>${fmt.int(v.n)} of ${fmt.int(v.total)} statements</span></div>` : ''; }).join('');
      const extra = opts.tooltip ? opts.tooltip(year) : '';
      tip.show(`<div class="t-k">${year} · session ${year - 1945}</div>${rows}${extra}`, ev);
    };
    const hide = () => { focus.style('display', 'none'); tip.hide(); };
    svg.append('rect').attr('x', m.left).attr('y', m.top - 6).attr('width', W - m.left - m.right).attr('height', H - m.top - m.bottom + 6)
      .attr('fill', 'transparent').attr('tabindex', 0).attr('aria-label', 'Explore values by year; use the left and right arrow keys')
      .style('cursor', 'crosshair')
      .on('pointermove', ev => { const [px] = d3.pointer(ev); const yr = Math.round(x.invert(px)); if (years.includes(yr)) show(yr, ev); })
      .on('pointerleave', hide)
      .on('focus', ev => show(cur, ev))
      .on('blur', hide)
      .on('keydown', ev => {
        const i = years.indexOf(cur);
        if (ev.key === 'ArrowLeft' && i > 0) { ev.preventDefault(); show(years[i - 1], ev); }
        if (ev.key === 'ArrowRight' && i < years.length - 1) { ev.preventDefault(); show(years[i + 1], ev); }
      });
  };
  draw();
  onResize(draw);
}

export function spark(host, values, { width = 120, height = 26, color = 'var(--c-core)', domain, mark } = {}) {
  host.innerHTML = '';
  const svg = d3.select(host).append('svg').attr('width', width).attr('height', height).attr('aria-hidden', 'true');
  const x = d3.scaleLinear().domain(domain || d3.extent(values, d => d.year)).range([1, width - 1]);
  const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(values, d => d.v))]).range([height - 2, 2]);
  svg.append('line').attr('x1', 0).attr('x2', width).attr('y1', height - 1.5).attr('y2', height - 1.5).attr('stroke', 'var(--rule-2)');
  svg.selectAll('rect').data(values.filter(d => d.v > 0)).join('rect')
    .attr('x', d => x(d.year) - 1).attr('width', 2).attr('y', d => y(d.v)).attr('height', d => height - 2 - y(d.v)).attr('fill', color).attr('rx', 1);
  if (mark) svg.append('rect').attr('x', x(mark) - 1.5).attr('width', 3).attr('y', 0).attr('height', height).attr('fill', 'var(--ink)').attr('opacity', .12);
}

/** Horizontal bars: rows [{label, value, sub?, color?, href?}] */
export function barRows(host, rows, { max, format = fmt.int, color = 'var(--c-core)', labelWidth = 220, onClick } = {}) {
  host.innerHTML = '';
  const M = max ?? d3.max(rows, r => r.value) ?? 1;
  const list = document.createElement('div');
  list.style.display = 'grid'; list.style.gap = '9px';
  for (const r of rows) {
    const row = document.createElement('div');
    row.style.cssText = `display:grid;grid-template-columns:minmax(0,${labelWidth}px) 1fr 54px;gap:14px;align-items:center;font-size:14px`;
    row.innerHTML = `<div style="line-height:1.25"><span style="font-weight:600">${r.href ? `<a href="${r.href}" style="text-decoration:none">${esc(r.label)}</a>` : esc(r.label)}</span>${r.sub ? `<div class="small" style="font-size:12px">${esc(r.sub)}</div>` : ''}</div>
      <div style="height:14px;position:relative"><i style="position:absolute;left:0;top:0;bottom:0;width:${(r.value / M) * 100}%;background:${r.color || color};border-radius:0 4px 4px 0;min-width:${r.value ? 2 : 0}px"></i></div>
      <div class="num" style="text-align:right;font-weight:600">${format(r.value)}</div>`;
    if (onClick) { row.style.cursor = 'pointer'; row.addEventListener('click', () => onClick(r)); }
    list.append(row);
  }
  host.append(list);
}
