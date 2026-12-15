import { describe, expect, it } from 'vitest';
import { formatTimestamp, parseTimestamp, parseTranscript, renderSegment, speakerLabels } from '../src/transcript.js';

describe('timestamps', () => {
  it('parses and formats', () => {
    expect(parseTimestamp('01:02')).toBe(62);
    expect(parseTimestamp('1:02:03')).toBe(3723);
    expect(parseTimestamp('00:00:01,500')).toBeCloseTo(1.5);
    expect(formatTimestamp(62)).toBe('1:02');
    expect(formatTimestamp(3723)).toBe('1:02:03');
  });
});

describe('parseTranscript', () => {
  it('parses "Name: text" lines and merges consecutive turns', () => {
    const segs = parseTranscript('Rayaan: Morning all.\nRayaan: Quick update first.\nMustafa Othman: Go ahead.\n');
    expect(segs).toEqual([
      { speaker: 'Rayaan', text: 'Morning all. Quick update first.', start: undefined },
      { speaker: 'Mustafa Othman', text: 'Go ahead.', start: undefined },
    ]);
  });

  it('parses timestamped lines', () => {
    const segs = parseTranscript('[00:00:05] Rayaan: Hello.\n[00:01:10] Speaker 2: Hi there.');
    expect(segs[0]).toMatchObject({ start: 5, speaker: 'Rayaan', text: 'Hello.' });
    expect(segs[1]).toMatchObject({ start: 70, speaker: 'Speaker 2' });
  });

  it('parses WebVTT with voice tags', () => {
    const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
<v Rayaan Syed>Let's start with the budget.</v>

2
00:00:04.500 --> 00:00:07.000
<v Mustafa Othman>Sounds good.</v>`;
    const segs = parseTranscript(vtt);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ start: 1, end: 4, speaker: 'Rayaan Syed', text: "Let's start with the budget." });
  });

  it('parses Teams/Otter style "Name  0:03" headers', () => {
    const segs = parseTranscript('Rayaan Syed   0:03\nWelcome everyone.\nLet us begin.\n\nMustafa Othman   0:15\nThanks.');
    expect(segs).toEqual([
      { start: 3, speaker: 'Rayaan Syed', text: 'Welcome everyone. Let us begin.' },
      { start: 15, speaker: 'Mustafa Othman', text: 'Thanks.' },
    ]);
  });

  it('treats prose without labels as paragraphs', () => {
    const segs = parseTranscript('We discussed the budget.\nIt was fine.\n\nNext we covered hiring.');
    expect(segs.map((s) => s.text)).toEqual(['We discussed the budget. It was fine.', 'Next we covered hiring.']);
    expect(speakerLabels(segs)).toEqual([]);
  });

  it('does not mistake "Note:" or "Action:" for speakers', () => {
    const segs = parseTranscript('Rayaan: Here is the plan.\nNote: this is tentative.');
    expect(speakerLabels(segs)).toEqual(['Rayaan']);
  });
});

describe('renderSegment', () => {
  it('applies the speaker map', () => {
    expect(renderSegment({ start: 65, speaker: 'Speaker 1', text: 'Hi' }, { 'Speaker 1': 'Rayaan Syed' })).toBe('[1:05] Rayaan Syed: Hi');
  });
});
