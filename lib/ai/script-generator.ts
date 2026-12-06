import {
  buildSceneBreakdownPrompts,
  buildScriptGenerationPrompts,
} from "@/lib/ai/prompts";
import {
  GROQ_SCENES_RESPONSE_FORMAT,
  GROQ_SCRIPT_RESPONSE_FORMAT,
  parseAndValidateGeneratedScript,
  parseAndValidateScenesOnly,
  type GeneratedScene,
  type GeneratedScript,
  type ScriptGenerationRequest,
} from "@/lib/ai/schemas";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { ResolvedAiKeys } from "@/lib/ai/byok-resolver";

export const GEMINI_MODEL_ID = "gemini-3.5-flash-lite";
export const GROQ_MODEL_ID = "openai/gpt-oss-120b";
const GEMINI_TIMEOUT_MS = 22000;
const GROQ_TIMEOUT_MS = 32000;

export type AiStructuredErrorCode =
  | "GEMINI_OVERLOADED"
  | "GEMINI_RATE_LIMITED"
  | "GEMINI_AUTH_FAILED"
  | "GROQ_SCHEMA_INVALID"
  | "GROQ_AUTH_FAILED"
  | "PROVIDER_TIMEOUT"
  | "INVALID_SCRIPT_OUTPUT"
  | "BOTH_PROVIDERS_FAILED"
  | "MISSING_KEY";

export class AiProviderError extends Error {
  status: number;
  provider: "gemini" | "groq" | "orchestrator";
  code: AiStructuredErrorCode;
  httpStatus?: number;
  requestId?: string | null;
  retryable: boolean;
  retryAfterMs?: number | null;
  attempts?: ProviderAttemptLog[];

  constructor(options: {
    provider: "gemini" | "groq" | "orchestrator";
    code: AiStructuredErrorCode;
    message: string;
    status?: number;
    httpStatus?: number;
    requestId?: string | null;
    retryable?: boolean;
    retryAfterMs?: number | null;
    attempts?: ProviderAttemptLog[];
  }) {
    super(options.message);
    this.name = "AiProviderError";
    this.provider = options.provider;
    this.code = options.code;
    this.status = options.status ?? 502;
    this.httpStatus = options.httpStatus;
    this.requestId = options.requestId ?? null;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.attempts = options.attempts;
  }
}

export interface ProviderAttemptLog {
  provider: "gemini" | "groq";
  model: string;
  keySource: "byok" | "server_env" | "none";
  outcome: "succeeded" | "failed";
  httpStatus?: number;
  errorCode?: AiStructuredErrorCode;
  requestId?: string | null;
  retryAttempt: number;
  durationMs: number;
  detail?: string;
}

export interface ScriptGenerationResult {
  script: GeneratedScript;
  provider: "gemini" | "groq";
  model: string;
  keySource: "byok" | "server_env";
  fallbackUsed: boolean;
  fallbackReason: string | null;
  fallbackErrorCode: AiStructuredErrorCode | null;
  attempts: ProviderAttemptLog[];
}

export interface SceneGenerationResult {
  scenes: GeneratedScene[];
  provider: "gemini" | "groq";
  model: string;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  attempts: ProviderAttemptLog[];
}

export interface ProviderCallOptions {
  preferredProvider?: "auto" | "gemini" | "groq";
  timeoutMs?: number;
  maxGeminiRetries?: number;
  baseBackoffMs?: number;
  fetchFn?: typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(4500, Math.max(250, Math.round(asSeconds * 1000)));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const delta = parsedDate - Date.now();
    if (delta > 0) {
      return Math.min(4500, Math.max(250, delta));
    }
  }
  return null;
}

function computeBackoffDelayMs(
  retryIndex: number,
  baseBackoffMs: number,
  retryAfterMs?: number | null
): number {
  if (retryAfterMs && retryAfterMs > 0) {
    const jitter = Math.round(Math.random() * Math.min(250, baseBackoffMs));
    return Math.min(5000, retryAfterMs + jitter);
  }
  const exp = baseBackoffMs * Math.pow(2, retryIndex);
  const jitter = Math.round(Math.random() * Math.max(50, baseBackoffMs * 0.5));
  return Math.min(4500, exp + jitter);
}

