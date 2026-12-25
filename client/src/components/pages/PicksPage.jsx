import { useEffect, useMemo } from 'react';
import { ExternalLink, MessageSquare, Layers } from 'lucide-react';
import LoadingState from '../LoadingState';
import { getPicks } from '../../lib/api';
import { useAsync, usePageTitle, useSessionState } from '../../lib/hooks';
import { timeAgo } from '../../lib/format';
import { track } from '../../lib/analytics';
import { tr, localized, locale } from '../../lib/i18n';

const KINDS = [['ALL', 'All'], ['TOOL', 'Tools'], ['TIP', 'Tips'], ['UPDATE', 'Updates']];
const KIND_LABEL = { TOOL: 'Tool', TIP: 'Tip', UPDATE: 'Update' };
const SIGNAL = { showhn: (n) => `▲ ${tr('points: {n}', { n })}`, devto: (n) => `♥ ${tr('reactions: {n}', { n })}`, hf: (n) => `♡ ${tr('likes: {n}', { n: n.toLocaleString(locale()) })}` };

/** Which items of the user's stack an item is about (its tags, or the word in its title). */
function stackHits(item, stack) {
  if (!stack.length) return [];
  const tags = new Set(item.tags || []);
  const title = ` ${String(item.title).toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ')} `;
  return stack.filter((s) => tags.has(s) || title.includes(` ${s} `));
}

const Pick = ({ p, lang, hits, onOpen }) => {
  const text = localized(p, 'what', lang) || p.text;
  return (
    <li className="border-t border-base-border py-4 [overflow-wrap:anywhere]">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span className="chip">{tr(KIND_LABEL[p.kind] || p.kind)}</span>
        <span className="text-main">{p.source}</span>
        <span>· {timeAgo(p.publishedAt)}</span>
        {SIGNAL[p.sourceId] && p.signal > 0 && <span>· {SIGNAL[p.sourceId](p.signal)}</span>}
      </div>
      <a href={p.url} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(p, 'link')}
        className="group inline text-[17px] leading-snug text-main hover:text-accent">
        {p.title} <ExternalLink size={12} className="inline align-baseline opacity-50 group-hover:opacity-100" />
      </a>
      {text && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-main/75">{text}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {hits.map((h) => <span key={h} className="chip chip-on">{h}</span>)}
        {(p.tags || []).filter((t) => !hits.includes(t)).slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}
        {p.discussion && (
          <a href={p.discussion} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(p, 'discussion')}
            className="ml-1 inline-flex items-center gap-1 text-muted hover:text-main">
            <MessageSquare size={12} />{' '}{tr('Discussion')}
          </a>
        )}
      </div>
    </li>
  );
};

/** /picks: new tools, practical tips and updates for developers from seven curated sources. */
const PicksPage = ({ lang, stack, onOpenStack }) => {
  const [kind, setKind] = useSessionState('defrag_picks_kind', 'ALL');
  const [mine, setMine] = useSessionState('defrag_picks_mine', false);
  const { data, loading, error } = useAsync(() => getPicks(), []);
  usePageTitle(`${tr('Picks: new developer tools, tips and updates')} | Defrag`);
  useEffect(() => { track('picks_opened', { kind, mine }); }, [kind, mine]);

  const all = useMemo(() => (data?.items || []).map((p) => ({ p, hits: stackHits(p, stack) })), [data, stack]);
  const shown = all.filter(({ p, hits }) => (kind === 'ALL' || p.kind === kind) && (!mine || hits.length > 0));
  const count = (k) => all.filter(({ p }) => k === 'ALL' || p.kind === k).length;
  const onOpen = (p, where) => track('pick_opened', { source: p.source, kind: p.kind, where });

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-6">
        <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{tr('Picks')}</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted">
          {tr('New tools, practical tips and new features in tools you already use. From Show HN, Console.dev, Simon Willison, Lobsters, dev.to, Hugging Face and the GitHub Changelog, last 7 days, refreshed every 30 minutes.')}
        </p>
      </header>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {KINDS.map(([k, label]) => (
          <button key={k} className={`chip ${kind === k ? 'chip-on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {tr(label)}{data ? ` · ${count(k)}` : ''}
          </button>
        ))}
        {onOpenStack && <span className="mx-1 h-5 w-px bg-base-border" aria-hidden="true" />}
        {stack.length ? (
          <button className={`chip ${mine ? 'chip-on' : ''}`} aria-pressed={mine} onClick={() => setMine(!mine)}>
            <Layers size={12} />{' '}{tr('For my stack')}
          </button>
        ) : onOpenStack && (
          <button className="chip" onClick={onOpenStack}><Layers size={12} />{' '}{tr('Add your stack')}</button>
        )}
      </div>

      {loading && !data ? (
        <LoadingState rows={3} />
      ) : error ? (
        <div className="border border-dashed border-base-border py-16 text-center text-sm text-muted">{tr('Picks did not load. Try again in a minute.')}</div>
      ) : shown.length === 0 ? (
        <p className="py-12 text-sm text-muted">
          {mine ? tr('Nothing this week about your stack ({names}).', { names: stack.slice(0, 3).join(', ') + (stack.length > 3 ? '…' : '') }) : tr('Nothing here this week.')}
        </p>
      ) : (
        <ul className="border-b border-base-border">
          {shown.map(({ p, hits }) => <Pick key={p.id} p={p} lang={lang} hits={hits} onOpen={onOpen} />)}
        </ul>
      )}

      <p className="mt-6 text-xs text-muted">
        {tr('Links lead to other sites. Look at a tool and its source before you install it: a pick is a pointer, not a review.')}
        {data?.describing && ` ${tr('Short descriptions are being written for the newest items.')}`}
      </p>
    </div>
  );
};

export default PicksPage;
