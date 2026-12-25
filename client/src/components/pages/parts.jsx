import { useState } from 'react';
import { Share2, Check, ChevronRight } from 'lucide-react';
import Link from '../Link';
import { track } from '../../lib/analytics';
import { tr } from '../../lib/i18n';

/** "Feed › Companies › OpenAI": items with `to` are links, the last one is the current page. */
export const PageCrumbs = ({ items }) => (
  <nav className="mb-5 flex flex-wrap items-center gap-1 text-[11px] uppercase text-muted" style={{ letterSpacing: '0.14em' }} aria-label={tr('Breadcrumb')}>
    {items.map((it, i) => (
      <span key={i} className="flex items-center gap-1">
        {i > 0 && <ChevronRight size={11} aria-hidden="true" />}
        {it.to ? <Link to={it.to} className="hover:text-main">{it.label}</Link> : <span className="text-main" aria-current="page">{it.label}</span>}
      </span>
    ))}
  </nav>
);

export const SectionTitle = ({ children, className = '' }) => (
  <h2 className={`mb-3 text-[11px] uppercase text-muted ${className}`} style={{ letterSpacing: '0.14em' }}>{children}</h2>
);

/** Native share sheet where there is one (phones), otherwise copies the link (this page, or `url`). */
export const ShareButton = ({ title, url: target }) => {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = target ? new URL(target, window.location.origin).href : window.location.href.split('#')[0];
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        track('share_clicked', { method: 'native' });
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      track('share_clicked', { method: 'copy' });
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* share sheet closed or clipboard blocked */ }
  };
  return (
    <button onClick={share} className="btn-ink" aria-live="polite">
      {copied ? <Check size={12} /> : <Share2 size={12} />}{copied ? tr('Link copied') : tr('Share')}
    </button>
  );
};

const RANGES = [[7, '7D'], [30, '30D'], [60, '60D']];

export const RangeToggle = ({ days, setDays }) => (
  <div className="flex gap-1.5" role="group" aria-label={tr('Period')}>
    {RANGES.map(([d, label]) => (
      <button key={d} className={`chip ${days === d ? 'chip-on' : ''}`} aria-pressed={days === d} onClick={() => setDays(d)}>{tr(label)}</button>
    ))}
  </div>
);

export const NotFound = ({ title, text, children }) => (
  <div className="mx-auto max-w-2xl border border-dashed border-base-border px-6 py-16 text-center">
    <h1 className="font-heading text-3xl text-main">{title}</h1>
    <p className="mt-2 text-sm text-muted">{text}</p>
    <div className="mt-6 flex flex-wrap justify-center gap-2">
      {children}
      <Link to="/" className="chip">{tr('Back to the feed')}</Link>
    </div>
  </div>
);