function extractRequestId(headers: Headers): string | null {
  return (
    headers.get("x-request-id") ||
    headers.get("x-groq-id") ||
    headers.get("x-goog-request-id") ||
    null
  );
}

function classifyHttpError(options: {
  provider: "gemini" | "groq";
  httpStatus: number;
  safeDetail: string;
  requestId: string | null;
  retryAfterMs: number | null;
}): AiProviderError {
  const { provider, httpStatus, safeDetail, requestId, retryAfterMs } = options;

  if (httpStatus === 401 || httpStatus === 403) {
    return new AiProviderError({
      provider,
      code: provider === "gemini" ? "GEMINI_AUTH_FAILED" : "GROQ_AUTH_FAILED",
      message: `${provider === "gemini" ? "Gemini" : "Groq"} API authentication failed (HTTP ${httpStatus}).`,
      status: 401,
      httpStatus,
      requestId,
      retryable: false,
    });
  }

  if (httpStatus === 429) {
    return new AiProviderError({
      provider,
      code: "GEMINI_RATE_LIMITED",
      message:
        provider === "gemini"
          ? "Gemini quota or rate limit reached (HTTP 429)."
          : `Groq rate limit exceeded (HTTP 429).`,
      status: 429,
      httpStatus,
      requestId,
      retryable: true,
      retryAfterMs,
    });
  }

  if (httpStatus === 503 || httpStatus === 502 || httpStatus === 504) {
    return new AiProviderError({
      provider,
      code: "GEMINI_OVERLOADED",
      message:
        provider === "gemini"
          ? `Gemini Flash-Lite is temporarily overloaded (HTTP ${httpStatus}).`
          : `Groq service temporarily unavailable (HTTP ${httpStatus}).`,
      status: 503,
      httpStatus,
      requestId,
      retryable: true,
      retryAfterMs,
    });
  }

  if (
    provider === "groq" &&
    httpStatus === 400 &&
    (safeDetail.includes("json_validate_failed") ||
      safeDetail.includes("Failed to validate JSON") ||
      safeDetail.includes("schema"))
  ) {
    return new AiProviderError({
      provider: "groq",
      code: "GROQ_SCHEMA_INVALID",
      message: `Groq JSON schema validation rejected response (${safeDetail}).`,
      status: 502,
      httpStatus,
      requestId,
      retryable: true,
    });
  }

  return new AiProviderError({
    provider,
    code: provider === "gemini" ? "GEMINI_OVERLOADED" : "GROQ_SCHEMA_INVALID",
    message: `${provider === "gemini" ? "Gemini" : "Groq"} request failed (${httpStatus}): ${safeDetail}`,
    status: httpStatus >= 500 ? 502 : httpStatus,
    httpStatus,
    requestId,
    retryable: httpStatus >= 500,
    retryAfterMs,
  });
}

async function callGeminiRaw(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = GEMINI_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch
): Promise<{ text: string; httpStatus: number; requestId: string | null }> {
  let response: Response;
  try {
    response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL_ID}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2800,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new AiProviderError({
      provider: "gemini",
      code: isAbort ? "PROVIDER_TIMEOUT" : "GEMINI_OVERLOADED",
      message: isAbort
        ? "Gemini Flash-Lite request timed out."
        : "Gemini network connection error.",
      status: isAbort ? 504 : 503,
      retryable: true,
    });
  }

  const requestId = extractRequestId(response.headers);
  const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
  const rawBody = await response.text();

  if (!response.ok) {
    const lower = rawBody.toLowerCase();
    // Gemini occasionally returns 400 API_KEY_INVALID for bad keys
    if (
      response.status === 400 &&
      (lower.includes("api key not valid") || lower.includes("api_key_invalid"))
    ) {
      throw new AiProviderError({
        provider: "gemini",
        code: "GEMINI_AUTH_FAILED",
        message: "Gemini API key was rejected as invalid.",
        status: 401,
        httpStatus: 400,
        requestId,
        retryable: false,
      });
    }
    throw classifyHttpError({
      provider: "gemini",
      httpStatus: response.status,
      safeDetail: sanitizeLogMessage(rawBody.slice(0, 260)),
      requestId,
      retryAfterMs,
    });
  }

  let json: {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new AiProviderError({
      provider: "gemini",
      code: "INVALID_SCRIPT_OUTPUT",
      message: "Gemini returned a non-JSON API envelope.",
      status: 502,
      httpStatus: response.status,
      requestId,
      retryable: false,
    });
  }

  const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  if (!text.trim()) {
    throw new AiProviderError({
      provider: "gemini",
      code: "INVALID_SCRIPT_OUTPUT",
      message: "Gemini returned an empty completion payload.",
      status: 502,
      httpStatus: response.status,
      requestId,
      retryable: true,
    });
  }

  return { text, httpStatus: response.status, requestId };
}

