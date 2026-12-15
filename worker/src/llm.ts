/**
 * LLM client over the standard OpenAI-compatible chat-completions interface.
 *
 * DeepSeek is the default (report §2.3.5); any compatible provider (OpenRouter, a local server, …)
 * works by changing LLM_BASE_URL / LLM_MODEL — the mitigation for the "API pricing or availability
 * change" risk in report §3.1.4. LLM_PROVIDER=mock runs a deterministic offline stand-in for tests.
 */
import type { LlmConfig } from './config.js';
import { mockComplete } from './mock-llm.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmResult {
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
}

export interface LlmClient {
  readonly label: string;
  completeJson(messages: ChatMessage[], opts?: { maxTokens?: number }): Promise<LlmResult>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class OpenAiCompatibleClient implements LlmClient {
  readonly label: string;

  constructor(private readonly cfg: LlmConfig) {
    this.label = `${cfg.provider}:${cfg.model}`;
  }

  async completeJson(messages: ChatMessage[], opts: { maxTokens?: number } = {}): Promise<LlmResult> {
    if (!this.cfg.apiKey) {
      throw new LlmError('LLM_API_KEY is empty — paste your DeepSeek key into .env, restart the worker, then press Retry.');
    }
    const body: Record<string, unknown> = {
      model: this.cfg.model,
      messages,
      response_format: { type: 'json_object' },
      temperature: 0.2,
      max_tokens: opts.maxTokens ?? 8000,
      stream: false,
    };
    // DeepSeek-specific switch; omitted for other providers so they don't reject an unknown field.
    if (this.cfg.thinking) body.thinking = { type: this.cfg.thinking };

    let lastErr: unknown;
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        return await this.once(body);
      } catch (e) {
        lastErr = e;
        if (!(e instanceof LlmError && e.retryable) || attempt === 4) break;
        await sleep(2000 * 2 ** (attempt - 1));
      }
    }
    throw lastErr;
  }

  private async once(body: Record<string, unknown>): Promise<LlmResult> {
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(300_000),
      });
    } catch (e) {
      throw new LlmError(`LLM request failed: ${(e as Error).message}`, true);
    }

    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      const retryable = res.status === 429 || res.status >= 500;
      const hint = res.status === 401 ? ' (check LLM_API_KEY)' : res.status === 402 ? ' (insufficient API balance)' : '';
      throw new LlmError(`LLM HTTP ${res.status}${hint}: ${detail}`, retryable);
    }

    const json = (await res.json()) as {
      model?: string;
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = json.choices?.[0];
    const content = choice?.message?.content ?? '';
    if (choice?.finish_reason === 'length') throw new LlmError('LLM output was cut off (max_tokens reached)', false);
    if (!content.trim()) throw new LlmError('LLM returned empty content', true);
    return {
      content,
      model: json.model ?? String(body.model),
      promptTokens: json.usage?.prompt_tokens ?? 0,
      completionTokens: json.usage?.completion_tokens ?? 0,
    };
  }
}

class MockClient implements LlmClient {
  readonly label = 'mock:heuristic';

  async completeJson(messages: ChatMessage[]): Promise<LlmResult> {
    const content = JSON.stringify(mockComplete(messages));
    return { content, model: this.label, promptTokens: 0, completionTokens: 0 };
  }
}

export function createLlmClient(cfg: LlmConfig): LlmClient {
  return cfg.provider === 'mock' ? new MockClient() : new OpenAiCompatibleClient(cfg);
}
