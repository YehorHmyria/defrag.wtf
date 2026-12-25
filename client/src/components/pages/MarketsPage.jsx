import { useEffect, useMemo, useState } from 'react';
import Link from '../Link';
import LoadingState from '../LoadingState';
import PriceChart from '../PriceChart';
import { SectionTitle } from './parts';
import { getMarkets } from '../../lib/api';
import { useAsync, usePageTitle, useSessionState } from '../../lib/hooks';
import { navigate } from '../../lib/router';
import { eventPath } from '../../lib/slug';
import { typeLabel } from '../../lib/format';
import { moveColor, pct, arrow, money, horizonLabel } from '../../lib/market';
import { track } from '../../lib/analytics';
import { tr, plural, localized, locale } from '../../lib/i18n';

const RANGES = [[7, '7D'], [30, '30D'], [90, '90D']];
const GROUPS = [['crypto', 'Crypto'], ['stock', 'Stocks'], ['index', 'Indices']];
const share = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const when = (iso) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const Toggle = ({ value, options, onChange, label }) => (
  <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
    {options.map(([v, text]) => (
      <button key={v} className={`chip ${value === v ? 'chip-on' : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>{tr(text)}</button>
    ))}
  </div>
);

/** Coins, stocks and indices in three rows; the small number is how many news events of the period are about it. */
const AssetPicker = ({ assets, value, onChange }) => (
  <div className="space-y-2">
    {GROUPS.map(([kind, title]) => {
      const list = assets.filter((a) => a.kind === kind);
      if (!list.length) return null;
      return (
        <div key={kind} className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
          <span className="w-16 shrink-0 text-[10px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>{tr(title)}</span>
          <div className="flex flex-1 flex-wrap gap-1.5" role="group" aria-label={tr(title)}>
            {list.map((a) => (
              <button key={a.symbol} className={`chip ${value === a.symbol ? 'chip-on' : ''}`} aria-pressed={value === a.symbol}
                title={`${a.name}${kind === 'index' ? '' : `: ${plural(a.count, 'event')}`}`}
                onClick={() => onChange(a.symbol)}>
                {a.symbol}
                {kind !== 'index' && a.count > 0 && <span className="ml-1 opacity-60" style={{ fontVariantNumeric: 'tabular-nums' }}>{a.count}</span>}
              </button>
            ))}
          </div>
        </div>
      );
    })}
  </div>
);

const Stat = ({ label, value, sub }) => (
  <div className="border border-base-border px-4 py-3">
    <div className="mb-1.5 text-[10px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>{label}</div>
    <div className="font-heading text-2xl leading-none text-main">{value}</div>
    {sub && <div className="mt-1.5 text-xs text-muted">{sub}</div>}
  </div>
);

/** One move in a table cell: line key in the move's color, value in text color, the market's move below for stocks. */
const MoveCell = ({ m }) => {
  if (!m) return <td className="px-3 py-2.5 text-right text-muted">–</td>;
  if (m.pending || m.ret === null) return <td className="px-3 py-2.5 text-right text-muted">{m.pending ? tr('measuring…') : '–'}</td>;
  return (
    <td className="px-3 py-2.5 text-right" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-[2px] w-3" style={{ background: moveColor(m) }} aria-hidden="true" />
        <span className="whitespace-nowrap text-main">{arrow(m.ret)} {pct(m.ret)}</span>
      </span>
      {m.z !== null && Math.abs(m.z) >= 1 && <div className="text-[11px] text-muted">{tr('{k}× usual', { k: Math.abs(m.z).toFixed(1) })}</div>}
      {m.mkt !== undefined && <div className="whitespace-nowrap text-[11px] text-muted" title={tr('Nasdaq-100 over the same time')}>{tr('mkt')} {pct(m.mkt)}</div>}
    </td>
  );
};

/** /markets: coins and tech stocks with the news about them, and how the price moved after each piece. */
const MarketsPage = ({ lang }) => {
  const [symbol, setSymbol] = useSessionState('defrag_markets_symbol', 'BTC');
  const [days, setDays] = useSessionState('defrag_markets_days', 30);
  const [sort, setSort] = useState('big');
  const { data, loading, error } = useAsync(() => getMarkets({ symbol, days }), [symbol, days]);
  // The asset list comes with the first answer and would push the period row down, so both rows wait for it.
  // After that they stay, also while a failed load is tried again.
  const [assets, setAssets] = useState(null);
  const known = data?.assets || (error && !assets ? [] : null);
  if (known && known !== assets) setAssets(known);
  usePageTitle(`${tr('Markets: crypto, tech stocks and the news')} | Defrag`);
  useEffect(() => { track('markets_opened', { symbol, days }); }, [symbol, days]);

  const main = data?.main || { h: 4, label: '4 h', long: '4 hours' };
  const rows = useMemo(() => {
    const list = [...(data?.events || [])];
    const key = (e) => e.moves?.find((m) => m.h === main.h);
    if (sort === 'big') list.sort((a, b) => Math.abs(key(b)?.z ?? -1) - Math.abs(key(a)?.z ?? -1));
    else list.sort((a, b) => Date.parse(b.first_seen) - Date.parse(a.first_seen));
    return list;
  }, [data, sort, main.h]);

  const kind = data?.kind || 'crypto';
  const isIndex = kind === 'index';
  const name = data?.name || symbol;
  const open = (e) => { track('market_event_opened', { symbol, event_id: e.id }); navigate(eventPath(e)); };
  const ins = data?.insights;
  const last = data?.prices?.at(-1);
  const firstP = data?.prices?.[0];
  const change = last && firstP ? (last[1] / firstP[1] - 1) * 100 : null;
  const span = tr(main.long); // "4 hours" / "1 trading day"

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{tr('Markets')}</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted">
          {tr('Crypto and big tech stocks next to the tech news about them. Every dot is a news event; its color shows how the price moved after it (4 hours for coins, one trading day for stocks), compared with a usual move of that length.')}
        </p>
      </header>

      {assets && (
        <div className="mb-5 space-y-3">
          {assets.length > 0 ? <AssetPicker assets={assets} value={symbol} onChange={setSymbol} /> : null}
          <Toggle value={days} options={RANGES} onChange={setDays} label={tr('Period')} />
        </div>
      )}

      {loading && !data ? (
        <LoadingState rows={2} />
      ) : error ? (
        <div className="border border-dashed border-base-border py-16 text-center text-sm text-muted">
          {tr('Prices did not load. Try again in a minute.')}
          {symbol !== 'BTC' && <> <button className="text-accent hover:underline" onClick={() => setSymbol('BTC')}>{tr('Open Bitcoin')}</button></>}
        </div>
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Stat label={tr('{name} now', { name })} value={last ? money(last[1]) : '–'} sub={change !== null ? `${arrow(change)} ${pct(change)} · ${plural(days, 'day')}` : null} />
            {isIndex ? (
              <div className="col-span-1 border border-base-border px-4 py-3 text-xs leading-relaxed text-muted lg:col-span-3">
                {tr(data.note)}. {tr('Index moves are the market baseline: next to every stock move Defrag shows what the Nasdaq-100 did over the same hours, so a stock falling with the whole market is not mistaken for a reaction to its own news.')}
              </div>
            ) : (
              <>
                <Stat label={tr('News about {name}', { name: symbol })} value={data.events.length} sub={tr('already measured ({span} after): {n}', { span, n: ins.n })} />
                <Stat label={tr('Big move after news')} value={share(ins.bigShare)} sub={ins.baseRate !== null ? tr('usually {share} of the time', { share: share(ins.baseRate) }) : null} />
                <Stat label={tr('Typical move after news')} value={ins.medianAbs !== null ? `±${ins.medianAbs.toFixed(2)}%` : '–'} sub={tr('median, {span} after', { span })} />
              </>
            )}
          </div>

          <section className="card-dedsec mt-4">
            {data.events.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted" aria-label={tr('Dot colors')}>
              {[['var(--mkt-down)', 'fell 2× the usual move or more'], ['var(--mkt-up)', 'rose 2× the usual move or more'], ['var(--mkt-flat)', 'within the usual range']].map(([c, t]) => (
                <span key={t} className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c }} />{tr(t)}</span>
              ))}
              <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: 'var(--mkt-flat)' }} />{tr('{span} not over yet', { span })}</span>
            </div>}
            <PriceChart prices={data.prices} events={data.events} lang={lang} onOpen={open} main={main}
              tradingTime={kind !== 'crypto'} overlapHours={data.overlapHours} marketName={data.index?.name}
              label={`${name}: ${tr('price')}, ${plural(days, 'day')}, ${plural(data.events.length, 'event')}`} />
            <p className="mt-3 text-[11px] text-muted">
              {tr('Prices')}: {tr(data.source)}.{kind !== 'crypto' && ` ${tr('Nights and weekends are left out of the time axis.')}`}
              {!isIndex && ` ${tr('A move is compared with the spread of all moves of the same length in the 30 days before the news.')}`}
            </p>
          </section>

          {!isIndex && (
            <>
              <section className="mt-8">
                <SectionTitle>{tr('What the data says')}</SectionTitle>
                <div className="space-y-2 text-[15px] leading-relaxed text-main/85">
                  {ins.n === 0 ? (
                    <p>{tr('No measured news about {name} in this period yet.', { name })}</p>
                  ) : (
                    <>
                      <p>
                        {tr('News about {name}: {n}. A big move over {span} (twice the usual or more) followed {share} of the time.', { name, n: ins.n, span, share: share(ins.bigShare) })}
                        {ins.baseRate !== null && ` ${tr('Over the whole period such moves happened {share} of the time.', { share: share(ins.baseRate) })}`}
                      </p>
                      {kind === 'stock' && <p className="text-muted">{tr('Earnings, analyst notes and the whole market move stocks too: check the Nasdaq-100 move (mkt) next to each one.')}</p>}
                      {ins.n < 20 && <p className="text-muted">{tr('That is too few events to call it a pattern yet: the numbers firm up as Defrag collects more news.')}</p>}
                    </>
                  )}
                </div>
                {ins.byType.length > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[480px] border-y border-base-border text-sm">
                      <thead>
                        <tr className="text-left text-[10px] uppercase text-muted" style={{ letterSpacing: '0.12em' }}>
                          <th className="px-3 py-2 font-normal">{tr('Kind of news')}</th>
                          <th className="px-3 py-2 text-right font-normal">{tr('Events')}</th>
                          <th className="px-3 py-2 text-right font-normal">{tr('Median move, {h}', { h: tr(main.label) })}</th>
                          <th className="px-3 py-2 text-right font-normal">{tr('Big moves')}</th>
                        </tr>
                      </thead>
                      <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {ins.byType.map((g) => (
                          <tr key={g.type} className="border-t border-base-border">
                            <td className="px-3 py-2 text-main">{typeLabel(g.type)}</td>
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
                  <SectionTitle className="mb-0">{tr('News and the move after it')}</SectionTitle>
                  <Toggle value={sort} options={[['big', 'Biggest move'], ['new', 'Newest']]} onChange={setSort} label={tr('Sort')} />
                </div>
                {rows.length === 0 ? (
                  <p className="text-sm text-muted">{tr('No news about {name} in this period.', { name })}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-y border-base-border text-sm">
                      <thead>
                        <tr className="text-left text-[10px] uppercase text-muted" style={{ letterSpacing: '0.12em' }}>
                          <th className="px-3 py-2 font-normal">{tr('When')}</th>
                          <th className="px-3 py-2 font-normal">{tr('News')}</th>
                          {data.horizons.map((hz) => <th key={hz.h} className="whitespace-nowrap px-3 py-2 text-right font-normal">{horizonLabel(hz)}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((e) => (
                          <tr key={e.id} className="border-t border-base-border align-top">
                            <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted">{when(e.first_seen)}</td>
                            <td className="px-3 py-2.5">
                              <Link to={eventPath(e)} className="text-main hover:text-accent">{localized(e, 'title', lang)}</Link>
                              <div className="mt-0.5 text-[11px] text-muted">
                                {typeLabel(e.event_type)} · {plural(e.article_count, 'source')}
                                {e.overlaps > 0 && ` · ${tr('other news about {name} within {h} h: {n}', { name: symbol, h: data.overlapHours, n: e.overlaps })}`}
                              </div>
                            </td>
                            {data.horizons.map((hz) => <MoveCell key={hz.h} m={e.moves?.find((m) => m.h === hz.h)} />)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          <p className="mt-8 border-t border-base-border pt-4 text-xs text-muted">
            {tr('A price moving at the same time as the news does not mean the news moved it: markets react to many things at once. This page describes what happened; it is not a forecast and not financial advice.')}
          </p>
        </div>
      )}
    </div>
  );
};

export default MarketsPage;
