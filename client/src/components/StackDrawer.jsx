import { useEffect } from 'react';
import { X } from 'lucide-react';
import StackEditor from './StackEditor';
import { tr } from '../lib/i18n';

/** `synced`: the stack belongs to an account; otherwise it lives in this browser. */
const StackDrawer = ({ isOpen, onClose, stack, setStack, synced }) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={tr('My stack')}>
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <aside className="relative w-full max-w-md h-full bg-primary border-l border-accent p-6 overflow-y-auto animate-[fadeIn_0.15s_ease-out]">
        <div className="flex justify-between items-center mb-2">
          <h2 className="text-3xl font-heading">{tr('MY STACK')}</h2>
          <button onClick={onClose} aria-label={tr('Close')}><X size={20} /></button>
        </div>
        <p className="text-xs text-muted mb-6">
          {synced
            ? tr('Your technologies personalise the feed ranking, the Radar alerts and your newsletter. Saved in your account.')
            : tr('Your technologies personalise the feed ranking and power the Radar alerts (CVEs, deprecations, outages). Stored only in this browser.')}
        </p>
        <StackEditor stack={stack} setStack={setStack} />
      </aside>
    </div>
  );
};

export default StackDrawer;
