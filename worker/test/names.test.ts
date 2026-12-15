import { describe, expect, it } from 'vitest';
import {
  applyNameCorrections,
  buildRoster,
  computeNameCorrections,
  inferAttendeesFromLabels,
  isGenericSpeakerLabel,
  jaroWinkler,
  resolveName,
  resolveOwner,
  resolveSpeakers,
  soundsAlike,
} from '../src/names.js';
import { resolveTranscriptNames } from '../src/pipeline.js';

const roster = buildRoster(['Rayaan Syed', 'Mustafa Othman', 'Zailan Arabee']);

describe('similarity primitives', () => {
  it('jaro-winkler behaves', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 2);
    expect(jaroWinkler('abc', 'abc')).toBe(1);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
  });

  it('detects names that sound alike', () => {
    expect(soundsAlike('Ryan', 'Rayaan')).toBe(true);
    expect(soundsAlike('Ryan', 'Mustafa')).toBe(false);
  });
});

describe('resolveName', () => {
  it('snaps a misheard first name to the attendee (Ryan → Rayaan Syed)', () => {
    expect(resolveName('Ryan', roster)?.attendee.name).toBe('Rayaan Syed');
    expect(resolveName('Ryan', roster)?.part).toBe('Rayaan');
  });

  it('matches exact names, first names, surnames and case variants', () => {
    expect(resolveName('rayaan syed', roster)?.method).toBe('exact');
    expect(resolveName('Mustafa', roster)?.attendee.name).toBe('Mustafa Othman');
    expect(resolveName('othman', roster)?.attendee.name).toBe('Mustafa Othman');
  });

  it('matches a misspelled full name', () => {
    expect(resolveName('Mustafa Osman', roster)?.attendee.name).toBe('Mustafa Othman');
  });

  it('rejects unrelated names', () => {
    expect(resolveName('Brian', roster)).toBeNull();
    expect(resolveName('Jennifer', roster)).toBeNull();
  });

  it('refuses to guess between two attendees with the same first name', () => {
    const twoAlis = buildRoster(['Ali Khan', 'Ali Hassan']);
    expect(resolveName('Ali', twoAlis)).toBeNull();
    expect(resolveName('Ali Khan', twoAlis)?.attendee.name).toBe('Ali Khan');
  });

  it('returns null with no attendee list', () => {
    expect(resolveName('Ryan', buildRoster([]))).toBeNull();
  });
});

describe('transcript name correction', () => {
  it('rewrites misheard names to the attendee spelling', () => {
    const text = "Okay thanks Ryan. Ryan, can you send the deck by Friday?\nMustafa Osman said it's fine.";
    const fixes = computeNameCorrections(text, roster);
    expect(fixes.get('Ryan')).toBe('Rayaan');
    expect(fixes.get('Mustafa Osman')).toBe('Mustafa Othman');
    const out = applyNameCorrections(text, fixes);
    expect(out.text).toBe("Okay thanks Rayaan. Rayaan, can you send the deck by Friday?\nMustafa Othman said it's fine.");
    expect(out.corrections).toContainEqual({ from: 'Ryan', to: 'Rayaan', count: 2 });
  });

  it('leaves ordinary words alone', () => {
    const text = 'Run the tests first. We run them every day. Rain delayed the site visit.';
    expect(computeNameCorrections(text, roster).size).toBe(0);
  });

  it('does not touch names that are already right or unrelated people', () => {
    const text = 'Rayaan met Brian and Mustafa yesterday.';
    expect(computeNameCorrections(text, roster).size).toBe(0);
  });

  it('applies one correction table across every segment', () => {
    const { segments, corrections } = resolveTranscriptNames(
      [{ text: 'Ryan, can you take this?' }, { text: 'Sure. I will email Ryan the notes.' }],
      roster,
    );
    expect(segments.map((s) => s.text)).toEqual(['Rayaan, can you take this?', 'Sure. I will email Rayaan the notes.']);
    expect(corrections).toEqual([{ from: 'Ryan', to: 'Rayaan', count: 2 }]);
  });
});

describe('speakers and owners', () => {
  it('maps real speaker labels to attendees and skips generic ones', () => {
    expect(resolveSpeakers(['Ryan', 'Speaker 1', 'SPEAKER_00', 'mustafa'], roster)).toEqual({
      Ryan: 'Rayaan Syed',
      mustafa: 'Mustafa Othman',
    });
  });

  it('recognises generic labels', () => {
    for (const l of ['Speaker 1', 'SPEAKER_01', 'speaker-2', 'Unknown', 'Guest 3', 'S1']) expect(isGenericSpeakerLabel(l)).toBe(true);
    expect(isGenericSpeakerLabel('Rayaan')).toBe(false);
  });

  it('snaps action-item owners to the attendee list', () => {
    expect(resolveOwner('Ryan', roster)).toBe('Rayaan Syed');
    expect(resolveOwner('Rayaan', roster)).toBe('Rayaan Syed');
    expect(resolveOwner('Unassigned', roster)).toBeNull();
    expect(resolveOwner(null, roster)).toBeNull();
    expect(resolveOwner('The client', roster)).toBe('The client'); // external party kept as-is
  });

  it('infers attendees from pasted speaker labels', () => {
    expect(inferAttendeesFromLabels(['Rayaan Syed', 'Speaker 2', 'rayaan syed', 'Mustafa'])).toEqual(['Rayaan Syed', 'Mustafa']);
  });
});
