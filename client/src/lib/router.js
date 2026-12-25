import { useEffect, useState } from 'react';

/**
 * Tiny path router for the page URLs (the home tabs stay on the hash):
 *   /event/<uuid>[/<slug>]   one event
 *   /uk[/event/...], /es...  the same home and event pages, opened in Ukrainian or Spanish
 *   /company/<slug>          a company or technology
 *   /directory               companies, products, technologies and people ranked (/companies redirects here)
 *   /privacy                 privacy notice and analytics switch
 *   /account                 sign in, topics and the newsletter
 *   /support                 say thanks: tips and free ways to help
 *   /markets                 crypto and tech stock prices next to the news
 *   /picks                   new tools, tips and updates for developers
 *   /coffeed[/<yyyy-mm-dd>]  the morning briefing (current edition or one from the archive)
 */
/** The page language when it is part of the address (/uk, /es/event/...), or null. */
export const langOfPath = (pathname) => pathname.match(/^\/(uk|es)(?=\/event\/|\/?$)/)?.[1] || null;
const withoutLang = (pathname) => pathname.replace(/^\/(uk|es)(?=\/event\/|\/?$)/, '') || '/';
/** The same page in another language: only home and event addresses that already have a language carry one. */
export const pathInLang = (pathname, lang) => {
  if (!langOfPath(pathname)) return pathname;
  const rest = withoutLang(pathname);
  return lang === 'en' ? rest : `/${lang}${rest === '/' ? '' : rest}`;
};

export function parseRoute(pathname) {
  const p = withoutLang(pathname.replace(/\/+$/, '') || '/');
  let m = p.match(/^\/event\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/[^/]*)?$/i);
  if (m) return { name: 'event', id: m[1].toLowerCase() };
  m = p.match(/^\/company\/([^/]+)$/);
  if (m) return { name: 'company', slug: decodeURIComponent(m[1]).toLowerCase() };
  if (p === '/directory' || p === '/companies') return { name: 'directory' };
  if (p === '/privacy') return { name: 'privacy' };
  if (p === '/account') return { name: 'account' };
  if (p === '/support') return { name: 'support' };
  if (p === '/markets') return { name: 'markets' };
  if (p === '/picks') return { name: 'picks' };
  m = p.match(/^\/coffeed(?:\/(\d{4}-\d{2}-\d{2}))?$/);
  if (m) return { name: 'coffeed', date: m[1] || null };
  return { name: 'home' };
}

const listeners = new Set();

/** Go to a path inside the app (history entry + scroll to top). */
export function navigate(to) {
  const here = window.location.pathname + window.location.search + window.location.hash;
  if (to !== here) window.history.pushState(null, '', to);
  listeners.forEach((fn) => fn());
  window.scrollTo(0, 0);
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const update = () => setRoute(parseRoute(window.location.pathname));
    listeners.add(update);
    window.addEventListener('popstate', update);
    return () => {
      listeners.delete(update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return route;
}
