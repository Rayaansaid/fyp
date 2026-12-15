/**
 * Transcript model + parser for pasted transcripts.
 *
 * Accepts the formats people actually paste:
 *   - "Name: text" lines                         (most chat / manual notes)
 *   - "[00:01:23] Name: text" / "00:01 Name: text"
 *   - WebVTT / SRT exports (Zoom, Meet, YouTube) incl. "<v Name>" voice tags
 *   - Teams / Otter style: "Name  0:03" header line, then the spoken text
 *   - Plain prose (no speakers) — split into paragraphs
 */

export interface Segment {
  start?: number;
  end?: number;
  speaker?: string;
  text: string;
}

const TS = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?`;
const NAME = String.raw`[A-ZÀ-ɏ][\wÀ-ɏ.'’-]*(?:\s+[A-Z0-9À-ɏ][\wÀ-ɏ.'’-]*){0,3}`;

// Labels that look like "Word:" but are not speakers.
const NOT_SPEAKERS = new Set(
  'note notes action actions decision decisions agenda summary subject date time attendees location re fyi todo update next steps outcome topic item items q a question answer http https'.split(' '),
);

const RE_VTT_TIME = new RegExp(String.raw`^(${TS})\s*-->\s*(${TS})`);
const RE_TS_NAME_TEXT = new RegExp(String.raw`^\[?(${TS})\]?\s*[-–—]?\s*(${NAME})\s*:\s*(.+)$`);
const RE_NAME_TS_TEXT = new RegExp(String.raw`^(${NAME})\s*[\[(](${TS})[\])]\s*:?\s*(.*)$`);
const RE_NAME_TEXT = new RegExp(String.raw`^(${NAME}|Speaker\s*\d+|SPEAKER_\d+)\s*:\s*(.+)$`);
const RE_HEADER = new RegExp(String.raw`^(${NAME}|Speaker\s*\d+)\s{2,}(${TS})\s*$|^(${NAME}|Speaker\s*\d+)\s*[|·•]\s*(${TS})\s*$`);
const RE_TS_ONLY = new RegExp(String.raw`^\[?(${TS})\]?$`);

export function parseTimestamp(ts: string): number {
  const [main, frac = '0'] = ts.split(/[.,]/);
  const parts = (main ?? '').split(':').map(Number);
  let secs = 0;
  for (const p of parts) secs = secs * 60 + (Number.isFinite(p) ? p : 0);
  return secs + Number(`0.${frac}`);
}

export function formatTimestamp(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function isSpeakerLabel(name: string): boolean {
  return !NOT_SPEAKERS.has(name.trim().toLowerCase()) && name.length <= 40;
}

function parseVtt(lines: string[]): Segment[] {
  const out: Segment[] = [];
  let cur: Segment | null = null;
  for (const line of lines) {
    const t = line.match(RE_VTT_TIME);
    if (t) {
      if (cur?.text) out.push(cur);
      cur = { start: parseTimestamp(t[1]!), end: parseTimestamp(t[2]!), text: '' };
      continue;
    }
    if (!cur || !line.trim() || /^\d+$/.test(line.trim()) || /^(WEBVTT|NOTE|STYLE)/.test(line)) continue;
    let text = line.trim();
    const voice = text.match(/^<v(?:\.[^\s>]+)?\s+([^>]+)>(.*?)(?:<\/v>)?$/);
    if (voice) {
      cur.speaker = voice[1]!.trim();
      text = voice[2]!.trim();
    } else {
      const named = text.match(RE_NAME_TEXT);
      if (named && isSpeakerLabel(named[1]!) && !cur.text) {
        cur.speaker = named[1]!.trim();
        text = named[2]!.trim();
      }
    }
    text = text.replace(/<[^>]+>/g, '');
    cur.text = cur.text ? `${cur.text} ${text}` : text;
  }
  if (cur?.text) out.push(cur);
  return out;
}

function parseLines(lines: string[]): Segment[] {
  const out: Segment[] = [];
  let cur: Segment | null = null;
  let pendingStart: number | undefined;
  let sawLabel = false;

  const push = () => {
    if (cur && cur.text.trim()) out.push({ ...cur, text: cur.text.trim() });
    cur = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      // Blank line ends an unlabelled paragraph, but not a labelled turn's continuation lines.
      if (cur && !cur.speaker) push();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(RE_TS_NAME_TEXT)) && isSpeakerLabel(m[2]!)) {
      push();
      cur = { start: parseTimestamp(m[1]!), speaker: m[2]!.trim(), text: m[3]! };
      sawLabel = true;
    } else if ((m = line.match(RE_NAME_TS_TEXT)) && isSpeakerLabel(m[1]!)) {
      push();
      cur = { start: parseTimestamp(m[2]!), speaker: m[1]!.trim(), text: m[3] ?? '' };
      sawLabel = true;
    } else if ((m = line.match(RE_HEADER))) {
      push();
      const name = (m[1] ?? m[3])!.trim();
      cur = { start: parseTimestamp((m[2] ?? m[4])!), speaker: name, text: '' };
      sawLabel = true;
    } else if ((m = line.match(RE_NAME_TEXT)) && isSpeakerLabel(m[1]!)) {
      push();
      cur = { speaker: m[1]!.trim(), text: m[2]!, start: pendingStart };
      pendingStart = undefined;
      sawLabel = true;
    } else if ((m = line.match(RE_TS_ONLY))) {
      pendingStart = parseTimestamp(m[1]!);
    } else if (cur) {
      cur.text += (cur.text ? ' ' : '') + line;
    } else {
      cur = { text: line, start: pendingStart };
      pendingStart = undefined;
    }
  }
  push();

  // If labels were found, unlabelled stray lines before the first label are kept as-is.
  return sawLabel ? out : out.map((s) => ({ ...s, speaker: undefined }));
}

/** Merge consecutive turns by the same speaker into one segment. */
export function mergeTurns(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    const prev = out.at(-1);
    if (prev && s.speaker && prev.speaker === s.speaker) {
      prev.text = `${prev.text} ${s.text}`;
      if (s.end !== undefined) prev.end = s.end;
    } else {
      out.push({ ...s });
    }
  }
  return out;
}

export function parseTranscript(input: string): Segment[] {
  const text = input.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const isVtt = /^WEBVTT/.test(text.trimStart()) || lines.some((l) => RE_VTT_TIME.test(l.trim()));
  const segments = isVtt ? parseVtt(lines) : parseLines(lines);
  return mergeTurns(segments.filter((s) => s.text.trim()));
}

export function speakerLabels(segments: readonly Segment[]): string[] {
  return [...new Set(segments.map((s) => s.speaker).filter((s): s is string => !!s))];
}

/** Text form fed to the LLM: "[1:23] Rayaan Syed: ...". */
export function renderSegment(s: Segment, speakerMap: Record<string, string> = {}): string {
  const ts = s.start !== undefined ? `[${formatTimestamp(s.start)}] ` : '';
  const who = s.speaker ? `${speakerMap[s.speaker] ?? s.speaker}: ` : '';
  return `${ts}${who}${s.text}`;
}
