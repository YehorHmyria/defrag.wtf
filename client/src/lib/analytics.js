/**
 * PostHog, production only. The library is loaded after the first paint (its own chunk), and events
 * sent before that are queued. Traffic goes through our /ingest proxy (server/ingest.js).
 * Nothing is stored on the device (persistence: memory), so no consent banner is needed; the
 * trade-off is that a reload counts as a new visitor.
 */
const KEY = import.meta.env.VITE_POSTHOG_KEY;
const enabled = import.meta.env.PROD && Boolean(KEY);

let ph = null;
const queue = [];

export function initAnalytics() {
  if (!enabled || typeof window === 'undefined') return;
  const start = () =>
    import('posthog-js')
      .then(({ default: posthog }) => {
        posthog.init(KEY, {
          api_host: '/ingest',
          ui_host: 'https://eu.posthog.com',
          capture_pageview: 'history_change', // /event/..., /company/... change without a reload
          capture_pageleave: true,
          persistence: 'memory',
          person_profiles: 'identified_only',
          session_recording: { maskAllInputs: true },
        });
        ph = posthog;
        queue.splice(0).forEach(([e, p]) => ph.capture(e, p));
      })
      .catch(() => { /* blocked or offline: analytics is optional */ });
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="http"]');
    if (!a || a.host === window.location.host) return;
    track('source_clicked', { domain: a.hostname.replace(/^www\./, ''), url: a.href, from: window.location.pathname });
  }, { capture: true });
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 3000 });
  else setTimeout(start, 1500);
}

/** Custom event; safe to call anywhere (no-op in development). */
export function track(event, props) {
  if (!enabled) return;
  if (ph) ph.capture(event, props);
  else if (queue.length < 50) queue.push([event, props]);
}
