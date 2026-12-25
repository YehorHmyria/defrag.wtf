import { useLayoutEffect, useRef, useState } from 'react';
import Link from './Link';
import { moveColor, pct, arrow, vsUsual, horizonLabel, money } from '../lib/market';
import { tr, locale } from '../lib/i18n';

const H = 3_600_000;
const M = { top: 12, right: 8, bottom: 22, left: 8 };

/** Price from a day before to a day after the news, with the news time marked. */
/** tradingTime (stocks): bars evenly spaced, a news event outside trading hours sits halfway between the closes around it. */
const AroundChart = ({ series, t, name, window: span = ['−24 h', '+24 h'], done, tradingTime = false }) => {
  const wrap = useRef(null);
  const [w, setW] = useState(520);
  const [hover, setHover] = useState(null);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    setW(Math.max(240, el.clientWidth));
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (series.length < 2) return null;

  const h = 130;
  const at = tradingTime
    ? (v) => {
      let i = 0;
      while (i + 1 < series.length && series[i + 1][0] <= v) i++;
      if (v < series[0][0]) return 0;
      const d = (v - series[i][0]) / H;
      return i + (d >= 1 ? 0.5 : d);
    }
    : (v) => v;
  const t0 = at(series[0][0]);
  const t1 = Math.max(at(series[series.length - 1][0]), at(t) + (tradingTime ? 0.5 : H));
  let lo = Infinity;
  let hi = -Infinity;
  series.forEach(([, c]) => { lo = Math.min(lo, c); hi = Math.max(hi, c); });
  const pad = (hi - lo) * 0.1 || hi * 0.005;
  lo -= pad;
  hi += pad;
  const x = (v) => M.left + ((at(v) - t0) / (t1 - t0)) * (w - M.left - M.right);
  const y = (c) => M.top + (1 - (c - lo) / (hi - lo)) * (h - M.top - M.bottom);
  const line = series.map(([tt, c], i) => `${i ? 'L' : 'M'}${x(tt).toFixed(1)},${y(c).toFixed(1)}`).join('');
  const muted = 'rgb(var(--text-muted-rgb))';

  const onMove = (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const tt = t0 + ((ev.clientX - r.left - M.left) / (w - M.left - M.right)) * (t1 - t0);
    let best = 0;
    series.forEach(([st], i) => { if (Math.abs(at(st) - tt) < Math.abs(at(series[best][0]) - tt)) best = i; });
    setHover(best);
  };
  const hp = hover !== null ? series[hover] : null;
  const rel = hp ? Math.round((hp[0] - t) / H) : 0;

  return (
    <div ref={wrap} className="relative">
      <svg width={w} height={h} role="img" aria-label={`${name}: ${tr('price around the news')}, ${tr(span[0])} … ${tr(span[1])}`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ display: 'block', cursor: 'crosshair' }}>
        <line x1={M.left} x2={w - M.right} y1={h - M.bottom} y2={h - M.bottom} stroke="rgb(var(--border-base-rgb))" strokeWidth="1" />
        <line x1={x(t)} x2={x(t)} y1={M.top - 4} y2={h - M.bottom} stroke={muted} strokeWidth="1.5" strokeDasharray="6 4" />
        <text x={x(t) + 5} y={M.top + 4} fontSize="11" fill={muted}>{tr('news')}</text>
        <text x={M.left} y={h - 6} fontSize="11" fill={muted}>{tr(span[0])}</text>
        <text x={w - M.right} y={h - 6} fontSize="11" fill={muted} textAnchor="end">
          {done ? tr(span[1]) : tr('now')}
        </text>
        {hp && <line x1={x(hp[0])} x2={x(hp[0])} y1={M.top} y2={h - M.bottom} stroke={muted} strokeWidth="1" />}
        <path d={line} fill="none" stroke="rgb(var(--color-accent-rgb))" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hp && <circle cx={x(hp[0])} cy={y(hp[1])} r="4" fill="rgb(var(--color-accent-rgb))" stroke="rgb(var(--bg-secondary-rgb))" strokeWidth="2" />}
      </svg>
      {hp && (
        <div className="pointer-events-none absolute top-0 z-10 border border-base-border bg-primary px-2.5 py-1.5 text-xs shadow"
          style={{ left: Math.min(Math.max(x(hp[0]) - 60, 0), w - 130) }}>
          <div className="font-semibold text-main" style={{ fontVariantNumeric: 'tabular-nums' }}>{money(hp[1])}</div>
          <div className="text-muted">{rel === 0 ? tr('hour of the news') : tr(rel > 0 ? '+{n} h after' : '−{n} h before', { n: Math.abs(rel) })}</div>
          <div className="text-muted">{new Date(hp[0]).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      )}
    </div>
  );
};

/** "Market after the news" on an event page: how the coins and stocks this news is about moved after it. */
const MarketReaction = ({ market, firstSeen }) => {
  if (!market?.length) return null;
  const t = Date.parse(firstSeen);
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-[11px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>{tr('Market after the news')}</h2>
      <div className="space-y-5">
        {market.map((m) => (
          <div key={m.symbol}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm text-main">{m.name} <span className="text-muted">· {tr('{price} before the news', { price: money(m.base) })}</span></span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {m.moves.map((mv) => (
                <div key={mv.h} className="border border-base-border px-3 py-2">
                  <div className="text-[10px] uppercase text-muted" style={{ letterSpacing: '0.12em' }}>{tr('{h} after', { h: horizonLabel(mv) })}</div>
                  {mv.pending || mv.ret === null ? (
                    <div className="mt-1 text-sm text-muted">{mv.pending ? tr('measuring…') : tr('no data')}</div>
                  ) : (
                    <>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="inline-block h-[2px] w-3" style={{ background: moveColor(mv) }} aria-hidden="true" />
                        <span className="font-heading text-xl leading-none text-main" style={{ fontVariantNumeric: 'tabular-nums' }}>{arrow(mv.ret)} {pct(mv.ret)}</span>
                      </div>
                      <div className="mt-1 text-[11px] leading-snug text-muted">{vsUsual(mv) || '–'}</div>
                      {mv.mkt !== undefined && <div className="text-[11px] leading-snug text-muted">Nasdaq-100: {pct(mv.mkt)}</div>}
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-3"><AroundChart series={m.series} t={t} name={m.name} window={m.window} done={m.moves.every((mv) => !mv.pending)} tradingTime={m.kind === 'stock'} /></div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        {tr('Moved at the same time as the news, not necessarily because of it. Hourly prices: {source}. Not financial advice.', {
          source: [...new Set(market.map((m) => (m.kind === 'stock' ? tr('Yahoo Finance (trading hours only)') : 'Coinbase')))].join(', '),
        })}{' '}
        <Link to="/markets" className="text-accent hover:underline">{tr('All news and market moves')}</Link>
      </p>
    </section>
  );
};

export default MarketReaction;
