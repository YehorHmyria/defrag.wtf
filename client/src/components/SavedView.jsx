import { Bookmark } from 'lucide-react';
import EventCard from './EventCard';
import LoadingState from './LoadingState';
import { getSaved } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { tr } from '../lib/i18n';

const Empty = ({ children }) => <div className="border border-dashed border-base-border py-24 text-center text-muted">{children}</div>;

const List = ({ events, lang, onSave }) => (
  events.length === 0
    ? <Empty>{tr('Nothing saved yet. Use “save” on any event.')}</Empty>
    : <div className="space-y-4">{events.map((e) => <EventCard key={e.id} event={e} lang={lang} isSaved onSave={onSave} />)}</div>
);

/** The account keeps only the ids; the events come from the server. */
const FromAccount = ({ saved, lang, onSave }) => {
  const { data, loading, error } = useAsync(getSaved, []);
  if (error) return <Empty>{tr('Something went wrong. Try again in a minute.')}</Empty>;
  if (loading) return <LoadingState rows={2} />;
  const ids = new Set(saved.map((s) => s.id));
  return <List events={data.events.filter((e) => ids.has(e.id))} lang={lang} onSave={onSave} />;
};

/** Saved events are for signed-in readers. A server without accounts keeps whole events in the browser (`local`). */
const SavedView = ({ member, local, saved, lang, onSave, onSignIn }) => {
  if (!member) {
    return (
      <Empty>
        <Bookmark className="mx-auto mb-4 text-accent" size={32} />
        <p className="mx-auto mb-6 max-w-md px-4 text-sm">{tr('Sign in to save news and find it on any of your devices.')}</p>
        <button className="btn-dedsec" onClick={onSignIn}>{tr('Sign in')}</button>
      </Empty>
    );
  }
  return local ? <List events={saved} lang={lang} onSave={onSave} /> : <FromAccount saved={saved} lang={lang} onSave={onSave} />;
};

export default SavedView;
