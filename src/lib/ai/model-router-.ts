/**
 * OrizzonCart Gemini Model Router
 *
 * Centralized model selection and fallback for AI tasks.
 * Model IDs and priorities are configurable through environment variables.
 */

export type GeminiTask =
  | 'business'
  | 'reasoning'
  | 'creative'
  | 'vision'
  | 'voice'
  | 'transcription';

type GeminiRouterOptions = {
  task: GeminiTask;
  prompt?: string;
};

const DEFAULT_MODELS: Record<GeminiTask, string[]> = {
  business: [
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
  ],

  reasoning: [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
  ],

  creative: [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
  ],

  // Current multimodal models. Gemini 2.5 Flash is on the Dec 1, 2026
  // migration path and should not be the first choice for new vision calls.
  vision: [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ],

  voice: [],

  transcription: [],
};

function parseModelList(
  value: string | undefined
): string[] {
  return (value || '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
}

function unique(models: string[]): string[] {
  return [...new Set(models.filter(Boolean))];
}

/**
 * Detect complex merchant requests that benefit
 * from a stronger reasoning model.
 */
function isComplexBusinessPrompt(
  prompt = ''
): boolean {
  return /\b(analy[sz]e|analysis|strategy|strategic|forecast|projection|compare|comparison|why (are|is|do|does)|root cause|growth plan|business plan|deep|comprehensive|evaluate|diagnose|audit|optimi[sz]e|recovery plan|improve sales)\b/i.test(
    prompt
  );
}

/**
 * Determine model candidates for a task.
 *
 * Environment configuration takes priority.
 * Legacy GEMINI_MODEL remains supported.
 * Built-in fallback models are appended.
 */
export function getGeminiModelCandidates(
  options: GeminiRouterOptions
): string[] {
  const { task, prompt = '' } = options;

  const selectedTask: GeminiTask =
    task === 'business' &&
    isComplexBusinessPrompt(prompt)
      ? 'reasoning'
      : task;

  const taskEnvName =
    `GEMINI_MODELS_${selectedTask.toUpperCase()}`;

  const configuredTaskModels =
    parseModelList(
      process.env[taskEnvName]
    );

  const legacyPrimary =
    parseModelList(
      process.env.GEMINI_MODEL
    );

  const globalFallbacks =
    parseModelList(
      process.env.GEMINI_FALLBACK_MODELS
    );

  const defaults =
    DEFAULT_MODELS[selectedTask];

  const candidates =
    configuredTaskModels.length
      ? configuredTaskModels
      : selectedTask === 'business'
        ? unique([
            ...legacyPrimary,
            ...defaults,
          ])
        : defaults;

  return unique([
    ...candidates,
    ...globalFallbacks,
    ...legacyPrimary,
    ...defaults,
  ]);
}

export type GeminiFallbackResult = {
  response: Response;
  model: string;
  modelsTried: string[];
};

/**
 * Calls Gemini models sequentially.
 *
 * Automatically falls back on:
 * - Model unavailable (404)
 * - Rate limits/quota (429)
 * - Provider/server errors (500, 502, 503, 504)
 * - Network errors and timeouts
 *
 * Authentication and invalid-request errors are returned immediately,
 * because changing models does not normally resolve those problems.
 */
export async function generateWithGeminiFallback(
  apiKey: string,
  models: string[],
  payload: Record<string, unknown>,
  timeoutMs = 30_000
): Promise<GeminiFallbackResult> {
  const candidates = unique(models);

  if (!candidates.length) {
    throw new Error(
      'No Gemini models are configured for this task.'
    );
  }

  const modelsTried: string[] = [];
  let lastNetworkError: unknown;

  for (const model of candidates) {
    modelsTried.push(model);

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
          cache: 'no-store',
          signal: AbortSignal.timeout(timeoutMs),
        }
      );

      if (response.ok) {
        return {
          response,
          model,
          modelsTried,
        };
      }

      const retryable =
        response.status === 404 ||
        response.status === 429 ||
        response.status === 500 ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504;

      if (
        !retryable ||
        model === candidates[candidates.length - 1]
      ) {
        return {
          response,
          model,
          modelsTried,
        };
      }
    } catch (error) {
      lastNetworkError = error;

      if (
        model === candidates[candidates.length - 1]
      ) {
        throw lastNetworkError;
      }
    }
  }

  throw lastNetworkError instanceof Error
    ? lastNetworkError
    : new Error('All configured Gemini models failed.');
}
