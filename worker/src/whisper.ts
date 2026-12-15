/** Client for the self-hosted Whisper service (../whisper). */
import { Agent, FormData, fetch } from 'undici';

export interface WhisperSegment {
  start: number;
  end: number;
  text: string;
}

export interface WhisperResult {
  text: string;
  segments: WhisperSegment[];
  language: string | null;
  duration: number | null;
  processing_seconds: number;
  engine: string;
}

export class WhisperUnavailableError extends Error {
  constructor(url: string, cause: string) {
    super(`Whisper service unreachable at ${url} (${cause}) — start it with "docker compose up -d whisper"`);
    this.name = 'WhisperUnavailableError';
  }
}

// Long recordings can take minutes before the response headers arrive: disable undici's 300s default.
const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0, connectTimeout: 10_000 });

export async function whisperHealth(url: string): Promise<{ status: string; model: string; device: string | null } | null> {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? ((await res.json()) as { status: string; model: string; device: string | null }) : null;
  } catch {
    return null;
  }
}

export async function transcribeAudio(
  url: string,
  audio: Blob,
  filename: string,
  opts: { language?: string; initialPrompt?: string; hotwords?: string } = {},
): Promise<WhisperResult> {
  const form = new FormData();
  form.append('file', audio, filename);
  if (opts.language) form.append('language', opts.language);
  if (opts.initialPrompt) form.append('initial_prompt', opts.initialPrompt);
  if (opts.hotwords) form.append('hotwords', opts.hotwords);

  let res;
  try {
    res = await fetch(`${url}/transcribe`, { method: 'POST', body: form, dispatcher });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    throw new WhisperUnavailableError(url, err.cause?.code ?? err.message);
  }
  if (res.status === 503) throw new WhisperUnavailableError(url, 'model still loading');
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Whisper failed (HTTP ${res.status}): ${detail.slice(0, 300)}`);
  }
  return (await res.json()) as WhisperResult;
}
