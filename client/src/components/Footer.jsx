import Link from './Link';
import { supportReady } from '../lib/support';
import { FestiveToggle } from './Festive';
import { greetedYear } from '../lib/festive';
import { tr } from '../lib/i18n';

const Footer = ({ onReplayIntro, festive, lang, accounts }) => (
  <footer className="mt-16 lg:mt-24 border-t border-base-border">
    <div className="container mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[11px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>
      <span>defrag · {festive?.on ? tr('happy new year {year}!', { year: greetedYear() }) : tr('tech news, untangled')}</span>
      <nav className="flex flex-wrap gap-x-5 gap-y-1 max-lg:[&>*]:py-2" aria-label="Footer">
        {accounts && <Link to="/account" className="hover:text-main">{tr('Newsletter')}</Link>}
        <Link to="/directory" className="hover:text-main">{tr('Directory')}</Link>
        <Link to="/picks" className="hover:text-main">{tr('Picks')}</Link>
        <Link to="/markets" className="hover:text-main">{tr('Markets')}</Link>
        {supportReady && <Link to="/support" className="hover:text-main">{tr('Support')}</Link>}
        <Link to="/privacy" className="hover:text-main">{tr('Privacy')}</Link>
        <a href={lang === 'en' ? '/feed.xml' : `/${lang}/feed.xml`} className="hover:text-main">RSS</a>
        <a href="https://github.com/YehorHmyria/defrag.wtf" target="_blank" rel="noopener noreferrer" className="hover:text-main">GitHub</a>
        <button onClick={onReplayIntro} className="uppercase hover:text-main" style={{ letterSpacing: 'inherit' }}>{tr('Intro')}</button>
        {festive && <FestiveToggle {...festive} className="inline-flex items-center gap-1.5 uppercase tracking-[inherit] hover:text-main [&>svg]:h-3 [&>svg]:w-3" />}
      </nav>
    </div>
  </footer>
);

export default Footer;