type GroqResponseFormat =
  | typeof GROQ_SCRIPT_RESPONSE_FORMAT
  | typeof GROQ_SCENES_RESPONSE_FORMAT
  | { type: "json_object" };

async function callGroqRaw(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  responseFormat: GroqResponseFormat,
  timeoutMs = GROQ_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch
): Promise<{ text: string; httpStatus: number; requestId: string | null }> {
  let response: Response;
  try {
    response = await fetchFn("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL_ID,
        temperature: 0.7,
        max_tokens: 8192,
        reasoning_effort: "low",
        response_format: responseFormat,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new AiProviderError({
      provider: "groq",
      code: isAbort ? "PROVIDER_TIMEOUT" : "GROQ_SCHEMA_INVALID",
      message: isAbort
        ? "Groq request timed out."
        : "Groq network connection error.",
      status: isAbort ? 504 : 502,
      retryable: true,
    });
  }

  const requestId = extractRequestId(response.headers);
  const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
  const rawBody = await response.text();

  if (!response.ok) {
    throw classifyHttpError({
      provider: "groq",
      httpStatus: response.status,
      safeDetail: sanitizeLogMessage(rawBody.slice(0, 260)),
      requestId,
      retryAfterMs,
    });
  }

  let json: {
    id?: string;
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | null };
    }>;
  };
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new AiProviderError({
      provider: "groq",
      code: "GROQ_SCHEMA_INVALID",
      message: "Groq returned malformed outer response JSON.",
      status: 502,
      httpStatus: response.status,
      requestId,
      retryable: false,
    });
  }

  const resolvedRequestId = requestId || json.id || null;
  const content = json.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) {
    throw new AiProviderError({
      provider: "groq",
      code: "GROQ_SCHEMA_INVALID",
      message: `Groq returned empty content (finish_reason=${json.choices?.[0]?.finish_reason ?? "unknown"}).`,
      status: 502,
      httpStatus: response.status,
      requestId: resolvedRequestId,
      retryable: true,
    });
  }

  return { text: content, httpStatus: response.status, requestId: resolvedRequestId };
}

