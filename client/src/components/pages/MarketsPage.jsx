import { useEffect, useMemo, useState } from 'react';
import Link from '../Link';
import LoadingState from '../LoadingState';
import PriceChart from '../PriceChart';
import { SectionTitle } from './parts';
import { getMarkets } from '../../lib/api';
import { useAsync, usePageTitle, useSessionState } from '../../lib/hooks';
import { navigate } from '../../lib/router';
import { eventPath } from '../../lib/slug';
import { TYPE_LABELS } from '../../lib/format';
import { moveColor, pct, arrow, money } from '../../lib/market';
import { track } from '../../lib/analytics';

const COINS = [['BTC', 'Bitcoin'], ['ETH', 'Ethereum']];
const RANGES = [[7, '7D'], [30, '30D'], [90, '90D']];
const share = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const Toggle = ({ value, options, onChange, label }) => (
  <div className="flex gap-1.5" role="group" aria-label={label}>
    {options.map(([v, text]) => (
      <button key={v} className={`chip ${value === v ? 'chip-on' : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>
    ))}
  </div>
);

const Stat = ({ label, value, sub }) => (
  <div className="border border-base-border px-4 py-3">
    <div className="mb-1.5 text-[10px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>{label}</div>
    <div className="font-heading text-2xl leading-none text-main">{value}</div>
    {sub && <div className="mt-1.5 text-xs text-muted">{sub}</div>}
  </div>
);

/** One move in a table cell: line key in the move's color, value in text color. */
const MoveCell = ({ m }) => {
  if (!m) return <td className="px-3 py-2.5 text-right text-muted">–</td>;
  if (m.pending || m.ret === null) return <td className="px-3 py-2.5 text-right text-muted">{m.pending ? 'measuring…' : '–'}</td>;
  return (
    <td className="px-3 py-2.5 text-right" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-[2px] w-3" style={{ background: moveColor(m) }} aria-hidden="true" />
        <span className="text-main">{arrow(m.ret)} {pct(m.ret)}</span>
      </span>
      {m.z !== null && Math.abs(m.z) >= 1 && <div className="text-[11px] text-muted">{Math.abs(m.z).toFixed(1)}× usual</div>}
    </td>
  );
};

/** /markets: Bitcoin and Ethereum with the news about them, and how the price moved after each piece. */
const MarketsPage = ({ lang }) => {
  const [symbol, setSymbol] = useSessionState('defrag_markets_symbol', 'BTC');
  const [days, setDays] = useSessionState('defrag_markets_days', 30);
  const [sort, setSort] = useState('big');
  const { data, loading, error } = useAsync(() => getMarkets({ symbol, days }), [symbol, days]);
  usePageTitle('Markets: crypto and the news | Defrag');
  useEffect(() => { track('markets_opened', { symbol, days }); }, [symbol, days]);

  const rows = useMemo(() => {
    const list = [...(data?.events || [])];
    const four = (e) => e.moves?.find((m) => m.h === 4);
    if (sort === 'big') list.sort((a, b) => Math.abs(four(b)?.z ?? -1) - Math.abs(four(a)?.z ?? -1));
    else list.sort((a, b) => Date.parse(b.first_seen) - Date.parse(a.first_seen));
    return list;
  }, [data, sort]);

  const name = COINS.find(([s]) => s === symbol)?.[1] || symbol;
  const open = (e) => { track('market_event_opened', { symbol, event_id: e.id }); navigate(eventPath(e)); };
  const ins = data?.insights;
  const last = data?.prices?.at(-1);
  const firstP = data?.prices?.[0];
  const change = last && firstP ? (last[1] / firstP[1] - 1) * 100 : null;

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">Markets</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted">
          Bitcoin and Ethereum next to the tech news about them. Every dot is a news event; its color shows how the price
          moved in the 4 hours after it, compared with a usual 4-hour move.
        </p>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Toggle value={symbol} options={COINS.map(([s, n]) => [s, n])} onChange={setSymbol} label="Coin" />
        <span className="mx-1 h-5 w-px bg-base-border" aria-hidden="true" />
        <Toggle value={days} options={RANGES} onChange={setDays} label="Period" />
      </div>

      {loading && !data ? (
        <LoadingState rows={2} />
      ) : error ? (
        <div className="border border-dashed border-base-border py-16 text-center text-sm text-muted">Prices did not load. Try again in a minute.</div>
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Stat label={`${name} now`} value={last ? money(last[1]) : '–'} sub={change !== null ? `${arrow(change)} ${pct(change)} over ${days} days` : null} />
            <Stat label={`News about ${symbol}`} value={data.events.length} sub={`${ins.n} with a finished 4-hour window`} />
            <Stat label="Big move after news" value={share(ins.bigShare)} sub={ins.baseRate !== null ? `vs ${share(ins.baseRate)} of all 4-hour windows` : null} />
            <Stat label="Typical move after news" value={ins.medianAbs !== null ? `±${ins.medianAbs.toFixed(2)}%` : '–'} sub="median, 4 hours after" />
          </div>

          <section className="card-dedsec mt-4">
            {data.events.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted" aria-label="Dot colors">
              {[['var(--mkt-down)', `fell 2× the usual move or more`], ['var(--mkt-up)', 'rose 2× the usual move or more'], ['var(--mkt-flat)', 'within the usual range']].map(([c, t]) => (
                <span key={t} className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c }} />{t}</span>
              ))}
              <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: 'var(--mkt-flat)' }} />4 hours not over yet</span>
            </div>}
            <PriceChart prices={data.prices} events={data.events} lang={lang} onOpen={open}
              label={`${name} price over ${days} days with ${data.events.length} news events`} />
            <p className="mt-3 text-[11px] text-muted">
              Prices: {data.source}. A move is compared with the spread of all moves of the same length in the 30 days before the news.
            </p>
          </section>

          <section className="mt-8">
            <SectionTitle>What the data says</SectionTitle>
            <div className="space-y-2 text-[15px] leading-relaxed text-main/85">
              {ins.n === 0 ? (
                <p>No news about {name} with a finished 4-hour window in this period yet.</p>
              ) : (
                <>
                  <p>
                    After {ins.n} news event{ins.n === 1 ? '' : 's'} about {name}, the price made a big 4-hour move (twice the usual or more)
                    {' '}{share(ins.bigShare)} of the time.{ins.baseRate !== null && ` Across all 4-hour windows of this period that happened ${share(ins.baseRate)} of the time.`}
                  </p>
                  {ins.n < 20 && <p className="text-muted">That is too few events to call it a pattern yet: the numbers firm up as Defrag collects more news.</p>}
                </>
              )}
            </div>
            {ins.byType.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[480px] border-y border-base-border text-sm">
                  <thead>
                    <tr className="text-left text-[10px] uppercase text-muted" style={{ letterSpacing: '0.12em' }}>
                      <th className="px-3 py-2 font-normal">Kind of news</th>
                      <th className="px-3 py-2 text-right font-normal">Events</th>
                      <th className="px-3 py-2 text-right font-normal">Median 4 h move</th>
                      <th className="px-3 py-2 text-right font-normal">Big moves</th>
                    </tr>
                  </thead>
                  <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {ins.byType.map((g) => (
                      <tr key={g.type} className="border-t border-base-border">
                        <td className="px-3 py-2 text-main">{TYPE_LABELS[g.type] || g.type}</td>
                        <td className="px-3 py-2 text-right text-main">{g.n}</td>
                        <td className="px-3 py-2 text-right text-main">{arrow(g.median)} {pct(g.median)}</td>
                        <td className="px-3 py-2 text-right text-main">{share(g.bigShare)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="mt-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <SectionTitle className="mb-0">News and the move after it</SectionTitle>
              <Toggle value={sort} options={[['big', 'Biggest move'], ['new', 'Newest']]} onChange={setSort} label="Sort" />
            </div>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">No news about {name} in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-y border-base-border text-sm">
                  <thead>
                    <tr className="text-left text-[10px] uppercase text-muted" style={{ letterSpacing: '0.12em' }}>
                      <th className="px-3 py-2 font-normal">When</th>
                      <th className="px-3 py-2 font-normal">News</th>
                      <th className="px-3 py-2 text-right font-normal">1 h</th>
                      <th className="px-3 py-2 text-right font-normal">4 h</th>
                      <th className="px-3 py-2 text-right font-normal">24 h</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((e) => (
                      <tr key={e.id} className="border-t border-base-border align-top">
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted">{when(e.first_seen)}</td>
                        <td className="px-3 py-2.5">
                          <Link to={eventPath(e)} className="text-main hover:text-accent">{lang === 'uk' && e.title_uk ? e.title_uk : e.title}</Link>
                          <div className="mt-0.5 text-[11px] text-muted">
                            {TYPE_LABELS[e.event_type] || e.event_type} · {e.article_count} source{e.article_count === 1 ? '' : 's'}
                            {e.overlaps > 0 && ` · ${e.overlaps} other coin news within 4 h`}
                          </div>
                        </td>
                        {[1, 4, 24].map((hh) => <MoveCell key={hh} m={e.moves?.find((m) => m.h === hh)} />)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <p className="mt-8 border-t border-base-border pt-4 text-xs text-muted">
            A price moving at the same time as the news does not mean the news moved it: markets react to many things at once.
            This page describes what happened; it is not a forecast and not financial advice.
          </p>
        </div>
      )}
    </div>
  );
};

export default MarketsPage;
