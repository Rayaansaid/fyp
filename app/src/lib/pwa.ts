/**
 * Helpers for the installable (PWA) build and for connectivity. The install prompt is web-only; the
 * connection state works on every platform.
 */
import { useEffect, useReducer, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

// The browser fires this once, early, when the app meets the install criteria (manifest + service
// worker). Keep it so the Account screen can offer an "Install app" button instead of relying on
// the browser's own, easy-to-miss install icon.
if (isWeb) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });
}

/** True when running as an installed app (standalone window) rather than in a browser tab. */
export function isStandalone(): boolean {
  return isWeb && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
}

/** Returns an `install()` function while the browser allows installing the app, otherwise null. */
export function useInstallPrompt(): (() => Promise<void>) | null {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(rerender);
    return () => {
      listeners.delete(rerender);
    };
  }, []);
  if (!deferredPrompt) return null;
  return async () => {
    const prompt = deferredPrompt;
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    deferredPrompt = null;
    notify();
  };
}

// ---------------------------------------------------------------------------------------------
// Connectivity. `navigator.onLine` only knows whether a network interface is up (it stays true on
// Wi-Fi without internet), so the Supabase client also reports whether its requests get through.

let reachable = true;
const connectionListeners = new Set<() => void>();
const emitConnection = () => connectionListeners.forEach((l) => l());

if (isWeb) {
  window.addEventListener('online', () => {
    reachable = true;
    emitConnection();
  });
  window.addEventListener('offline', emitConnection);
}

let probe: (() => Promise<unknown>) | null = null;
let probeTimer: ReturnType<typeof setInterval> | undefined;

/** Register a cheap request that is retried every 5 s while offline, so the app notices recovery by itself. */
export function setConnectionProbe(request: () => Promise<unknown>) {
  probe = request;
}

/** Called by the Supabase fetch wrapper: false when a request fails at network level, true when one gets a response. */
export function reportConnection(ok: boolean) {
  if (ok === reachable) return;
  reachable = ok;
  clearInterval(probeTimer);
  if (!ok && probe) probeTimer = setInterval(() => probe?.().catch(() => {}), 5000);
  emitConnection();
}

const isOnline = () => reachable && (!isWeb || navigator.onLine);
const subscribe = (listener: () => void) => {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
};

/** Whether the app can currently reach the network and Supabase. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}

/** Call `callback` each time the connection comes back after being lost. Returns an unsubscribe function. */
export function onReconnect(callback: () => void): () => void {
  let wasOnline = isOnline();
  return subscribe(() => {
    const online = isOnline();
    if (online && !wasOnline) callback();
    wasOnline = online;
  });
}
