/* global __ASK__ */
/** Ask Defrag is off unless the client was built with ENABLE_ASK=true (vite.config.js); the server reads the same variable. */
export const ASK_ENABLED = typeof __ASK__ !== 'undefined' && __ASK__;

/** The site's sections. `main` ones are in the phone's bottom bar, the rest under "More". */
export const TABS = [
  { id: 'feed', label: 'Feed', main: true },
  { id: 'coffeed', label: 'Coffeed', href: '/coffeed', main: true },
  { id: 'picks', label: 'Picks', href: '/picks', main: true },
  { id: 'radar', label: 'Radar', membersOnly: true },
  { id: 'graph', label: 'Graph', main: !ASK_ENABLED },
  { id: 'trends', label: 'Trends' },
  ...(ASK_ENABLED ? [{ id: 'ask', label: 'Ask', main: true }] : []),
  { id: 'saved', label: 'Saved', membersOnly: true },
  { id: 'directory', label: 'Directory', href: '/directory' },
  { id: 'markets', label: 'Markets', href: '/markets' },
];

/** Radar (the reader's stack) and saved news belong to an account, so guests do not see them. */
export const tabsFor = (member) => TABS.filter((t) => member || !t.membersOnly);

export const hrefOf = (t) => t.href || (t.id === 'feed' ? '/' : `/#${t.id}`);

/** onClick for a section link: switch in place, but leave "open in a new tab" clicks to the browser. */
export const onTabClick = (setTab, id) => (e) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  setTab(id);
};
