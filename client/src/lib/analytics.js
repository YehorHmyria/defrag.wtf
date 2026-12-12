/**
 * PostHog, production only. The library is loaded after the first paint (its own chunk), and events
 * sent before that are queued. Traffic goes through our /ingest proxy (server/ingest.js).
 * Nothing is stored on the device by PostHog (persistence: memory), so no consent banner is needed;
 * the trade-off is that a reload counts as a new visitor.
 * Off entirely when the visitor opts out on /privacy, or the browser sends Do Not Track / GPC.
 */
const KEY = import.meta.env.VITE_POSTHOG_KEY;
const enabled = import.meta.env.PROD && Boolean(KEY);
const OPT_OUT_KEY = 'defrag_analytics_off';

let ph = null;
let started = false;
const queue = [];

/** The browser asks not to be tracked (Do Not Track or Global Privacy Control). */
export const browserSaysNo = () =>
  typeof navigator !== 'undefined' && (navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1');

export function isOptedOut() {
  try { return localStorage.getItem(OPT_OUT_KEY) === '1'; } catch { return false; }
}

const allowed = () => enabled && !isOptedOut() && !browserSaysNo();

function onLinkClick(e) {
  const a = e.target.closest?.('a[href^="http"]');
  if (!a || a.host === window.location.host) return;
  track('source_clicked', { domain: a.hostname.replace(/^www\./, ''), url: a.href, from: window.location.pathname });
}

export function initAnalytics() {
  if (started || typeof window === 'undefined' || !allowed()) return;
  started = true;
  const start = () =>
    import('posthog-js')
      .then(({ default: posthog }) => {
        if (!allowed()) return; // opted out while the library was loading
        posthog.init(KEY, {
          api_host: '/ingest',
          ui_host: 'https://eu.posthog.com',
          capture_pageview: 'history_change', // /event/..., /company/... change without a reload
          capture_pageleave: true,
          persistence: 'memory',
          person_profiles: 'identified_only',
          respect_dnt: true,
          session_recording: { maskAllInputs: true },
        });
        ph = posthog;
        queue.splice(0).forEach(([e, p]) => ph.capture(e, p));
      })
      .catch(() => { started = false; /* blocked or offline: analytics is optional */ });
  document.addEventListener('click', onLinkClick, { capture: true });
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 3000 });
  else setTimeout(start, 1500);
}

/** The visitor's choice on /privacy; remembered in localStorage (the only thing analytics stores). */
export function setOptOut(off) {
  try {
    if (off) localStorage.setItem(OPT_OUT_KEY, '1');
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch { /* storage blocked: the choice lasts for this page only */ }
  if (off) {
    queue.length = 0;
    ph?.stopSessionRecording?.();
    ph?.opt_out_capturing();
  } else if (ph) {
    ph.opt_in_capturing();
    ph.startSessionRecording?.();
  } else {
    initAnalytics();
  }
}

/** Custom event; safe to call anywhere (no-op in development or when opted out). */
export function track(event, props) {
  if (!allowed()) return;
  if (ph) ph.capture(event, props);
  else if (queue.length < 50) queue.push([event, props]);
}
