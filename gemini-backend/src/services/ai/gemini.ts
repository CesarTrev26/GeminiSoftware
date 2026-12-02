// Thin wrapper around the Google Gen AI SDK (@google/genai).
//
// - Tries the configured model first, then each fallback model. Google retires
//   model versions regularly (the previous code called gemini-2.0-flash, which
//   the API no longer offers, so the chat had silently fallen back to canned
//   replies), so one missing model must not take the assistant down.
// - Retries once without the "thinking" setting when a model rejects it.
// - Records the last success / failure for the admin status card.
import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { Content, GenerateContentConfig, GenerateContentResponse, ThinkingConfig } from '@google/genai';
import { config } from '../../config';

const client = config.ai.apiKey
  ? new GoogleGenAI({
      apiKey: config.ai.apiKey,
      ...(config.ai.apiVersion ? { apiVersion: config.ai.apiVersion } : {}),
      // Retries are handled here, across models, instead of by the SDK
      httpOptions: { timeout: config.ai.timeoutMs, retryOptions: { attempts: 1 } },
    })
  : null;

export const aiStatus = {
  configured: Boolean(client),
  model: config.ai.model,
  fallbackModels: config.ai.fallbackModels,
  lastModel: null as string | null,
  lastOkAt: null as string | null,
  lastError: null as string | null,
  lastErrorAt: null as string | null,
  consecutiveFailures: 0,
};

export const isAIConfigured = () => Boolean(client);

/** Models that rejected the thinking setting; they are called without it. */
const noThinking = new Set<string>();

function thinkingFor(model: string): ThinkingConfig | undefined {
  const level = config.ai.thinkingLevel;
  if (!level || level === 'NONE' || noThinking.has(model)) return undefined;
  if (!(Object.values(ThinkingLevel) as string[]).includes(level)) return undefined;
  return { thinkingLevel: level as ThinkingLevel };
}

const isThinkingRejection = (error: unknown) =>
  error instanceof ApiError && error.status === 400 && /thinking/i.test(error.message);

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    const detail = error.message.match(/"message"\s*:\s*"([^"]+)"/)?.[1] ?? error.message;
    return `${error.status}: ${detail}`.slice(0, 300);
  }
  if (error instanceof Error) return error.message.slice(0, 300);
  return String(error).slice(0, 300);
}

function recordSuccess(model: string) {
  aiStatus.lastModel = model;
  aiStatus.lastOkAt = new Date().toISOString();
  aiStatus.consecutiveFailures = 0;
}

function recordFailure(model: string, error: unknown) {
  aiStatus.lastError = `${model} → ${describe(error)}`;
  aiStatus.lastErrorAt = new Date().toISOString();
  aiStatus.consecutiveFailures++;
  console.warn(`[ai] ${aiStatus.lastError}`);
}

export interface GenerateOptions {
  systemInstruction?: string;
  contents: Content[] | string;
  temperature?: number;
  maxOutputTokens?: number;
  /** Ask for JSON matching this JSON Schema */
  jsonSchema?: unknown;
  /** Model order to try; defaults to the chat model + fallbacks */
  models?: string[];
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  model: string;
  latencyMs: number;
  tokensIn?: number;
  tokensOut?: number;
}

export class AIUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIUnavailableError';
  }
}

function modelChain(models?: string[]): string[] {
  return [...new Set(models ?? [config.ai.model, ...config.ai.fallbackModels])].filter(Boolean);
}

function requestConfig(model: string, options: GenerateOptions): GenerateContentConfig {
  const thinkingConfig = thinkingFor(model);
  return {
    systemInstruction: options.systemInstruction,
    temperature: options.temperature ?? 0.6,
    maxOutputTokens: options.maxOutputTokens ?? config.ai.maxOutputTokens,
    ...(thinkingConfig ? { thinkingConfig } : {}),
    ...(options.jsonSchema ? { responseMimeType: 'application/json', responseJsonSchema: options.jsonSchema } : {}),
    ...(options.signal ? { abortSignal: options.signal } : {}),
  };
}

const usage = (response: GenerateContentResponse | undefined) => ({
  tokensIn: response?.usageMetadata?.promptTokenCount,
  tokensOut: response?.usageMetadata?.candidatesTokenCount,
});

/** One complete answer. Throws AIUnavailableError when every model failed. */
export async function generate(options: GenerateOptions): Promise<GenerateResult> {
  if (!client) throw new AIUnavailableError('GEMINI_API_KEY no está configurada');
  let lastError: unknown;
  for (const model of modelChain(options.models)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = Date.now();
      try {
        const response = await client.models.generateContent({
          model,
          contents: options.contents,
          config: requestConfig(model, options),
        });
        const text = (response.text ?? '').trim();
        if (!text) throw new Error('Respuesta vacía del modelo');
        recordSuccess(model);
        return { text, model, latencyMs: Date.now() - started, ...usage(response) };
      } catch (error) {
        if (attempt === 0 && isThinkingRejection(error)) {
          noThinking.add(model);
          continue; // same model, without the thinking setting
        }
        lastError = error;
        recordFailure(model, error);
        break;
      }
    }
    if (options.signal?.aborted) break;
  }
  throw new AIUnavailableError(describe(lastError));
}

/**
 * Streams an answer, calling onDelta for every chunk of text. Falls back to
 * the next model only while nothing has been streamed yet; a failure after
 * that is thrown with the partial text in `partial`.
 */
export async function streamText(options: GenerateOptions, onDelta: (text: string) => void): Promise<GenerateResult> {
  if (!client) throw new AIUnavailableError('GEMINI_API_KEY no está configurada');
  let lastError: unknown;
  for (const model of modelChain(options.models)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = Date.now();
      let text = '';
      let last: GenerateContentResponse | undefined;
      try {
        const stream = await client.models.generateContentStream({
          model,
          contents: options.contents,
          config: requestConfig(model, options),
        });
        for await (const chunk of stream) {
          last = chunk;
          const piece = chunk.text ?? '';
          if (piece) {
            text += piece;
            onDelta(piece);
          }
        }
        if (!text.trim()) throw new Error('Respuesta vacía del modelo');
        recordSuccess(model);
        return { text: text.trim(), model, latencyMs: Date.now() - started, ...usage(last) };
      } catch (error) {
        if (text) {
          recordFailure(model, error);
          throw Object.assign(new AIUnavailableError(describe(error)), { partial: text, model });
        }
        if (attempt === 0 && isThinkingRejection(error)) {
          noThinking.add(model);
          continue;
        }
        lastError = error;
        recordFailure(model, error);
        break;
      }
    }
    if (options.signal?.aborted) break;
  }
  throw new AIUnavailableError(describe(lastError));
}
