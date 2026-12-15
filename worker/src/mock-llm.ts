/**
 * Offline heuristic stand-in for the LLM (LLM_PROVIDER=mock).
 * Used by the test suite and for demoing the pipeline without an API key. It reads the same
 * prompts the real model gets and returns JSON in the same shape, using keyword rules.
 * Quality is deliberately basic — it exists to exercise the pipeline, not to replace the model.
 */
import type { ChatMessage } from './llm.js';

const DAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const DUE = new RegExp(
  String.raw`\b(?:by|before|on|until)\s+((?:next\s+|this\s+)?(?:${DAYS}|tomorrow|tonight|today|week|month|end of (?:the |this |next )?(?:day|week|month)|\d{1,2}(?:st|nd|rd|th)?\s+\w+|\w+\s+\d{1,2}(?:st|nd|rd|th)?))`,
  'i',
);
const SELF_COMMIT = /\b(I'll|I will|I can|I'm going to|let me)\b/i;
const REQUEST = /\b([A-Z][a-z]+),?\s+(?:can|could|would|will) you\b|\b(?:can|could|would|will) you\b.*?,\s*([A-Z][a-z]+)\?/;
const ACTION_CUE = /\b(I'll|I will|I'm going to|let me|can you|could you|will you|would you|need(?:s)? to|have to|action item|follow up|make sure|please)\b/i;
const DECISION_CUE = /\b(decided|agreed|agree|let's go with|we'll go with|go ahead with|final decision|approved|settled on)\b/i;

interface Turn {
  speaker: string | null;
  text: string;
}

function between(s: string, open: string, close: string): string {
  const a = s.indexOf(open);
  const b = s.lastIndexOf(close);
  return a >= 0 && b > a ? s.slice(a + open.length, b).trim() : '';
}

function sentences(t: string): string[] {
  return t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 2);
}

function turns(transcript: string): Turn[] {
  return transcript
    .split('\n')
    .map((l) => l.replace(/^\[[\d:]+\]\s*/, ''))
    .map((l) => {
      const m = l.match(/^([^:]{1,40}):\s+(.*)$/);
      return m ? { speaker: m[1]!.trim(), text: m[2]! } : { speaker: null, text: l };
    })
    .filter((t) => t.text.trim());
}

function imperative(s: string): string {
  return s
    .replace(/^(so|okay|ok|right|and|also|yeah|well),?\s+/i, '')
    .replace(/^[A-Z][a-z]+,\s+/, '')
    .replace(/^(I'll|I will|I'm going to|let me|we need to|we have to|you need to|can you|could you|will you|would you|please)\s+/i, '')
    .replace(/[?.!]+$/, '')
    .replace(/^\w/, (c) => c.toUpperCase());
}

function mapStage(prompt: string) {
  const chunk = between(prompt, '<transcript>', '</transcript>');
  const ts = turns(chunk);
  const start = chunk.trim().match(/^\[([\d:]+)\]/)?.[1] ?? null;
  const actions: { description: string; owner: string | null; due: string | null; quote: string }[] = [];
  const decisions: { text: string; quote: string }[] = [];
  const keyPoints: string[] = [];

  for (const t of ts) {
    const ss = sentences(t.text);
    if (ss[0] && ss[0].length > 30 && keyPoints.length < 6) keyPoints.push(ss[0]);
    for (const s of ss) {
      if (DECISION_CUE.test(s)) decisions.push({ text: s.replace(/[.!]+$/, ''), quote: s });
      if (!ACTION_CUE.test(s) || s.length < 15) continue;
      const req = s.match(REQUEST);
      const owner = req ? (req[1] ?? req[2] ?? null) : SELF_COMMIT.test(s) ? t.speaker : null;
      actions.push({ description: imperative(s), owner, due: s.match(DUE)?.[1] ?? null, quote: s });
    }
  }

  const summary = sentences(ts.map((t) => t.text).join(' ')).slice(0, 2).join(' ');
  return {
    sections: [{ title: 'Discussion', summary, start, key_points: keyPoints, decisions, action_items: actions }],
    speaker_identities: [],
  };
}

function reduceStage(prompt: string) {
  let sections: {
    title?: string;
    summary?: string;
    start?: string | null;
    key_points?: string[];
    decisions?: unknown[];
    action_items?: { description: string }[];
  }[] = [];
  try {
    sections = JSON.parse(between(prompt, '<sections>', '</sections>'));
  } catch {
    sections = [];
  }
  const uniq = <T>(xs: T[], key: (x: T) => string) => {
    const seen = new Set<string>();
    return xs.filter((x) => !seen.has(key(x).toLowerCase()) && !!seen.add(key(x).toLowerCase()));
  };
  return {
    overview: `[Offline mock summary] ${sections.map((s) => s.summary ?? '').join(' ')}`.trim(),
    key_points: uniq(sections.flatMap((s) => s.key_points ?? []), (k) => k),
    decisions: sections.flatMap((s) => s.decisions ?? []),
    action_items: uniq(sections.flatMap((s) => s.action_items ?? []), (a) => a.description),
    topics: sections.map((s) => ({ title: s.title ?? 'Discussion', summary: s.summary ?? '', start: s.start ?? null })),
  };
}

export function mockComplete(messages: ChatMessage[]): unknown {
  const prompt = messages.filter((m) => m.role === 'user').at(0)?.content ?? '';
  return prompt.startsWith('STAGE: reduce') ? reduceStage(prompt) : mapStage(prompt);
}
