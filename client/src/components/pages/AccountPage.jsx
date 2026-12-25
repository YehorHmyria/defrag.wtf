import { useState } from 'react';
import { ExternalLink, LogOut } from 'lucide-react';
import { PageCrumbs, SectionTitle } from './parts';
import Link from '../Link';
import LoadingState from '../LoadingState';
import StackEditor from '../StackEditor';
import { getEntities, requestCode, verifyCode } from '../../lib/api';
import { useAsync, usePageTitle } from '../../lib/hooks';
import { TYPE_LABELS, typeLabel } from '../../lib/format';
import { LANGS, tr } from '../../lib/i18n';
import { track } from '../../lib/analytics';

const TYPES = Object.keys(TYPE_LABELS).filter((t) => t !== 'OTHER');
const field = 'min-w-0 flex-1 border border-base-border bg-secondary px-3 py-2 text-base outline-none focus:border-accent';

/** The server answers in English; its phrases are in the dictionary. */
const messageOf = (err) => tr(err.response?.data?.error || 'Something went wrong. Try again in a minute.');

/** `local`: the stack and saved news this browser already had; they move into the account. */
const SignIn = ({ lang, account, local, onMoved }) => {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null); // { demoCode? }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (work) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (err) { setError(messageOf(err)); } finally { setBusy(false); }
  };
  const ask = (e) => {
    e.preventDefault();
    run(async () => { setSent(await requestCode({ email, lang })); setCode(''); });
  };
  const enter = (e) => {
    e.preventDefault();
    run(async () => {
      const { user, isNew } = await verifyCode({ email, code, lang, ...local });
      track(isNew ? 'account_created' : 'signed_in');
      onMoved(user.saved);
      account.setUser(user);
    });
  };

  return (
    <div className="card-dedsec max-w-xl">
      {!sent ? (
        <form onSubmit={ask}>
          <label htmlFor="account-email" className="mb-2 block text-sm text-main">{tr('Your email')}</label>
          <div className="flex flex-wrap gap-2">
            <input id="account-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={field} />
            <button className="btn-ink" disabled={busy}>{tr('Get a code')}</button>
          </div>
          <p className="mt-3 text-xs text-muted">{tr('We send a six-digit code: no password needed. A new email creates an account.')}</p>
        </form>
      ) : (
        <form onSubmit={enter}>
          <label htmlFor="account-code" className="mb-2 block text-sm text-main">
            {sent.demoCode ? tr('Test site: no email is sent. Your code is {code}', { code: sent.demoCode }) : <>{tr('The code is in the email we sent to')} <span className="ph-no-capture">{email}</span></>}
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="account-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus value={code}
              onChange={(e) => setCode(e.target.value)} placeholder="000000" className={`${field} tracking-[0.3em]`} />
            <button className="btn-ink" disabled={busy}>{tr('Sign in')}</button>
          </div>
          <button type="button" className="mt-3 text-xs text-muted underline hover:text-main" onClick={() => { setSent(null); setError(null); }}>{tr('Another email or a new code')}</button>
        </form>
      )}
      {error && <p className="mt-3 text-sm text-hot" role="alert">{error}</p>}
      <p className="mt-4 text-xs text-muted"><Link to="/privacy" className="underline hover:text-main">{tr('What we keep and how to delete it')}</Link></p>
    </div>
  );
};

