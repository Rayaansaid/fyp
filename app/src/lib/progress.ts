/** What the user is told while a meeting is processed. */
import type { Meeting } from './types';

export type ProgressSource = Pick<Meeting, 'status' | 'stage_detail' | 'source'>;

export interface Phase {
  /** Changes whenever the text should change. */
  key: string;
  text: string;
  /** For steps that can run long: a follow-up line once the step has taken this many seconds. */
  later?: { after: number; text: string };
}

/**
 * Plain-language progress line for the worker's current step. The worker reports technical stages
 * (`status` plus `stage_detail`, e.g. "Transcribing with Whisper", "Consolidating summary"); the user
 * only sees how far along their meeting is.
 */
export function processingPhase(m: ProgressSource): Phase {
  const detail = m.stage_detail ?? '';
  if (m.status === 'queued') {
    return detail.startsWith('Retrying')
      ? { key: 'retry', text: 'Taking a little longer than usual…' }
      : { key: 'queued', text: 'Starting processing…', later: { after: 20, text: 'Still starting up…' } };
  }
  if (m.status === 'transcribing') {
    if (detail.startsWith('Downloading')) return { key: 'download', text: 'Opening your recording…' };
    if (detail.startsWith('Fetching') || m.source === 'link') return { key: 'fetch', text: 'Fetching your meeting…' };
    return { key: 'listen', text: 'Listening to the recording…', later: { after: 25, text: 'Still listening. Longer recordings take a few minutes…' } };
  }
  if (detail.startsWith('Consolidating')) return { key: 'final', text: 'Almost done…' };
  if (detail.startsWith('Extracting')) {
    const parts = /\((\d+)\/(\d+) parts\)/.exec(detail);
    if (parts) {
      const part = Math.min(Number(parts[1]) + 1, Number(parts[2]));
      return { key: `extract-${part}`, text: `Going through the meeting, part ${part} of ${parts[2]}…` };
    }
    return { key: 'extract', text: 'Picking out decisions and action items…' };
  }
  return { key: 'read', text: 'Reading through the conversation…' };
}
