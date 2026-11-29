// Small helpers shared by the three partner pages.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const money = v => (v < 0 ? '-$' : '$') + Math.abs(Number(v) || 0).toFixed(2);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  function toast(text) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.append(el); }
    el.textContent = text; el.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200);
  }

  async function copy(text, done = 'Copied') {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { window.prompt('Copy this:', text); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy]');
    if (b) copy($(b.dataset.copy).textContent.trim(), b.dataset.done || 'Copied');
  });

  async function api(path, { token, body, method } = {}) {
    const res = await fetch(path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty or non-JSON reply */ }
    if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
    return data;
  }

  const niceStep = max => { const raw = Math.max(max, 4) / 4, p = 10 ** Math.floor(Math.log10(raw)), n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };

  /** One-series bar chart with a hover tooltip. `pendingTail` draws the last N bars as "still coming in". */
  function bars(host, values, labels, color, pendingTail = 0) {
    const box = $('.svgbox', host), tip = $('.tip', host);
    // Draw at the panel's real width so text stays the same size on wide and narrow screens.
    const W = Math.max(300, Math.round(box.clientWidth) || 480), H = 190, L = 30, B = 22, T = 8, n = values.length;
    const max = Math.max(...values, 0), step = niceStep(max), top = Math.max(step, Math.ceil(max / step) * step);
    const y = v => T + (H - T - B) * (1 - v / top), bw = (W - L) / n, gap = Math.min(2, bw * 0.25);
    let g = '';
    for (let v = 0; v <= top + 1e-9; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--faint)">${v}</text>`;
    let m = '';
    values.forEach((v, i) => {
      const x = L + i * bw + gap / 2, w = Math.max(1, bw - gap), h = Math.max(0, y(0) - y(v)), r = Math.min(4, w / 2, h);
      const pend = pendingTail && i >= n - pendingTail;
      if (h > 0) m += `<path d="M${x},${y(0)} v${-(h - r)} q0,${-r} ${r},${-r} h${w - 2 * r} q${r},0 ${r},${r} v${h - r} z" fill="${color}" ${pend ? `fill-opacity=".35" stroke="${color}" stroke-dasharray="2 2"` : ''}/>`;
      m += `<rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-i="${i}"/>`;
    });
    const lbl = [0, Math.floor(n / 2), n - 1].map(i => `<text x="${L + i * bw + bw / 2}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}" font-size="11" fill="var(--faint)">${labels[i]}</text>`).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc($('h3', host).textContent)}">${g}${m}${lbl}</svg>`;
    const svg = $('svg', box);
    svg.addEventListener('pointermove', e => {
      const r = e.target.closest('rect[data-i]'); if (!r) { tip.style.opacity = 0; return; }
      const i = +r.dataset.i, rb = svg.getBoundingClientRect(), hb = host.getBoundingClientRect();
      tip.textContent = `${labels[i]} · ${values[i]}${pendingTail && i >= n - pendingTail ? ' so far' : ''}`;
      tip.style.left = (rb.left - hb.left + (L + i * bw + bw / 2) * rb.width / W) + 'px';
      tip.style.top = (rb.top - hb.top + y(values[i]) * rb.height / H) + 'px';
      tip.style.opacity = 1;
    });
    svg.addEventListener('pointerleave', () => { tip.style.opacity = 0; });
  }

  window.TT = { $, $$, money, esc, day, toast, copy, api, bars };
})();
