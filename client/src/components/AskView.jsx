import { useState } from 'react';
import { Send } from 'lucide-react';
import { askDefrag } from '../lib/api';
import { track } from '../lib/analytics';
import { useSessionState } from '../lib/hooks';
import { tr } from '../lib/i18n';

const EXAMPLES = ['What happened with Kubernetes recently?', 'Any new CVEs affecting Linux?', 'What did OpenAI release?'];

/** Turns [1], [2] in the answer into anchors to the source list. */
const Answer = ({ text, sources }) => (
  <p className="leading-relaxed whitespace-pre-wrap">
    {text.split(/(\[\d+\])/g).map((part, i) => {
      const m = part.match(/^\[(\d+)\]$/);
      const src = m && sources.find((s) => s.n === Number(m[1]));
      return src ? (
        <a key={i} href={src.url} target="_blank" rel="noopener noreferrer" className="text-accent align-super text-[10px] hover:underline" title={src.title}>[{m[1]}]</a>
      ) : <span key={i}>{part}</span>;
    })}
  </p>
);

const AskView = () => {
  // the question and the last answer are kept for the session (switching tabs or reloading keeps them)
  const [q, setQ] = useSessionState('defrag_ask_q', '');
  const [last, setLast] = useSessionState('defrag_ask_last', { result: null, error: null });
  const [loading, setLoading] = useState(false);
  const state = { loading, ...last };

  const ask = async (question) => {
    if (question.trim().length < 3) return;
    setLoading(true);
    setLast({ result: null, error: null });
    try {
      const result = await askDefrag(question);
      setLast({ result, error: null });
      // the question text is not sent: it may contain personal details
      track('ask_submitted', { status: result.refused ? 'refused' : result.sources?.length ? 'answered' : 'no_answer', sources: result.sources?.length || 0, length: question.length });
    } catch (e) {
      track('ask_submitted', { status: e.response?.status === 503 ? 'quota' : e.response?.status === 429 ? 'rate_limited' : 'error', length: question.length });
      setLast({ result: null, error: e.response?.data?.error || 'Request failed. Try again in a minute.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <h2 className="text-3xl font-heading mb-1">{tr('ASK DEFRAG')}</h2>
      <p className="text-xs text-muted mb-4">{tr('Answers are generated only from articles in the Defrag database and always cite them. No sources means no answer. Requests that are not about the news (code, texts, translations) are declined.')}</p>

      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2 mb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder={tr('Ask about a technology, company or event…')}
          className="min-w-0 flex-1 bg-secondary border border-base-border px-4 py-3 outline-none focus:border-accent" />
        <button className="btn-dedsec flex items-center gap-2" disabled={state.loading}><Send size={14} />{tr('Ask')}</button>
      </form>
      <div className="flex flex-wrap gap-1.5 mb-8">
        {EXAMPLES.map((ex) => <button key={ex} className="chip" onClick={() => { setQ(ex); ask(ex); }}>{ex}</button>)}
      </div>

      {state.loading && <div className="text-accent animate-pulse">{'>'} {tr('searching the archive…')}</div>}
      {state.error && <div className="text-hot">{tr(state.error)}</div>}
      {state.result && (
        <div className="space-y-6 animate-[fadeIn_0.2s_ease-out]">
          <div className="border border-accent/50 p-5"><Answer text={tr(state.result.answer)} sources={state.result.sources} /></div>
          {state.result.sources.length > 0 && (
            <ol className="text-xs space-y-1.5">
              <li className="text-[10px] tracking-widest text-muted">{tr('SOURCES')}</li>
              {state.result.sources.map((s) => (
                <li key={s.n}><a href={s.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
                  <span className="text-accent">[{s.n}]</span> {s.title} <span className="text-muted">· {s.source_name} · {s.published_at.slice(0, 10)}</span>
                </a></li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
};

export default AskView;