const Cabinet = ({ account, setStack }) => {
  const { user, save } = account;
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(null);
  const names = useAsync(() => getEntities({ days: 7, limit: 40 }), []);
  const popular = names.loading ? null : (names.data?.entities || []).filter((e) => e.type !== 'PERSON').map((e) => e.name);
  const attempt = (work) => () => work().catch((err) => setFailed(messageOf(err)));
  const flip = (t) => save({ types: user.types.includes(t) ? user.types.filter((x) => x !== t) : [...user.types, t] });
  const setDigest = (digest) => { save({ digest }); track('newsletter_set', { digest }); };

  return (
    <div className="max-w-3xl">
      <div className="card-dedsec flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 break-all text-sm text-main ph-no-capture">{user.email}</span>
        <button className="chip" onClick={attempt(account.signOut)}><LogOut size={12} /> {tr('Sign out')}</button>
      </div>
      {(account.error || failed) && <p className="mt-3 text-sm text-hot" role="alert">{failed || tr('Your last change was not saved. Try again.')}</p>}

      <section className="mt-10">
        <SectionTitle>{tr('My stack')}</SectionTitle>
        <p className="mb-4 text-sm text-muted">{tr('Companies and technologies you follow. News about them comes first in the feed, in Radar, in Coffeed and in your newsletter.')}</p>
        <StackEditor stack={user.stack} setStack={setStack} suggestions={popular} />
      </section>

      <section className="mt-10">
        <SectionTitle>{tr('Newsletter')}</SectionTitle>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Newsletter')}>
          {[['off', tr('Off')], ['daily', tr('Every morning')], ['weekly', tr('Mondays')]].map(([id, label]) => (
            <button key={id} className={`chip ${user.digest === id ? 'chip-on' : ''}`} aria-pressed={user.digest === id} onClick={() => setDigest(id)}>{label}</button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">
          {user.digest === 'off' ? tr('Choose how often you want the news by email.') : tr('It goes to your email around 04:15 UTC. Every issue has an unsubscribe link.')}
        </p>

        <h3 className="mb-2 mt-6 text-sm text-main">{tr('Kinds of news to include')}</h3>
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((t) => (
            <button key={t} className={`chip ${user.types.includes(t) ? 'chip-on' : ''}`} aria-pressed={user.types.includes(t)} onClick={() => flip(t)}>{typeLabel(t)}</button>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">{tr('Besides your topics, each issue has the main news of the day or week.')}</p>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-muted">
            {tr('Email language')}
            <select value={user.lang} onChange={(e) => save({ lang: e.target.value })} className="border border-base-border bg-primary px-2 py-2 text-base text-main sm:text-sm">
              {LANGS.map(([id, , name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <a className="chip" href={`/api/account/preview?kind=${user.digest === 'weekly' ? 'weekly' : 'daily'}`} target="_blank" rel="noopener"><ExternalLink size={12} /> {tr('See today\'s email')}</a>
        </div>
      </section>

      <section className="mt-12 border-t border-base-border pt-6">
        {!confirming ? (
          <button className="text-xs text-hot hover:underline" onClick={() => setConfirming(true)}>{tr('Delete account')}</button>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>{tr('Delete your email, topics, saved news and newsletter for good?')}</span>
            <button className="chip" onClick={attempt(account.remove)}>{tr('Yes, delete')}</button>
            <button className="chip" onClick={() => setConfirming(false)}>{tr('Cancel')}</button>
          </div>
        )}
      </section>
    </div>
  );
};

/** /account: sign in with a code from an email; then topics and the newsletter. */
const AccountPage = ({ lang, account, local, onMoved, setStack }) => {
  usePageTitle(`${tr('Your account')} | Defrag`);
  const { mode, user, ready } = account;
  return (
    <div>
      <PageCrumbs items={[{ to: '/', label: tr('Feed') }, { label: tr('Your account') }]} />
      <header className="mb-6">
        <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{user ? tr('Your account') : tr('Your own tech news')}</h1>
        {!user && <p className="mt-3 max-w-xl text-sm text-muted">{tr('Choose the companies and technologies you care about: their news comes first on the site, and by email every morning or once a week.')}</p>}
      </header>
      {user ? <Cabinet account={account} setStack={setStack} />
        : mode ? <SignIn lang={lang} account={account} local={local} onMoved={onMoved} />
        : ready ? <p className="border border-dashed border-base-border py-16 text-center text-sm text-muted">{tr('Accounts are not available right now.')}</p>
        : <LoadingState rows={1} />}
    </div>
  );
};

export default AccountPage;
