/**
 * Attendee name resolution.
 *
 * ASR routinely misspells names ("Rayaan" -> "Ryan"), and LLMs echo whatever spelling they see.
 * The attendee list is treated as the source of truth, applied in three layers:
 *   1. Whisper is primed with the names (hotwords / initial prompt) — see pipeline.ts.
 *   2. Deterministic correction of the transcript text: capitalised tokens that sound like or are
 *      spelled close to an attendee name are rewritten to the attendee's spelling.
 *   3. Speaker labels and action-item owners are snapped to the canonical attendee entry.
 *
 * Matching combines Jaro-Winkler string similarity with Double Metaphone phonetic keys, so
 * "Ryan" ~ "Rayaan" (same sound) and "Osman" ~ "Othman" (close spelling) both resolve.
 */
import { doubleMetaphone } from 'double-metaphone';

export interface Attendee {
  /** The name exactly as the user typed it in the attendee list. */
  name: string;
  /** Individual name words, e.g. ["Rayaan", "Syed"]. */
  parts: string[];
}

export interface Roster {
  attendees: Attendee[];
}

export interface NameMatch {
  attendee: Attendee;
  /** The attendee name word that matched (used for in-text replacement). */
  part: string;
  score: number;
  method: 'exact' | 'part' | 'fuzzy' | 'phonetic';
}

export interface NameCorrection {
  from: string;
  to: string;
  count: number;
}

/** Score needed to accept a fuzzy / phonetic match. */
const ACCEPT = 0.88;
/** Best candidate must beat the runner-up by this much, otherwise the match is ambiguous. */
const MARGIN = 0.03;

