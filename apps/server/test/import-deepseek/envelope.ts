import type { FailureKind } from "./failures.ts";
import { costOf, type Usage } from "./ledger.ts";
import { isObject, readJson } from "./strict-json.ts";

/** The two things the bench asks, by the names Hum's gateway gives them. */
export type Feature = "import_matching" | "ask_hum";

export interface Identity {
  model: string;
  fingerprint: string;
}

/**
 * What an answer says of its cost and its maker, apart from whether it is any
 * good. A cut or blank answer still costs what it says.
 */
export interface Envelope {
  /** Only when every count is there and they add up. */
  usage: Usage | null;
  /** The most its counts could cost, even when they don't add up. */
  reported: number;
  identity: Identity | null;
  /** The finished answer. Null whenever anything failed. */
  content: string | null;
  failures: FailureKind[];
}

const isFilled = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  !(Array.isArray(value) && value.length === 0);

/** No request can hold this many, so a larger count is noise. */
const PLAUSIBLE = 1_000_000_000;
const countOf = (value: unknown): number | null =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= PLAUSIBLE
    ? value
    : null;

function readUsage(value: unknown): Pick<Envelope, "usage" | "reported"> & {
  failure: "usage_missing" | "usage_invalid" | null;
} {
  if (!isObject(value))
    return { usage: null, reported: 0, failure: "usage_missing" };
  const [prompt, hit, miss, output, total] = [
    value.prompt_tokens,
    value.prompt_cache_hit_tokens,
    value.prompt_cache_miss_tokens,
    value.completion_tokens,
    value.total_tokens,
  ].map(countOf) as (number | null)[];
  if (
    prompt != null &&
    hit != null &&
    miss != null &&
    output != null &&
    hit + miss === prompt &&
    prompt + output === total
  ) {
    const usage = { hit, miss, output };
    return { usage, reported: costOf(usage), failure: null };
  }
  const input = Math.max(prompt ?? 0, (hit ?? 0) + (miss ?? 0));
  return {
    usage: null,
    reported: costOf({ hit: 0, miss: input, output: output ?? 0 }),
    failure: "usage_invalid",
  };
}

/** A map and not an object, which would also answer to `constructor`. */
const FINISHES: ReadonlyMap<unknown, FailureKind> = new Map([
  ["length", "finish_length"],
  ["content_filter", "finish_content_filter"],
  ["insufficient_system_resource", "finish_insufficient_system_resource"],
  ["tool_calls", "tool_calls"],
]);

/** The one finished answer, or why there is none. A cut or blank one is never an abstention. */
function readChoice({
  choices,
  usage,
}: Record<string, unknown>): { content: string } | { failure: FailureKind } {
  if (!Array.isArray(choices) || choices.length === 0)
    return { failure: "no_choice" };
  if (choices.length > 1) return { failure: "several_choices" };
  const [choice] = choices;
  if (!isObject(choice) || !isObject(choice.message))
    return { failure: "no_choice" };
  const { message, finish_reason: finish } = choice;
  if (message.role !== "assistant") return { failure: "wrong_role" };
  if (isFilled(message.tool_calls) || isFilled(message.function_call))
    return { failure: "tool_calls" };
  const details = isObject(usage) ? usage.completion_tokens_details : null;
  if (
    isFilled(message.reasoning_content) ||
    (isObject(details) && Number(details.reasoning_tokens ?? 0) !== 0)
  )
    return { failure: "reasoning_content" };
  if (finish !== "stop")
    return { failure: FINISHES.get(finish) ?? "finish_unknown" };
  // In JSON mode an answer that isn't JSON comes back as spaces, with `stop`.
  if (typeof message.content !== "string" || message.content.trim() === "")
    return { failure: "blank_content" };
  return { content: message.content };
}

export function readEnvelope(text: string): Envelope {
  const { value: body, repeated } = readJson(text);
  if (!isObject(body))
    return {
      usage: null,
      reported: 0,
      identity: null,
      content: null,
      failures: ["malformed_json"],
    };
  const { model, system_fingerprint: fingerprint } = body;
  const named =
    typeof model === "string" &&
    model.trim() !== "" &&
    typeof fingerprint === "string" &&
    fingerprint.trim() !== "";
  const { usage, reported, failure } = readUsage(body.usage);
  const choice = readChoice(body);
  const failures: FailureKind[] = [
    ...(repeated ? (["duplicate_json_key"] as const) : []),
    ...(named ? [] : (["identity_missing"] as const)),
    ...(failure ? [failure] : []),
    ...("failure" in choice ? [choice.failure] : []),
  ];
  return {
    // With a key given twice nobody can say which count or name was meant.
    usage: repeated ? null : usage,
    reported,
    identity: named && !repeated ? { model, fingerprint } : null,
    content:
      failures.length === 0 && "content" in choice ? choice.content : null,
    failures,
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
  const { value: reply, repeated } = readJson(content);
  if (reply === undefined) return { failure: "malformed_content" };
  if (repeated) return { failure: "duplicate_json_key" };
  const key = LIST[feature];
  return isObject(reply) &&
    Object.keys(reply).join() === key &&
    Array.isArray(reply[key])
    ? { reply: { [key]: reply[key] } }
    : { failure: "wrong_reply_shape" };
}