async function runGeminiScriptWithRetries(options: {
  apiKey: string;
  keySource: "byok" | "server_env";
  systemPrompt: string;
  userPrompt: string;
  req: ScriptGenerationRequest;
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  fetchFn: typeof fetch;
  attempts: ProviderAttemptLog[];
}): Promise<GeneratedScript> {
  const {
    apiKey,
    keySource,
    systemPrompt,
    userPrompt,
    req,
    timeoutMs,
    maxRetries,
    baseBackoffMs,
    fetchFn,
    attempts,
  } = options;

  let lastErr: AiProviderError | null = null;

  for (let retryAttempt = 0; retryAttempt <= maxRetries; retryAttempt++) {
    const startMs = Date.now();
    try {
      const first = await callGeminiRaw(
        apiKey,
        systemPrompt,
        userPrompt,
        timeoutMs,
        fetchFn
      );
      const parsed1 = parseAndValidateGeneratedScript(first.text, {
        topic: req.topic,
        category: req.category,
        language: req.language,
        durationSeconds: req.durationSeconds,
      });

      if (parsed1.ok) {
        attempts.push({
          provider: "gemini",
          model: GEMINI_MODEL_ID,
          keySource,
          outcome: "succeeded",
          httpStatus: first.httpStatus,
          requestId: first.requestId,
          retryAttempt,
          durationMs: Date.now() - startMs,
        });
        return parsed1.data;
      }

      // Single targeted repair prompt when JSON parsing/validation fails
      const repairPrompt = [
        userPrompt,
        "",
        `Your previous JSON failed schema validation: ${parsed1.error}`,
        "Return ONLY one valid JSON object matching every field cleanly.",
      ].join("\n");
      const second = await callGeminiRaw(
        apiKey,
        systemPrompt,
        repairPrompt,
        timeoutMs,
        fetchFn
      );
      const parsed2 = parseAndValidateGeneratedScript(second.text, {
        topic: req.topic,
        category: req.category,
        language: req.language,
        durationSeconds: req.durationSeconds,
      });

      if (parsed2.ok) {
        attempts.push({
          provider: "gemini",
          model: GEMINI_MODEL_ID,
          keySource,
          outcome: "succeeded",
          httpStatus: second.httpStatus,
          requestId: second.requestId,
          retryAttempt,
          durationMs: Date.now() - startMs,
        });
        return parsed2.data;
      }

      throw new AiProviderError({
        provider: "gemini",
        code: "INVALID_SCRIPT_OUTPUT",
        message: parsed2.error,
        status: 502,
        httpStatus: second.httpStatus,
        requestId: second.requestId,
        retryable: false,
      });
    } catch (err) {
      const aiErr =
        err instanceof AiProviderError
          ? err
          : new AiProviderError({
              provider: "gemini",
              code: "GEMINI_OVERLOADED",
              message: err instanceof Error ? err.message : "Gemini request failed.",
              status: 502,
              retryable: true,
            });
      lastErr = aiErr;
      attempts.push({
        provider: "gemini",
        model: GEMINI_MODEL_ID,
        keySource,
        outcome: "failed",
        httpStatus: aiErr.httpStatus,
        errorCode: aiErr.code,
        requestId: aiErr.requestId,
        retryAttempt,
        durationMs: Date.now() - startMs,
        detail: sanitizeLogMessage(aiErr.message),
      });

      if (!aiErr.retryable || retryAttempt >= maxRetries) {
        break;
      }

      const waitMs = computeBackoffDelayMs(
        retryAttempt,
        baseBackoffMs,
        aiErr.retryAfterMs
      );
      await sleep(waitMs);
    }
  }

  throw (
    lastErr ??
    new AiProviderError({
      provider: "gemini",
      code: "GEMINI_OVERLOADED",
      message: "Gemini Flash-Lite failed.",
      status: 503,
    })
  );
}

