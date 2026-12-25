import { useEffect, useRef, useState } from 'react';
import { Newspaper, Coffee, Sparkles, MessageCircleQuestion, Menu, X, Radar, Share2, TrendingUp, Bookmark, Building2, CandlestickChart, Download } from 'lucide-react';
import { tabsFor, hrefOf, onTabClick } from './nav';
import { useInstallMode, promptInstall } from '../lib/install';
import { track } from '../lib/analytics';
import { FestiveToggle } from './Festive';
import { tr } from '../lib/i18n';
import SupportLink from './SupportLink';

const ICONS = {
  feed: Newspaper, coffeed: Coffee, picks: Sparkles, ask: MessageCircleQuestion,
  radar: Radar, graph: Share2, trends: TrendingUp, saved: Bookmark, directory: Building2, markets: CandlestickChart,
};

const Count = ({ n, className = '' }) => (n > 0
  ? <span className={`min-w-[16px] rounded-full bg-accent px-1 text-center text-[10px] leading-4 text-primary ${className}`}>{n}</span>
  : null);

/** Phone and tablet navigation: four main sections and "More", which opens a sheet with the others. */
const BottomNav = ({ tab, setTab, savedCount, radarCount, festive, member }) => {
  const tabs = tabsFor(member);
  const main = tabs.filter((t) => t.main);
  const more = tabs.filter((t) => !t.main);
  const [open, setOpen] = useState(false);
  const [iosSteps, setIosSteps] = useState(false);
  const install = useInstallMode();
  const moreRef = useRef(null);
  const sheetRef = useRef(null);
  const counts = { saved: savedCount, radar: radarCount };
  const inMore = more.some((t) => t.id === tab);

  useEffect(() => {
    if (!open) return undefined;
    sheetRef.current?.querySelector('a, button')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); moreRef.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const go = (id) => { setOpen(false); setTab(id); window.scrollTo(0, 0); };
  const onInstall = async () => {
    if (install === 'ios') return setIosSteps((s) => !s);
    const outcome = await promptInstall();
    track('install_prompt', { outcome });
    return setOpen(false);
  };

  const item = 'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] uppercase tracking-[0.06em]';

  return (
    <div className="lg:hidden">
      {open && <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-base-border bg-primary" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {open && (
          <div ref={sheetRef} id="more-sections" className="border-b border-base-border p-3">
            <nav className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={tr('More sections')}>
              {more.map((t) => {
                const Icon = ICONS[t.id];
                return (
                  <a key={t.id} href={hrefOf(t)} onClick={onTabClick(go, t.id)} aria-current={tab === t.id ? 'page' : undefined}
                    className={`flex h-12 items-center gap-3 border px-3 text-[12px] uppercase tracking-[0.08em] ${tab === t.id ? 'border-main text-main' : 'border-base-border text-muted'}`}>
                    <Icon size={16} /> {tr(t.label)} <Count n={counts[t.id]} className="ml-auto" />
                  </a>
                );
              })}
            </nav>
            <SupportLink place="menu" size={16} onClick={() => setOpen(false)}
              className="mt-2 flex h-12 w-full items-center gap-3 border border-base-border px-3 text-[12px] uppercase tracking-[0.08em] text-muted" />
            {festive && (
              <FestiveToggle {...festive} className="mt-2 flex h-12 w-full items-center gap-3 border border-base-border px-3 text-[12px] uppercase tracking-[0.08em] text-muted" />
            )}
            {install && (
              <button onClick={onInstall} aria-expanded={install === 'ios' ? iosSteps : undefined}
                className="mt-2 flex h-12 w-full items-center gap-3 bg-[#232323] px-3 text-[12px] uppercase tracking-[0.08em] text-white">
                <Download size={16} />{' '}{tr('Install the app')}
              </button>
            )}
            {install === 'ios' && iosSteps && (
              <p className="mt-2 text-xs leading-relaxed text-muted">{tr('In Safari, tap Share, then “Add to Home Screen”.')}</p>
            )}
          </div>
        )}
        <nav className="mx-auto flex h-14 max-w-xl" aria-label={tr('Main sections')}>
          {main.map((t) => {
            const Icon = ICONS[t.id];
            const on = tab === t.id && !open;
            return (
              <a key={t.id} href={hrefOf(t)} onClick={onTabClick(go, t.id)} aria-current={tab === t.id ? 'page' : undefined}
                className={`${item} ${on ? 'text-main' : 'text-muted'}`}>
                {on && <span className="absolute inset-x-4 top-0 h-[2px] bg-main" aria-hidden="true" />}
                <Icon size={19} strokeWidth={on ? 2.2 : 1.7} /> {tr(t.label)}
              </a>
            );
          })}
          <button ref={moreRef} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="more-sections"
            className={`${item} ${open || inMore ? 'text-main' : 'text-muted'}`}>
            {(open || inMore) && <span className="absolute inset-x-4 top-0 h-[2px] bg-main" aria-hidden="true" />}
            {open ? <X size={19} /> : <Menu size={19} />} {tr('More')}
            {!open && radarCount > 0 && <span className="absolute right-[28%] top-2 h-2 w-2 rounded-full bg-accent" aria-label={tr('Radar alerts: {n}', { n: radarCount })} />}
          </button>
        </nav>
      </div>
    </div>
  );
};

export default BottomNav;
