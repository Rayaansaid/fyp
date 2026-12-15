/**
 * Minutely pipeline worker.
 * Polls the meetings queue (claim_next_meeting uses FOR UPDATE SKIP LOCKED, so several workers
 * can run safely), processes one meeting at a time, and records failures on the meeting row.
 */
import { createClient } from '@supabase/supabase-js';
import ws from 'ws';
import { config } from './config.js';
import type { Database } from './database.types.js';
import { LinkError } from './links.js';
import { createLlmClient, LlmError } from './llm.js';
import { processMeeting, type Meeting } from './pipeline.js';
import { whisperHealth, WhisperUnavailableError } from './whisper.js';

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type RealtimeTransport = NonNullable<NonNullable<NonNullable<Parameters<typeof createClient>[2]>['realtime']>['transport']>;

const sb = createClient<Database>(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { transport: ws as unknown as RealtimeTransport }, // Node 20 has no global WebSocket
});
const llm = createLlmClient(config.llm);

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (stopping) process.exit(1);
    stopping = true;
    log(`${sig} received — finishing current job, then exiting (press again to force)`);
  });
}

function isTransient(e: unknown): boolean {
  return e instanceof WhisperUnavailableError || ((e instanceof LlmError || e instanceof LinkError) && e.retryable);
}

async function handleFailure(m: Meeting, e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  const retry = isTransient(e) && m.attempts < config.maxAttempts;
  log(`[${m.id.slice(0, 8)}] ${retry ? 'transient error, will retry' : 'FAILED'}: ${message}`);
  await sb
    .from('meetings')
    .update(
      retry
        ? { status: 'queued', stage_detail: `Retrying shortly: ${message}`, claimed_at: null }
        : { status: 'failed', stage_detail: null, error: message },
    )
    .eq('id', m.id);
  if (retry) await sleep(15_000);
}

async function main() {
  const w = await whisperHealth(config.whisperUrl);
  log(`Minutely worker starting`);
  log(`  supabase: ${config.supabaseUrl}`);
  log(`  whisper : ${config.whisperUrl} → ${w ? `${w.status} (${w.model} on ${w.device})` : 'NOT REACHABLE (audio jobs will wait)'}`);
  log(`  llm     : ${llm.label}${config.llm.provider !== 'mock' && !config.llm.apiKey ? '  ⚠ LLM_API_KEY is empty' : ''}`);

  while (!stopping) {
    const { data, error } = await sb.rpc('claim_next_meeting');
    if (error) {
      log(`queue error: ${error.message}`);
      await sleep(config.pollMs * 3);
      continue;
    }
    const meeting = (data as Meeting[] | null)?.[0];
    if (!meeting) {
      await sleep(config.pollMs);
      continue;
    }
    log(`[${meeting.id.slice(0, 8)}] claimed "${meeting.title}" (${meeting.source}, attempt ${meeting.attempts})`);
    try {
      await processMeeting(
        {
          sb,
          llm,
          whisperUrl: config.whisperUrl,
          whisperLanguage: config.whisperLanguage,
          bucket: config.bucket,
          allowPrivateLinks: config.allowPrivateLinks,
          log,
        },
        meeting,
      );
    } catch (e) {
      await handleFailure(meeting, e);
    }
  }
  log('worker stopped');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