async function runGroqScriptWithFallbackModes(options: {
  apiKey: string;
  keySource: "byok" | "server_env";
  systemPrompt: string;
  userPrompt: string;
  req: ScriptGenerationRequest;
  timeoutMs: number;
  baseBackoffMs: number;
  fetchFn: typeof fetch;
  attempts: ProviderAttemptLog[];
}): Promise<GeneratedScript> {
  const {
    apiKey,
    keySource,
    systemPrompt,
    userPrompt,
    req,
    timeoutMs,
    baseBackoffMs,
    fetchFn,
    attempts,
  } = options;

  // Try strict structured JSON Schema first; if Groq rejects json_validate_failed or hits transient 429/503,
  // back off cleanly and fall back to json_object mode with full Zod normalization.
  const formatPlans: Array<{
    format: GroqResponseFormat;
    promptSuffix?: string;
    label: string;
  }> = [
    { format: GROQ_SCRIPT_RESPONSE_FORMAT, label: "json_schema" },
    {
      format: { type: "json_object" },
      label: "json_object",
      promptSuffix:
        "\nIMPORTANT: Return ONLY one complete JSON object matching the exact keys cleanly.",
    },
  ];

  let lastErr: AiProviderError | null = null;

  for (let i = 0; i < formatPlans.length; i++) {
    const plan = formatPlans[i]!;
    const startMs = Date.now();
    try {
      const prompt = plan.promptSuffix ? `${userPrompt}${plan.promptSuffix}` : userPrompt;
      const res = await callGroqRaw(
        apiKey,
        systemPrompt,
        prompt,
        plan.format,
        timeoutMs,
        fetchFn
      );
      const validated = parseAndValidateGeneratedScript(res.text, {
        topic: req.topic,
        category: req.category,
        language: req.language,
        durationSeconds: req.durationSeconds,
      });

      if (validated.ok) {
        attempts.push({
          provider: "groq",
          model: GROQ_MODEL_ID,
          keySource,
          outcome: "succeeded",
          httpStatus: res.httpStatus,
          requestId: res.requestId,
          retryAttempt: i,
          durationMs: Date.now() - startMs,
          detail: `mode=${plan.label}`,
        });
        return validated.data;
      }

      // Single repair attempt using validation feedback
      const repairPrompt = [
        prompt,
        "",
        `Previous JSON output failed validation: ${validated.error}`,
        "Return ONLY valid JSON fixing every required field.",
      ].join("\n");
      const repaired = await callGroqRaw(
        apiKey,
        systemPrompt,
        repairPrompt,
        { type: "json_object" },
        timeoutMs,
        fetchFn
      );
      const revalidated = parseAndValidateGeneratedScript(repaired.text, {
        topic: req.topic,
        category: req.category,
        language: req.language,
        durationSeconds: req.durationSeconds,
      });

      if (revalidated.ok) {
        attempts.push({
          provider: "groq",
          model: GROQ_MODEL_ID,
          keySource,
          outcome: "succeeded",
          httpStatus: repaired.httpStatus,
          requestId: repaired.requestId,
          retryAttempt: i,
          durationMs: Date.now() - startMs,
          detail: `mode=${plan.label}+repair`,
        });
        return revalidated.data;
      }

      throw new AiProviderError({
        provider: "groq",
        code: "GROQ_SCHEMA_INVALID",
        message: revalidated.error,
        status: 502,
        httpStatus: repaired.httpStatus,
        requestId: repaired.requestId,
        retryable: false,
      });
    } catch (err) {
      const aiErr =
        err instanceof AiProviderError
          ? err
          : new AiProviderError({
              provider: "groq",
              code: "GROQ_SCHEMA_INVALID",
              message: err instanceof Error ? err.message : "Groq request failed.",
              status: 502,
              retryable: true,
            });
      lastErr = aiErr;
      attempts.push({
        provider: "groq",
        model: GROQ_MODEL_ID,
        keySource,
        outcome: "failed",
        httpStatus: aiErr.httpStatus,
        errorCode: aiErr.code,
        requestId: aiErr.requestId,
        retryAttempt: i,
        durationMs: Date.now() - startMs,
        detail: `${plan.label}: ${sanitizeLogMessage(aiErr.message)}`,
      });

      // Do not retry auth errors
      if (aiErr.code === "GROQ_AUTH_FAILED" || !aiErr.retryable || i >= formatPlans.length - 1) {
        break;
      }

      await sleep(computeBackoffDelayMs(i, baseBackoffMs, aiErr.retryAfterMs));
    }
  }

  throw (
    lastErr ??
    new AiProviderError({
      provider: "groq",
      code: "GROQ_SCHEMA_INVALID",
      message: "Groq fallback failed to produce valid script JSON.",
      status: 502,
    })
  );
}

/**
 * Primary Gemini Flash-Lite script generator with bounded retries + automatic Groq gpt-oss-120b fallback.
 */
