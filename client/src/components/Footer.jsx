import Link from './Link';
import { supportReady } from '../lib/support';
import { FestiveToggle } from './Festive';
import { greetedYear } from '../lib/festive';

const Footer = ({ onReplayIntro, festive, lang }) => (
  <footer className="mt-16 lg:mt-24 border-t border-base-border">
    <div className="container mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[11px] uppercase text-muted" style={{ letterSpacing: '0.14em' }}>
      <span>defrag · {festive?.on ? (lang === 'uk' ? `з новим ${greetedYear()} роком!` : `happy new year ${greetedYear()}!`) : 'tech news, untangled'}</span>
      <nav className="flex flex-wrap gap-x-5 gap-y-1 max-lg:[&>*]:py-2" aria-label="Footer">
        <Link to="/directory" className="hover:text-main">Directory</Link>
        <Link to="/picks" className="hover:text-main">Picks</Link>
        <Link to="/markets" className="hover:text-main">Markets</Link>
        {supportReady && <Link to="/support" className="hover:text-main">Support</Link>}
        <Link to="/privacy" className="hover:text-main">Privacy</Link>
        <a href="/feed.xml" className="hover:text-main">RSS</a>
        <a href="https://github.com/YehorHmyria/defrag.wtf" target="_blank" rel="noopener noreferrer" className="hover:text-main">GitHub</a>
        <button onClick={onReplayIntro} className="uppercase hover:text-main" style={{ letterSpacing: 'inherit' }}>Intro</button>
        {festive && <FestiveToggle {...festive} className="inline-flex items-center gap-1.5 uppercase tracking-[inherit] hover:text-main [&>svg]:h-3 [&>svg]:w-3" />}
      </nav>
    </div>
  </footer>
);

export default Footer;
