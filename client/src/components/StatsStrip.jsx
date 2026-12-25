import Ledger from './Ledger';
import { timeAgo } from '../lib/format';
import { tr } from '../lib/i18n';

const Cell = ({ label, value, hot }) => (
  <div className="border-r border-dashed border-base-border px-2 py-2 last:border-r-0 sm:px-4 sm:py-3">
    <div className={`font-heading text-2xl leading-none sm:text-4xl tabular-nums ${hot ? 'text-accent' : 'text-main'}`}>{value ?? '–'}</div>
    <div className="mt-1 text-[10px] uppercase leading-tight text-muted sm:mt-2 sm:tracking-[0.18em]">{label}</div>
  </div>
);

const StatsStrip = ({ stats: s }) => (
  <Ledger className="mb-5 sm:mb-8" >
    <div className="flex justify-between border-b border-dashed border-base-border px-4 py-2 text-[10px] tracking-[0.18em] text-muted uppercase">
      <span>{tr('Ledger · last 24h')}</span>
      <span>{s?.running ? tr('syncing…') : s?.last_ingest ? tr('synced {ago}', { ago: timeAgo(s.last_ingest) }) : ''}</span>
    </div>
    <div className="grid grid-cols-4">
      <Cell label={tr('Events')} value={s?.events_24h} />
      <Cell label={tr('High signal')} value={s?.signal_24h} hot />
      <Cell label={tr('Merged')} value={s ? s.articles_24h - s.events_24h : null} />
      <Cell label={tr('Sources')} value={s ? `${s.sources_active}/${s.sources_total}` : null} />
    </div>
  </Ledger>
);

export default StatsStrip;