const GENERIC_SPEAKER = /^(speaker|spk|participant|person|unknown|guest|user|voice|s)[\s_#-]*[a-z]?\d*$/i;

/** Capitalised words that are never treated as misheard names. */
const COMMON_WORDS = new Set(
  `i i'm im ok okay yeah yes yep no nope so and but or the a an this that these those we you they he she it
   hi hey hello thanks thank right well alright sure great good cool fine also then now just maybe actually
   basically anyway please sorry what when where who why how which there here if because since let lets
   our my your their his her its us them me one two three four five first second next last today tomorrow
   yesterday monday tuesday wednesday thursday friday saturday sunday january february march april may june
   july august september october november december morning afternoon evening week weekend month year
   english google zoom teams slack excel word powerpoint outlook github jira notion figma python react
   javascript typescript android ios apple microsoft amazon facebook meta openai whisper deepseek supabase
   api ui ux qa ceo cto cfo hr pm mr mrs ms dr prof sir madam team everyone everybody guys folks all
   agenda action actions item items decision decisions summary notes note meeting meetings project update
   question questions answer issue issues task tasks deadline budget client clients customer customers
   sprint demo review plan report chapter section figure table appendix university college school`.split(/\s+/),
);

// ---------------------------------------------------------------------------
// String helpers
// ---------------------------------------------------------------------------

export function normaliseName(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Jaro-Winkler similarity in [0, 1]. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatch = new Array<boolean>(a.length).fill(false);
  const bMatch = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - window);
    const hi = Math.min(b.length - 1, i + window);
    for (let j = lo; j <= hi; j++) {
      if (bMatch[j] || a[i] !== b[j]) continue;
      aMatch[i] = bMatch[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatch[i]) continue;
    while (!bMatch[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions / 2) / m) / 3;
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

function phoneticKeys(word: string): string[] {
  const [primary, secondary] = doubleMetaphone(word);
  return [...new Set([primary, secondary].filter((k) => k && k.length >= 2))];
}

/** True when two single words share a Double Metaphone key (they sound alike). */
export function soundsAlike(a: string, b: string): boolean {
  const ka = phoneticKeys(a);
  if (!ka.length) return false;
  const kb = new Set(phoneticKeys(b));
  return ka.some((k) => kb.has(k));
}

/** Similarity of one word to one attendee name word, with a phonetic boost. */
function wordScore(token: string, part: string): { score: number; method: NameMatch['method'] } {
  const t = normaliseName(token);
  const p = normaliseName(part);
  if (!t || !p) return { score: 0, method: 'fuzzy' };
  if (t === p) return { score: 1, method: 'exact' };
  const jw = jaroWinkler(t, p);
  // Same sound and reasonably close spelling, e.g. "ryan" / "rayaan" (JW 0.83, both "RN").
  if (jw >= 0.7 && soundsAlike(t, p) && t[0] === p[0]) return { score: Math.max(jw, 0.92), method: 'phonetic' };
  return { score: jw, method: 'fuzzy' };
}

// ---------------------------------------------------------------------------
// Roster
// ---------------------------------------------------------------------------

export function buildRoster(names: readonly string[]): Roster {
  const seen = new Set<string>();
  const attendees: Attendee[] = [];
  for (const raw of names) {
    const name = raw.replace(/\s+/g, ' ').trim();
    const key = normaliseName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    attendees.push({ name, parts: name.split(' ').filter((p) => /[A-Za-zÀ-ɏ]/.test(p)) });
  }
  return { attendees };
}

export function isGenericSpeakerLabel(label: string): boolean {
  return GENERIC_SPEAKER.test(label.trim());
}

/**
 * Resolve any name-ish string (a speaker label, an LLM-produced owner, a word in the transcript)
 * to an attendee. Returns null when nothing is close enough or the match is ambiguous.
 */
export function resolveName(raw: string | null | undefined, roster: Roster): NameMatch | null {
  if (!raw || !roster.attendees.length) return null;
  const q = normaliseName(raw);
  if (!q) return null;

  // 1. Exact full-name match always wins.
  const exact = roster.attendees.find((a) => normaliseName(a.name) === q);
  if (exact) return { attendee: exact, part: exact.parts[0] ?? exact.name, score: 1, method: 'exact' };

  const tokens = q.split(' ');
  const scored = roster.attendees.map((attendee) => {
    let best: { score: number; part: string; method: NameMatch['method'] } = { score: 0, part: '', method: 'fuzzy' };
    // Whole string vs whole name (handles "Mustafa Osman" vs "Mustafa Othman").
    const full = jaroWinkler(q, normaliseName(attendee.name));
    if (tokens.length > 1 && full > best.score) best = { score: full, part: attendee.parts[0] ?? '', method: 'fuzzy' };
    // Any word vs any name part (handles first-name-only references).
    for (const token of tokens) {
      for (const part of attendee.parts) {
        const s = wordScore(token, part);
        const score = s.method === 'exact' ? 0.97 : s.score;
        if (score > best.score) best = { score, part, method: s.method === 'exact' ? 'part' : s.method };
      }
    }
    return { attendee, ...best };
  });

  scored.sort((x, y) => y.score - x.score);
  const [top, runnerUp] = scored;
  if (!top || top.score < ACCEPT) return null;
  if (runnerUp && top.score - runnerUp.score < MARGIN) return null; // e.g. two attendees called "Ali"
  return { attendee: top.attendee, part: top.part, score: Number(top.score.toFixed(3)), method: top.method };
}

// ---------------------------------------------------------------------------
// Transcript text correction
// ---------------------------------------------------------------------------

const CAPITALISED_WORD = /\b[A-Z][A-Za-zÀ-ɏ]+\b/g;

/** Is every occurrence of `word` at the start of a sentence and not used vocatively ("Ryan, ...")? */
function onlySentenceInitial(text: string, word: string): boolean {
  const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'g');
  for (const m of text.matchAll(re)) {
    const before = text.slice(0, m.index).replace(/[ \t]+$/, ''); // keep newlines: they end segments
    const sentenceStart = before === '' || /[.!?:\n"]$/.test(before);
    const vocative = text.startsWith(',', m.index + word.length);
    if (!sentenceStart || vocative) return false;
  }
  return true;
}

/**
 * Work out which spellings in `text` should be rewritten to attendee spellings.
 * Returns phrase -> replacement, longest phrases first.
 */
export function computeNameCorrections(text: string, roster: Roster): Map<string, string> {
  const fixes = new Map<string, string>();
  if (!roster.attendees.length || !text) return fixes;

  const canonicalParts = new Set(roster.attendees.flatMap((a) => a.parts));
  const lowercaseWords = new Set(text.match(/\b[a-z][a-z']+\b/g) ?? []);
  const candidates = new Set(text.match(CAPITALISED_WORD) ?? []);

  // Pass 1: single words ("Ryan" -> "Rayaan").
  for (const word of candidates) {
    if (canonicalParts.has(word) || word.length < 3) continue;
    const lower = word.toLowerCase();
    if (COMMON_WORDS.has(lower) || lowercaseWords.has(lower)) continue; // an ordinary word here
    if (onlySentenceInitial(text, word)) continue;
    const match = resolveName(word, roster);
    if (match && match.method !== 'exact' && match.part !== word) fixes.set(word, match.part);
  }

  // Pass 2: surname after a (corrected) first name ("Mustafa Osman" -> "Mustafa Othman").
  const corrected = applyNameCorrections(text, fixes).text;
  for (const a of roster.attendees) {
    for (let i = 0; i < a.parts.length - 1; i++) {
      const first = a.parts[i]!;
      const next = a.parts[i + 1]!;
      const re = new RegExp(`\\b${escapeRegExp(first)}\\s+([A-Z][A-Za-z\\u00C0-\\u024F]+)\\b`, 'g');
      for (const m of corrected.matchAll(re)) {
        const heard = m[1]!;
        if (heard === next || canonicalParts.has(heard)) continue;
        const s = wordScore(heard, next);
        if (s.score >= 0.8) fixes.set(`${first} ${heard}`, `${first} ${next}`);
      }
    }
  }
  return fixes;
}

/** Apply phrase replacements on whole-word boundaries; returns the new text and per-phrase counts. */
export function applyNameCorrections(
  text: string,
  fixes: Map<string, string>,
): { text: string; corrections: NameCorrection[] } {
  if (!fixes.size || !text) return { text, corrections: [] };
  const counts = new Map<string, number>();
  const phrases = [...fixes.keys()].sort((x, y) => y.length - x.length);
  const re = new RegExp(`\\b(${phrases.map(escapeRegExp).join('|')})\\b`, 'g');
  const out = text.replace(re, (m) => {
    counts.set(m, (counts.get(m) ?? 0) + 1);
    return fixes.get(m) ?? m;
  });
  const corrections = [...counts].map(([from, count]) => ({ from, to: fixes.get(from)!, count }));
  return { text: out, corrections };
}

/** Merge correction lists (e.g. from many segments) into totals. */
export function mergeCorrections(lists: NameCorrection[][]): NameCorrection[] {
  const total = new Map<string, NameCorrection>();
  for (const c of lists.flat()) {
    const key = `${c.from}\u0000${c.to}`;
    const prev = total.get(key);
    total.set(key, prev ? { ...prev, count: prev.count + c.count } : { ...c });
  }
  return [...total.values()].sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------------------
// Speakers & owners
// ---------------------------------------------------------------------------

/** Map non-generic speaker labels ("Ryan", "rayaan syed") to attendee names. */
export function resolveSpeakers(labels: readonly string[], roster: Roster): Record<string, string> {
  const map: Record<string, string> = {};
  for (const label of labels) {
    if (isGenericSpeakerLabel(label)) continue;
    const m = resolveName(label, roster);
    if (m) map[label] = m.attendee.name;
  }
  return map;
}

/** When the user gave no attendee list, real speaker labels in a pasted transcript become the list. */
export function inferAttendeesFromLabels(labels: readonly string[]): string[] {
  return buildRoster(labels.filter((l) => !isGenericSpeakerLabel(l))).attendees.map((a) => a.name);
}

const NO_OWNER = /^(none|null|n\/?a|unassigned|unknown|tbd|tbc|nobody|no one|-|)$/i;

/** Snap an LLM-produced owner to the attendee list. Unknown names are kept as-is (could be external). */
export function resolveOwner(raw: string | null | undefined, roster: Roster): string | null {
  const v = (raw ?? '').trim();
  if (NO_OWNER.test(v)) return null;
  return resolveName(v, roster)?.attendee.name ?? v;
}
