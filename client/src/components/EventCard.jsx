import { useState } from 'react';
import { CircleHelp, ExternalLink, ChevronDown, Bookmark, BookmarkCheck, ShieldAlert } from 'lucide-react';
import ImpactMeter from './ImpactMeter';
import Link from './Link';
import CredibilityBadge from './CredibilityBadge';
import { timeAgo, gap, bullets, typeLabel, hotTypes } from '../lib/format';
import { eventPath, companyPath, hasEventPage } from '../lib/slug';
import { tr, plural, localized } from '../lib/i18n';

const BREAKDOWN_LABELS = {
  base: 'Event type base', technical_detail: 'Technical detail', audience: 'Audience size',
  confirmed: 'Official / confirmed', cve: 'CVE referenced', version: 'Version mentioned', hype: 'Hype language',
};

export const Breakdown = ({ b }) => (
  <div className="mt-3 border border-dashed border-base-border p-3 text-xs space-y-1 animate-[fadeIn_0.15s_ease-out]">
    <div className="text-muted tracking-widest mb-1">{tr('WHY {n}?', { n: b.total })} ({typeLabel(b.type)})</div>
    {Object.entries(BREAKDOWN_LABELS).map(([k, label]) =>
      b[k] ? (
        <div key={k} className="flex justify-between">
          <span className="text-muted">{tr(label)}</span>
          <span className={b[k] > 0 ? 'text-accent' : 'text-hot'}>{k === 'base' ? b[k] : b[k] > 0 ? `+${b[k]}` : b[k]}</span>
        </div>
      ) : null
    )}
  </div>
);

const EventCard = ({ event, lang = 'en', isHero = false, isSaved, onSave, onTag }) => {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState(false);
  const title = localized(event, 'title', lang);
  const summary = bullets(localized(event, 'summary', lang));
  const first = event.articles[0];
  const multi = event.article_count > 1;
  const hot = hotTypes.has(event.event_type);

  return (
    <article className={`card-dedsec flex gap-4 ${isHero ? 'border-accent/50' : ''}`}>
      <div className="hidden sm:block pt-1"><ImpactMeter score={event.max_impact} /></div>

      <div className="min-w-0 flex-1">
        {/* meta row */}
        <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted">
          <span className="sm:hidden font-heading text-xl text-accent leading-none">{event.max_impact}</span>
          {event.event_type && (
            <span className={`chip ${hot ? 'border-hot/60 text-hot' : ''}`}>
              {hot && <ShieldAlert size={11} />}
              {typeLabel(event.event_type)}
            </span>
          )}
          <button className="chip" onClick={() => onTag?.(event.short_tag)} title={tr('Filter by tag')}>#{event.short_tag}</button>
          <CredibilityBadge credibility={event.credibility} />
          {event.articles.some((a) => a.meta?.mock) && <span className="chip border-dashed" title={tr('Demo data, not real news')}>DEMO</span>}
          <span>{timeAgo(event.first_seen)}</span>
          {event.cve_ids?.slice(0, 2).map((c) => (
            <a key={c} className="chip border-hot/60 text-hot" href={`https://nvd.nist.gov/vuln/detail/${c}`} target="_blank" rel="noopener noreferrer">{c}</a>
          ))}
        </div>
        {event.score_breakdown && (
          <button onClick={() => setWhy(!why)} className={`-mr-3 -mt-3 flex h-10 w-10 shrink-0 items-center justify-center hover:text-accent ${why ? 'text-accent' : 'text-muted'}`}
            aria-expanded={why} aria-label={tr('why this score?')} title={tr('why this score?')}>
            <CircleHelp size={16} />
          </button>
        )}
        </div>
        {why && event.score_breakdown && <div className="mb-4"><Breakdown b={event.score_breakdown} /></div>}

        {/* title */}
        <h3 className={`font-heading leading-[1.1] text-main mb-3 ${isHero ? 'text-4xl md:text-5xl' : 'text-2xl'}`}>
          {hasEventPage(event)
            ? <Link to={eventPath(event)} className="hover:text-accent transition-colors">{title}</Link>
            : <a href={first.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent transition-colors">{title}</a>}
        </h3>

        {/* facts */}
        <ul className={`space-y-1.5 text-main/80 ${isHero ? 'text-base' : 'text-sm'}`}>
          {summary.map((p, i) => (
            <li key={i} className="flex gap-2"><span className="text-accent/70 select-none">›</span><span>{p}</span></li>
          ))}
        </ul>

        {/* entities + matched stack */}
        {(event.entities.length > 0 || event.matched?.length > 0) && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {event.matched?.map((m) => (
              <span key={m} className="chip chip-on" title={tr('In your stack')}>★ {m}</span>
            ))}
            {event.entities.filter((e) => !event.matched?.includes(e.toLowerCase())).map((e) => (
              <Link key={e} to={companyPath(e)} className="chip" title={tr('{name}: all news', { name: e })}>{e}</Link>
            ))}
          </div>
        )}

        {/* coverage timeline */}
        {open && (
          <ol className="mt-4 border-l border-base-border pl-4 space-y-2 text-xs animate-[fadeIn_0.15s_ease-out]">
            {event.articles.map((a, i) => (
              <li key={a.id} className="relative">
                <span className={`absolute -left-[21px] top-1 h-2 w-2 rounded-full ${i === 0 ? 'bg-accent' : 'bg-base-border'}`} />
                <a href={a.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
                  <span className="text-main">{a.source_name}</span>
                  <span className="text-muted"> · {gap(first.published_at, a.published_at)} · {a.title}</span>
                </a>
                {a.meta?.hn_points && (
                  <a href={a.meta.discussion} target="_blank" rel="noopener noreferrer" className="ml-2 text-accent-secondary">
                    ▲{a.meta.hn_points} · {tr('comments: {n}', { n: a.meta.hn_comments })}
                  </a>
                )}
              </li>
            ))}
          </ol>
        )}

        {/* footer */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4 text-muted">
            <button onClick={() => setOpen(!open)} className="flex items-center gap-1 hover:text-accent" aria-expanded={open}>
              <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
              {multi ? `${plural(event.article_count, 'source')} · ${tr('timeline')}` : first.source_name}
            </button>
          </div>
          <div className="flex items-center gap-3">
            {onSave && <button onClick={() => onSave(event)} className={`flex items-center gap-1 ${isSaved ? 'text-accent' : 'text-muted hover:text-accent'}`} aria-pressed={isSaved}>
              {isSaved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}{isSaved ? tr('saved') : tr('save')}
            </button>}
            <a href={first.url} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-accent" aria-label={tr('Open source')}><ExternalLink size={14} /></a>
          </div>
        </div>
      </div>
    </article>
  );
};

export default EventCard;
