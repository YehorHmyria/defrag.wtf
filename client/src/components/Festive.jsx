import { useEffect, useRef } from 'react';
import { Snowflake } from 'lucide-react';
import { tr } from '../lib/i18n';

const FLAKES = ['·', '·', '*', '+', '❄'];

/** Quiet snow made of text characters. It falls behind the cards, so it never covers what you read. */
export const Snow = () => {
  const ref = useRef(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, raf = 0, last = 0, color = '', flakes = [];

    const make = (y) => {
      const depth = Math.random();
      return { x: Math.random() * w, y, size: 10 + depth * 10, speed: 14 + depth * 26, sway: Math.random() * 6.28, alpha: 0.25 + depth * 0.4, ch: FLAKES[Math.floor(Math.random() * FLAKES.length)] };
    };
    const readColor = () => { color = getComputedStyle(document.documentElement).getPropertyValue('--text-muted-rgb').trim().replace(/ /g, ','); };
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      // a phone's address bar hiding changes only the height: keep the flakes where they are
      const refill = window.innerWidth !== w;
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (refill) flakes = Array.from({ length: Math.min(70, Math.round(w / 16)) }, () => make(Math.random() * h));
    };
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return; // 30 frames a second are enough
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      flakes.forEach((f, i) => {
        f.y += f.speed * dt;
        f.sway += dt * 0.8;
        if (f.y > h + 20) flakes[i] = f = make(-20);
        ctx.font = `${f.size}px monospace`;
        ctx.fillStyle = `rgba(${color},${f.alpha})`;
        ctx.fillText(f.ch, f.x + Math.sin(f.sway) * 12, f.y);
      });
    };

    readColor();
    resize();
    const theme = new MutationObserver(readColor);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', resize);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); theme.disconnect(); window.removeEventListener('resize', resize); };
  }, []);

  return <canvas ref={ref} className="pointer-events-none fixed inset-0 -z-10 h-full w-full" aria-hidden="true" />;
};

const BULBS = ['#b91c1c', '#d6a878', '#3f7d58', '#4a6fa5'];
const SPAN = 120; // one swag of the wire, in px

/** String of lights under the header. It scrolls away with the page. */
export const Garland = () => (
  <div className="pointer-events-none relative z-10 h-0" aria-hidden="true">
    <svg className="absolute inset-x-0 top-0 h-[22px] w-full">
      <defs>
        <pattern id="garland" width={SPAN} height="22" patternUnits="userSpaceOnUse">
          <path d={`M0 0 Q ${SPAN / 2} 18 ${SPAN} 0`} fill="none" stroke="rgb(var(--text-muted-rgb))" strokeWidth="1" />
          {[15, 45, 75, 105].map((x, i) => {
            const t = x / SPAN;
            const y = 36 * t * (1 - t); // the point of the curve above
            return <ellipse key={x} className="garland-bulb" style={{ animationDelay: `${i * 0.7}s` }} cx={x} cy={y + 5} rx="3" ry="4.5" fill={BULBS[i]} />;
          })}
        </pattern>
      </defs>
      <rect width="100%" height="22" fill="url(#garland)" />
    </svg>
  </div>
);

/** Small hat on the logo. The parent must be positioned. */
export const SantaHat = () => (
  <svg viewBox="0 0 24 18" className="pointer-events-none absolute -left-[5px] -top-[7px] h-[14px] w-[19px] -rotate-[18deg]" aria-hidden="true">
    <path d="M4 13 C5 5 11 1 20 5 C17 6 17 9 18 13 Z" fill="#b91c1c" />
    <rect x="2" y="12" width="18" height="4.5" rx="2.2" fill="#fdfcfa" stroke="#a3a2a0" strokeWidth=".7" />
    <circle cx="20.5" cy="5.5" r="2.6" fill="#fdfcfa" stroke="#a3a2a0" strokeWidth=".7" />
  </svg>
);

/** On/off button; the look comes from the place it is used in. */
export const FestiveToggle = ({ on, onToggle, className = '', label = true }) => (
  <button onClick={onToggle} aria-pressed={on} aria-label={tr('New Year decorations')} title={on ? tr('Turn off New Year decorations') : tr('Turn on New Year decorations')} className={className}>
    <Snowflake size={label ? 16 : 13} />{label && <span>{tr(on ? 'Decorations: on' : 'Decorations: off')}</span>}
  </button>
);
