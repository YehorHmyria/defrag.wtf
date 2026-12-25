import { useState } from 'react';
import { PageCrumbs, SectionTitle } from './parts';
import { usePageTitle } from '../../lib/hooks';
import { isOptedOut, setOptOut, browserSaysNo } from '../../lib/analytics';
import { tr, rich, locale } from '../../lib/i18n';
import { ASK_ENABLED } from '../nav';

const CONTACT_URL = 'https://github.com/YehorHmyria/defrag.wtf/issues';
const UPDATED = '2026-12-25';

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
  const status = blocked ? tr('Off: your browser sends Do Not Track or Global Privacy Control.') : off ? tr('Off for this browser.') : tr('On.');
  return (
    <div className="card-dedsec mt-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <div className="font-heading text-xl text-main">{tr('Usage analytics')}</div>
        <p className="mt-1 text-sm text-muted" aria-live="polite">{status}</p>
      </div>
      {!blocked && (
        <button className="btn-ink" onClick={flip} aria-pressed={!off}>
          {off ? tr('Turn analytics on') : tr('Don\'t track me')}
        </button>
      )}
    </div>
  );
};

const PrivacyPage = () => {
  usePageTitle(`${tr('Privacy')} | Defrag`);
  return (
    <div className="mx-auto max-w-3xl">
      <PageCrumbs items={[{ to: '/', label: tr('Feed') }, { label: tr('Privacy') }]} />
      <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{tr('Privacy')}</h1>
      <p className="mt-3 text-sm text-muted">{tr('Short version: no accounts, no ads, no cookies. We count how the site is used so we can make it better, and you can switch that off. Last updated {date}.', { date: new Date(UPDATED).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) })}</p>

      <AnalyticsChoice />

      <Block title={tr('What we collect')}>
        <p>
          {rich('We use {posthog}, hosted in the EU, to see how Defrag is used: which pages and events are opened, which filters and features are used, which sources people click through to, and recordings of how pages are used (clicks and scrolling). Everything typed into fields is hidden in those recordings.', {
            posthog: <a key="posthog" className="underline hover:text-accent" href="https://posthog.com" target="_blank" rel="noopener noreferrer">PostHog</a>,
          })}
        </p>
        <p>{tr('PostHog receives your IP address and browser details with each request, which it uses to estimate your country and device type. It does not get the email of your account, and we don\'t link this data to you.')}</p>
      </Block>

      {ASK_ENABLED && <Block title={tr('Questions you ask')}>
        <p>{tr('A question typed into Ask is sent to our server and to Groq, the AI provider that writes the answer from Defrag sources. We don\'t store questions, and their text is not sent to analytics: we only count whether a question got an answer.')}</p>
      </Block>}

      <Block title={tr('Your account and newsletter')}>
        <p>{tr('An account is optional. We keep your email, language, topics, newsletter choice and the time you switched the newsletter on, in our database at Supabase. Emails are sent by Resend, which gets your address and the text of the email. We never see a password: you sign in with a code.')}</p>
        <p>{tr('Every newsletter has an unsubscribe link. “Delete account” on the account page erases all of it at once.')}</p>
      </Block>

      <Block title={tr('What stays in your browser')}>
        <p>{tr('Defrag keeps your theme, language, decorations switch, saved events and your analytics choice in your browser\'s local storage, and the state of open pages (filters, the map view, the last answer) in session storage. The pages you opened are also kept for reading offline, for up to 7 days. None of it is sent to us. Clearing your browser data removes it. PostHog stores nothing on your device; the only cookie we set keeps you signed in, if you have an account.')}</p>
      </Block>

      <Block title={tr('What we don\'t do')}>
        <p>{tr('No advertising, no selling or sharing data for marketing, no tracking across other sites.')}</p>
      </Block>

      <Block title={tr('Your choices and rights')}>
        <p>
          {rich('Use the switch above to turn analytics off for this browser; a Do Not Track or Global Privacy Control signal does the same automatically. If you\'re in the EU or UK you can ask what data exists about your visits, or ask for it to be deleted, by opening an issue on {github}. Since we don\'t know who you are, include roughly when you visited and from which country.', {
            github: <a key="github" className="underline hover:text-accent" href={CONTACT_URL} target="_blank" rel="noopener noreferrer">GitHub</a>,
          })}
        </p>
      </Block>
    </div>
  );
};

export default PrivacyPage;
