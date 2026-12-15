/**
 * Action-item-driven summarisation (after Golia & Kalita, 2023 — report §2.1.4).
 *
 *   transcript ──chunk──► [map: per part → topic sections, each with its own decisions + action items]  (parallel)
 *                                     │
 *                                     ▼
 *                         [reduce: dedupe + consolidate → overview, key points, decisions, action items, chapters]
 *                                     │
 *                                     ▼
 *                         [anchor: each chapter's start time checked against the transcript's own timestamps]
 *
 * Action items are extracted per topic section in the map stage rather than bolted on to a generic
 * summary, so tasks mentioned in passing are not lost when a long meeting is condensed.
 */
import { z } from 'zod';
import type { ChatMessage, LlmClient } from './llm.js';
import { parseTimestamp, renderSegment, type Segment } from './transcript.js';

// ---------------------------------------------------------------------------
// Output schemas (lenient: malformed items are dropped, not fatal)
// ---------------------------------------------------------------------------

const text = z.string().trim();
const nullableText = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : null));

function listOf<T extends z.ZodType>(item: T) {
  return z
    .array(z.unknown())
    .nullish()
    .transform((items) =>
      (items ?? []).flatMap((i) => {
        const r = item.safeParse(i);
        return r.success ? [r.data as z.output<T>] : [];
      }),
    );
}

const ActionItem = z.object({
  description: text.min(3),
  owner: nullableText,
  due: nullableText,
  quote: nullableText,
});

const Decision = z.union([
  text.min(3).transform((t) => ({ text: t, quote: null as string | null })),
  z.object({ text: text.min(3), quote: nullableText }),
]);

const SpeakerIdentity = z.object({ label: text.min(1), name: text.min(1), evidence: nullableText });

const Section = z.object({
  title: text.default('Discussion'),
  summary: text.default(''),
  start: nullableText,
  key_points: listOf(text.min(3)),
  decisions: listOf(Decision),
  action_items: listOf(ActionItem),
});

const MapOutput = z.object({
  sections: listOf(Section),
  speaker_identities: listOf(SpeakerIdentity),
});

const ReduceOutput = z.object({
  overview: text.min(10),
  key_points: listOf(text.min(3)),
  decisions: listOf(Decision),
  action_items: listOf(ActionItem),
  topics: listOf(z.object({ title: text.min(1), summary: text.default(''), start: nullableText })),
});

export type ActionItemOut = z.output<typeof ActionItem>;
export type DecisionOut = { text: string; quote: string | null };
export type SectionOut = z.output<typeof Section>;
export type SpeakerIdentityOut = z.output<typeof SpeakerIdentity>;
type ReduceOut = z.output<typeof ReduceOutput>;

/** A chapter of the meeting: a topic and, when the transcript has timestamps, where it starts (seconds). */
export interface ChapterOut {
  title: string;
  summary: string;
  start: number | null;
}

export interface SummaryResult {
  overview: string;
  key_points: string[];
  decisions: DecisionOut[];
  action_items: ActionItemOut[];
  /** Chapters in meeting order (stored in summaries.topics). */
  topics: ChapterOut[];
  speaker_identities: SpeakerIdentityOut[];
  model: string;
  chunkCount: number;
  promptTokens: number;
  completionTokens: number;
}

