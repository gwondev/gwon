// Claude 를 부르는 공통 부분. 「할말」과 「나랏일손」이 같이 쓴다.
import Anthropic from "@anthropic-ai/sdk";

const API_KEY = process.env.CLAUDE_API_KEY || process.env.ANTHROPIC_API_KEY || "";
const WORKSPACE_ID = process.env.CLAUDE_WORKSPACE_ID || "";
const MODEL = process.env.HALMAL_MODEL || "claude-opus-5-6";
const BETAS = ["server-side-fallback-2026-07-01", "thinking-display-updates-2026-08-18"];

/** 사용자에게 그대로 보여 줄 수 있는 오류. */
export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const isReady = () => Boolean(API_KEY);

let client = null;
function getClient() {
  if (!API_KEY) throw new AppError("AI 연결을 준비하고 있어요. 잠시 뒤에 다시 와 주세요.", 503);
  client ??= new Anthropic({
    apiKey: API_KEY,
    timeout: 90_000,
    maxRetries: 2,
    // 워크스페이스에 묶이지 않은 키는 어느 워크스페이스에서 쓸지 알려 줘야 한다.
    ...(WORKSPACE_ID ? { defaultHeaders: { "anthropic-workspace-id": WORKSPACE_ID } } : {}),
  });
  return client;
}

export function callClaude(params, signal) {
  return getClient().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 16_000,
      betas: BETAS,
      // 안전 분류기가 요청을 막으면 같은 호출 안에서 다른 Claude 모델로 넘어간다.
      fallbacks: "default",
      thinking: { type: "adaptive", display: "updates" },
      cache_control: { type: "ephemeral" },
      ...params,
    },
    { signal },
  );
}

/** 끝까지 받은 답을 쓸 수 있는지 확인하고 사용량을 서버 로그에 남긴다. */
export async function finish(stream, label) {
  const message = await stream.finalMessage();
  const u = message.usage || {};
  console.log(
    `[${label}] stop=${message.stop_reason} in=${u.input_tokens} cache_read=${u.cache_read_input_tokens ?? 0} ` +
      `cache_write=${u.cache_creation_input_tokens ?? 0} out=${u.output_tokens}`,
  );
  if (message.stop_reason === "refusal") {
    throw new AppError("이 내용은 도와드리기 어려워요. 상황을 다르게 설명해 주세요.", 422);
  }
  if (message.stop_reason === "max_tokens" || message.stop_reason === "schema_enforcement_failed") {
    throw new AppError("답변을 끝까지 만들지 못했어요. 다시 시도해 주세요.", 502);
  }
  return message;
}

/** API 오류를 사용자에게 보여 줄 말로 바꾼다. 원인은 서버 로그에만 남긴다. */
export function toAppError(err, label = "claude") {
  if (err instanceof AppError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new AppError("요청이 취소됐어요.", 499);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    console.error(`[${label}] Claude 키 확인 필요:`, err.status, err.message);
    return new AppError("지금은 AI에 연결할 수 없어요. 나중에 다시 와 주세요.", 503);
  }
  if (err instanceof Anthropic.RateLimitError) {
    console.error(`[${label}] 사용량 제한:`, err.message);
    return new AppError("지금 이용이 몰리고 있어요. 1분 뒤에 다시 시도해 주세요.", 503);
  }
  if (err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.InternalServerError) {
    console.error(`[${label}] 연결 문제:`, err.message);
    return new AppError("AI 연결이 잠시 끊겼어요. 다시 시도해 주세요.", 502);
  }
  console.error(`[${label}]`, err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
  return new AppError("문제가 생겼어요. 다시 시도해 주세요.", 500);
}

export const textOf = (content) =>
  typeof content === "string" ? content : content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

// ── 도구 스키마 ─────────────────────────────────────────────────────

export const str = (description) => ({ type: "string", description });
export const int = (description) => ({ type: "integer", description });
export const pick = (values, description) => ({ type: "string", enum: values, description });
export const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
export const list = (items, description) => ({ type: "array", items, ...(description ? { description } : {}) });
export const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** 스키마에서 요구하는 키와 기본 타입이 맞는지 확인한다. 문제가 없으면 null. */
export function inputProblem(schema, value, path = "input") {
  if (schema.anyOf) {
    return schema.anyOf.some((s) => !inputProblem(s, value, path)) ? null : `${path} 형식이 맞지 않습니다.`;
  }
  const bad = `${path} 형식이 맞지 않습니다.`;
  if (schema.type === "null") return value === null ? null : bad;
  if (schema.type === "string") return typeof value === "string" && (!schema.enum || schema.enum.includes(value)) ? null : bad;
  if (schema.type === "integer") return Number.isInteger(value) ? null : bad;
  if (schema.type === "array") {
    if (!Array.isArray(value)) return bad;
    for (const [i, v] of value.entries()) {
      const p = inputProblem(schema.items, v, `${path}[${i}]`);
      if (p) return p;
    }
    return null;
  }
  if (!value || typeof value !== "object") return bad;
  for (const key of schema.required) {
    const p = inputProblem(schema.properties[key], value[key], `${path}.${key}`);
    if (p) return p;
  }
  return null;
}
