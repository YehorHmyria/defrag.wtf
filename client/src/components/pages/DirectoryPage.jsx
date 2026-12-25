import { useMemo } from 'react';
import { Search } from 'lucide-react';
import Link from '../Link';
import LoadingState from '../LoadingState';
import { PageCrumbs, RangeToggle } from './parts';
import { getEntities } from '../../lib/api';
import { useAsync, usePageTitle, useSessionState } from '../../lib/hooks';
import { timeAgo, kindLabel } from '../../lib/format';
import { tr } from '../../lib/i18n';

const KINDS = [['', 'All'], ['COMPANY', 'Companies'], ['PRODUCT', 'Products'], ['TECH', 'Technologies'], ['PERSON', 'People']];

/** /directory: companies, products, technologies and people ranked by the number of events that mention them. */
const DirectoryPage = () => {
  const [days, setDays] = useSessionState('defrag_directory_days', 30);
  const [kind, setKind] = useSessionState('defrag_directory_kind', '');
  const [q, setQ] = useSessionState('defrag_directory_q', '');
  const { data, loading, error } = useAsync(() => getEntities({ days, limit: 200, type: kind || undefined }), [days, kind]);
  usePageTitle(`${tr('Directory: who and what is in the tech news')} | Defrag`);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = data?.entities || [];
    return needle ? all.filter((e) => e.name.toLowerCase().includes(needle)) : all;
  }, [data, q]);
  const top = list[0]?.count || 1;

  return (
    <div>
      <PageCrumbs items={[{ to: '/', label: tr('Feed') }, { label: tr('Directory') }]} />
      <header className="mb-6">
        <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{tr('Directory')}</h1>
        <p className="mt-3 max-w-xl text-sm text-muted">
          {tr('Who and what is in the tech news right now: companies, products, technologies and people ranked by how many events mention them.')}
        </p>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Kind')}>
          {KINDS.map(([id, label]) => (
            <button key={id || 'all'} className={`chip ${kind === id ? 'chip-on' : ''}`} aria-pressed={kind === id} onClick={() => setKind(id)}>{tr(label)}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <label className="flex h-8 items-center gap-2 border border-base-border bg-secondary px-2.5 text-xs text-muted focus-within:border-accent">
            <Search size={13} aria-hidden="true" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Find a name')} aria-label={tr('Find a name')}
              className="w-36 bg-transparent text-main outline-none placeholder:text-muted" />
          </label>
          <RangeToggle days={days} setDays={setDays} />
        </div>
      </div>

      {loading ? (
        <LoadingState rows={3} />
      ) : error ? (
        <div className="border border-dashed border-base-border py-16 text-center text-sm text-muted">{tr('Could not load the ranking. Reload the page to try again.')}</div>
      ) : list.length === 0 ? (
        <div className="border border-dashed border-base-border py-16 text-center text-sm text-muted">{q ? tr('Nothing matches “{q}”.', { q }) : tr('No mentions in this period.')}</div>
      ) : (
        <div className="border border-base-border">
          <div className="hidden grid-cols-[3rem_minmax(0,1fr)_7rem_minmax(0,12rem)_5rem_6rem] gap-3 border-b border-base-border px-4 py-2 text-[10px] uppercase text-muted md:grid" style={{ letterSpacing: '0.14em' }}>
            <span>#</span><span>{tr('Name')}</span><span>{tr('Kind')}</span><span>{tr('Events')}</span><span className="text-right">{tr('Peak')}</span><span className="text-right">{tr('Last')}</span>
          </div>
          <ol>
            {list.map((e) => (
              <li key={e.slug} className="border-b border-base-border last:border-b-0">
                <Link to={`/company/${e.slug}`}
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary md:grid-cols-[3rem_minmax(0,1fr)_7rem_minmax(0,12rem)_5rem_6rem]">
                  <span className="font-heading text-lg leading-none text-muted">{e.rank}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-main">{e.name}</span>
                    <span className="text-[11px] text-muted md:hidden">{kindLabel(e.type)} · {tr('peak {n}', { n: e.impact })} · {timeAgo(e.last_seen)}</span>
                  </span>
                  <span className="hidden text-xs text-muted md:block">{kindLabel(e.type)}</span>
                  <span className="flex items-center gap-2">
                    <span className="hidden h-1.5 flex-1 bg-base-border md:block" aria-hidden="true">
                      <span className="block h-full bg-accent" style={{ width: `${(e.count / top) * 100}%` }} />
                    </span>
                    <span className="w-8 text-right font-heading text-lg leading-none text-main">{e.count}</span>
                  </span>
                  <span className={`hidden text-right text-sm md:block ${e.impact >= 85 ? 'text-hot' : 'text-main'}`}>{e.impact}</span>
                  <span className="hidden text-right text-xs text-muted md:block">{timeAgo(e.last_seen)}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};

export default DirectoryPage;
