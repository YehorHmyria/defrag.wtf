import { tr } from './i18n.js';
/** Shared wording and colors for market moves after news (see server/marketstats.js). */
export const BIG_Z = 2;

export const moveColor = (m) => {
  if (!m || m.z === null || m.z === undefined) return 'var(--mkt-flat)';
  if (m.z <= -BIG_Z) return 'var(--mkt-down)';
  if (m.z >= BIG_Z) return 'var(--mkt-up)';
  return 'var(--mkt-flat)';
};

export const pct = (x) => (x === null || x === undefined ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}%`);
export const arrow = (x) => (x > 0 ? '▲' : x < 0 ? '▼' : '•');

/** "3.4× the usual 4h move" / "within the usual range" / "" (no baseline); short: "3.4× usual" / "usual range". */
export const vsUsual = (m, short = false) => {
  if (!m || m.z === null || m.z === undefined) return '';
  const k = Math.abs(m.z);
  if (k < 1) return tr(short ? 'usual range' : 'within the usual range');
  return short ? tr('{k}× usual', { k: k.toFixed(1) }) : tr('{k}× the usual {h} move', { k: k.toFixed(1), h: horizonLabel(m) });
};

/** A move's horizon as the server labels it ("4 h", "1 day"); bare hours for older data. */
export const horizonLabel = (m) => tr(m?.label || `${m?.h ?? m} h`);

export const money = (x) =>
  x >= 1000 ? `$${Math.round(x).toLocaleString('en-US')}` : `$${x.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
