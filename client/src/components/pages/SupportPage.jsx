import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { PageCrumbs, SectionTitle, ShareButton } from './parts';
import { usePageTitle } from '../../lib/hooks';
import { track } from '../../lib/analytics';
import { SUPPORT_METHODS, supportReady } from '../../lib/support';

const REPO = 'https://github.com/YehorHmyria/defrag.wtf';

const TEXT = {
  en: {
    crumb: 'Support', title: 'Say thanks',
    lead: 'Defrag is free, has no ads and is made by one person, Yehor. If it saves you time, you can help keep it running.',
    money: 'Send a tip',
    safe: 'A tip is voluntary and unlocks nothing: everyone gets the same Defrag. Payment happens in the bank or payment service; Defrag never sees your card.',
    copy: 'Copy', copied: 'Copied', open: 'Open',
    uses: 'What it pays for', usesText: 'Hosting, the domain and the AI model that writes the summaries. A bigger model limit means more articles a day.',
    free: 'Free ways to help', freeText: 'Send Defrag to a colleague, report a mistake or suggest a source.',
    issue: 'Report or suggest',
  },
  uk: {
    crumb: 'Подяка', title: 'Подякувати',
    lead: 'Defrag безкоштовний, без реклами, і робить його одна людина, Єгор. Якщо він економить вам час, можете допомогти йому працювати далі.',
    money: 'Надіслати подяку',
    safe: 'Подяка добровільна й нічого не відкриває: Defrag однаковий для всіх. Оплата проходить у банку чи платіжному сервісі, Defrag не бачить вашої картки.',
    copy: 'Копіювати', copied: 'Скопійовано', open: 'Відкрити',
    uses: 'На що йдуть гроші', usesText: 'Хостинг, домен і модель ШІ, яка пише підсумки. Більший ліміт моделі означає більше статей на день.',
    free: 'Допомогти безкоштовно', freeText: 'Надішліть Defrag колезі, повідомте про помилку або запропонуйте джерело.',
    issue: 'Повідомити чи запропонувати',
  },
};

const Method = ({ m, t, lang }) => {
  const [copied, setCopied] = useState(false);
  const note = (lang === 'uk' && m.note_uk) || m.note;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(m.copy);
      track('support_clicked', { method: m.id });
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked: the text is on the page and can be selected */ }
  };
  return (
    <li className="card-dedsec flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="font-heading text-xl text-main">{m.label}</div>
        {m.copy && <code className="mt-1 block select-all break-all text-sm text-main/85">{m.copy}</code>}
        {note && <p className="mt-1 text-sm text-muted">{note}</p>}
      </div>
      {m.href ? (
        <a className="btn-ink" href={m.href} target="_blank" rel="noopener noreferrer" onClick={() => track('support_clicked', { method: m.id })}>
          {t.open} <ExternalLink size={12} />
        </a>
      ) : (
        <button className="btn-ink" onClick={copy} aria-live="polite">
          {copied ? <Check size={12} /> : <Copy size={12} />}{copied ? t.copied : t.copy}
        </button>
      )}
    </li>
  );
};

const SupportPage = ({ lang }) => {
  const t = TEXT[lang] || TEXT.en;
  usePageTitle(`${t.title} | Defrag`);
  return (
    <div className="mx-auto max-w-3xl" lang={lang}>
      <PageCrumbs items={[{ to: '/', label: 'Feed' }, { label: t.crumb }]} />
      <h1 className="font-heading text-4xl leading-none text-main md:text-6xl">{t.title}</h1>
      <p className="mt-4 text-[15px] leading-relaxed text-main/85">{t.lead}</p>

      {supportReady && (
        <section className="mt-8">
          <SectionTitle>{t.money}</SectionTitle>
          <ul className="space-y-3">{SUPPORT_METHODS.map((m) => <Method key={m.id} m={m} t={t} lang={lang} />)}</ul>
          <p className="mt-3 text-sm text-muted">{t.safe}</p>
        </section>
      )}

      <section className="mt-8">
        <SectionTitle>{t.uses}</SectionTitle>
        <p className="text-[15px] leading-relaxed text-main/85">{t.usesText}</p>
      </section>

      <section className="mt-8">
        <SectionTitle>{t.free}</SectionTitle>
        <p className="text-[15px] leading-relaxed text-main/85">{t.freeText}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <ShareButton title="Defrag" url="/" />
          <a className="btn-ink" href={`${REPO}/issues`} target="_blank" rel="noopener noreferrer">{t.issue} <ExternalLink size={12} /></a>
        </div>
      </section>
    </div>
  );
};

export default SupportPage;
