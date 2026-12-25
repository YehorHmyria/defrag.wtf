import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { moveColor, pct, arrow, vsUsual, horizonLabel, money } from '../lib/market';
import { tr, plural, localized, locale } from '../lib/i18n';

const M = { top: 14, right: 64, bottom: 28, left: 8 };
const HIT = 12; // px around a news dot that counts as pointing at it
const DAY = 86_400_000;

function niceTicks(min, max, count = 4) {
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const err = raw / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}
const axisMoney = (v) => (v >= 10_000 ? `$${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K` : `$${v.toLocaleString('en-US')}`);
const when = (t) => new Date(t).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Nearest index with prices[i][0] <= t. */
function indexAt(prices, t) {
  let lo = 0;
  let hi = prices.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (prices[mid][0] <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/**
 * Price line with the news as dots on it. A dot's color is the move over the main horizon (`main`: 4 h
 * for crypto, 1 trading day for stocks) against the usual move of that length (down / up / usual range;
 * hollow while it is not over). Hover or focus a dot for the headline and its moves; click or Enter opens
 * the event. Elsewhere a crosshair reads the price. `tradingTime` spaces the bars evenly, so nights and
 * weekends without trading take no room (stocks).
 */
const PriceChart = ({ prices, events, lang = 'en', onOpen, label, main = { h: 4, long: '4 hours' }, tradingTime = false, overlapHours = 4, marketName }) => {
  const wrap = useRef(null);
  const [w, setW] = useState(760);
  const [hover, setHover] = useState(null); // { kind: 'price', i } | { kind: 'event', id }

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    setW(Math.max(280, el.clientWidth)); // before the first paint: no flash at the default width
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const h = w < 520 ? 240 : 320;
  const mainH = main.h;
  const g = useMemo(() => {
    if (!prices.length) return null;
    const t0 = prices[0][0];
    const t1 = prices[prices.length - 1][0];
    let lo = Infinity;
    let hi = -Infinity;
    prices.forEach(([, c]) => { lo = Math.min(lo, c); hi = Math.max(hi, c); });
    const pad = (hi - lo) * 0.06 || hi * 0.01;
    lo -= pad;
    hi += pad;
    const iw = w - M.left - M.right;
    const ih = h - M.top - M.bottom;
    // position along the axis: time, or bar number (plus the part of the hour) in trading time
    const at = tradingTime
      ? (t) => { const i = indexAt(prices, t); return i + Math.min(1, Math.max(0, (t - prices[i][0]) / 3_600_000)); }
      : (t) => t;
    const a0 = at(t0);
    const a1 = at(t1);
    const x = (t) => M.left + ((at(t) - a0) / (a1 - a0 || 1)) * iw;
    const y = (c) => M.top + (1 - (c - lo) / (hi - lo)) * ih;
    const line = prices.map(([t, c], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(c).toFixed(1)}`).join('');

    const spanDays = (t1 - t0) / DAY;
    const stepDays = [1, 2, 7, 14, 28].find((d) => (iw / (spanDays / d)) >= 84) || 28;
    const first = new Date(t0);
    first.setHours(0, 0, 0, 0);
    const xTicks = [];
    if (tradingTime) {
      // the first bar of every trading day, thinned out to keep labels apart
      const starts = prices.filter(([t], i) => i > 0 && new Date(t).toDateString() !== new Date(prices[i - 1][0]).toDateString()).map(([t]) => t);
      const every = Math.max(1, Math.ceil(starts.length / Math.max(1, Math.floor(iw / 84))));
      starts.forEach((t, i) => { if (i % every === 0) xTicks.push(t); });
    } else {
      for (let t = first.getTime() + DAY; t < t1; t += stepDays * DAY) if (t > t0) xTicks.push(t);
    }

    const markers = events
      .filter((e) => Date.parse(e.first_seen) >= t0 && Date.parse(e.first_seen) <= t1 + 3_600_000)
      .map((e) => {
        const t = Date.parse(e.first_seen);
        const four = e.moves?.find((m) => m.h === mainH);
        return { e, t, x: x(t), y: y(prices[indexAt(prices, t)][1]), four };
      });
    return { x, y, line, yTicks: niceTicks(lo, hi), xTicks, markers, iw, a0, a1 };
  }, [prices, events, w, h, mainH, tradingTime]);

  if (!g) return <div className="py-16 text-center text-sm text-muted">{tr('No prices for this period.')}</div>;

  const pick = (mx, my) => {
    let best = null;
    let bestD = HIT;
    for (const m of g.markers) {
      const d = Math.hypot(m.x - mx, m.y - my);
      if (d <= bestD) { best = m; bestD = d; }
    }
    if (best) return { kind: 'event', id: best.e.id };
    const a = g.a0 + ((mx - M.left) / g.iw) * (g.a1 - g.a0);
    if (tradingTime) return { kind: 'price', i: Math.max(0, Math.min(prices.length - 1, Math.floor(a))) };
    return { kind: 'price', i: indexAt(prices, a) };
  };
  const onMove = (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const mx = ev.clientX - r.left;
    if (mx < M.left || mx > w - M.right) return setHover(null);
    setHover(pick(mx, ev.clientY - r.top));
  };

  const hm = hover?.kind === 'event' ? g.markers.find((m) => m.e.id === hover.id) : null;
  const hp = hover?.kind === 'price' ? prices[hover.i] : null;
  const crossX = hm ? hm.x : hp ? g.x(hp[0]) : null;
  const tipX = crossX === null ? 0 : Math.min(Math.max(crossX - 140, 0), w - 280);
  const surface = 'rgb(var(--bg-secondary-rgb))';
  const muted = 'rgb(var(--text-muted-rgb))';

  return (
    <div ref={wrap} className="relative select-none">
      <svg width={w} height={h} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}
        onClick={() => hm && onOpen(hm.e)} style={{ cursor: hm ? 'pointer' : 'crosshair', display: 'block' }}>
        {g.yTicks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={w - M.right} y1={g.y(v)} y2={g.y(v)} stroke="rgb(var(--border-base-rgb))" strokeWidth="1" />
            <text x={w - M.right + 8} y={g.y(v) + 4} fontSize="11" fill={muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{axisMoney(v)}</text>
          </g>
        ))}
        {g.xTicks.map((t) => (
          <text key={t} x={g.x(t)} y={h - 8} fontSize="11" fill={muted} textAnchor="middle">
            {new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}
          </text>
        ))}
        {crossX !== null && <line x1={crossX} x2={crossX} y1={M.top} y2={h - M.bottom} stroke={muted} strokeWidth="1" />}
        <path d={g.line} fill="none" stroke="rgb(var(--color-accent-rgb))" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hp && <circle cx={g.x(hp[0])} cy={g.y(hp[1])} r="4" fill="rgb(var(--color-accent-rgb))" stroke={surface} strokeWidth="2" />}
        {g.markers.map((m) => {
          const pending = !m.four || m.four.pending || m.four.z === null;
          const on = hm?.e.id === m.e.id;
          return (
            <g key={m.e.id}>
              <circle cx={m.x} cy={m.y} r={on ? 7 : 5} fill={pending ? surface : moveColor(m.four)}
                stroke={pending ? 'var(--mkt-flat)' : surface} strokeWidth="2" />
              <circle cx={m.x} cy={m.y} r={HIT} fill="transparent" tabIndex={0} role="link"
                aria-label={`${localized(m.e, 'title', lang)}, ${when(m.t)}${m.four?.ret !== null && m.four?.ret !== undefined ? `, ${tr('{h} after', { h: tr(main.long) })}: ${pct(m.four.ret)}` : ''}`}
                onFocus={() => setHover({ kind: 'event', id: m.e.id })} onBlur={() => setHover(null)}
                onKeyDown={(ev) => { if (ev.key === 'Enter') onOpen(m.e); }} style={{ outline: 'none' }} />
            </g>
          );
        })}
      </svg>

      {(hm || hp) && (
        <div className="pointer-events-none absolute top-2 z-10 w-[280px] border border-base-border bg-primary p-3 text-xs shadow-lg" style={{ left: tipX }} role="status">
          {hp && (
            <>
              <div className="font-heading text-lg leading-none text-main" style={{ fontVariantNumeric: 'tabular-nums' }}>{money(hp[1])}</div>
              <div className="mt-1 text-muted">{when(hp[0])}</div>
            </>
          )}
          {hm && (
            <>
              <div className="text-muted">{when(hm.t)} · {plural(hm.e.article_count, 'source')}</div>
              <div className="mt-1 text-[13px] leading-snug text-main">{localized(hm.e, 'title', lang)}</div>
              <div className="mt-2 space-y-1">
                {(hm.e.moves || []).map((m) => (
                  <div key={m.h} className="flex items-baseline gap-2">
                    <span className="w-11 shrink-0 text-muted">{horizonLabel(m)}</span>
                    <span className="inline-block h-[2px] w-3 self-center" style={{ background: moveColor(m) }} aria-hidden="true" />
                    <span className="whitespace-nowrap font-semibold text-main" style={{ fontVariantNumeric: 'tabular-nums' }}>{m.pending ? tr('measuring…') : `${arrow(m.ret)} ${pct(m.ret)}`}</span>
                    <span className="ml-auto whitespace-nowrap text-muted">{vsUsual(m, true)}</span>
                  </div>
                ))}
              </div>
              {marketName && (hm.e.moves || []).some((m) => m.mkt !== undefined) && (
                <div className="mt-1.5 text-muted">
                  {tr('{name} over the same time', { name: marketName })}: {(hm.e.moves || []).filter((m) => m.mkt !== undefined).map((m) => `${horizonLabel(m)} ${pct(m.mkt)}`).join(' · ')}
                </div>
              )}
              {hm.e.overlaps > 0 && <div className="mt-2 text-muted">{tr('Other news about it within {h} h: {n}. The move may belong to them too.', { h: overlapHours, n: hm.e.overlaps })}</div>}
              <div className="mt-2 text-muted">{tr('Click to open the event')}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default PriceChart;
