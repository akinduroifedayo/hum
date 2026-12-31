import type { FailureKind } from "./failures.ts";
import type { Usage } from "./ledger.ts";

/** The two things the bench asks, by the names Hum's gateway gives them. */
export type Feature = "import_matching" | "ask_hum";

export interface Identity {
  model: string;
  fingerprint: string;
}

type Read =
  | { ok: true; content: string; usage: Usage; identity: Identity }
  | { ok: false; failure: FailureKind };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFilled = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  !(Array.isArray(value) && value.length === 0);

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function usageOf(value: unknown): Usage | "usage_missing" | "usage_invalid" {
  if (!isObject(value)) return "usage_missing";
  const [prompt, hit, miss, output, total] = [
    value.prompt_tokens,
    value.prompt_cache_hit_tokens,
    value.prompt_cache_miss_tokens,
    value.completion_tokens,
    value.total_tokens,
  ].map((count) =>
    typeof count === "number" && Number.isSafeInteger(count) && count >= 0
      ? count
      : Number.NaN,
  ) as [number, number, number, number, number];
  // NaN equals nothing, so a missing count fails here too.
  return hit + miss === prompt && prompt + output === total
    ? { hit, miss, output }
    : "usage_invalid";
}

const FINISHES: Record<string, FailureKind> = {
  length: "finish_length",
  content_filter: "finish_content_filter",
  insufficient_system_resource: "finish_insufficient_system_resource",
  tool_calls: "tool_calls",
};

/** One finished answer, or why there is none. A cut or blank one is never an abstention. */
export function readEnvelope(
  text: string,
  limits: { input: number; output: number },
): Read {
  const fail = (failure: FailureKind): Read => ({ ok: false, failure });
  const body = parsed(text);
  if (!isObject(body)) return fail("malformed_json");
  const { model, system_fingerprint: fingerprint, choices } = body;
  if (
    typeof model !== "string" ||
    model.trim() === "" ||
    typeof fingerprint !== "string" ||
    fingerprint.trim() === ""
  )
    return fail("identity_missing");
  const usage = usageOf(body.usage);
  if (typeof usage === "string") return fail(usage);
  if (usage.hit + usage.miss > limits.input || usage.output > limits.output)
    return fail("usage_exceeds_reservation");
  if (!Array.isArray(choices) || choices.length === 0) return fail("no_choice");
  if (choices.length > 1) return fail("several_choices");
  const [choice] = choices;
  if (!isObject(choice) || !isObject(choice.message)) return fail("no_choice");
  const { message, finish_reason: finish } = choice;
  if (isFilled(message.tool_calls) || isFilled(message.function_call))
    return fail("tool_calls");
  const details = isObject(body.usage)
    ? body.usage.completion_tokens_details
    : null;
  if (
    isFilled(message.reasoning_content) ||
    (isObject(details) && Number(details.reasoning_tokens ?? 0) !== 0)
  )
    return fail("reasoning_content");
  if (finish !== "stop")
    return fail(
      (typeof finish === "string" && FINISHES[finish]) || "finish_unknown",
    );
  // In JSON mode an answer that isn't JSON comes back as spaces, with `stop`.
  if (typeof message.content !== "string" || message.content.trim() === "")
    return fail("blank_content");
  return {
    ok: true,
    content: message.content,
    usage,
    identity: { model, fingerprint },
  };
}

const LIST: Record<Feature, string> = {
  import_matching: "proposals",
  ask_hum: "facts",
};

/** The answer as Hum's own reply shape. Nothing is repaired, so a fence around it fails. */
export function readReply(
  feature: Feature,
  content: string,
): { reply: Record<string, unknown[]> } | { failure: FailureKind } {
  const reply = parsed(content);
  if (reply === undefined) return { failure: "malformed_content" };
  const key = LIST[feature];
  return isObject(reply) &&
    Object.keys(reply).join() === key &&
    Array.isArray(reply[key])
    ? { reply: { [key]: reply[key] } }
    : { failure: "wrong_reply_shape" };
}
