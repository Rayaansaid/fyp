/**
 * Meeting processing pipeline:
 *   audio / media link ─► Whisper ─┐
 *   Fathom share link ─► transcript ┼─► attendee name resolution ─► action-item-driven summary ─► persist
 *   pasted text ─► parse ───────────┘
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from './database.types.js';
import type { LlmClient } from './llm.js';
import {
  applyNameCorrections,
  buildRoster,
  computeNameCorrections,
  inferAttendeesFromLabels,
  isGenericSpeakerLabel,
  mergeCorrections,
  normaliseName,
  resolveName,
  resolveOwner,
  resolveSpeakers,
  type KnownName,
  type NameCorrection,
  type Roster,
} from './names.js';
import { fetchMeetingLink } from './links.js';
import { summarise } from './summarise.js';
import { parseTranscript, speakerLabels, type Segment } from './transcript.js';
import { transcribeAudio } from './whisper.js';

export type Meeting = Database['public']['Tables']['meetings']['Row'];
type Status = Database['public']['Enums']['meeting_status'];

export interface PipelineDeps {
  sb: SupabaseClient<Database>;
  llm: LlmClient;
  whisperUrl: string;
  whisperLanguage: string;
  bucket: string;
  /** Let links reach private/loopback hosts (local testing only). */
  allowPrivateLinks?: boolean;
  log?: (msg: string) => void;
}

/** Rewrite misheard attendee names across all segments using one shared correction table. */
export function resolveTranscriptNames(segments: Segment[], roster: Roster) {
  const fixes = computeNameCorrections(segments.map((s) => s.text).join('\n'), roster);
  const results = segments.map((s) => applyNameCorrections(s.text, fixes));
  return {
    segments: segments.map((s, i) => ({ ...s, text: results[i]!.text })),
    corrections: mergeCorrections(results.map((r) => r.corrections)),
    fixes,
  };
}

/** Most names to list in Whisper's prompt (it only keeps the last ~224 tokens of a prompt). */
const MAX_PRIMED_NAMES = 40;

/**
 * Layer 1 of name resolution: Whisper's initial prompt and hotwords, built from the meeting's attendees
 * and then the user's name list (people who come up often), so the decoder favours their spellings.
 */
export function whisperPriming(attendees: readonly string[], known: readonly KnownName[]): { initialPrompt?: string; hotwords?: string } {
  const attendeeKeys = new Set(attendees.map(normaliseName));
  const others = known.map((k) => k.name).filter((n) => !attendeeKeys.has(normaliseName(n)));
  const listed = attendees.slice(0, MAX_PRIMED_NAMES);
  const extra = others.slice(0, Math.max(0, MAX_PRIMED_NAMES - listed.length));
  const prompt = [
    listed.length ? `Meeting attendees: ${listed.join(', ')}.` : '',
    extra.length ? `Other people who may be mentioned: ${extra.join(', ')}.` : '',
  ].filter(Boolean);
  const names = [...listed, ...extra];
  return { initialPrompt: prompt.join(' ') || undefined, hotwords: names.length ? names.join(' ') : undefined };
}

/** The user's name list (Account → Name list), used as a second-tier roster for every meeting. */
async function loadKnownNames(sb: SupabaseClient<Database>, userId: string): Promise<KnownName[]> {
  const { data, error } = await sb.from('known_names').select('name, aliases').eq('user_id', userId).order('created_at');
  if (error) throw new Error(`Could not read the name list: ${error.message}`);
  return data ?? [];
}

function asSegments(json: Json): Segment[] {
  return Array.isArray(json) ? (json as unknown as Segment[]) : [];
}

function asStringMap(json: Json): Record<string, string> {
  return json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, string>) : {};
}

