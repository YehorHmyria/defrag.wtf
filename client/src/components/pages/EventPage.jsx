import { useEffect } from 'react';
import { ExternalLink, Bookmark, BookmarkCheck, ShieldAlert } from 'lucide-react';
import Link from '../Link';
import ImpactMeter from '../ImpactMeter';
import CredibilityBadge from '../CredibilityBadge';
import EventCard, { Breakdown } from '../EventCard';
import LoadingState from '../LoadingState';
import MarketReaction from '../MarketReaction';
import { PageCrumbs, SectionTitle, ShareButton, NotFound } from './parts';
import { getEvent } from '../../lib/api';
import { useAsync, usePageTitle } from '../../lib/hooks';
import { timeAgo, gap, bullets, typeLabel, hotTypes } from '../../lib/format';
import { companyPath } from '../../lib/slug';
import { track } from '../../lib/analytics';
import { tr, plural, localized, locale } from '../../lib/i18n';

const fmtDate = (iso) =>
  new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** One event at its own URL: facts, score breakdown, every source in order, entities, related events. */
const EventPage = ({ id, lang, saved, onSave }) => {
  const { data, loading, error } = useAsync(() => getEvent(id), [id]);
  const ev = data?.event;
  const title = ev ? localized(ev, 'title', lang) : null;
  usePageTitle(ev ? `${title} | Defrag` : null);
  useEffect(() => {
    if (ev) track('event_opened', { event_id: ev.id, impact: ev.max_impact, type: ev.event_type, sources: ev.article_count });
  }, [ev]);

  if (loading) return <LoadingState rows={2} />;
  if (error || !ev) {
    return (
      <NotFound
        title={error?.response?.status === 404 ? tr('This event is not in Defrag') : tr('Could not load this event')}
        text={error?.response?.status === 404 ? tr('The link may be wrong, or the event was removed.') : tr('Check your connection and reload the page.')}
      />
    );
  }

  const facts = bullets(localized(ev, 'summary', lang));
  const first = ev.articles[0];
  const hot = hotTypes.has(ev.event_type);
  const isSaved = saved.some((s) => s.id === ev.id);
  const related = data.related || [];

  return (
    <div className="mx-auto max-w-4xl">
      <PageCrumbs items={[{ to: '/', label: tr('Feed') }, { label: tr('Event') }]} />

      <article className="card-dedsec">
        <div className="flex gap-6">
          <div className="hidden pt-1 sm:block"><ImpactMeter score={ev.max_impact} /></div>
          <div className="min-w-0 flex-1">
            <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted">
              <span className="font-heading text-xl leading-none text-accent sm:hidden">{ev.max_impact}</span>
              {ev.event_type && (
                <span className={`chip ${hot ? 'border-hot/60 text-hot' : ''}`}>
                  {hot && <ShieldAlert size={11} />}{typeLabel(ev.event_type)}
                </span>
              )}
              {ev.short_tag && <span className="chip">#{ev.short_tag}</span>}
              <CredibilityBadge credibility={ev.credibility} />
              {ev.articles.some((a) => a.meta?.mock) && <span className="chip border-dashed" title={tr('Demo data, not real news')}>DEMO</span>}
              {ev.cve_ids?.map((c) => (
                <a key={c} className="chip border-hot/60 text-hot" href={`https://nvd.nist.gov/vuln/detail/${c}`} target="_blank" rel="noopener noreferrer">{c}</a>
              ))}
            </div>
            <h1 className="font-heading text-3xl leading-[1.08] text-main md:text-5xl">{title}</h1>
            <p className="mt-3 text-xs text-muted">
              {tr('First reported')} {fmtDate(ev.first_seen)} · {plural(ev.article_count, 'source')}
              {ev.article_count > 1 && ` · ${tr('last update')} ${timeAgo(ev.last_seen)}`}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <a href={first.url} target="_blank" rel="noopener noreferrer" className="btn-ink">{tr('Read at {source}', { source: first.source_name })} <ExternalLink size={12} /></a>
          {onSave && <button onClick={() => onSave(ev)} className="btn-ink" aria-pressed={isSaved}>
            {isSaved ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}{isSaved ? tr('Saved') : tr('Save')}
          </button>}
          <ShareButton title={title} />
        </div>

        <section className="mt-8">
          <SectionTitle>{tr('Key facts')}</SectionTitle>
          <ul className="space-y-2 text-[15px] leading-relaxed text-main/85">
            {facts.map((p, i) => (
              <li key={i} className="flex gap-2"><span className="select-none text-accent/70">›</span><span>{p}</span></li>
            ))}
          </ul>
        </section>

        {ev.score_breakdown && (
          <section className="mt-8">
            <SectionTitle>{tr('Why impact {n}', { n: ev.max_impact })}</SectionTitle>
            <Breakdown b={ev.score_breakdown} />
          </section>
        )}

        <MarketReaction market={data.market} firstSeen={ev.first_seen} />

        <section className="mt-8">
          <SectionTitle>{tr('Coverage')} · {plural(ev.article_count, 'source')}</SectionTitle>
          <ol className="space-y-3 border-l border-base-border pl-4 text-sm">
            {ev.articles.map((a, i) => (
              <li key={a.id} className="relative">
                <span className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ${i === 0 ? 'bg-accent' : 'bg-base-border'}`} />
                <div className="text-xs text-muted">
                  <span className="text-main">{a.source_name}</span> · {fmtDate(a.published_at)}
                  {i > 0 && ` · ${gap(first.published_at, a.published_at)}`}
                </div>
                <a href={a.url} target="_blank" rel="noopener noreferrer" className="text-main/85 hover:text-accent">{a.title}</a>
                {a.meta?.hn_points && (
                  <a href={a.meta.discussion} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs text-accent-secondary">
                    ▲{a.meta.hn_points} · {tr('comments: {n}', { n: a.meta.hn_comments })}
                  </a>
                )}
              </li>
            ))}
          </ol>
        </section>

        {ev.entities.length > 0 && (
          <section className="mt-8">
            <SectionTitle>{tr('Companies and technologies')}</SectionTitle>
            <div className="flex flex-wrap gap-1.5">
              {ev.entities.map((e) => <Link key={e} to={companyPath(e)} className="chip">{e}</Link>)}
            </div>
          </section>
        )}
      </article>

      {related.length > 0 && (
        <section className="mt-10">
          <SectionTitle>{tr('Related events')}</SectionTitle>
          <div className="space-y-4">
            {related.map((e) => (
              <EventCard key={e.id} event={e} lang={lang} isSaved={saved.some((s) => s.id === e.id)} onSave={onSave} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default EventPage;
