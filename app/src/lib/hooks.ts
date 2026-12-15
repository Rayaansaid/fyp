import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { getMeetingStatus } from './api';
import { onReconnect } from './pwa';
import { supabase } from './supabase';
import { isProcessing, type Meeting } from './types';

/**
 * Follow one meeting's processing status: Supabase Realtime push, plus a polling fallback while
 * it is still processing (covers networks where the websocket is blocked).
 */
export function useMeetingWatcher(meeting: Meeting | null | undefined, onChange: (m: Meeting) => void) {
  const cb = useRef(onChange);
  const lastUpdated = useRef(meeting?.updated_at);
  const id = meeting?.id;
  const processing = meeting ? isProcessing(meeting.status) : false;
  useEffect(() => {
    cb.current = onChange;
    lastUpdated.current = meeting?.updated_at;
  });

  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`meeting:${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'meetings', filter: `id=eq.${id}` }, (payload) =>
        cb.current(payload.new as Meeting),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id]);

  useEffect(() => {
    if (!id || !processing) return;
    const t = setInterval(async () => {
      try {
        const m = await getMeetingStatus(id);
        if (m.updated_at !== lastUpdated.current) cb.current(m);
      } catch {
        /* transient — try again next tick */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [id, processing]);
}

/** Fire `onChange` (debounced) whenever any of the user's meetings changes. */
export function useMeetingsChanged(onChange: () => void) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel('meetings:list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetings' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => cb.current(), 400);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);
}

/**
 * Run `load` when the screen mounts (and again whenever `load` itself changes, e.g. a new search
 * query), each time the user comes back to the screen, and when the connection returns.
 *
 * `useFocusEffect` alone is not enough: right after sign-in, Expo Router mounts the tab screens
 * without emitting a focus event, which left the first screen on its spinner until a reload.
 */
export function useLoadOnFocus(load: () => unknown) {
  const cb = useRef(load);
  const lastRun = useRef(0);
  useEffect(() => {
    cb.current = load;
  });

  useEffect(() => {
    lastRun.current = Date.now();
    load();
  }, [load]);

  useEffect(() => onReconnect(() => cb.current()), []);

  useFocusEffect(
    useCallback(() => {
      // The first focus event arrives together with the mount, which has just loaded.
      if (Date.now() - lastRun.current < 1000) return;
      lastRun.current = Date.now();
      cb.current();
    }, []),
  );
}
