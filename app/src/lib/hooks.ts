import { useEffect, useRef } from 'react';

import { getMeetingStatus } from './api';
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
