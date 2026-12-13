import { Search, Layers } from 'lucide-react';
import LogoMark from './LogoMark';
import ThemeToggle from './ThemeToggle';

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'coffeed', label: 'Coffeed', href: '/coffeed' },
  { id: 'picks', label: 'Picks', href: '/picks' },
  { id: 'radar', label: 'Radar' },
  { id: 'graph', label: 'Graph' },
  { id: 'trends', label: 'Trends' },
  { id: 'ask', label: 'Ask' },
  { id: 'saved', label: 'Saved' },
  { id: 'companies', label: 'Companies', href: '/companies' },
  { id: 'markets', label: 'Markets', href: '/markets' },
];

const hrefOf = (t) => t.href || (t.id === 'feed' ? '/' : `/#${t.id}`);

/** Section links; the active one is underlined along the bottom edge of the bar. */
const NavLinks = ({ tab, setTab, savedCount, radarCount, className }) => (
  <nav className={className} aria-label="Sections">
    {TABS.map((t) => {
      const count = t.id === 'saved' ? savedCount : t.id === 'radar' ? radarCount : 0;
      const on = tab === t.id;
      return (
        <a
          key={t.id}
          href={hrefOf(t)}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            setTab(t.id);
          }}
          aria-current={on ? 'page' : undefined}
          className={`relative flex shrink-0 items-center gap-1.5 px-3 lg:px-1.5 xl:px-2 text-[12px] uppercase tracking-[0.14em] lg:tracking-[0.08em] xl:tracking-[0.12em] transition-colors ${on ? 'text-main' : 'text-muted hover:text-main'}`}
        >
          {t.label}
          {count > 0 && (
            <span className="min-w-[16px] rounded-full bg-accent px-1 text-center text-[10px] leading-4 text-primary" aria-label={`${count}`}>{count}</span>
          )}
          {on && <span className="absolute inset-x-3 bottom-0 h-[2px] bg-main lg:inset-x-1.5 xl:inset-x-2" aria-hidden="true" />}
        </a>
      );
    })}
  </nav>
);

/**
 * Regular top bar: logo, section links, then search and settings on the right.
 * Below the lg breakpoint the section links move to a second, horizontally scrollable row.
 */
const Header = ({ tab, setTab, onOpenSearch, onOpenStack, stackCount, lang, setLang, savedCount, radarCount }) => (
  <header className="sticky top-0 z-40 border-b border-base-border bg-primary/95 backdrop-blur">
    <div className="container mx-auto flex h-14 max-w-6xl items-stretch gap-3 px-4">
      <button onClick={() => setTab('feed')} className="flex shrink-0 items-center gap-1.5 pr-1 sm:gap-2 sm:pr-2" aria-label="Defrag home">
        <LogoMark className="h-7 w-7" />
        <span className="font-heading text-[20px] font-semibold leading-none tracking-tight text-hot sm:text-[22px]">defrag</span>
      </button>

      <NavLinks tab={tab} setTab={setTab} savedCount={savedCount} radarCount={radarCount} className="hidden items-stretch lg:flex" />

      <div className="ml-auto flex items-center gap-1.5 text-xs sm:gap-2">
        <button
          onClick={onOpenSearch}
          className="flex h-8 items-center gap-2 border border-base-border bg-secondary px-2.5 text-muted transition-colors hover:border-accent hover:text-main"
          aria-label="Search (Ctrl+K)"
          title="Search (⌘K / Ctrl+K)"
        >
          <Search size={13} />
          <span className="hidden text-[11px] uppercase sm:inline lg:hidden" style={{ letterSpacing: '0.14em' }}>Search</span>
        </button>
        <button onClick={onOpenStack} className={`chip whitespace-nowrap ${stackCount ? 'chip-on' : ''}`} title="Your stack: filter news by the technologies you use">
          <Layers size={12} /> <span className="hidden sm:inline lg:hidden">My </span>stack{stackCount ? <span className="hidden sm:inline lg:hidden xl:inline">{` · ${stackCount}`}</span> : null}
        </button>
        <button onClick={() => setLang(lang === 'en' ? 'uk' : 'en')} className="chip whitespace-nowrap" title="Summary language">{lang === 'en' ? 'EN' : 'UA'}</button>
        <ThemeToggle />
      </div>
    </div>

    <NavLinks tab={tab} setTab={setTab} savedCount={savedCount} radarCount={radarCount}
      className="scroll-x flex h-10 items-stretch border-t border-base-border px-2 lg:hidden" />
  </header>
);

export default Header;
