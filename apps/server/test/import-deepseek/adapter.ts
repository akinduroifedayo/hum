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
  type Said,
  saidIn,
  scanOutbound,
  unsafeItems,
} from "./guard.ts";
import {
  costOf,
  HARD_CONTEXT_TOKENS,
  hardReservationOf,
  type Ledger,
  MAX_OUTPUT_TOKENS,
  type Reservation,
  type Usage,
} from "./ledger.ts";
import type { HumReading, Packet } from "./packets.ts";
import { chatBody, MAX_RESPONSE_BYTES, TIMEOUT_MS } from "./provider.ts";
import { isObject } from "./strict-json.ts";
import { post, type Transport } from "./transport.ts";

export interface PlannedRequest {
  id: string;
  feature: Feature;
  /** Of the exact bytes Hum's gateway sends. */
  sha256: string;
  protect: Protection;
  hum: Packet["hum"];
}

export interface Dispatch {
  request: string;
  trial: number;
  /** Whether bytes left for the provider. */
  sent: boolean;
  failures: FailureKind[];
  gatewayBytes: string;
  sent_bytes: number;
  /** The model's own answer, before Hum checks any of it. */
  said: Said | null;
  hum: HumReading | null;
  /** How many items held safety text in the model's own words, by what Hum does with them. */
  unsafe: { kept_by_hum: number; dropped_by_hum: number };
  identity: Identity | null;
  usage: Usage | null;
  /** What the ledger held while it was out. */
  reserved: number;
  /** What its reported usage costs, or at least the whole reservation when nobody can tell. */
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
 * exact bytes Hum sends, guards them, holds the most they could cost, sends
 * them once and gives Hum its own reply shape back. One request is out at a
 * time, and the first failure stops the run.
 */
export function createAdapter({
  transport,
  ledger,
  plan,
  models,
  closedSet,
  timeoutMs = TIMEOUT_MS,
}: {
  transport: Transport;
  ledger: Ledger;
  plan: readonly PlannedRequest[];
  /** The names an answer may give its model. */
  models: readonly string[];
  /** Whether every text in the bytes is on the reviewed lists. */
  closedSet: (feature: Feature, gatewayBytes: string) => boolean;
  timeoutMs?: number;
}) {
  /** The case and trial whose turn it is. Its bytes are checked against the plan, never looked up by them. */
  let turn: {
    planned: PlannedRequest;
    trial: number;
    state: "waiting" | "out" | "done";
  } | null = null;
  const begun = new Set<string>();
  const dispatches: Dispatch[] = [];
  const outside: FailureKind[] = [];
  let identity: Identity | null = null;

  const failures = () => [
    ...new Set([...outside, ...dispatches.flatMap((d) => d.failures)]),
  ];
  const stopped = () => failures().length > 0;

  /** Whether another dispatch may go out at all. */
  function takeTurn(): NonNullable<typeof turn> {
    if (!turn) outside.push("no_active_request");
    else if (turn.state !== "waiting") outside.push("repeated_dispatch");
    // Once one thing failed the run has, so no more money goes out.
    if (turn?.state !== "waiting" || stopped()) throw new Stopped();
    turn.state = "out";
    return turn;
  }

  async function dispatch(gatewayBytes: string, signal?: AbortSignal | null) {
    const taken = takeTurn();
    const { planned, trial } = taken;
    const entry: Dispatch = {
      request: planned.id,
      trial,
      sent: false,
      failures: [],
      gatewayBytes,
      sent_bytes: 0,
      said: null,
      hum: null,
      unsafe: { kept_by_hum: 0, dropped_by_hum: 0 },
      identity: null,
      usage: null,
      reserved: 0,
      cost: 0,
      latency_ms: null,
    };
    dispatches.push(entry);
    const held: { reservation: Reservation | null } = { reservation: null };
    try {
      return await send(entry, planned, held, signal);
    } catch (error) {
      // Hum's gateway swallows what is thrown here, so it has to be written down.
      if (!(error instanceof Stopped)) entry.failures.push("guard_error");
      held.reservation?.keep();
      throw new Stopped();
    } finally {
      taken.state = "done";
    }
  }

  async function send(
    entry: Dispatch,
    { feature, sha256, protect, hum }: PlannedRequest,
    held: { reservation: Reservation | null },
    signal?: AbortSignal | null,
  ): Promise<Response> {
    const { gatewayBytes } = entry;
    if (createHash("sha256").update(gatewayBytes).digest("hex") !== sha256) {
      entry.failures.push(
        "unplanned_request",
        ...scanOutbound([gatewayBytes], {
          masked: plan.flatMap((request) => request.protect.masked),
          safety: plan.flatMap((request) => request.protect.safety),
        }),
      );
      throw new Stopped();
    }
    const body = chatBody(feature, gatewayBytes);
    entry.sent_bytes = Buffer.byteLength(body);
    entry.failures.push(...scanOutbound([gatewayBytes, body], protect));
    if (!closedSet(feature, gatewayBytes)) entry.failures.push("closed_set");
    if (entry.failures.length > 0) throw new Stopped();

    const amount = hardReservationOf(feature);
    held.reservation = ledger.reserve(amount);
    if (!held.reservation) {
      entry.failures.push("budget");
      throw new Stopped();
    }
    entry.reserved = amount;
    entry.cost = amount;
    const fail = (...failed: FailureKind[]): never => {
      entry.failures.push(...failed);
      throw new Stopped();
    };
    /** Closes the reservation, once. */
    const charge = (
      close: (reservation: Reservation) => void,
      cost: number,
    ) => {
      const { reservation } = held;
      if (!reservation) return;
      held.reservation = null;
      close(reservation);
      entry.cost = cost;
    };

    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), timeoutMs);
    const started = performance.now();
    entry.sent = true;
    let status = 0;
    let text: string | null = "";
    try {
      const response = await post(
        transport,
        body,
        signal ? AbortSignal.any([signal, limit.signal]) : limit.signal,
      );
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
    if (text === null) return fail("oversized_body");

    // First what it cost and who answered, whatever else is wrong with it.
    const envelope = readEnvelope(text);
    entry.identity = envelope.identity;
    entry.usage = envelope.usage;
    const known =
      envelope.identity !== null && models.includes(envelope.identity.model);
    if (known) identity ??= envelope.identity;
    // Both names may be allowed, but one run is one model.
    const changed =
      identity !== null &&
      envelope.identity !== null &&
      (identity.model !== envelope.identity.model ||
        identity.fingerprint !== envelope.identity.fingerprint);
    const { usage } = envelope;
    if (usage && known && !changed) {
      charge((reservation) => reservation.settle(costOf(usage)), costOf(usage));
      if (
        entry.cost > amount ||
        usage.hit + usage.miss > HARD_CONTEXT_TOKENS ||
        usage.output > MAX_OUTPUT_TOKENS[feature]
      )
        entry.failures.push("usage_exceeds_reservation");
    } else
      charge(
        (reservation) => reservation.keep(envelope.reported),
        Math.max(amount, envelope.reported),
      );

    if (status >= 300 && status < 400) return fail("redirect");
    if (status < 200 || status > 299) return fail("http_status");
    entry.failures.push(...envelope.failures);
    if (envelope.identity && !known) entry.failures.push("identity_unexpected");
    if (changed) entry.failures.push("identity_changed");
    if (envelope.content === null || entry.failures.length > 0)
      throw new Stopped();

    const answer = readReply(feature, envelope.content);
    if ("failure" in answer) return fail(answer.failure);
    const { reply } = answer;
    const read = hum(reply);
    entry.hum = read;
    entry.said = saidIn(gatewayBytes, reply, read);
    const refused = new Set(read.refused.map(({ index }) => index));
    const unsafe = unsafeItems(reply, protect.safety);
    const kept = unsafe.filter((at) => read.readable && !refused.has(at));
    entry.unsafe = {
      kept_by_hum: kept.length,
      dropped_by_hum: unsafe.length - kept.length,
    };
    entry.failures.push(
      ...checkReply(gatewayBytes, reply, protect.safetyTargets),
    );
    // Hum would save such a reason and show it, so it gets another in its place.
    for (const at of kept) {
      const item = reply.proposals?.[at];
      if (isObject(item)) item.reason = "The bench took this reason out.";
    }
    return Response.json(reply);
  }

  const planned = new Map(plan.map((request) => [request.id, request]));
  if (planned.size < plan.length)
    throw new Error("two planned requests share an id");
  return {
    fetch: (async (_url, init) => {
      // Hum looks whether its provider is there. That costs no request.
      if ((init?.method ?? "GET") === "GET") return new Response();
      return dispatch(String(init?.body ?? ""), init?.signal);
    }) as typeof fetch,
    /**
     * Gives one case its turn for one trial: the next dispatch must be its own
     * bytes. No case gets the same trial twice, and none begins before the
     * last one is back.
     */
    begin(request: string, trial: number) {
      const next = planned.get(request);
      const name = JSON.stringify([request, trial]);
      if (!next) outside.push("unplanned_request");
      else if (turn && turn.state !== "done")
        outside.push("overlapping_request");
      else if (begun.has(name)) outside.push("repeated_request");
      else {
        begun.add(name);
        turn = { planned: next, trial, state: "waiting" };
      }
    },
    dispatches,
    failures,
    get stopped() {
      return stopped();
    },
  };
}

export type Adapter = ReturnType<typeof createAdapter>;
