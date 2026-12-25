import { useState, useEffect, useCallback } from 'react';
import Header from './components/Header';
import StatsStrip from './components/StatsStrip';
import FeedView from './components/FeedView';
import RadarView from './components/RadarView';
import GraphView from './components/GraphView';
import TrendsView from './components/TrendsView';
import AskView from './components/AskView';
import EventCard from './components/EventCard';
import StackDrawer from './components/StackDrawer';
import SearchModal from './components/SearchModal';
import Hero from './components/Hero';
import Splash from './components/Splash';
import DefragButton from './components/DefragButton';
import BottomNav from './components/BottomNav';
import { Snow, Garland } from './components/Festive';
import { isFestiveSeason } from './lib/festive';
import EventPage from './components/pages/EventPage';
import CompanyPage from './components/pages/CompanyPage';
import DirectoryPage from './components/pages/DirectoryPage';
import PrivacyPage from './components/pages/PrivacyPage';
import AccountPage from './components/pages/AccountPage';
import SupportPage from './components/pages/SupportPage';
import CoffeedPage from './components/pages/CoffeedPage';
import MarketsPage from './components/pages/MarketsPage';
import PicksPage from './components/pages/PicksPage';
import Footer from './components/Footer';
import { useRoute, navigate, langOfPath, pathInLang } from './lib/router';
import { track } from './lib/analytics';
import { useAccount } from './lib/account';
import { useLocalStorage, useSessionState, useAsync } from './lib/hooks';
import { getAlerts, getStats } from './lib/api';
import { ASK_ENABLED } from './components/nav';
import { normalizeSaved } from './lib/format';
import { setLanguage, tr } from './lib/i18n';

// Bottom-right force-defrag button: switched off, code kept.
const SHOW_FLOATING_TOOLS = false;

