import { ExternalLink, Bookmark, BookmarkCheck } from 'lucide-react';
import CredibilityBadge from './CredibilityBadge';
import Link from './Link';
import { eventPath, companyPath, hasEventPage } from '../lib/slug';
import { timeAgo, bullets, typeLabel } from '../lib/format';
import { tr, plural, localized } from '../lib/i18n';

/** "Ticket" card for the top event: notches + dashed divider (Knowledge Hub card). Sits on a dark band. */
const TicketCard = ({ event, index = 1, lang, isSaved, onSave }) => {
  const title = localized(event, 'title', lang);
  const summary = bullets(localized(event, 'summary', lang));
  const first = event.articles[0];

  return (
    <article className="paper-card relative grid md:grid-cols-[1.15fr_1fr] rounded-[14px] overflow-visible">
      {/* left: label row + headline */}
      <div className="flex flex-col justify-between gap-4 p-5 md:min-h-[260px] md:gap-10 sm:p-9">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] uppercase text-muted" style={{ letterSpacing: '0.34px' }}>
          <span>{tr('Event')} {String(index).padStart(3, '0')}</span>
          <span>{timeAgo(event.first_seen)} · {plural(event.article_count, 'source')}</span>
        </div>
        <h3 className="font-heading text-3xl sm:text-4xl lg:text-5xl leading-[1.05] text-main">
          {hasEventPage(event)
            ? <Link to={eventPath(event)} className="hover:text-accent transition-colors">{title}</Link>
            : <a href={first.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent transition-colors">{title}</a>}
        </h3>
      </div>

      {/* right: summary + actions, separated by a dashed line with notches */}
      <div className="relative flex flex-col justify-between gap-8 border-t border-dashed border-base-border md:border-t-0 md:border-l p-5 sm:p-9">
        <span className="hidden md:block absolute -left-3 -top-3 h-6 w-6 rounded-full bg-[#232323]" aria-hidden="true" />
        <span className="hidden md:block absolute -left-3 -bottom-3 h-6 w-6 rounded-full bg-[#232323]" aria-hidden="true" />
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            {event.event_type && <span className="chip">{typeLabel(event.event_type)}</span>}
            <CredibilityBadge credibility={event.credibility} />
            {event.articles.some((a) => a.meta?.mock) && <span className="chip border-dashed" title={tr('Demo data, not real news')}>DEMO</span>}
            {event.entities.slice(0, 3).map((e) => (
              <Link key={e} to={companyPath(e)} className="chip">{e}</Link>
            ))}
          </div>
          <ul className="space-y-2 text-[15px] leading-snug text-muted">
            {summary.map((p, i) => <li key={i} className="flex gap-2"><span className="text-accent">›</span><span>{p}</span></li>)}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={first.url} target="_blank" rel="noopener noreferrer" className="btn-ink">{tr('Read')}{' '}<ExternalLink size={12} /></a>
          {onSave && <button onClick={() => onSave(event)} className="btn-ink" aria-pressed={isSaved}>
            {isSaved ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}{isSaved ? tr('Saved') : tr('Save')}
          </button>}
          <span className="ml-auto text-[11px] uppercase text-muted" style={{ letterSpacing: '0.34px' }}>
            {[...new Set(event.articles.map((a) => a.source_name))].slice(0, 3).join(' · ')}
          </span>
        </div>
      </div>
    </article>
  );
};

export default TicketCard;
