import { useMemo, useRef, useCallback } from 'react';
import { X, ArrowUpRight, ArrowDown } from 'lucide-react';
import LoadingState from './LoadingState';
import EventMap from './EventMap';
import EventCard from './EventCard';
import Link from './Link';
import { companyPath } from '../lib/slug';
import { getMap } from '../lib/api';
import { track } from '../lib/analytics';
import { kindLabel } from '../lib/format';
import { useAsync, useSessionState } from '../lib/hooks';
import { tr, plural, locale } from '../lib/i18n';

const RANGES = [[1, '24H'], [2, '48H'], [7, '7D'], ['all', 'All time']];
const rangeText = (days) => (days === 'all' ? tr('all time') : days === 1 ? tr('24 hours') : plural(days, 'day'));
const VIEW_KEY = 'defrag_graph_view';

// The map view (pan and zoom) changes on every wheel tick, so it goes straight to sessionStorage
// instead of React state: no re-render of the news list while zooming, nothing lost on a tab switch.
const readView = () => { try { return JSON.parse(sessionStorage.getItem(VIEW_KEY)); } catch { return null; } };
const writeView = (v) => { try { v ? sessionStorage.setItem(VIEW_KEY, JSON.stringify(v)) : sessionStorage.removeItem(VIEW_KEY); } catch { /* ignore */ } };

/**
 * Graph page: the event map (entities as hubs, their news as dots) with the news of the selected
 * node listed underneath. Range, selection, map view and "intro played" are kept for the session.
 */
const GraphView = ({ lang, saved, onSave, onOpenEntity }) => {
  const [days, setDays] = useSessionState('defrag_graph_days', 2);
  const [selected, setSelected] = useSessionState('defrag_graph_selected', null); // { type: 'hub' | 'event', id }
  const [played, setPlayed] = useSessionState('defrag_graph_played', false);
  const { data, loading, error } = useAsync(() => getMap({ days, hubs: days === 'all' ? 30 : 18 }), [days]);
  const listRef = useRef(null);

  const hubs = useMemo(() => new Map((data?.hubs || []).map((h) => [h.id, h])), [data]);
  const isSaved = (e) => saved.some((s) => s.id === e.id);

  const changeDays = (d) => {
    if (d === days) return;
    setDays(d);
    setSelected(null);
    writeView(null);
  };

  // a selection from another range (or from data that has since changed) is dropped
  const valid = data && selected && (selected.type === 'hub' ? hubs.has(selected.id) : data.events.some((e) => e.id === selected.id));
  const sel = valid ? selected : null;

  const onSelect = useCallback((next) => {
    if (next) track('graph_selected', { kind: next.type, id: next.id });
    setSelected(next);
  }, [setSelected]);
  const onViewChange = useCallback((v) => writeView({ ...v, days }), [days]);
  const kept = readView();
  const onPlayed = useCallback(() => setPlayed(true), [setPlayed]);

  const toList = () => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  let list = [], title = null, sub = null, hub = null;
  if (data && sel?.type === 'hub') {
    hub = hubs.get(sel.id);
    list = data.events.filter((e) => e.hubs.includes(sel.id));
    title = hub.name;
    sub = `${kindLabel(hub.type)} · ${plural(hub.count, 'event')} · ${rangeText(days)}` +
      (list.length < hub.count ? ` · ${tr('top {n} by impact', { n: list.length })}` : '');
  } else if (data && sel?.type === 'event') {
    const ev = data.events.find((e) => e.id === sel.id);
    list = [ev];
    title = tr('Selected story');
    sub = ev.hubs.length ? tr('Linked to {names}', { names: ev.hubs.map((h) => hubs.get(h)?.name).filter(Boolean).join(', ') }) : null;
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-3xl mb-1">{tr('Event map')}</h2>
          <p className="max-w-xl text-xs text-muted">
            {tr('The most mentioned companies and technologies are hubs; every dot is a news event about them. Scroll to zoom, drag to pan, click a hub to list its news below.')}
          </p>
          {data?.total > 0 && (
            <p className="mt-1 text-xs text-muted">
              {tr('Since {date}: {events} in the archive. Dots are the highest-impact ones for each hub.', {
                events: plural(data.total, 'event'), date: new Date(data.since).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }),
              })}
            </p>
          )}
        </div>
        <div className="flex border border-base-border" role="group" aria-label={tr('Time range')}>
          {RANGES.map(([v, l]) => (
            <button key={v} onClick={() => changeDays(v)} aria-pressed={days === v}
              className={`px-3 py-1 text-xs ${days === v ? 'bg-accent text-primary' : 'text-muted hover:text-main'}`}>{tr(l)}</button>
          ))}
        </div>
      </div>

      {loading ? <LoadingState rows={3} /> : error ? (
        <div className="text-hot text-center py-16">{tr('Map unavailable.')}</div>
      ) : data.hubs.length === 0 ? (
        <div className="text-center py-24 text-muted border border-dashed border-base-border">{tr('No news in this range yet. Pick a wider range.')}</div>
      ) : (
        <div className="relative">
        <EventMap
          key={days}
          map={data}
          events={data.events}
          selected={sel}
          onSelect={onSelect}
          view={kept?.days === days ? kept : null}
          onViewChange={onViewChange}
          played={played}
          onPlayed={onPlayed}
          className="h-[min(78vh,780px)] min-h-[520px] border border-base-border"
        />
        {/* the map stays in place while exploring; this jumps to the news of the picked node */}
        {sel && list.length > 0 && (
          <button onClick={toList}
            className="absolute bottom-10 left-1/2 flex -translate-x-1/2 items-center gap-1.5 border border-white/25 bg-black/70 px-3 py-1.5 text-[11px] uppercase text-white hover:bg-black/90"
            style={{ letterSpacing: '0.12em' }}>
            {sel.type === 'hub' ? `${title} · ${tr('news below: {n}', { n: list.length })}` : tr('Story below')} <ArrowDown size={12} />
          </button>
        )}
        </div>
      )}

      <section ref={listRef} className="scroll-mt-28 pt-8" aria-live="polite">
        {!sel ? (
          data?.hubs?.length ? <p className="text-xs text-muted">{tr('Click a hub on the map to list its news here.')}</p> : null
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="font-heading text-2xl text-main">{title}</h3>
                {sub && <p className="text-xs text-muted mt-0.5">{sub}</p>}
              </div>
              <div className="flex gap-2">
                {hub && (
                  <>
                    <Link className="chip" to={companyPath(hub.name)}>
                      {tr('{name} page', { name: hub.name })} <ArrowUpRight size={12} />
                    </Link>
                    <button className="chip" onClick={() => onOpenEntity(hub.name)}>
                      {tr('All in feed')}{' '}<ArrowUpRight size={12} />
                    </button>
                  </>
                )}
                <button className="chip" onClick={() => setSelected(null)} aria-label={tr('Clear selection')}>
                  {tr('Clear')} <X size={12} />
                </button>
              </div>
            </div>
            <div className="space-y-4">
              {list.map((e) => (
                <EventCard key={e.id} event={e} lang={lang} isSaved={isSaved(e)} onSave={onSave} />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default GraphView;