export async function generateStructuredScript(
  req: ScriptGenerationRequest,
  keys: ResolvedAiKeys,
  options?: ProviderCallOptions
): Promise<ScriptGenerationResult> {
  const { systemPrompt, userPrompt } = buildScriptGenerationPrompts(req);
  const attempts: ProviderAttemptLog[] = [];
  const fetchFn = options?.fetchFn ?? fetch;
  const maxGeminiRetries = options?.maxGeminiRetries ?? 2;
  const baseBackoffMs = options?.baseBackoffMs ?? 600;
  const preferGroqOnly = options?.preferredProvider === "groq";
  const preferGeminiOnly = options?.preferredProvider === "gemini";

  let fallbackReason: string | null = null;
  let fallbackErrorCode: AiStructuredErrorCode | null = null;

  if (!preferGroqOnly) {
    if (keys.geminiKey) {
      try {
        const script = await runGeminiScriptWithRetries({
          apiKey: keys.geminiKey,
          keySource: keys.geminiSource === "byok" ? "byok" : "server_env",
          systemPrompt,
          userPrompt,
          req,
          timeoutMs: options?.timeoutMs ?? GEMINI_TIMEOUT_MS,
          maxRetries: maxGeminiRetries,
          baseBackoffMs,
          fetchFn,
          attempts,
        });
        return {
          script,
          provider: "gemini",
          model: GEMINI_MODEL_ID,
          keySource: keys.geminiSource === "byok" ? "byok" : "server_env",
          fallbackUsed: false,
          fallbackReason: null,
          fallbackErrorCode: null,
          attempts,
        };
      } catch (err) {
        const aiErr =
          err instanceof AiProviderError
            ? err
            : new AiProviderError({
                provider: "gemini",
                code: "GEMINI_OVERLOADED",
                message: "Gemini call failed.",
                status: 503,
              });
        fallbackReason = aiErr.message;
        fallbackErrorCode = aiErr.code;
        if (preferGeminiOnly) {
          throw aiErr;
        }
      }
    } else {
      fallbackReason = "Gemini API key is not configured.";
      fallbackErrorCode = "MISSING_KEY";
      attempts.push({
        provider: "gemini",
        model: GEMINI_MODEL_ID,
        keySource: "none",
        outcome: "failed",
        errorCode: "MISSING_KEY",
        retryAttempt: 0,
        durationMs: 0,
        detail: fallbackReason,
      });
      if (preferGeminiOnly) {
        throw new AiProviderError({
          provider: "gemini",
          code: "MISSING_KEY",
          message: fallbackReason,
          status: 503,
          attempts,
        });
      }
    }
  }

  if (!keys.groqKey) {
    attempts.push({
      provider: "groq",
      model: GROQ_MODEL_ID,
      keySource: "none",
      outcome: "failed",
      errorCode: "MISSING_KEY",
      retryAttempt: 0,
      durationMs: 0,
      detail: "Groq backup API key is not configured.",
    });
    throw new AiProviderError({
      provider: "orchestrator",
      code: fallbackReason ? "BOTH_PROVIDERS_FAILED" : "MISSING_KEY",
      message: fallbackReason
        ? `Primary Gemini unavailable (${fallbackReason}) and Groq backup key is not configured.`
        : "Neither Gemini nor Groq API credentials are configured.",
      status: 503,
      attempts,
    });
  }

  try {
    const script = await runGroqScriptWithFallbackModes({
      apiKey: keys.groqKey,
      keySource: keys.groqSource === "byok" ? "byok" : "server_env",
      systemPrompt,
      userPrompt,
      req,
      timeoutMs: options?.timeoutMs ?? GROQ_TIMEOUT_MS,
      baseBackoffMs,
      fetchFn,
      attempts,
    });
    return {
      script,
      provider: "groq",
      model: GROQ_MODEL_ID,
      keySource: keys.groqSource === "byok" ? "byok" : "server_env",
      fallbackUsed: !preferGroqOnly,
      fallbackReason,
      fallbackErrorCode,
      attempts,
    };
  } catch (err) {
    const groqErr =
      err instanceof AiProviderError
        ? err
        : new AiProviderError({
            provider: "groq",
            code: "GROQ_SCHEMA_INVALID",
            message: "Groq backup call failed.",
            status: 502,
          });
    throw new AiProviderError({
      provider: preferGroqOnly ? "groq" : "orchestrator",
      code: preferGroqOnly ? groqErr.code : "BOTH_PROVIDERS_FAILED",
      message: fallbackReason
        ? `Gemini failed (${fallbackReason}); Groq fallback failed (${groqErr.message}).`
        : groqErr.message,
      status: groqErr.status >= 500 ? 503 : groqErr.status,
      httpStatus: groqErr.httpStatus,
      requestId: groqErr.requestId,
      attempts,
    });
  }
}

