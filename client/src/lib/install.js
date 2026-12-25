import { useSyncExternalStore } from 'react';

/**
 * Installing the site as an app. Chrome/Edge/Android hand us an event we can replay from our own button;
 * iOS has no such event, there the visitor uses Share -> Add to Home Screen.
 */
let deferred = null;
const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; changed(); });
  window.addEventListener('appinstalled', () => { deferred = null; changed(); });
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
// iPadOS presents itself as a Mac with a touch screen
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** 'prompt' (one click), 'ios' (show the steps), or null (already installed, or the browser cannot). */
const mode = () => (isStandalone() ? null : deferred ? 'prompt' : isIos() ? 'ios' : null);

export const useInstallMode = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, mode);

export async function promptInstall() {
  const e = deferred;
  if (!e) return null;
  deferred = null; // the event works only once
  e.prompt();
  const { outcome } = await e.userChoice;
  changed();
  return outcome;
}

/** Production only. A new version is used from the next page load; the open page is never reloaded. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
