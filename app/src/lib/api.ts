/** Data access. Every query runs as the signed-in user; Row Level Security scopes it to their records. */
import { Platform } from 'react-native';

import { placeholderTitle } from './links';
import { RECORDINGS_BUCKET, supabase } from './supabase';
import type { ActionItem, ActionItemWithMeeting, Meeting, MeetingDetail, Summary, Transcript } from './types';

/** Throw on error. On success Supabase returns data (null only for maybeSingle / writes without select). */
function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('You are signed out');
  return id;
}

// ---------------------------------------------------------------------------
// Meetings
// ---------------------------------------------------------------------------

export async function listMeetings(query?: string): Promise<Meeting[]> {
  const q = query?.trim();
  if (q) return check(await supabase.rpc('search_meetings', { q })) ?? [];
  return check(await supabase.from('meetings').select('*').order('meeting_date', { ascending: false }).limit(200));
}

export async function getMeetingDetail(id: string): Promise<MeetingDetail> {
  const [meeting, transcript, summary, actionItems] = await Promise.all([
    supabase.from('meetings').select('*').eq('id', id).single(),
    supabase.from('transcripts').select('*').eq('meeting_id', id).maybeSingle(),
    supabase.from('summaries').select('*').eq('meeting_id', id).maybeSingle(),
    supabase.from('action_items').select('*').eq('meeting_id', id).order('position'),
  ]);
  return {
    meeting: check(meeting),
    transcript: check(transcript) as unknown as Transcript | null,
    summary: check(summary) as unknown as Summary | null,
    actionItems: check(actionItems),
  };
}

export async function getMeetingStatus(id: string): Promise<Meeting> {
  return check(await supabase.from('meetings').select('*').eq('id', id).single());
}

export interface PickedFile {
  name: string;
  mimeType?: string | null;
  size?: number | null;
  uri: string;
  /** Present on web: the browser File object. */
  file?: File;
}

function safeName(name: string): string {
  return name.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80) || 'recording';
}

function randomId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

async function fileBody(f: PickedFile): Promise<Blob | ArrayBuffer> {
  if (Platform.OS === 'web' && f.file) return f.file;
  const res = await fetch(f.uri);
  return res.arrayBuffer();
}

export async function readTextFile(f: PickedFile): Promise<string> {
  if (Platform.OS === 'web' && f.file) return f.file.text();
  return (await fetch(f.uri)).text();
}

interface NewMeetingBase {
  title: string;
  meetingDate: Date;
  attendees: string[];
}

export async function createAudioMeeting(input: NewMeetingBase & { file: PickedFile }): Promise<Meeting> {
  const uid = await currentUserId();
  const path = `${uid}/${randomId()}-${safeName(input.file.name)}`;
  const up = await supabase.storage.from(RECORDINGS_BUCKET).upload(path, await fileBody(input.file), {
    contentType: input.file.mimeType ?? 'application/octet-stream',
    upsert: false,
  });
  if (up.error) throw new Error(`Upload failed: ${up.error.message}`);

  const res = await supabase
    .from('meetings')
    .insert({
      title: input.title,
      meeting_date: input.meetingDate.toISOString(),
      source: 'audio',
      audio_path: path,
      audio_filename: input.file.name,
      attendees: input.attendees,
    })
    .select('*')
    .single();
  if (res.error) {
    await supabase.storage.from(RECORDINGS_BUCKET).remove([path]); // don't leave an orphaned upload
    throw new Error(res.error.message);
  }
  return res.data;
}

export async function createTranscriptMeeting(input: NewMeetingBase & { text: string }): Promise<Meeting> {
  return check(
    await supabase
      .from('meetings')
      .insert({
        title: input.title,
        meeting_date: input.meetingDate.toISOString(),
        source: 'transcript',
        input_text: input.text,
        attendees: input.attendees,
      })
      .select('*')
      .single(),
  );
}

/** Title/date left blank are filled by the worker from the link's own metadata (e.g. Fathom). */
export async function createLinkMeeting(input: { url: string; title: string; meetingDate: Date | null; attendees: string[] }): Promise<Meeting> {
  const autofill = [...(input.title ? [] : ['title']), ...(input.meetingDate ? [] : ['date'])];
  return check(
    await supabase
      .from('meetings')
      .insert({
        title: input.title || placeholderTitle(input.url),
        meeting_date: (input.meetingDate ?? new Date()).toISOString(),
        source: 'link',
        source_url: input.url.trim(),
        autofill,
        attendees: input.attendees,
      })
      .select('*')
      .single(),
  );
}

export async function updateMeeting(id: string, patch: { title?: string; attendees?: string[]; meeting_date?: string }) {
  // A title or date set by hand must not be overwritten by the link's metadata later.
  const manual = patch.title !== undefined || patch.meeting_date !== undefined ? { autofill: [] } : {};
  check(await supabase.from('meetings').update({ ...patch, ...manual }).eq('id', id));
}

export async function deleteMeeting(m: Meeting) {
  if (m.audio_path) await supabase.storage.from(RECORDINGS_BUCKET).remove([m.audio_path]);
  check(await supabase.from('meetings').delete().eq('id', m.id));
}

export async function requeueMeeting(id: string, retranscribe = false) {
  check(await supabase.rpc('requeue_meeting', { p_meeting_id: id, p_retranscribe: retranscribe }));
}

export async function recordingUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(RECORDINGS_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/** Names used in previous meetings, most frequent first — powers attendee autocomplete. */
export async function knownAttendees(): Promise<string[]> {
  const rows = check(await supabase.from('meetings').select('attendees').limit(500));
  const counts = new Map<string, number>();
  for (const r of rows) for (const a of r.attendees ?? []) counts.set(a, (counts.get(a) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

export async function updateSpeakerMap(transcriptId: string, speakerMap: Record<string, string>) {
  check(await supabase.from('transcripts').update({ speaker_map: speakerMap }).eq('id', transcriptId));
}

// ---------------------------------------------------------------------------
// Action items
// ---------------------------------------------------------------------------

export async function listActionItems(): Promise<ActionItemWithMeeting[]> {
  return check(
    await supabase
      .from('action_items')
      .select('*, meetings(id, title, meeting_date, attendees)')
      .order('created_at', { ascending: false })
      .order('position')
      .limit(500),
  ) as ActionItemWithMeeting[];
}

export async function updateActionItem(id: string, patch: Partial<Pick<ActionItem, 'description' | 'owner' | 'due' | 'done'>>) {
  check(await supabase.from('action_items').update(patch).eq('id', id));
}

export async function deleteActionItem(id: string) {
  check(await supabase.from('action_items').delete().eq('id', id));
}

export async function accountStats() {
  const [meetings, open, done] = await Promise.all([
    supabase.from('meetings').select('id', { count: 'exact', head: true }),
    supabase.from('action_items').select('id', { count: 'exact', head: true }).eq('done', false),
    supabase.from('action_items').select('id', { count: 'exact', head: true }).eq('done', true),
  ]);
  return { meetings: meetings.count ?? 0, openActions: open.count ?? 0, doneActions: done.count ?? 0 };
}