export interface SummariseInput {
  title: string;
  attendees: string[];
  segments: Segment[];
  speakerMap: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

export const SYSTEM_PROMPT = `You are Minutely, an assistant that turns meeting transcripts into accurate, structured minutes.
Use only information present in the input. Never invent tasks, owners, deadlines or decisions.
Transcripts come from speech recognition and may contain recognition errors; interpret them sensibly.
Write in clear, concise English. Respond with a single JSON object and nothing else.`;

function attendeeLine(attendees: string[]): string {
  return attendees.length
    ? `Attendees (canonical spellings — always write people's names exactly like this): ${attendees.join('; ')}`
    : 'Attendees: not provided (use names as they appear in the transcript).';
}

export function mapMessages(input: SummariseInput, chunk: string, index: number, total: number): ChatMessage[] {
  const user = `STAGE: map (part ${index + 1} of ${total})
Meeting title: ${input.title}
${attendeeLine(input.attendees)}

Split this part of the transcript into 1-6 topic sections, in order. For each section extract:
- "title": short topic title
- "summary": 1-3 sentences
- "start": the timestamp in square brackets at the start of the section's first transcript line, copied exactly
  without the brackets (e.g. "12:30"); null if the transcript lines have no timestamps
- "key_points": important facts, figures and discussion points
- "decisions": things the group agreed or decided, each {"text", "quote"} where quote is a short verbatim excerpt
- "action_items": concrete follow-up tasks, each {"description", "owner", "due", "quote"}:
    description: imperative and self-contained ("Send the revised budget to the client")
    owner: the responsible person, spelled exactly as in the attendee list when they are on it; null if unassigned
    due: the deadline exactly as stated ("Friday", "end of next week", "12 March"), or null
    quote: short verbatim excerpt that supports the task
  Commitments like "I'll send the deck" belong to the speaker. Requests like "Ryan, can you check X?" belong to the person asked.
  Group tasks ("we need to ...") with no clear owner get owner null.

Also return "speaker_identities": for generic speaker labels (e.g. "Speaker 1", "SPEAKER_00") that you can identify
with confidence as a named attendee from context (e.g. they are addressed by name and respond), give
{"label", "name", "evidence"}. Return [] if unsure.

JSON shape:
{"sections":[{"title":"","summary":"","start":"","key_points":[],"decisions":[{"text":"","quote":""}],"action_items":[{"description":"","owner":null,"due":null,"quote":""}]}],"speaker_identities":[]}

<transcript>
${chunk}
</transcript>`;
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

export function reduceMessages(input: SummariseInput, sections: SectionOut[]): ChatMessage[] {
  const user = `STAGE: reduce
Meeting title: ${input.title}
${attendeeLine(input.attendees)}

Below are topic sections extracted, in order, from consecutive parts of ONE meeting (parts may overlap slightly).
Consolidate them into the final minutes:
- "overview": 2-4 sentences summarising the whole meeting and its outcome
- "key_points": the 3-10 most important points, deduplicated
- "decisions": all distinct decisions, deduplicated, each {"text", "quote"}
- "action_items": every distinct task. Merge duplicates (keep the most specific owner and due date). Keep the order of first mention. Do not drop distinct tasks.
- "topics": the meeting's chapters in chronological order, each {"title", "summary", "start"}. Merge sections that continue
  the same subject; "start" is copied exactly from the first section the chapter covers. Use one chapter per distinct
  stretch of discussion (usually 3-12; fewer for a short meeting).

JSON shape:
{"overview":"","key_points":[],"decisions":[{"text":"","quote":""}],"action_items":[{"description":"","owner":null,"due":null,"quote":""}],"topics":[{"title":"","summary":"","start":""}]}

<sections>
${JSON.stringify(sections, null, 1)}
</sections>`;
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

/** Group transcript lines into chunks of at most `maxChars`, overlapping by `overlap` lines for context. */
export function chunkLines(lines: string[], maxChars = 24_000, overlap = 2): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < lines.length) {
    let size = 0;
    let end = start;
    while (end < lines.length && (end === start || size + lines[end]!.length + 1 <= maxChars)) {
      size += lines[end]!.length + 1;
      end++;
    }
    chunks.push(lines.slice(start, end).join('\n'));
    if (end >= lines.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

async function callJson<T extends z.ZodType>(
  llm: LlmClient,
  messages: ChatMessage[],
  schema: T,
  usage: { prompt: number; completion: number; model: string },
  maxTokens?: number,
): Promise<z.output<T>> {
  let convo = messages;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await llm.completeJson(convo, { maxTokens });
    usage.prompt += res.promptTokens;
    usage.completion += res.completionTokens;
    usage.model = res.model;
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.content);
    } catch {
      parsed = undefined;
    }
    const r = schema.safeParse(parsed);
    if (r.success) return r.data as z.output<T>;
    if (attempt === 2) throw new Error(`LLM output did not match the expected structure: ${r.error.message.slice(0, 300)}`);
    convo = [
      ...messages,
      { role: 'assistant', content: res.content },
      { role: 'user', content: 'That reply was not valid JSON in the required shape. Reply again with only the corrected JSON object.' },
    ];
  }
  throw new Error('unreachable');
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Deterministic fallback if the reduce step keeps failing: concatenate the sections. */
function mergeSections(sections: SectionOut[]): ReduceOut {
  const dedupe = <T>(items: T[], key: (t: T) => string) => {
    const seen = new Set<string>();
    return items.filter((t) => {
      const k = key(t).toLowerCase().replace(/\W+/g, ' ').trim();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  return {
    overview: sections.map((s) => s.summary).filter(Boolean).join(' ') || 'Summary unavailable.',
    key_points: dedupe(sections.flatMap((s) => s.key_points), (t) => t).slice(0, 10),
    decisions: dedupe(sections.flatMap((s) => s.decisions), (d) => d.text),
    action_items: dedupe(sections.flatMap((s) => s.action_items), (a) => a.description),
    topics: sections.map((s) => ({ title: s.title, summary: s.summary, start: s.start })),
  };
}

/**
 * Turn the model's chapter start times ("12:30", "[1:02:03]") into seconds that point at a real moment
 * of the transcript. Each time is snapped to the nearest transcript line; a time past the end of the
 * meeting, an unreadable one, or any time at all for a transcript without timestamps becomes null.
 * When every chapter has a start they are put in time order.
 */
export function anchorChapters(topics: readonly { title: string; summary: string; start: string | null }[], segments: readonly Segment[]): ChapterOut[] {
  const starts = segments.map((s) => s.start).filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
  const last = starts.length ? Math.max(...starts) : -1;
  const anchor = (raw: string | null): number | null => {
    const cleaned = raw?.replace(/[[\]\s]/g, '') ?? '';
    if (!starts.length || !/^\d{1,2}(:\d{1,2}){1,2}([.,]\d+)?$/.test(cleaned)) return null;
    const secs = parseTimestamp(cleaned);
    if (secs > last + 1) return null;
    return starts.reduce((best, t) => (Math.abs(t - secs) < Math.abs(best - secs) ? t : best), starts[0]!);
  };
  const chapters = topics.map((t) => ({ title: t.title, summary: t.summary, start: anchor(t.start) }));
  return chapters.every((c) => c.start !== null) ? [...chapters].sort((a, b) => a.start! - b.start!) : chapters;
}

export async function summarise(
  llm: LlmClient,
  input: SummariseInput,
  onProgress: (detail: string) => Promise<void> | void = () => {},
): Promise<SummaryResult> {
  const lines = input.segments.map((s) => renderSegment(s, input.speakerMap));
  if (!lines.join('').trim()) throw new Error('Transcript is empty — nothing to summarise');

  const chunks = chunkLines(lines);
  const usage = { prompt: 0, completion: 0, model: llm.label };

  let done = 0;
  await onProgress(chunks.length > 1 ? `Extracting topics & action items (0/${chunks.length} parts)` : 'Extracting topics & action items');
  const mapped = await mapLimit(chunks, 3, async (chunk, i) => {
    const out = await callJson(llm, mapMessages(input, chunk, i, chunks.length), MapOutput, usage);
    done++;
    if (chunks.length > 1) await onProgress(`Extracting topics & action items (${done}/${chunks.length} parts)`);
    return out;
  });

  const sections = mapped.flatMap((m) => m.sections);
  const speaker_identities = mapped.flatMap((m) => m.speaker_identities);
  if (!sections.length) throw new Error('The model found no content to summarise in this transcript');

  await onProgress('Consolidating summary');
  let final: ReduceOut;
  try {
    final = await callJson(llm, reduceMessages(input, sections), ReduceOutput, usage, 16_000);
  } catch (e) {
    console.warn(`[summarise] reduce failed, using deterministic merge: ${(e as Error).message}`);
    final = mergeSections(sections);
  }

  return {
    ...final,
    topics: anchorChapters(final.topics, input.segments),
    speaker_identities,
    model: usage.model,
    chunkCount: chunks.length,
    promptTokens: usage.prompt,
    completionTokens: usage.completion,
  };
}
