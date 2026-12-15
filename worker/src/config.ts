import { existsSync } from 'node:fs';
import path from 'node:path';

// Load the repo-root .env when running locally (in Docker, compose injects env vars instead).
const rootEnv = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

function env(name: string, fallback = ''): string {
  return (process.env[name] ?? '').trim() || fallback;
}

function required(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing required env var ${name} (see .env.example)`);
  return v;
}

export const config = {
  supabaseUrl: required('SUPABASE_URL'),
  supabaseKey: required('SUPABASE_SERVICE_ROLE_KEY'),
  bucket: 'recordings',

  whisperUrl: env('WHISPER_URL', 'http://localhost:9000').replace(/\/+$/, ''),
  whisperLanguage: env('WHISPER_LANGUAGE', 'en'),

  llm: {
    provider: env('LLM_PROVIDER', 'deepseek').toLowerCase(),
    baseUrl: env('LLM_BASE_URL', 'https://api.deepseek.com').replace(/\/+$/, ''),
    apiKey: env('LLM_API_KEY'),
    model: env('LLM_MODEL', 'deepseek-flash'),
    thinking: env('LLM_THINKING').toLowerCase() as '' | 'enabled' | 'disabled',
  },

  // Local testing only: let meeting links point at localhost / private IPs.
  allowPrivateLinks: env('LINK_ALLOW_PRIVATE') === '1',

  pollMs: Number(env('WORKER_POLL_INTERVAL_MS', '3000')),
  maxAttempts: 3,
};

export type LlmConfig = typeof config.llm;
