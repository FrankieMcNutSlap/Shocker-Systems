/* Shocker Chess - tiny SVG charts (single series, hover tooltips, table fallback). */
(function (root) {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function tooltip() { return document.getElementById('tooltip'); }
  function bindTips(svg) {
    svg.querySelectorAll('[data-tip]').forEach((el) => {
      el.addEventListener('pointerenter', (e) => { const t = tooltip(); t.innerHTML = el.dataset.tip; t.classList.remove('hidden'); move(e); });
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', () => tooltip().classList.add('hidden'));
    });
    function move(e) { const t = tooltip(); t.style.left = (e.clientX + 12) + 'px'; t.style.top = (e.clientY - 10) + 'px'; }
  }

  function tableView(rows, headers) {
    return `<details class="table-view"><summary>Show as table</summary><table class="data"><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>` +
      rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'n' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('') + '</table></details>';
  }

  /** Line chart. points: [{label, y, tip}] */
  function line(el, points, opts) {
    opts = opts || {};
    const W = 400, H = 170, L = 34, R = 12, T = 12, B = 24;
    const yMin = opts.yMin != null ? opts.yMin : Math.min(...points.map((p) => p.y));
    const yMax = opts.yMax != null ? opts.yMax : Math.max(...points.map((p) => p.y));
    const xs = (i) => L + (points.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (points.length - 1));
    const ys = (v) => T + (1 - (v - yMin) / Math.max(1e-9, yMax - yMin)) * (H - T - B);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.title || 'chart')}">`;
    const ticks = opts.ticks || [yMin, (yMin + yMax) / 2, yMax];
    for (const t of ticks) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(t)}" y2="${ys(t)}"/><text x="${L - 6}" y="${ys(t) + 4}" text-anchor="end">${Math.round(t)}</text>`;
    s += `<line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`;
    if (points.length > 1) s += `<path class="line" d="${points.map((p, i) => (i ? 'L' : 'M') + xs(i).toFixed(1) + ',' + ys(p.y).toFixed(1)).join(' ')}"/>`;
    points.forEach((p, i) => {
      s += `<circle class="dot" cx="${xs(i)}" cy="${ys(p.y)}" r="4"/>`;
      s += `<rect class="hit" x="${xs(i) - 10}" y="${T}" width="20" height="${H - T - B}" data-tip="${esc(p.tip || p.y)}"/>`;
    });
    if (points.length) {
      s += `<text x="${L}" y="${H - 6}">${esc(points[0].label)}</text>`;
      if (points.length > 1) s += `<text x="${W - R}" y="${H - 6}" text-anchor="end">${esc(points[points.length - 1].label)}</text>`;
    }
    s += '</svg>';
    el.innerHTML = s + tableView(points.map((p) => [p.label, p.y]), opts.headers || ['', 'value']);
    bindTips(el.querySelector('svg'));
  }

  /** Horizontal bar chart. items: [{label, value, display, tip}] */
  function hbar(el, items, opts) {
    opts = opts || {};
    const W = 400, rowH = 26, L = 150, R = 50, T = 4;
    const H = T + items.length * rowH + 4;
    const max = Math.max(1e-9, ...items.map((i) => i.value));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.title || 'chart')}">`;
    s += `<line class="axis" x1="${L}" x2="${L}" y1="${T}" y2="${H - 4}"/>`;
    items.forEach((it, i) => {
      const y = T + i * rowH + 5, h = rowH - 10;
      const w = Math.max(2, (it.value / max) * (W - L - R));
      s += `<text x="${L - 8}" y="${y + h / 2 + 4}" text-anchor="end">${esc(it.label)}</text>`;
      s += `<rect class="hit" x="0" y="${y - 3}" width="${W}" height="${h + 6}" data-tip="${esc(it.tip || it.label + ': ' + (it.display || it.value))}"/>`;
      s += w >= 8 ? `<path class="bar" d="M${L},${y} h${w - 4} a4,4 0 0 1 4,4 v${h - 8} a4,4 0 0 1 -4,4 h-${w - 4} z"/>`
        : `<rect class="bar" x="${L}" y="${y}" width="${w}" height="${h}"/>`;
      s += `<text class="val" x="${L + w + 6}" y="${y + h / 2 + 4}">${esc(it.display != null ? it.display : it.value)}</text>`;
    });
    s += '</svg>';
    el.innerHTML = s + tableView(items.map((i) => [i.label, i.display != null ? i.display : i.value]), opts.headers || ['', 'value']);
    bindTips(el.querySelector('svg'));
  }

  root.ShockerCharts = { line, hbar, esc };
})(typeof self !== 'undefined' ? self : this);
