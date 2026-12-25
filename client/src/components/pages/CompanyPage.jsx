import { useState, useEffect } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import Link from '../Link';
import EventCard from '../EventCard';
import LoadingState from '../LoadingState';
import { PageCrumbs, SectionTitle, ShareButton, NotFound, RangeToggle } from './parts';
import { getEntity } from '../../lib/api';
import { useAsync, usePageTitle, useSessionState } from '../../lib/hooks';
import { timeAgo, typeLabel, kindLabel } from '../../lib/format';
import { track } from '../../lib/analytics';
import { tr, plural, locale } from '../../lib/i18n';

const fmtDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Events per day as bars; a day without news is a thin baseline. */
const Activity = ({ activity }) => {
  const max = Math.max(1, ...activity.map((a) => a.count));
  const total = activity.reduce((n, a) => n + a.count, 0);
  return (
    <figure>
      <div className="flex h-28 items-end gap-[2px]" role="img" aria-label={`${plural(total, 'event')}, ${plural(activity.length, 'day')}, ${tr('peak {n} / day', { n: max })}`}>
        {activity.map((a) => (
          <div key={a.day} className="group relative flex h-full flex-1 items-end" title={`${fmtDay(a.day)}: ${plural(a.count, 'event')}`}>
            <div
              className={`w-full ${a.count ? 'bg-accent group-hover:bg-hot' : 'bg-base-border'}`}
              style={{ height: a.count ? `${Math.max(6, (a.count / max) * 100)}%` : '2px' }}
            />
          </div>
        ))}
      </div>
      <figcaption className="mt-1.5 flex justify-between text-[10px] uppercase text-muted" style={{ letterSpacing: '0.1em' }}>
        <span>{fmtDay(activity[0].day)}</span>
        <span>{tr('peak {n} / day', { n: max })}</span>
        <span>{fmtDay(activity[activity.length - 1].day)}</span>
      </figcaption>
    </figure>
  );
};

const Stat = ({ label, value }) => (
  <div className="border border-base-border px-4 py-3">
    <div className="font-heading text-2xl leading-none text-main">{value}</div>
    <div className="mt-1.5 text-[10px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>{label}</div>
  </div>
);

/** A company or technology at /company/<slug>: activity, focus areas, related names and all its events. */
const CompanyPage = ({ slug, lang, saved, onSave, onShowInFeed }) => {
  const [days, setDays] = useSessionState('defrag_company_days', 30);
  const [focus, setFocus] = useState(null);
  const { data, loading, error } = useAsync(() => getEntity(slug, days), [slug, days]);
  usePageTitle(data ? `${tr('{name} news', { name: data.name })} | Defrag` : null);
  useEffect(() => {
    if (data) track('company_opened', { slug: data.slug, kind: data.type, events: data.count, days: data.days });
  }, [data]);

  if (loading) return <LoadingState rows={3} />;
  if (error || !data) {
    const missing = error?.response?.status === 404;
    return (
      <NotFound
        title={missing ? tr('No recent news') : tr('Could not load this page')}
        text={missing ? tr('Nothing in Defrag mentions “{name}” in this period ({period}).', { name: slug, period: plural(days, 'day') }) : tr('Check your connection and reload the page.')}
      >
        {missing && days < 60 && <button className="chip" onClick={() => setDays(60)}>{tr('Look at 60 days')}</button>}
        <Link to="/directory" className="chip">{tr('Directory')}</Link>
      </NotFound>
    );
  }

  const shown = focus ? data.events.filter((e) => (e.event_type || 'OTHER') === focus) : data.events;
  const isSaved = (e) => saved.some((s) => s.id === e.id);

  return (
    <div>
      <PageCrumbs items={[{ to: '/', label: tr('Feed') }, { to: '/directory', label: tr('Directory') }, { label: data.name }]} />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <span className="chip mb-3">{kindLabel(data.type)}</span>
          <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{data.name}</h1>
          <p className="mt-3 max-w-xl text-sm text-muted">
            {tr('Every Defrag event that mentions {name} ({period}), merged across sources and scored for impact.', { name: data.name, period: plural(data.days, 'day') })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ink" onClick={() => onShowInFeed(data.name)}>{tr('Filter the feed')}{' '}<ArrowUpRight size={12} /></button>
          <ShareButton title={`${tr('{name} news', { name: data.name })} | Defrag`} />
        </div>
      </header>

      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={`${tr('Events')} · ${tr(`${data.days}D`)}`} value={data.count} />
        <Stat label={tr('Peak impact')} value={data.impact} />
        <Stat label={tr('Last mention')} value={timeAgo(data.last_seen)} />
        <Stat label={tr('Related names')} value={data.related.length} />
      </div>

      <section className="card-dedsec mt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <SectionTitle className="mb-0">{tr('Activity · events per day')}</SectionTitle>
          <RangeToggle days={days} setDays={(d) => { setFocus(null); setDays(d); }} />
        </div>
        <Activity activity={data.activity} />
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="order-2 lg:order-1">
          <div className="mb-3 flex items-center justify-between gap-3">
            <SectionTitle className="mb-0">{plural(shown.length, 'event')}{focus ? ` · ${typeLabel(focus)}` : ''}</SectionTitle>
            {focus && <button className="chip" onClick={() => setFocus(null)}>{tr('All types')}{' '}<X size={11} /></button>}
          </div>
          <div className="space-y-4">
            {shown.map((e) => <EventCard key={e.id} event={e} lang={lang} isSaved={isSaved(e)} onSave={onSave} />)}
          </div>
          {data.count > data.events.length && (
            <p className="mt-4 text-xs text-muted">{tr('Showing the newest: {n} of {total}.', { n: data.events.length, total: data.count })}</p>
          )}
        </section>

        <aside className="order-1 space-y-8 lg:order-2 lg:sticky lg:top-24 lg:self-start">
          {data.types.length > 0 && (
            <section>
              <SectionTitle>{tr('Focus areas')}</SectionTitle>
              <div className="flex flex-wrap gap-1.5">
                {data.types.map((t) => (
                  <button key={t.type} className={`chip ${focus === t.type ? 'chip-on' : ''}`} aria-pressed={focus === t.type}
                    onClick={() => setFocus(focus === t.type ? null : t.type)}>
                    {typeLabel(t.type)} · {t.count}
                  </button>
                ))}
              </div>
            </section>
          )}
          {data.related.length > 0 && (
            <section>
              <SectionTitle>{tr('Often mentioned with')}</SectionTitle>
              <ul className="space-y-1.5 text-sm">
                {data.related.map((r) => (
                  <li key={r.slug} className="flex items-baseline justify-between gap-3">
                    <Link to={`/company/${r.slug}`} className="truncate text-main hover:text-accent">{r.name}</Link>
                    <span className="shrink-0 text-xs text-muted">{tr('shared: {n}', { n: r.count })}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};

export default CompanyPage;
