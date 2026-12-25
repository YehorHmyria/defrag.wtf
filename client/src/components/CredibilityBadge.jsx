import { tr, plural } from '../lib/i18n';
const COLOR = { high: 'text-accent border-accent/60', medium: 'text-accent-secondary border-accent-secondary/60', low: 'text-hot border-hot/60' };

const CredibilityBadge = ({ credibility }) => {
  if (!credibility) return null;
  const { score, level, factors } = credibility;
  const tip = `${plural(factors.sources, 'source')}, ${tr('avg trust {n}', { n: factors.avg_trust })}${factors.primary_source ? `, ${tr('primary source')}` : ''}`;
  return (
    <span className={`chip ${COLOR[level]}`} title={`${tr('Credibility')}: ${tip}`}>
      {tr('CRED')} {score} · {tr(level.toUpperCase())}
    </span>
  );
};

export default CredibilityBadge;
