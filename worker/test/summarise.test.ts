import { describe, expect, it } from 'vitest';
import { createLlmClient, type LlmClient } from '../src/llm.js';
import { chunkLines, summarise } from '../src/summarise.js';
import { parseTranscript } from '../src/transcript.js';

const mock = createLlmClient({ provider: 'mock', baseUrl: '', apiKey: '', model: '', thinking: '' });

const TRANSCRIPT = `Rayaan Syed: Morning everyone, let's go through the launch plan.
Mustafa Othman: We agreed to go with the March 14 launch date.
Rayaan Syed: Great. I'll update the project timeline by Friday.
Mustafa Othman: Zailan, can you prepare the user testing survey?
Zailan Arabee: Sure, I will have it ready by next Monday.
Rayaan Syed: We also need to book the demo room.`;

describe('chunkLines', () => {
  it('keeps short transcripts in one chunk', () => {
    expect(chunkLines(['a', 'b', 'c'])).toEqual(['a\nb\nc']);
  });

  it('splits long transcripts with overlap and never loses lines', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line ${i} `.padEnd(100, 'x'));
    const chunks = chunkLines(lines, 1000, 2);
    expect(chunks.length).toBeGreaterThan(1);
    for (const l of lines) expect(chunks.some((c) => c.includes(l))).toBe(true);
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
  });
});

describe('summarise (mock LLM)', () => {
  it('produces structured minutes with action items and owners', async () => {
    const result = await summarise(mock, {
      title: 'Launch planning',
      attendees: ['Rayaan Syed', 'Mustafa Othman', 'Zailan Arabee'],
      segments: parseTranscript(TRANSCRIPT),
      speakerMap: {},
    });
    expect(result.overview.length).toBeGreaterThan(10);
    expect(result.decisions.some((d) => /March 14/.test(d.text))).toBe(true);
    const owners = result.action_items.map((a) => a.owner);
    expect(owners).toContain('Rayaan Syed');
    expect(owners).toContain('Zailan');
    expect(result.action_items.find((a) => a.owner === 'Rayaan Syed')?.due).toBe('Friday');
    expect(result.chunkCount).toBe(1);
  });

  it('recovers from a malformed model reply by asking again', async () => {
    let calls = 0;
    const flaky: LlmClient = {
      label: 'flaky',
      async completeJson(messages) {
        calls++;
        if (calls === 1) return { content: 'not json', model: 'flaky', promptTokens: 1, completionTokens: 1 };
        return mock.completeJson(messages);
      },
    };
    const result = await summarise(flaky, { title: 't', attendees: [], segments: parseTranscript(TRANSCRIPT), speakerMap: {} });
    expect(result.action_items.length).toBeGreaterThan(0);
    expect(calls).toBe(3); // map (bad) → map retry → reduce
  });

  it('rejects an empty transcript', async () => {
    await expect(summarise(mock, { title: 't', attendees: [], segments: [], speakerMap: {} })).rejects.toThrow(/empty/);
  });
});