export async function processMeeting(deps: PipelineDeps, meeting: Meeting): Promise<void> {
  const { sb, llm } = deps;
  const log = deps.log ?? (() => {});
  const started = Date.now();

  const stage = async (status: Status, detail: string | null) => {
    const { error } = await sb.from('meetings').update({ status, stage_detail: detail }).eq('id', meeting.id);
    if (error) throw new Error(`Could not update meeting status: ${error.message}`);
    log(`[${meeting.id.slice(0, 8)}] ${status}${detail ? ` — ${detail}` : ''}`);
  };

  let attendees = [...(meeting.attendees ?? [])];
  const knownNames = await loadKnownNames(sb, meeting.user_id);

  // -------------------------------------------------------------------------
  // 1. Transcript (skipped on re-summarise: an existing transcript is reused)
  // -------------------------------------------------------------------------
  const { data: existing, error: exErr } = await sb.from('transcripts').select('*').eq('meeting_id', meeting.id).maybeSingle();
  if (exErr) throw new Error(`Could not read transcript: ${exErr.message}`);

  let segments: Segment[];
  let speakerMap: Record<string, string>;
  let fixes: Map<string, string>;

  if (!existing) {
    type Raw = { segments: Segment[]; text: string; engine: string; language: string | null; duration: number | null };
    let raw: Raw;

    const whisper = async (blob: Blob, filename: string): Promise<Raw> => {
      const priming = whisperPriming(attendees, knownNames);
      await stage('transcribing', priming.hotwords ? 'Transcribing with Whisper (primed with your names)' : 'Transcribing with Whisper');
      const w = await transcribeAudio(deps.whisperUrl, blob, filename, { language: deps.whisperLanguage, ...priming });
      if (!w.segments.length) throw new Error('No speech was detected in the recording');
      log(`[${meeting.id.slice(0, 8)}] whisper: ${w.duration ?? '?'}s audio in ${w.processing_seconds}s on ${w.engine}`);
      return { segments: w.segments, text: w.text, engine: w.engine, language: w.language, duration: w.duration };
    };

    if (meeting.source === 'audio') {
      if (!meeting.audio_path) throw new Error('Meeting has no recording attached');
      await stage('transcribing', 'Downloading recording');
      const { data: blob, error } = await sb.storage.from(deps.bucket).download(meeting.audio_path);
      if (error || !blob) throw new Error(`Could not download recording: ${error?.message ?? 'empty file'}`);
      raw = await whisper(blob, meeting.audio_filename ?? 'recording');
    } else if (meeting.source === 'link') {
      if (!meeting.source_url) throw new Error('Meeting has no link attached');
      await stage('transcribing', `Fetching ${new URL(meeting.source_url).hostname.replace(/^www\./, '')}`);
      const link = await fetchMeetingLink(meeting.source_url, { allowPrivate: deps.allowPrivateLinks });

      // Fill the title/date the user left blank from the source's own metadata (or the file name).
      if (meeting.autofill.length) {
        const title = link.kind === 'transcript' ? link.title : link.filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
        const date = link.kind === 'transcript' ? link.date : null;
        const fill: { title?: string; meeting_date?: string; autofill: string[] } = { autofill: [] };
        if (meeting.autofill.includes('title') && title && title !== 'recording') fill.title = title.slice(0, 200);
        if (meeting.autofill.includes('date') && date && !Number.isNaN(Date.parse(date))) fill.meeting_date = date;
        await sb.from('meetings').update(fill).eq('id', meeting.id);
      }

      if (link.kind === 'transcript') {
        log(`[${meeting.id.slice(0, 8)}] ${link.provider}: ${link.segments.length} turns`);
        raw = { segments: link.segments, text: link.text, engine: link.provider, language: null, duration: link.duration };
      } else {
        raw = await whisper(link.blob, link.filename);
      }
    } else {
      await stage('summarising', 'Reading transcript');
      const parsed = parseTranscript(meeting.input_text ?? '');
      if (!parsed.length) throw new Error('The pasted transcript is empty');
      const last = parsed.at(-1);
      raw = {
        segments: parsed,
        text: meeting.input_text ?? '',
        engine: 'pasted',
        language: null,
        duration: last?.end ?? last?.start ?? null,
      };
    }

    // No attendee list? Real speaker labels in a pasted transcript ("Rayaan Syed: ...") become the list.
    const labels = speakerLabels(raw.segments);
    if (!attendees.length) {
      const inferred = inferAttendeesFromLabels(labels);
      if (inferred.length) {
        attendees = inferred;
        await sb.from('meetings').update({ attendees }).eq('id', meeting.id);
      }
    }

    // Layers 2 + 3: correct names in the text, snap speaker labels to attendees (then the name list).
    const roster = buildRoster(attendees, knownNames);
    const resolved = resolveTranscriptNames(raw.segments, roster);
    segments = resolved.segments;
    fixes = resolved.fixes;
    speakerMap = resolveSpeakers(labels, roster);

    const { error } = await sb.from('transcripts').insert({
      meeting_id: meeting.id,
      user_id: meeting.user_id,
      raw_text: raw.text,
      text: segments.map((s) => s.text).join('\n'),
      segments: segments as unknown as NonNullable<Json>,
      language: raw.language,
      duration_seconds: raw.duration,
      engine: raw.engine,
      speaker_map: speakerMap,
      name_corrections: resolved.corrections as unknown as NonNullable<Json>,
    });
    if (error) throw new Error(`Could not save transcript: ${error.message}`);
  } else {
    // Re-summarise: re-apply name resolution with the (possibly edited) attendee list.
    // Speaker assignments the user made by hand are kept if that person is still an attendee.
    // A name list entry added since the first run (e.g. "Sui" -> "Soo Wei") is applied here too.
    const roster = buildRoster(attendees, knownNames);
    const resolved = resolveTranscriptNames(asSegments(existing.segments), roster);
    segments = resolved.segments;
    fixes = resolved.fixes;
    const attendeeSet = new Set(attendees);
    const kept = Object.fromEntries(Object.entries(asStringMap(existing.speaker_map)).filter(([, v]) => attendeeSet.has(v)));
    speakerMap = { ...resolveSpeakers(speakerLabels(segments), roster), ...kept };
    const previous = Array.isArray(existing.name_corrections) ? (existing.name_corrections as unknown as NameCorrection[]) : [];

    const { error } = await sb
      .from('transcripts')
      .update({
        segments: segments as unknown as NonNullable<Json>,
        text: segments.map((s) => s.text).join('\n'),
        speaker_map: speakerMap,
        name_corrections: mergeCorrections([previous, resolved.corrections]) as unknown as NonNullable<Json>,
      })
      .eq('id', existing.id);
    if (error) throw new Error(`Could not update transcript: ${error.message}`);
  }

  // -------------------------------------------------------------------------
  // 2. Summary + action items
  // -------------------------------------------------------------------------
  await stage('summarising', 'Summarising with ' + llm.label);
  const roster = buildRoster(attendees, knownNames);
  const result = await summarise(llm, { title: meeting.title, attendees, segments, speakerMap }, (d) => stage('summarising', d));

  // Generic labels ("Speaker 1") the model identified from context, validated against the roster.
  const labels = new Set(speakerLabels(segments));
  let speakerMapChanged = false;
  for (const id of result.speaker_identities) {
    if (!labels.has(id.label) || speakerMap[id.label] || !isGenericSpeakerLabel(id.label)) continue;
    const m = resolveName(id.name, roster);
    if (m) {
      speakerMap[id.label] = m.attendee.name;
      speakerMapChanged = true;
    }
  }
  if (speakerMapChanged) await sb.from('transcripts').update({ speaker_map: speakerMap }).eq('meeting_id', meeting.id);

  const fix = (s: string) => applyNameCorrections(s, fixes).text;
  const fixOpt = (s: string | null) => (s ? fix(s) : s);

  // Replace any previous summary (cascade removes its action items).
  await sb.from('summaries').delete().eq('meeting_id', meeting.id);
  const { data: summary, error: sErr } = await sb
    .from('summaries')
    .insert({
      meeting_id: meeting.id,
      user_id: meeting.user_id,
      overview: fix(result.overview),
      key_points: result.key_points.map(fix),
      decisions: result.decisions.map((d) => ({ text: fix(d.text), quote: fixOpt(d.quote) })),
      topics: result.topics.map((t) => ({ title: fix(t.title), summary: fix(t.summary), start: t.start })),
      model: result.model,
      chunk_count: result.chunkCount,
      prompt_tokens: result.promptTokens,
      completion_tokens: result.completionTokens,
    })
    .select('id')
    .single();
  if (sErr || !summary) throw new Error(`Could not save summary: ${sErr?.message}`);

  if (result.action_items.length) {
    const { error } = await sb.from('action_items').insert(
      result.action_items.map((a, i) => ({
        summary_id: summary.id,
        meeting_id: meeting.id,
        user_id: meeting.user_id,
        description: fix(a.description),
        owner: resolveOwner(a.owner, roster), // snap to the attendee's canonical name
        owner_raw: a.owner,
        due: a.due,
        source_quote: fixOpt(a.quote),
        position: i,
      })),
    );
    if (error) throw new Error(`Could not save action items: ${error.message}`);
  }

  const { error: doneErr } = await sb
    .from('meetings')
    .update({ status: 'ready', stage_detail: null, error: null, processed_at: new Date().toISOString(), processing_ms: Date.now() - started })
    .eq('id', meeting.id);
  if (doneErr) throw new Error(`Could not mark meeting ready: ${doneErr.message}`);
  log(`[${meeting.id.slice(0, 8)}] ready in ${((Date.now() - started) / 1000).toFixed(1)}s — ${result.action_items.length} action items`);
}
