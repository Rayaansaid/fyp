import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import type { Database } from './database.types';
import { reportConnection, setConnectionProbe } from './pwa';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !key) {
  throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY in app/.env');
}

/** `fetch` that tells the connectivity tracker whether requests are getting through (drives the offline notice). */
const trackedFetch: typeof fetch = (input, init) =>
  fetch(input, init).then(
    (response) => {
      reportConnection(true);
      return response;
    },
    (error: unknown) => {
      if ((error as { name?: string })?.name !== 'AbortError') reportConnection(false);
      throw error;
    },
  );

export const supabase = createClient<Database>(url, key, {
  global: { fetch: trackedFetch },
  auth: {
    // Browser localStorage on web; AsyncStorage on Android/iOS.
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

export const RECORDINGS_BUCKET = 'recordings';

// While offline, ping the auth health endpoint; the first success clears the offline notice and reloads the screen.
setConnectionProbe(() => trackedFetch(`${url}/auth/v1/health`, { headers: { apikey: key } }));

// On native, only refresh tokens while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
