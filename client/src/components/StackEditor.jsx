import { useState, useRef } from 'react';
import { X, Upload } from 'lucide-react';
import { parseStackFile } from '../lib/format';
import { tr } from '../lib/i18n';

const PRESETS = {
  'Frontend': ['react', 'typescript', 'vite', 'tailwindcss', 'nextjs'],
  'Backend JS': ['nodejs', 'express', 'postgresql', 'redis', 'docker'],
  'Python/ML': ['python', 'pytorch', 'fastapi', 'postgresql', 'kubernetes'],
  'Cloud/DevOps': ['aws', 'kubernetes', 'terraform', 'docker', 'linux'],
};
// hold the place of the suggestions while they load: about as wide as the usual names
const WAITING = ['anthropic', 'microsoft', 'google', 'openai', 'nvidia', 'github', 'claude', 'apple', 'meta', 'linux', 'amazon', 'spacex', 'cloudflare', 'samsung'];
const Label = ({ children }) => <div className="mb-2 text-[10px] tracking-widest text-muted">{children}</div>;

/** The list of technologies and companies a reader follows: type, pick a preset or import a file. `suggestions`: null while loading. */
const StackEditor = ({ stack, setStack, suggestions = [] }) => {
  const [text, setText] = useState('');
  const fileRef = useRef(null);

  const add = (items) => setStack([...new Set([...stack, ...items.map((s) => s.trim().toLowerCase()).filter(Boolean)])].slice(0, 60));
  const remove = (s) => setStack(stack.filter((x) => x !== s));
  const more = (suggestions || WAITING).filter((s) => !stack.includes(s.toLowerCase())).slice(0, 14);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (file) add(parseStackFile(await file.text()));
    e.target.value = '';
  };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); add(text.split(',')); setText(''); }} className="mb-4 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="openai, react, postgresql, aws…" aria-label={tr('My stack')}
          className="min-w-0 flex-1 border border-base-border bg-secondary px-3 py-2 text-base outline-none focus:border-accent sm:text-sm" />
        <button className="btn-dedsec" type="submit">{tr('Add')}</button>
      </form>

      <div className="mb-6 flex min-h-[2rem] flex-wrap gap-1.5">
        {stack.length === 0 && <span className="text-xs text-muted">{tr('Nothing yet.')}</span>}
        {stack.map((s) => (
          <button key={s} className="chip chip-on" onClick={() => remove(s)} title={tr('Remove')}>{s} <X size={11} /></button>
        ))}
      </div>

      {more.length > 0 && (
        <>
          <Label>{tr('IN THE NEWS NOW')}</Label>
          <div className={`mb-6 flex flex-wrap gap-1.5 ${suggestions ? '' : 'invisible'}`}>
            {more.map((name) => <button key={name} className="chip" onClick={() => add([name])}>+ {name}</button>)}
          </div>
        </>
      )}

      <Label>{tr('PRESETS')}</Label>
      <div className="mb-6 flex flex-wrap gap-1.5">
        {Object.entries(PRESETS).map(([name, items]) => (
          <button key={name} className="chip" onClick={() => add(items)}>+ {name}</button>
        ))}
      </div>

      <Label>{tr('IMPORT')}</Label>
      <button className="btn-dedsec flex items-center gap-2" onClick={() => fileRef.current?.click()}>
        <Upload size={14} /> package.json / requirements.txt
      </button>
      <input ref={fileRef} type="file" accept=".json,.txt,text/plain,application/json" className="hidden" onChange={onFile} />
      <p className="mt-2 text-[11px] text-muted">{tr('The file is parsed locally in your browser, never uploaded.')}</p>

      {stack.length > 0 && (
        <button className="mt-6 text-xs text-hot hover:underline" onClick={() => setStack([])}>{tr('Clear all')}</button>
      )}
    </div>
  );
};

export default StackEditor;
