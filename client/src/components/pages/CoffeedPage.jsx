import { useEffect, useRef, useCallback } from 'react';
import { ArrowRight, ArrowLeft, ExternalLink, Bookmark, BookmarkCheck, ShieldAlert, Layers } from 'lucide-react';
import Link from '../Link';
import LoadingState from '../LoadingState';
import SupportLink from '../SupportLink';
import { SectionTitle, ShareButton } from './parts';
import { getCoffeed } from '../../lib/api';
import { useAsync, useLocalStorage, usePageTitle } from '../../lib/hooks';
import { bullets, typeLabel, hotTypes } from '../../lib/format';
import { eventPath } from '../../lib/slug';
import { track } from '../../lib/analytics';
import { supportReady } from '../../lib/support';
import { tr, plural, localized, locale } from '../../lib/i18n';

const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** A cup that empties as you read: level = share of stories still unread. */
const Cup = ({ left, done }) => {
  const top = 14;
  const bottom = 46;
  const y = top + (bottom - top) * (1 - left);
  return (
    <svg viewBox="0 0 64 56" className="h-14 w-16 shrink-0" aria-hidden="true">
      <defs>
        <clipPath id="cup-inside"><path d="M12 14 H48 L45 44 Q44 48 40 48 H20 Q16 48 15 44 Z" /></clipPath>
      </defs>
      {!done && (
        <g className="coffee-steam" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.45">
          <path d="M24 9 q-3 -3 0 -6" /><path d="M31 9 q-3 -3 0 -6" /><path d="M38 9 q-3 -3 0 -6" />
        </g>
      )}
      <rect x="10" y={y} width="42" height={bottom - y + 4} className="fill-accent" clipPath="url(#cup-inside)" style={{ transition: 'y .6s ease, height .6s ease' }} />
      <path d="M12 14 H48 L45 44 Q44 48 40 48 H20 Q16 48 15 44 Z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M47.5 20 H52 Q57 20 56 27 Q55 34 46 35" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M8 52 H52" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
};

/** One story. The empty span at the end marks it read once it scrolls into view. */
const Story = ({ e, n, lang, big, isSaved, onSave, onRead }) => {
  const end = useRef(null);
  useEffect(() => {
    const el = end.current;
    if (!el || !('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting)) { onRead(e.id); io.disconnect(); }
    }, { rootMargin: '0px 0px -15% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [e.id, onRead]);

  const title = localized(e, 'title', lang);
  const facts = bullets(localized(e, 'summary', lang)).slice(0, big ? 5 : 3);
  const hot = hotTypes.has(e.event_type);
  const first = e.articles[0];

  return (
    <article className={`relative flex gap-4 border-b border-base-border pb-7 ${big ? 'pt-1' : 'pt-7'}`}>
      <span className={`shrink-0 font-heading leading-none ${big ? 'w-14 text-5xl text-accent' : 'w-10 text-3xl text-muted'}`} aria-hidden="true">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted">
          {e.event_type && (
            <span className={`chip ${hot ? 'border-hot/60 text-hot' : ''}`}>{hot && <ShieldAlert size={11} />}{typeLabel(e.event_type)}</span>
          )}
          <span>{plural(e.article_count, 'source')}</span>
          <span>· {clock(e.first_seen)}</span>
          <span title={tr('Impact score')}>· {tr('impact')} {e.max_impact}</span>
        </div>
        <h3 className={`font-heading leading-[1.1] text-main ${big ? 'text-3xl md:text-4xl' : 'text-2xl'}`}>
          <Link to={eventPath(e)} className="hover:text-accent">{title}</Link>
        </h3>
        <ul className={`mt-3 space-y-1.5 text-main/85 ${big ? 'text-base' : 'text-[15px]'}`}>
          {facts.map((f, i) => <li key={i} className="flex gap-2"><span className="select-none text-accent/70">›</span><span>{f}</span></li>)}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <Link to={eventPath(e)} className="flex items-center gap-1 text-main hover:text-accent">{tr('Full story')}{' '}<ArrowRight size={12} /></Link>
          <a href={first.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-muted hover:text-accent">{first.source_name} <ExternalLink size={11} /></a>
          {onSave && <button onClick={() => onSave(e)} className={`flex items-center gap-1 ${isSaved ? 'text-accent' : 'text-muted hover:text-accent'}`} aria-pressed={isSaved}>
            {isSaved ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}{isSaved ? tr('saved') : tr('save')}
          </button>}
        </div>
      </div>
      <span ref={end} className="absolute bottom-6 left-0 h-px w-px" aria-hidden="true" />
    </article>
  );
};

/** /coffeed: the morning briefing. Same edition all day; earlier ones at /coffeed/<date>. */
const CoffeedPage = ({ date, lang, stack, saved, onSave, onOpenStack }) => {
  const { data, loading, error } = useAsync(() => getCoffeed({ date: date || undefined, stack }), [date, stack.join(',')]);
  const [read, setRead] = useLocalStorage('defrag_coffeed_read', { date: null, ids: [] });
  usePageTitle(data ? `${tr('Coffeed No. {n}', { n: data.issue })}: ${longDate(data.date)} | Defrag` : 'Coffeed | Defrag');

  const ed = data;
  const cards = ed ? [ed.lead, ...ed.top, ...ed.stack].filter(Boolean) : [];
  const readIds = new Set(ed && read.date === ed.date ? read.ids : []);
  const readCount = cards.filter((c) => readIds.has(c.id)).length;
  const done = cards.length > 0 && readCount === cards.length;

  // one remembered edition: opening a new day starts an empty list
  const editionDate = ed?.date;
  const onRead = useCallback((id) => {
    if (!editionDate) return;
    setRead((prev) => {
      const ids = prev.date === editionDate ? prev.ids : [];
      return ids.includes(id) ? prev : { date: editionDate, ids: [...ids, id] };
    });
  }, [editionDate, setRead]);

  useEffect(() => {
    if (ed) track('coffeed_opened', { date: ed.date, issue: ed.issue, items: cards.length, archive: Boolean(date) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed?.date]);
  useEffect(() => {
    if (done) track('coffeed_finished', { date: ed.date, items: cards.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  if (loading) return <div className="mx-auto max-w-3xl"><LoadingState rows={3} /></div>;
  if (error || !ed) {
    return (
      <div className="mx-auto max-w-2xl border border-dashed border-base-border px-6 py-16 text-center">
        <h1 className="font-heading text-3xl text-main">{error?.response?.status === 404 ? tr('No such edition') : tr('Coffeed did not load')}</h1>
        <p className="mt-2 text-sm text-muted">{error?.response?.status === 404 ? tr('Editions go back 30 days.') : tr('Check your connection and reload the page.')}</p>
        <Link to="/coffeed" className="chip mt-6">{tr('Today’s Coffeed')}</Link>
      </div>
    );
  }

  const isToday = !ed.next;
  const nextOut = new Date(Date.parse(ed.to) + 86_400_000);
  const n = (i) => String(i + 1).padStart(2, '0');
  const isSaved = (e) => saved.some((s) => s.id === e.id);

  return (
    <div className="mx-auto max-w-3xl">
      <header className="border-b-2 border-main pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>
          <span>{tr('No. {n}', { n: ed.issue })} · {longDate(ed.date)}</span>
          <span>{tr('{n} min read', { n: ed.readMinutes })}</span>
        </div>
        <div className="mt-4 flex items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-6xl leading-none text-main md:text-7xl">Coffeed</h1>
            <p className="mt-3 text-sm text-muted">{tr('The morning tech briefing. What matters, before your coffee gets cold.')}</p>
          </div>
          <div className="flex flex-col items-center text-main" title={`${tr('read')}: ${readCount}/${cards.length}`}>
            <Cup left={cards.length ? 1 - readCount / cards.length : 1} done={done} />
            <span className="mt-1 text-[10px] uppercase text-muted" style={{ letterSpacing: '0.14em' }} aria-live="polite">{readCount}/{cards.length} {tr('read')}</span>
          </div>
        </div>
        <p className="mt-5 text-[15px] leading-relaxed text-main/85">
          {tr(isToday ? 'In the last 24 hours: {articles}, {sources}, {events} after merging duplicates.' : 'In those 24 hours: {articles}, {sources}, {events} after merging duplicates.', {
            articles: plural(ed.stats.articles, 'article'), sources: plural(ed.stats.sources, 'source'), events: plural(ed.stats.events, 'event'),
          })}
          {cards.length > 0 ? ` ${tr('Worth your coffee: {n}.', { n: cards.length + ed.quick.length })}` : ''}
        </p>
      </header>

      {!ed.lead ? (
        <p className="py-16 text-center text-muted">{tr('A quiet day: nothing important enough crossed the wire.')}</p>
      ) : (
        <>
          <section className="mt-8">
            <SectionTitle>{tr('The big one')}</SectionTitle>
            <Story e={ed.lead} n={n(0)} big lang={lang} isSaved={isSaved(ed.lead)} onSave={onSave} onRead={onRead} />
          </section>

          {ed.top.length > 0 && (
            <section className="mt-10">
              <SectionTitle>{tr('Worth knowing')}</SectionTitle>
              {ed.top.map((e, i) => <Story key={e.id} e={e} n={n(i + 1)} lang={lang} isSaved={isSaved(e)} onSave={onSave} onRead={onRead} />)}
            </section>
          )}

          {onOpenStack && (
            <section className="mt-10">
              <SectionTitle>{tr('For your stack')}</SectionTitle>
              {stack.length === 0 ? (
                <div className="card-dedsec flex flex-wrap items-center justify-between gap-4">
                  <p className="text-sm text-muted">{tr('Add the tools you use, and Coffeed gets a section about them every morning.')}</p>
                  <button className="btn-ink" onClick={onOpenStack}><Layers size={12} />{' '}{tr('Add your stack')}</button>
                </div>
              ) : ed.stack.length === 0 ? (
                <p className="text-sm text-muted">{tr('Nothing new about your stack ({names}). A quiet morning for your tools.', { names: stack.slice(0, 3).join(', ') + (stack.length > 3 ? '…' : '') })}</p>
              ) : (
                ed.stack.map((e, i) => (
                  <Story key={e.id} e={e} n={n(1 + ed.top.length + i)} lang={lang} isSaved={isSaved(e)} onSave={onSave} onRead={onRead} />
                ))
              )}
            </section>
          )}

          {ed.quick.length > 0 && (
            <section className="mt-10">
              <SectionTitle>{tr('Quick sips')}</SectionTitle>
              <ul className="divide-y divide-base-border border-y border-base-border">
                {ed.quick.map((e) => (
                  <li key={e.id}>
                    <Link to={eventPath(e)} className="flex items-baseline gap-3 py-3 hover:text-accent">
                      <span className="w-16 shrink-0 text-[10px] uppercase text-muted" style={{ letterSpacing: '0.1em' }}>{typeLabel(e.event_type)}</span>
                      <span className="min-w-0 flex-1 text-[15px] text-main">{localized(e, 'title', lang)}</span>
                      <span className="shrink-0 text-xs text-muted">{tr('{n} src', { n: e.article_count })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {ed.tip && (
        <section className="mt-10">
          <SectionTitle>{tr('Tip of the day')}</SectionTitle>
          <div className="card-dedsec [overflow-wrap:anywhere]">
            <a href={ed.tip.url} target="_blank" rel="noopener noreferrer" onClick={() => track('coffeed_tip_opened', { source: ed.tip.source })}
              className="text-[17px] leading-snug text-main hover:text-accent">
              {ed.tip.title} <ExternalLink size={12} className="inline align-baseline opacity-60" />
            </a>
            {ed.tip.what && (
              <p className="mt-2 text-sm leading-relaxed text-main/75">{localized(ed.tip, 'what', lang)}</p>
            )}
            <p className="mt-3 text-xs text-muted">
              {tr('From {source}', { source: ed.tip.source })} · <Link to="/picks" className="text-accent hover:underline">{tr('More tools and tips in Picks')}</Link>
            </p>
          </div>
        </section>
      )}

      <footer className="mt-12 text-center">
        <p className="font-heading text-2xl text-main">{done ? tr('Cup finished. You’re up to date.') : tr('That’s the cup.')}</p>
        <p className="mt-2 text-sm text-muted">
          {isToday
            ? tr('Next Coffeed: {day}, {time} your time.', { day: nextOut.toLocaleDateString(locale(), { weekday: 'long' }), time: clock(nextOut) })
            : tr('This is an earlier edition.')}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {ed.prev && <Link to={`/coffeed/${ed.prev}`} className="chip"><ArrowLeft size={11} />{' '}{tr('Previous edition')}</Link>}
          {!isToday && <Link to="/coffeed" className="chip">{tr('Today’s Coffeed')}</Link>}
          {ed.next && <Link to={`/coffeed/${ed.next}`} className="chip">{tr('Next edition')}{' '}<ArrowRight size={11} /></Link>}
          <ShareButton title={`${tr('Coffeed No. {n}', { n: ed.issue })} | Defrag`} />
        </div>
        {supportReady && (
          <p className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted">
            {tr('Enjoyed this issue?')}
            <SupportLink place="coffeed" className="inline-flex items-center gap-1.5 text-main underline hover:text-accent" />
          </p>
        )}
      </footer>
    </div>
  );
};

export default CoffeedPage;
