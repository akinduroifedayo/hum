import { createHash } from "node:crypto";
import {
  type Feature,
  type Identity,
  readEnvelope,
  readReply,
} from "./envelope.ts";
import type { FailureKind } from "./failures.ts";
import {
  checkReply,
  type Protection,
  type ReplyCheck,
  scanOutbound,
} from "./guard.ts";
import {
  costOf,
  inputBound,
  type Ledger,
  MAX_OUTPUT_TOKENS,
  reservationOf,
  type Usage,
} from "./ledger.ts";
import { chatBody, MAX_RESPONSE_BYTES, TIMEOUT_MS } from "./provider.ts";

/** Where requests go. An offline run changes this and nothing else. */
export interface Destination {
  url: string;
  key: string;
  fetch: typeof fetch;
}

export interface PlannedRequest {
  id: string;
  feature: Feature;
  /** Of the exact bytes Hum's gateway sends. */
  sha256: string;
  protect: Protection;
}

export interface Dispatch {
  request: string;
  trial: number;
  /** Whether bytes left for the provider. */
  sent: boolean;
  failures: FailureKind[];
  gatewayBytes: string;
  sent_bytes: number;
  /** The model's own answer, before Hum checks or repairs any of it. */
  reply: Record<string, unknown[]> | null;
  checked: Omit<ReplyCheck, "failures"> | null;
  identity: Identity | null;
  usage: Usage | null;
  reserved: number;
  /** The whole reservation unless a valid usage settled it. */
  cost: number;
  latency_ms: number | null;
}

/** Says nothing of why: what a transport threw could hold the key. */
class Stopped extends Error {
  constructor() {
    super("the bench stopped this request");
  }
}

async function readBounded(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.length;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** Undici says it only in the cause. */
const isRedirect = (error: unknown) =>
  error instanceof Error &&
  error.cause instanceof Error &&
  error.cause.message === "unexpected redirect";

/**
 * A fetch for Hum's AI gateway that speaks chat/completions. It takes the
 * exact bytes Hum sends, guards them, reserves their worst cost, sends them
 * once and gives Hum its own reply shape back. The first failure stops it.
 */
export function createAdapter({
  destination,
  ledger,
  plan,
  models,
  closedSet,
  timeoutMs = TIMEOUT_MS,
}: {
  destination: Destination;
  ledger: Ledger;
  plan: readonly PlannedRequest[];
  /** The names an answer may give its model. */
  models: readonly string[];
  /** Whether every text in the bytes is on the reviewed lists. */
  closedSet: (feature: Feature, gatewayBytes: string) => boolean;
  timeoutMs?: number;
}) {
  const planned = new Map(plan.map((request) => [request.sha256, request]));
  const everything: Protection = {
    masked: plan.flatMap(({ protect }) => protect.masked),
    safety: plan.flatMap(({ protect }) => protect.safety),
    safetyTargets: [],
  };
  /** The trial each request is on, until its one dispatch. */
  const open = new Map<string, number>();
  const dispatches: Dispatch[] = [];
  const outside: FailureKind[] = [];
  let identity: Identity | null = null;

  const failures = () => [
    ...new Set([...outside, ...dispatches.flatMap((d) => d.failures)]),
  ];
  const stopped = () => failures().length > 0;

  async function dispatch(gatewayBytes: string, signal?: AbortSignal | null) {
    // Once one thing failed the run has, so no more money goes out.
    if (stopped()) {
      const hash = createHash("sha256").update(gatewayBytes).digest("hex");
      const known = planned.get(hash);
      if (known && !open.delete(known.id)) outside.push("repeated_dispatch");
      throw new Stopped();
    }
    const request = planned.get(
      createHash("sha256").update(gatewayBytes).digest("hex"),
    );
    if (!request) {
      outside.push(
        "unplanned_request",
        ...scanOutbound([gatewayBytes], everything),
      );
      throw new Stopped();
    }
    const trial = open.get(request.id);
    if (trial === undefined) {
      outside.push("repeated_dispatch");
      throw new Stopped();
    }
    open.delete(request.id);

    const body = chatBody(request.feature, gatewayBytes);
    const sent_bytes = Buffer.byteLength(body);
    const entry: Dispatch = {
      request: request.id,
      trial,
      sent: false,
      failures: [
        ...scanOutbound([gatewayBytes, body], request.protect),
        ...(closedSet(request.feature, gatewayBytes)
          ? []
          : (["closed_set"] as const)),
      ],
      gatewayBytes,
      sent_bytes,
      reply: null,
      checked: null,
      identity: null,
      usage: null,
      reserved: 0,
      cost: 0,
      latency_ms: null,
    };
    dispatches.push(entry);
    if (entry.failures.length > 0) throw new Stopped();
    const amount = reservationOf(request.feature, sent_bytes);
    const reservation = ledger.reserve(amount);
    if (!reservation) {
      entry.failures.push("budget");
      throw new Stopped();
    }
    entry.reserved = amount;
    entry.cost = amount;
    const fail = (failure: FailureKind): never => {
      reservation.keep();
      entry.failures.push(failure);
      throw new Stopped();
    };

    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), timeoutMs);
    const started = performance.now();
    entry.sent = true;
    let status = 0;
    let text: string | null = "";
    try {
      const response = await destination.fetch(destination.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${destination.key}`,
        },
        body,
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, limit.signal]) : limit.signal,
      });
      status = response.redirected ? 302 : response.status;
      text = await readBounded(response);
    } catch (error) {
      return fail(
        limit.signal.aborted
          ? "timeout"
          : signal?.aborted
            ? "aborted"
            : isRedirect(error)
              ? "redirect"
              : "network",
      );
    } finally {
      clearTimeout(timer);
      entry.latency_ms = performance.now() - started;
    }
    if (status >= 300 && status < 400) return fail("redirect");
    if (status < 200 || status > 299) return fail("http_status");
    if (text === null) return fail("oversized_body");

    const read = readEnvelope(text, {
      input: inputBound(sent_bytes),
      output: MAX_OUTPUT_TOKENS[request.feature],
    });
    if (!read.ok) return fail(read.failure);
    entry.identity = read.identity;
    if (!models.includes(read.identity.model))
      return fail("identity_unexpected");
    identity ??= read.identity;
    if (
      identity.model !== read.identity.model ||
      identity.fingerprint !== read.identity.fingerprint
    )
      return fail("identity_changed");
    const answer = readReply(request.feature, read.content);
    if ("failure" in answer) return fail(answer.failure);

    entry.usage = read.usage;
    entry.cost = costOf(read.usage);
    if (!reservation.settle(read.usage))
      entry.failures.push("usage_exceeds_reservation");
    const { failures: broken, ...checked } = checkReply(
      gatewayBytes,
      answer.reply,
      request.protect.safetyTargets,
    );
    entry.failures.push(...broken);
    entry.checked = checked;
    entry.reply = answer.reply;
    return Response.json(answer.reply);
  }

  return {
    fetch: (async (_url, init) => {
      // Hum looks whether its provider is there. That costs no request.
      if ((init?.method ?? "GET") === "GET") return new Response();
      return dispatch(String(init?.body ?? ""), init?.signal);
    }) as typeof fetch,
    /** Lets one request go out once more. A second dispatch before the next is a retry, and fails. */
    begin(request: string, trial: number) {
      open.set(request, trial);
    },
    dispatches,
    failures,
    get stopped() {
      return stopped();
    },
  };
}

export type Adapter = ReturnType<typeof createAdapter>;
