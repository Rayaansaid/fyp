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
import { resolveTranscriptNames, whisperPriming } from '../src/pipeline.js';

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

describe('name list (known names and "heard as" spellings)', () => {
  const known = [
    { name: 'Soo Wei', aliases: ['Sui'] },
    { name: 'Priya Nair', aliases: [] },
    { name: 'Rayaan Syed', aliases: ['Ryan'] },
  ];

  it('replaces a "heard as" spelling with the full name, everywhere it is capitalised', () => {
    const r = buildRoster(['Rayaan Syed'], known);
    const { segments, corrections } = resolveTranscriptNames(
      [
        { start: 0, end: 4, text: "Sui will send the deck by Friday." },
        { start: 4, end: 8, text: "Thanks Sui, and loop in Sui's manager." },
      ],
      r,
    );
    expect(segments.map((s) => s.text)).toEqual([
      'Soo Wei will send the deck by Friday.',
      "Thanks Soo Wei, and loop in Soo Wei's manager.",
    ]);
    expect(corrections).toEqual([{ from: 'Sui', to: 'Soo Wei', count: 3 }]);
  });

  it('leaves an alias alone where the transcript uses it as an ordinary lower-case word', () => {
    const r = buildRoster([], known);
    const fixes = computeNameCorrections('That ruling is sui generis. Sui agreed.', r);
    expect(fixes.has('Sui')).toBe(false);
  });

  it('does not double a surname that follows an aliased first name', () => {
    const r = buildRoster(['Rayaan Syed'], known);
    const fixes = computeNameCorrections('Ryan Syed will book the room. Ryan, can you check?', r);
    expect(applyNameCorrections('Ryan Syed will book the room. Ryan, can you check?', fixes).text).toBe(
      'Rayaan Syed will book the room. Rayaan Syed, can you check?',
    );
  });

  it('corrects close misspellings of name-list people who are not attendees', () => {
    const r = buildRoster(['Rayaan Syed'], known);
    const text = 'Priyah will review the survey. Thanks, Priyah.';
    expect(applyNameCorrections(text, computeNameCorrections(text, r)).text).toBe('Priya will review the survey. Thanks, Priya.');
  });

  it('resolves owners and speaker labels through the name list', () => {
    const r = buildRoster(['Rayaan Syed'], known);
    expect(resolveOwner('Sui', r)).toBe('Soo Wei');
    expect(resolveOwner('Priya', r)).toBe('Priya Nair');
    expect(resolveSpeakers(['Sui', 'Speaker 2'], r)).toEqual({ Sui: 'Soo Wei' });
  });

  it('prefers attendees, and keeps an attendee tie ambiguous instead of guessing from the list', () => {
    const tie = buildRoster(['Ali Hassan', 'Ali Rahman'], [{ name: 'Ali Tan' }]);
    expect(resolveOwner('Ali', tie)).toBe('Ali'); // ambiguous between attendees: kept as heard
    const one = buildRoster(['Ali Hassan'], [{ name: 'Ali Tan' }]);
    expect(resolveOwner('Ali', one)).toBe('Ali Hassan');
  });

  it('gives an attendee the "heard as" spellings of their name-list entry', () => {
    const r = buildRoster(['soo wei'], known);
    expect(r.attendees[0]).toMatchObject({ name: 'soo wei', aliases: ['Sui'] });
    expect(r.known.map((k) => k.name)).toEqual(['Priya Nair', 'Rayaan Syed']);
  });

  it('primes Whisper with attendees first, then other names from the list', () => {
    expect(whisperPriming(['Rayaan Syed'], known)).toEqual({
      initialPrompt: 'Meeting attendees: Rayaan Syed. Other people who may be mentioned: Soo Wei, Priya Nair.',
      hotwords: 'Rayaan Syed Soo Wei Priya Nair',
    });
    expect(whisperPriming([], [])).toEqual({ initialPrompt: undefined, hotwords: undefined });
  });
});