const NO_STACK = [];

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function App() {
  const route = useRoute();
  const onPage = route.name !== 'home';
  // The splash (scribble -> ring -> ASCII wipe) and the hero open the first visit to the home page;
  // after that the news comes first. The logo brings both back, the footer link plays only the splash.
  const [introSeen, setIntroSeen] = useLocalStorage('defrag_intro_seen', false);
  const [showHero, setShowHero] = useState(!introSeen);
  const [splash, setSplash] = useState(() => !onPage && !introSeen && !reducedMotion());
  useEffect(() => { if (!onPage) setIntroSeen(true); }, [onPage, setIntroSeen]);
  const endSplash = useCallback(() => setSplash(false), []);

  const [tab, setTab] = useState(() => {
    const id = window.location.hash.slice(1);
    return !id || (id === 'ask' && !ASK_ENABLED) ? 'feed' : id;
  });
  // The stack belongs to an account. A server without accounts keeps it in the browser, as before.
  const account = useAccount();
  const [localStack, setLocalStack] = useLocalStorage('defrag_stack', []);
  const hasStack = account.mode === false || Boolean(account.user);
  const stack = account.user?.stack || (account.mode === false ? localStack : NO_STACK);
  const setStack = (next) => {
    if (account.user) account.save({ stack: next });
    else setLocalStack(next);
    track('stack_updated', { count: next.length, stack: next.slice(0, 30) });
  };
  const [keptLang, setLang] = useLocalStorage('defrag_lang', 'en');
  // a /uk or /es address opens in its language (and stays so on the next pages)
  const lang = langOfPath(window.location.pathname) || keptLang;
  setLanguage(lang); // before the children render
  useEffect(() => { setLang(lang); document.documentElement.lang = lang; }, [lang, setLang]);
  const [savedRaw, setSaved] = useLocalStorage('defrag_saved_items', []);
  const saved = savedRaw.map(normalizeSaved);

  const [isSearchOpen, setSearchOpen] = useState(false);
  const [isStackOpen, setStackOpen] = useState(false);
  const [entity, setEntity] = useSessionState('defrag_feed_entity', null);

  const statsQ = useAsync(getStats, []);
  const radar = useAsync(() => (stack.length ? getAlerts({ stack }) : Promise.resolve({ alerts: [] })), [stack.join(',')]);

  // home tabs live in the hash (/#graph); replaceState keeps "back" for leaving pages, not for tab clicks
  useEffect(() => {
    if (onPage) return;
    const inPath = langOfPath(window.location.pathname);
    const home = inPath ? `/${inPath}` : '/';
    const want = tab === 'feed' ? home : `/#${tab}`;
    if (window.location.pathname + window.location.hash !== want) window.history.replaceState(null, '', want);
    track('tab_viewed', { tab });
  }, [tab, onPage]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setSearchOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleSave = useCallback((event) => {
    track('save_toggled', { event_id: event.id, saved: !saved.some((s) => s.id === event.id) });
    setSaved((prev) => {
      const list = prev.map(normalizeSaved);
      return list.some((s) => s.id === event.id) ? list.filter((s) => s.id !== event.id) : [event, ...list];
    });
  }, [setSaved, saved]);

  /** Header links: home tabs switch in place (leaving a page first); "directory" is a page. */
  // New Year decorations: only in season, and the visitor can turn them off
  const [festiveOn, setFestiveOn] = useLocalStorage('defrag_festive', true);
  const [inSeason] = useState(() => isFestiveSeason());
  const festive = inSeason
    ? { on: festiveOn, onToggle: () => { setFestiveOn(!festiveOn); track('festive_toggled', { on: !festiveOn }); } }
    : null;

  const switchLang = (l) => {
    setLang(l);
    track('lang_switched', { lang: l });
    // the language in the address wins over the kept one, so it has to follow the choice
    window.history.replaceState(null, '', pathInLang(window.location.pathname, l) + window.location.search + window.location.hash);
  };

  const goTab = (id) => {
    if (id === 'directory' || id === 'coffeed' || id === 'markets' || id === 'picks') return navigate(`/${id}`);
    setTab(id);
    if (onPage) navigate(id === 'feed' ? '/' : `/#${id}`);
  };
  const openStack = hasStack ? () => setStackOpen(true) : null; // null: pages leave out their stack parts
  const goHome = () => {
    goTab('feed');
    setShowHero(true);
    window.scrollTo(0, 0);
    if (!reducedMotion()) setSplash(true); // a click or Enter skips it
  };
  const openEntity = (name) => {
    setEntity(name);
    setTab('feed');
    if (onPage) navigate('/');
  };
  const activeTab = route.name === 'home' ? tab
    : route.name === 'company' || route.name === 'directory' ? 'directory'
    : route.name === 'coffeed' ? 'coffeed'
    : route.name === 'markets' ? 'markets'
    : route.name === 'picks' ? 'picks' : null;

  return (
    <div className="min-h-screen pb-[calc(3.5rem+env(safe-area-inset-bottom))] font-mono lg:pb-0 selection:bg-accent selection:text-black">
      {festive?.on && <Snow />}
      {splash && <Splash onDone={endSplash} />}
      <Header
          tab={activeTab} setTab={goTab} onHome={goHome} lang={lang} setLang={switchLang}
          onOpenSearch={() => setSearchOpen(true)} onOpenStack={openStack} hasStack={hasStack} account={account}
          stackCount={stack.length} savedCount={saved.length} radarCount={radar.data?.alerts?.length || 0} festive={festive}
      />
      {festive?.on && <Garland />}

      {!onPage && tab === 'feed' && showHero && (
        <Hero
          stats={statsQ.data}
          onEnter={() => document.getElementById('feed-start')?.scrollIntoView({ behavior: 'smooth' })}
        />
      )}

      <div className="container mx-auto px-4 max-w-6xl">
        <main className="mt-5 lg:mt-8" id="feed-start">
          {route.name === 'event' && <EventPage key={route.id} id={route.id} lang={lang} saved={saved} onSave={toggleSave} />}
          {route.name === 'company' && (
            <CompanyPage key={route.slug} slug={route.slug} lang={lang} saved={saved} onSave={toggleSave} onShowInFeed={openEntity} />
          )}
          {route.name === 'directory' && <DirectoryPage />}
          {route.name === 'privacy' && <PrivacyPage />}
          {route.name === 'account' && <AccountPage lang={lang} account={account} localStack={localStack} setStack={setStack} />}
          {route.name === 'support' && <SupportPage lang={lang} />}
          {route.name === 'markets' && <MarketsPage lang={lang} />}
          {route.name === 'picks' && <PicksPage lang={lang} stack={stack} onOpenStack={openStack} />}
          {route.name === 'coffeed' && (
            <CoffeedPage key={route.date || 'today'} date={route.date} lang={lang} stack={stack} saved={saved} onSave={toggleSave} onOpenStack={openStack} />
          )}
          {!onPage && tab === 'feed' && (
            <>
              <StatsStrip stats={statsQ.data} />
              <FeedView stack={stack} hasStack={hasStack} lang={lang} saved={saved} onSave={toggleSave} entity={entity} setEntity={setEntity} />
            </>
          )}
          {!onPage && tab === 'radar' && (
            <RadarView radar={radar} stack={stack} lang={lang} saved={saved} onSave={toggleSave} onOpenStack={openStack || (() => navigate('/account'))} signedOut={!hasStack} />
          )}
          {!onPage && tab === 'graph' && <GraphView lang={lang} saved={saved} onSave={toggleSave} onOpenEntity={openEntity} />}
          {!onPage && tab === 'trends' && <TrendsView />}
          {!onPage && ASK_ENABLED && tab === 'ask' && <AskView />}
          {!onPage && tab === 'saved' && (
            saved.length === 0 ? (
              <div className="text-center py-24 text-muted border border-dashed border-base-border">{tr('Nothing saved yet. Use “save” on any event.')}</div>
            ) : (
              <div className="space-y-4">
                {saved.map((e) => <EventCard key={e.id} event={e} lang={lang} isSaved onSave={toggleSave} />)}
              </div>
            )
          )}
        </main>
      </div>
      <Footer accounts={Boolean(account.mode)} festive={festive} lang={lang} onReplayIntro={() => { window.scrollTo(0, 0); setSplash(true); }} />
      <BottomNav hasStack={hasStack} tab={activeTab} setTab={goTab} savedCount={saved.length} radarCount={radar.data?.alerts?.length || 0} festive={festive} />

      <SearchModal lang={lang} isOpen={isSearchOpen} onClose={() => setSearchOpen(false)} />
      <StackDrawer synced={Boolean(account.user)} isOpen={isStackOpen && hasStack} onClose={() => setStackOpen(false)} stack={stack} setStack={setStack} />
      {SHOW_FLOATING_TOOLS && (
        <DefragButton onDefragComplete={() => window.location.reload()} />
      )}
    </div>
  );
}

export default App;
