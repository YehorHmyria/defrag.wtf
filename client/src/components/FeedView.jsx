import { useState, useEffect, useCallback, useRef } from 'react';
import { useSessionState } from '../lib/hooks';
import { X } from 'lucide-react';
import { track } from '../lib/analytics';
import EventCard from './EventCard';
import TicketCard from './TicketCard';
import AsciiBackdrop from './AsciiBackdrop';
import LoadingState from './LoadingState';
import { getEvents } from '../lib/api';
import { typeLabel } from '../lib/format';
import { tr, plural } from '../lib/i18n';

const Seg = ({ value, onChange, options }) => (
  <div className="flex border border-base-border" role="group">
    {options.map(([v, label]) => (
      <button key={v} onClick={() => onChange(v)} aria-pressed={value === v}
        className={`px-3 py-2.5 text-xs lg:py-1 tracking-wider transition-colors ${value === v ? 'bg-accent text-primary' : 'text-muted hover:text-main'}`}>
        {tr(label)}
      </button>
    ))}
  </div>
);

const TYPES = ['SECURITY', 'RELEASE', 'OUTAGE', 'DEPRECATION', 'ACQUISITION', 'RESEARCH'];

const FeedView = ({ stack, hasStack, lang, saved, onSave, entity, setEntity }) => {
  // filters are kept for the session, so they survive switching tabs and reloading
  const [type, setType] = useSessionState('defrag_feed_type', 'signal');
  const [days, setDays] = useSessionState('defrag_feed_days', 2);
  const [keptSort, setSort] = useSessionState('defrag_feed_sort', stack.length ? 'relevance' : 'impact');
  const sort = keptSort === 'relevance' && !hasStack ? 'impact' : keptSort;
  const withTrack = (filter, set) => (value) => { set(value); track('feed_filter_changed', { filter, value }); };
  const [eventType, setEventType] = useSessionState('defrag_feed_event_type', null);
  const [tag, setTag] = useSessionState('defrag_feed_tag', null);
  const [events, setEvents] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState(null);

  const stackKey = stack.join(',');

  const load = useCallback(async (p) => {
    p === 1 ? setLoading(true) : setMoreLoading(true);
    setError(null);
    try {
      const res = await getEvents({ type, days, sort, stack, page: p, limit: 20, event_type: eventType || undefined, tag: tag || undefined });
      setTotal(res.total);
      setEvents((prev) => (p === 1 ? res.events : [...prev, ...res.events]));
      setPage(p);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setMoreLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, days, sort, stackKey, eventType, tag]);

  useEffect(() => { load(1); }, [load]);
  // switch the sort when the stack is set or cleared, but not on mount (that would undo the kept sort)
  const stackLen = useRef(stack.length);
  useEffect(() => {
    if (stackLen.current === stack.length) return;
    stackLen.current = stack.length;
    setSort(stack.length ? 'relevance' : 'impact');
  }, [stack.length, setSort]);

  const shown = entity ? events.filter((e) => e.entities.some((x) => x.toLowerCase() === entity.toLowerCase())) : events;
  const hero = type === 'signal' && !entity && !tag && !eventType && sort === 'impact' ? shown[0] : null;
  const rest = hero ? shown.slice(1) : shown;
  const isSaved = (e) => saved.some((s) => s.id === e.id);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Seg value={type} onChange={withTrack('type', setType)} options={[['signal', 'SIGNAL'], ['all', 'ALL'], ['trash', 'NOISE']]} />
        <Seg value={days} onChange={withTrack('days', setDays)} options={[[1, '24H'], [2, '48H'], [7, '7D']]} />
        <label className="flex items-center gap-2 text-xs text-muted">
          {tr('SORT')}
          <select value={sort} onChange={(e) => withTrack('sort', setSort)(e.target.value)} className="bg-primary border border-base-border text-main px-2 py-2.5 text-xs lg:py-1">
            <option value="impact">{tr('Impact')}</option>
            <option value="recent">{tr('Newest')}</option>
            <option value="coverage">{tr('Most covered')}</option>
            {hasStack && <option value="relevance">{tr('My stack')}</option>}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mb-5 sm:mb-6">
        {TYPES.map((t) => (
          <button key={t} className={`chip ${eventType === t ? 'chip-on' : ''}`} onClick={() => withTrack('event_type', setEventType)(eventType === t ? null : t)}>
            {typeLabel(t)}
          </button>
        ))}
        {[['entity', entity, () => setEntity(null)], ['tag', tag && `#${tag}`, () => setTag(null)]].map(([k, v, clear]) =>
          v ? (
            <button key={k} className="chip chip-on" onClick={clear}>{v} <X size={11} /></button>
          ) : null
        )}
        <span className="ml-auto text-[11px] text-muted">{shown.length} / {plural(total, 'event')}</span>
      </div>

      {loading ? <LoadingState /> : error ? (
        <div className="border border-hot/50 bg-hot/10 p-8 text-center">
          <p className="text-hot mb-4">{tr('News did not load. Check your connection and try again.')}</p>
          <button className="btn-dedsec" onClick={() => load(1)}>{tr('Retry')}</button>
        </div>
      ) : shown.length === 0 ? (
        <div className="text-center py-24 text-muted border border-dashed border-base-border">
          {tr('No events match. Try the ALL filter or a wider time range.')}
        </div>
      ) : (
        <div className="space-y-4 animate-[fadeIn_0.3s_ease-out]">
          {hero && (
            <section className="band-dark relative left-1/2 w-screen -translate-x-1/2 overflow-hidden !my-5 py-6 sm:!my-10 sm:py-20">
              <AsciiBackdrop />
              <div className="relative mx-auto max-w-6xl px-4">
                <div className="mb-5 flex flex-col gap-2 sm:mb-10 sm:gap-4 md:flex-row md:items-end md:justify-between">
                  <h2 className="font-heading text-4xl sm:text-5xl text-main">{tr('Top signal')}</h2>
                  <p className="max-w-md text-[15px] leading-snug text-muted">
                    {tr('The highest-impact event of the last {period}, merged from every source that covered it.', { period: days === 1 ? tr('24 hours') : plural(days, 'day') })}
                  </p>
                </div>
                <TicketCard event={hero} lang={lang} isSaved={isSaved(hero)} onSave={onSave} />
              </div>
            </section>
          )}
          {rest.map((e) => (
            <EventCard key={e.id} event={e} lang={lang} isSaved={isSaved(e)} onSave={onSave} onTag={setTag} />
          ))}
          {events.length < total && (
            <div className="text-center pt-2">
              <button className="btn-dedsec" disabled={moreLoading} onClick={() => load(page + 1)}>
                {moreLoading ? tr('Loading…') : tr('Load more ({n})', { n: total - events.length })}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default FeedView;
