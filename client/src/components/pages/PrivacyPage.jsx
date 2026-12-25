import { useState } from 'react';
import { PageCrumbs, SectionTitle } from './parts';
import { usePageTitle } from '../../lib/hooks';
import { isOptedOut, setOptOut, browserSaysNo } from '../../lib/analytics';

const CONTACT_URL = 'https://github.com/YehorHmyria/defrag.wtf/issues';
const UPDATED = '12 December 2026';

const Block = ({ title, children }) => (
  <section className="mt-8">
    <SectionTitle>{title}</SectionTitle>
    <div className="space-y-3 text-[15px] leading-relaxed text-main/85">{children}</div>
  </section>
);

/** Analytics on/off switch; Do Not Track or GPC in the browser turns it off with no way to override here. */
const AnalyticsChoice = () => {
  const [off, setOff] = useState(isOptedOut);
  const blocked = browserSaysNo();
  const flip = () => { setOptOut(!off); setOff(!off); };
  const status = blocked ? 'Off: your browser sends Do Not Track or Global Privacy Control.' : off ? 'Off for this browser.' : 'On.';
  return (
    <div className="card-dedsec mt-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <div className="font-heading text-xl text-main">Usage analytics</div>
        <p className="mt-1 text-sm text-muted" aria-live="polite">{status}</p>
      </div>
      {!blocked && (
        <button className="btn-ink" onClick={flip} aria-pressed={!off}>
          {off ? 'Turn analytics on' : "Don't track me"}
        </button>
      )}
    </div>
  );
};

const PrivacyPage = () => {
  usePageTitle('Privacy | Defrag');
  return (
    <div className="mx-auto max-w-3xl">
      <PageCrumbs items={[{ to: '/', label: 'Feed' }, { label: 'Privacy' }]} />
      <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">Privacy</h1>
      <p className="mt-3 text-sm text-muted">Short version: no accounts, no ads, no cookies. We count how the site is used so we can make it better, and you can switch that off. Last updated {UPDATED}.</p>

      <AnalyticsChoice />

      <Block title="What we collect">
        <p>
          We use <a className="underline hover:text-accent" href="https://posthog.com" target="_blank" rel="noopener noreferrer">PostHog</a>,
          hosted in the EU, to see how Defrag is used: which pages and events are opened, which filters and features are used,
          which sources people click through to, and recordings of how pages are used (clicks and scrolling). Everything typed
          into fields is hidden in those recordings.
        </p>
        <p>
          PostHog receives your IP address and browser details with each request, which it uses to estimate your country and
          device type. We don't ask for your name or email, and we don't link this data to you.
        </p>
      </Block>

      <Block title="Questions you ask">
        <p>
          A question typed into Ask is sent to our server and to Groq, the AI provider that writes the answer from Defrag sources.
          We don't store questions, and their text is not sent to analytics: we only count whether a question got an answer.
        </p>
      </Block>

      <Block title="What stays in your browser">
        <p>
          Defrag keeps your theme, language, decorations switch, stack, saved events and your analytics choice in your browser's local storage, and
          the state of open pages (filters, the map view, the last answer) in session storage. The pages you opened are also kept
          for reading offline, for up to 7 days. None of it is sent to us. Clearing
          your browser data removes it. We don't set cookies, and PostHog stores nothing on your device.
        </p>
      </Block>

      <Block title="What we don't do">
        <p>No advertising, no selling or sharing data for marketing, no tracking across other sites.</p>
      </Block>

      <Block title="Your choices and rights">
        <p>
          Use the switch above to turn analytics off for this browser; a Do Not Track or Global Privacy Control signal does the
          same automatically. If you're in the EU or UK you can ask what data exists about your visits, or ask for it to be
          deleted, by opening an issue on <a className="underline hover:text-accent" href={CONTACT_URL} target="_blank" rel="noopener noreferrer">GitHub</a>.
          Since we don't know who you are, include roughly when you visited and from which country.
        </p>
      </Block>
    </div>
  );
};

export default PrivacyPage;
