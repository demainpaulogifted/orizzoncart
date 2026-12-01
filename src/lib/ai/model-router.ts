export type GeminiTask =
  | 'business'
  | 'reasoning'
  | 'creative'
  | 'vision'
  | 'voice'
  | 'transcription';

const DEFAULT_MODELS: Record<GeminiTask, string[]> = {
  business: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  reasoning: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  creative: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  vision: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  voice: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  transcription: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
};

const RETRYABLE_STATUS_CODES = new Set([
  404, 429, 500, 502, 503, 504,
]);

const DEFAULT_TIMEOUT_MS = 45_000;

export type GeminiModelOptions = {
  task: GeminiTask;
  prompt?: string;
};

export type GeminiFallbackResult = {
  response: Response;
  model: string;
  modelsTried: string[];
};

function uniqueModels(models: string[]): string[] {
  return [...new Set(
    models
      .map((model) => model.trim())
      .filter(Boolean)
  )];
}

function getEnvironmentModels(task: GeminiTask): string[] {
  const envKey = `GEMINI_MODELS_${task.toUpperCase()}`;

  const configured = process.env[envKey];

  if (!configured) return [];

  return configured
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
}

export function getGeminiModelCandidates(
  options: GeminiModelOptions
): string[] {
  const { task } = options;

  const customModels = getEnvironmentModels(task);
  const defaults = DEFAULT_MODELS[task] ?? [];

  return uniqueModels([
    ...customModels,
    ...defaults,
  ]);
}

export async function generateWithGeminiFallback(
  apiKey: string,
  models: string[],
  payload: Record<string, unknown>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<GeminiFallbackResult> {
  const candidates = uniqueModels(models);

  if (!apiKey.trim()) {
    throw new Error('Gemini API key is missing.');
  }

  if (candidates.length === 0) {
    throw new Error('No Gemini models are configured.');
  }

  const modelsTried: string[] = [];

  for (const model of candidates) {
    modelsTried.push(model);

    let response: Response;

    try {
      const controller = new AbortController();

      const timeout = setTimeout(
        () => controller.abort(),
        timeoutMs
      );

      try {
        response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
            cache: 'no-store',
          }
        );
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError');

      if (isTimeout) {
        if (model !== candidates[candidates.length - 1]) {
          continue;
        }

        throw new Error(
          `Gemini request timed out after trying: ${modelsTried.join(', ')}`
        );
      }

      if (model !== candidates[candidates.length - 1]) {
        continue;
      }

      throw error;
    }

    if (response.ok) {
      return {
        response,
        model,
        modelsTried,
      };
    }

    if (
      RETRYABLE_STATUS_CODES.has(response.status) &&
      model !== candidates[candidates.length - 1]
    ) {
      console.warn(
        `Gemini model ${model} returned ${response.status}. Trying fallback model.`
      );

      continue;
    }

    return {
      response,
      model,
      modelsTried,
    };
  }

  throw new Error(
    `All Gemini models failed. Models tried: ${modelsTried.join(', ')}`
  );
}