export async function generateScenesFromScript(
  params: {
    completeScript: string;
    category: string;
    language: string;
    durationSeconds: number;
    topic?: string;
  },
  keys: ResolvedAiKeys,
  options?: ProviderCallOptions
): Promise<SceneGenerationResult> {
  const { systemPrompt, userPrompt } = buildSceneBreakdownPrompts(params);
  const attempts: ProviderAttemptLog[] = [];
  const fetchFn = options?.fetchFn ?? fetch;
  const maxRetries = options?.maxGeminiRetries ?? 1;
  const baseBackoffMs = options?.baseBackoffMs ?? 550;

  let fallbackReason: string | null = null;

  if (keys.geminiKey) {
    for (let retryAttempt = 0; retryAttempt <= maxRetries; retryAttempt++) {
      const startMs = Date.now();
      try {
        const raw1 = await callGeminiRaw(
          keys.geminiKey,
          systemPrompt,
          userPrompt,
          options?.timeoutMs ?? GEMINI_TIMEOUT_MS,
          fetchFn
        );
        const parsed1 = parseAndValidateScenesOnly(raw1.text);
        if (parsed1.ok) {
          attempts.push({
            provider: "gemini",
            model: GEMINI_MODEL_ID,
            keySource: keys.geminiSource === "byok" ? "byok" : "server_env",
            outcome: "succeeded",
            httpStatus: raw1.httpStatus,
            requestId: raw1.requestId,
            retryAttempt,
            durationMs: Date.now() - startMs,
          });
          return {
            scenes: parsed1.scenes,
            provider: "gemini",
            model: GEMINI_MODEL_ID,
            fallbackUsed: false,
            fallbackReason: null,
            attempts,
          };
        }

        const raw2 = await callGeminiRaw(
          keys.geminiKey,
          systemPrompt,
          `${userPrompt}\n\nPrevious JSON failed schema check: ${parsed1.error}\nReturn only valid JSON.`,
          options?.timeoutMs ?? GEMINI_TIMEOUT_MS,
          fetchFn
        );
        const parsed2 = parseAndValidateScenesOnly(raw2.text);
        if (parsed2.ok) {
          attempts.push({
            provider: "gemini",
            model: GEMINI_MODEL_ID,
            keySource: keys.geminiSource === "byok" ? "byok" : "server_env",
            outcome: "succeeded",
            httpStatus: raw2.httpStatus,
            requestId: raw2.requestId,
            retryAttempt,
            durationMs: Date.now() - startMs,
          });
          return {
            scenes: parsed2.scenes,
            provider: "gemini",
            model: GEMINI_MODEL_ID,
            fallbackUsed: false,
            fallbackReason: null,
            attempts,
          };
        }

        throw new AiProviderError({
          provider: "gemini",
          code: "INVALID_SCRIPT_OUTPUT",
          message: parsed2.error,
          status: 502,
          httpStatus: raw2.httpStatus,
          requestId: raw2.requestId,
          retryable: false,
        });
      } catch (err) {
        const aiErr =
          err instanceof AiProviderError
            ? err
            : new AiProviderError({
                provider: "gemini",
                code: "GEMINI_OVERLOADED",
                message: err instanceof Error ? err.message : "Failed",
                status: 503,
                retryable: true,
              });
        fallbackReason = aiErr.message;
        attempts.push({
          provider: "gemini",
          model: GEMINI_MODEL_ID,
          keySource: keys.geminiSource === "byok" ? "byok" : "server_env",
          outcome: "failed",
          httpStatus: aiErr.httpStatus,
          errorCode: aiErr.code,
          requestId: aiErr.requestId,
          retryAttempt,
          durationMs: Date.now() - startMs,
          detail: sanitizeLogMessage(aiErr.message),
        });
        if (!aiErr.retryable || retryAttempt >= maxRetries) break;
        await sleep(computeBackoffDelayMs(retryAttempt, baseBackoffMs, aiErr.retryAfterMs));
      }
    }
  }

  if (!keys.groqKey) {
    throw new AiProviderError({
      provider: "orchestrator",
      code: fallbackReason ? "BOTH_PROVIDERS_FAILED" : "MISSING_KEY",
      message: "Unable to generate scenes cleanly: configure Gemini or Groq credentials.",
      status: 503,
      attempts,
    });
  }

  const startMs = Date.now();
  try {
    const raw1 = await callGroqRaw(
      keys.groqKey,
      systemPrompt,
      userPrompt,
      GROQ_SCENES_RESPONSE_FORMAT,
      options?.timeoutMs ?? GROQ_TIMEOUT_MS,
      fetchFn
    );
    const parsed1 = parseAndValidateScenesOnly(raw1.text);
    if (parsed1.ok) {
      attempts.push({
        provider: "groq",
        model: GROQ_MODEL_ID,
        keySource: keys.groqSource === "byok" ? "byok" : "server_env",
        outcome: "succeeded",
        httpStatus: raw1.httpStatus,
        requestId: raw1.requestId,
        retryAttempt: 0,
        durationMs: Date.now() - startMs,
      });
      return {
        scenes: parsed1.scenes,
        provider: "groq",
        model: GROQ_MODEL_ID,
        fallbackUsed: true,
        fallbackReason,
        attempts,
      };
    }

    const raw2 = await callGroqRaw(
      keys.groqKey,
      systemPrompt,
      `${userPrompt}\n\nFix schema error: ${parsed1.error}`,
      { type: "json_object" },
      options?.timeoutMs ?? GROQ_TIMEOUT_MS,
      fetchFn
    );
    const parsed2 = parseAndValidateScenesOnly(raw2.text);
    if (parsed2.ok) {
      attempts.push({
        provider: "groq",
        model: GROQ_MODEL_ID,
        keySource: keys.groqSource === "byok" ? "byok" : "server_env",
        outcome: "succeeded",
        httpStatus: raw2.httpStatus,
        requestId: raw2.requestId,
        retryAttempt: 1,
        durationMs: Date.now() - startMs,
      });
      return {
        scenes: parsed2.scenes,
        provider: "groq",
        model: GROQ_MODEL_ID,
        fallbackUsed: true,
        fallbackReason,
        attempts,
      };
    }

    throw new AiProviderError({
      provider: "groq",
      code: "GROQ_SCHEMA_INVALID",
      message: parsed2.error,
      status: 502,
      httpStatus: raw2.httpStatus,
      requestId: raw2.requestId,
    });
  } catch (err) {
    const groqErr =
      err instanceof AiProviderError
        ? err
        : new AiProviderError({
            provider: "groq",
            code: "GROQ_SCHEMA_INVALID",
            message: err instanceof Error ? err.message : "Groq scene fallback failed.",
            status: 502,
          });
    attempts.push({
      provider: "groq",
      model: GROQ_MODEL_ID,
      keySource: keys.groqSource === "byok" ? "byok" : "server_env",
      outcome: "failed",
      httpStatus: groqErr.httpStatus,
      errorCode: groqErr.code,
      requestId: groqErr.requestId,
      retryAttempt: 0,
      durationMs: Date.now() - startMs,
      detail: sanitizeLogMessage(groqErr.message),
    });
    throw new AiProviderError({
      provider: "orchestrator",
      code: fallbackReason ? "BOTH_PROVIDERS_FAILED" : groqErr.code,
      message: fallbackReason
        ? `Gemini failed (${fallbackReason}); Groq scenes failed (${groqErr.message}).`
        : groqErr.message,
      status: groqErr.status >= 500 ? 503 : groqErr.status,
      attempts,
    });
  }
}
