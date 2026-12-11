import { buildScribble } from '../lib/scribble';

/**
 * Ring path in a 64x64 box: the same coiled loops the hero thread ends in
 * (buildScribble().order), sampled every 5th point.
 */
export const RING_PATH = (() => {
  const { order } = buildScribble(11);
  const C = 32, R = 26.5;
  return order
    .filter((_, i) => i % 5 === 0)
    .map(([x, y], i) => `${i ? 'L' : 'M'}${(C + x * R).toFixed(1)} ${(C + y * R).toFixed(1)}`)
    .join('');
})();

/**
 * Defrag mark: the hero's ring with a red "d" in the middle (the full word is unreadable at icon size).
 * Default colours are for the dark nav pill; public/favicon.svg is the same mark on paper.
 */
const LogoMark = ({ className = 'h-8 w-8', title = 'Defrag', ring = '#f1eee7', letter = '#e5484d' }) => (
  <svg className={className} viewBox="0 0 64 64" fill="none" role="img" aria-label={title}>
    <path d={RING_PATH} stroke={ring} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.9" />
    <text x="32" y="44" textAnchor="middle" fill={letter} fontFamily="var(--font-heading)" fontWeight="600" fontSize="34" letterSpacing="-1">d</text>
  </svg>
);

export default LogoMark;
