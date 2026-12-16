import Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../env.js';

export interface AiRequest {
  system: string;
  text: string;
  /** WebP. */
  image?: Buffer | null;
}

export interface AiResult {
  /** Null unless the outcome is ok. */
  text: string | null;
  outcome: 'ok' | 'refused' | 'timeout' | 'error';
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Millionths of a US dollar. */
  costMicrosUsd: number;
  durationMs: number;
}

/** Short texts written by Claude. Never throws: a failed call is a result too, and gets logged. */
export interface Ai {
  write(req: AiRequest): Promise<AiResult>;
}

const MODEL = 'claude-opus-5-5';
/** Retries included. Below the merchant web's 30 s, so the person gets our answer, not a cut-off. */
const TIMEOUT_MS = 25_000;
/** US dollars per million tokens, which is also millionths of a dollar per token. */
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
};
/** What the models that may step in for a refusal cost. */
const FALLBACK_PRICE = { input: 5, output: 25 };

/** Null without a key: AI features are then switched off everywhere. */
export function createAi(env: Env): Ai | null {
  return env.ANTHROPIC_API_KEY ? new ClaudeAi(env.ANTHROPIC_API_KEY) : null;
}

class ClaudeAi implements Ai {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 1 });
  }

  async write({ system, text, image }: AiRequest): Promise<AiResult> {
    const startedAt = Date.now();
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const failed = (outcome: AiResult['outcome']): AiResult => ({
      text: null,
      outcome,
      model: MODEL,
      inputTokens: 0,
      outputTokens: 0,
      costMicrosUsd: 0,
      durationMs: Date.now() - startedAt,
    });
    try {
      const res = await this.client.beta.messages.create(
        {
          model: MODEL,
          // Thinking counts too; the prompt keeps the answer itself short.
          max_tokens: 4_000,
          output_config: { effort: 'low' },
          // If a safety check declines a harmless request, another model answers it.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system,
          messages: [
            {
              role: 'user',
              content: [
                ...(image
                  ? [
                      {
                        type: 'image' as const,
                        source: {
                          type: 'base64' as const,
                          media_type: 'image/webp' as const,
                          data: image.toString('base64'),
                        },
                      },
                    ]
                  : []),
                { type: 'text', text },
              ],
            },
          ],
        },
        { signal },
      );
      const { input_tokens, output_tokens } = res.usage;
      const inputTokens =
        input_tokens +
        (res.usage.cache_creation_input_tokens ?? 0) +
        (res.usage.cache_read_input_tokens ?? 0);
      const price = PRICES[res.model] ?? FALLBACK_PRICE;
      const answer = res.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('')
        .trim();
      const outcome =
        res.stop_reason === 'refusal'
          ? 'refused'
          : res.stop_reason === 'end_turn' && answer
            ? 'ok'
            : 'error';
      return {
        text: outcome === 'ok' ? answer : null,
        outcome,
        model: res.model,
        inputTokens,
        outputTokens: output_tokens,
        costMicrosUsd: Math.ceil(inputTokens * price.input + output_tokens * price.output),
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      const timedOut = signal.aborted || err instanceof Anthropic.APIConnectionTimeoutError;
      return failed(timedOut ? 'timeout' : 'error');
    }
  }
}
