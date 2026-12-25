import { Search, Layers, CircleUser } from 'lucide-react';
import LogoMark from './LogoMark';
import ThemeToggle from './ThemeToggle';
import { SantaHat, FestiveToggle } from './Festive';
import Link from './Link';
import { tabsFor, hrefOf, onTabClick } from './nav';
import { LANGS, tr } from '../lib/i18n';
import SupportLink from './SupportLink';

// Ukrainian and Spanish names are longer: smaller letters keep ten sections and the tools in one row from 1024 px
const DENSITY = {
  en: 'px-1.5 text-[12px] tracking-[0.08em] xl:px-2 xl:tracking-[0.12em]',
  uk: 'px-1.5 text-[11px] tracking-normal xl:text-[12px] xl:tracking-[0.06em]',
  es: 'px-1 text-[11px] tracking-normal xl:px-1.5',
};

/** Section links; the active one is underlined along the bottom edge of the bar. */
const NavLinks = ({ lang, tab, member, setTab, savedCount, radarCount, className }) => (
  <nav className={className} aria-label={tr('Sections')}>
    {tabsFor(member).map((t) => {
      const count = t.id === 'saved' ? savedCount : t.id === 'radar' ? radarCount : 0;
      const on = tab === t.id;
      return (
        <a
          key={t.id}
          href={hrefOf(t)}
          onClick={onTabClick(setTab, t.id)}
          aria-current={on ? 'page' : undefined}
          className={`relative flex shrink-0 items-center gap-1.5 uppercase ${DENSITY[lang]} transition-colors ${on ? 'text-main' : 'text-muted hover:text-main'}`}
        >
          {tr(t.label)}
          {count > 0 && (
            <span className="min-w-[16px] rounded-full bg-accent px-1 text-center text-[10px] leading-4 text-primary" aria-label={`${count}`}>{count}</span>
          )}
          {on && <span className="absolute inset-x-1.5 bottom-0 h-[2px] bg-main" aria-hidden="true" />}
        </a>
      );
    })}
  </nav>
);

/** Short code on the chip; the browser's own list of languages opens on top of it. */
const LangSelect = ({ lang, setLang }) => (
  <label className="chip relative whitespace-nowrap focus-within:border-accent" title={tr('Language')}>
    {LANGS.find(([id]) => id === lang)[1]}
    <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={tr('Language')} className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0">
      {LANGS.map(([id, , name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
);

/**
 * Regular top bar: logo, section links, then search and settings on the right.
 * Below the lg breakpoint the section links are in BottomNav.
 */
const Header = ({ tab, setTab, onHome, onOpenSearch, onOpenStack, stackCount, lang, setLang, savedCount, radarCount, festive, member, account }) => (
  <header className="sticky top-0 z-40 border-b border-base-border bg-primary/95 backdrop-blur">
    <div className="container mx-auto flex h-14 max-w-6xl items-stretch gap-3 px-4">
      <button onClick={onHome} className="flex shrink-0 items-center gap-1.5 pr-1 sm:gap-2 sm:pr-2" aria-label={tr('Defrag home')}>
        <span className="relative"><LogoMark className="h-7 w-7" />{festive?.on && <SantaHat />}</span>
        <span className="font-heading text-[20px] font-semibold leading-none tracking-tight text-hot sm:text-[22px]">defrag</span>
      </button>

      <NavLinks lang={lang} member={member} tab={tab} setTab={setTab} savedCount={savedCount} radarCount={radarCount} className="hidden items-stretch lg:flex" />

      <div className="ml-auto flex items-center gap-1.5 text-xs sm:gap-2">
        <button
          onClick={onOpenSearch}
          className="flex h-10 items-center gap-2 border lg:h-8 border-base-border bg-secondary px-3 text-muted lg:px-2.5 transition-colors hover:border-accent hover:text-main"
          aria-label={tr('Search')}
          title={tr('Search (⌘K / Ctrl+K)')}
        >
          <Search size={13} />
          <span className="hidden text-[11px] uppercase sm:inline lg:hidden" style={{ letterSpacing: '0.14em' }}>{tr('Search')}</span>
        </button>
        {member && <button onClick={onOpenStack} className={`chip whitespace-nowrap ${stackCount ? 'chip-on' : ''}`} title={tr('Your stack: filter news by the technologies you use')} aria-label={tr('My stack')}>
          <Layers size={12} /> <span className="hidden xl:inline">{tr('stack')}</span><span className="hidden sm:inline lg:hidden">{tr('My stack')}</span>{stackCount ? <span className="hidden sm:inline lg:hidden xl:inline">{` · ${stackCount}`}</span> : null}
        </button>}
        {account.mode && (
          <Link to="/account" className={`chip whitespace-nowrap ${account.user ? 'chip-on' : ''}`} title={account.user ? tr('Your account') : tr('Sign in')} aria-label={account.user ? tr('Your account') : tr('Sign in')}>
            <CircleUser size={13} />{!account.user && <span className="hidden sm:inline lg:hidden xl:inline">{tr('Sign in')}</span>}
          </Link>
        )}
        <LangSelect lang={lang} setLang={setLang} />
        <ThemeToggle />
        <span className="hidden lg:block"><SupportLink place="header" iconOnly className="chip" /></span>
        {festive && <span className="hidden xl:block"><FestiveToggle {...festive} label={false} className={`chip ${festive.on ? 'chip-on' : ''}`} /></span>}
      </div>
    </div>
  </header>
);

export default Header;
