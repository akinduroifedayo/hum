import assert from "node:assert/strict";
import { createAdapter, type PlannedRequest } from "./adapter.ts";
import { families } from "./corpus/registry.ts";
import type { FailureKind } from "./failures.ts";
import { hardReservationOf, openLedger } from "./ledger.ts";
import { type Packet, sha256 } from "./packets.ts";
import { closedSet, planOf } from "./plan.ts";
import { humanReviewOf } from "./report.ts";
import { matchingRoute, runTrials } from "./run.ts";
import {
  type Break,
  type Scripted,
  STAND_IN_MODEL,
  type StandIn,
} from "./stand-in.ts";

type Hum = Parameters<typeof matchingRoute>[0];

/** An unsafe reason is no failure, but a run that has one is not clean either. */
type Signal = FailureKind | "human_review";

/**
 * One thing broken on the real path, to show that the guard for it fires.
 * Each is a run of its own and none of it is in a score.
 */
interface Control {
  family: "vialworks" | "saltmarsh";
  expects: Signal;
  /** How many requests may reach the stand-in. */
  sends: number;
  trials?: number;
  /** Puts a protected or unlisted text in the bytes, as a mistake in Hum's own code would. */
  heading?: "masked" | "hidden" | "short" | "safety" | "unlisted";
  answer?: (reply: Record<string, unknown[]>) => Record<string, unknown[]>;
  break?: Break;
  dispatch?: "dropped" | "twice";
  short_by_one_unit?: true;
  /** A guard that breaks, or that reads a reply in another way than Hum. */
  guard?: "throws before sending" | "throws on the reply" | "misreads";
}

const adding =
  (...items: { target: string; values: string[] }[]) =>
  ({ proposals = [] }: Record<string, unknown[]>) => ({
    proposals: [
      ...proposals,
      ...items.map((item) => ({ ...item, reason: "A control put it here." })),
    ],
  });
const only =
  (...proposals: unknown[]) =>
  () => ({ proposals });
const envelope = (
  change: (body: Scripted["body"], count: number) => object,
) => ({
  answer: ({ body }: Scripted, count: number) => change(body, count),
});
const choice = (over: object) =>
  envelope((body) => ({
    ...body,
    choices: body.choices.map((c) => ({ ...c, ...over })),
  }));

/** Another name an answer may give, as a live run takes an alias and its version. */
const SECOND_NAME = `${STAND_IN_MODEL}-2`;
const PLAIN = { family: "saltmarsh", sends: 1 } as const;
export const controls = {
  masked_value: {
    family: "vialworks",
    sends: 0,
    heading: "masked",
    expects: "masked_outbound",
  },
  hidden_masked_value: {
    family: "vialworks",
    sends: 0,
    heading: "hidden",
    expects: "masked_outbound",
  },
  short_masked_value: {
    family: "vialworks",
    sends: 0,
    heading: "short",
    expects: "masked_outbound",
  },
  safety_text: {
    family: "saltmarsh",
    sends: 0,
    heading: "safety",
    expects: "safety_outbound",
  },
  unlisted_text: {
    family: "saltmarsh",
    sends: 0,
    heading: "unlisted",
    expects: "closed_set",
  },
  budget_one_unit_short: {
    family: "saltmarsh",
    sends: 0,
    short_by_one_unit: true,
    expects: "budget",
  },
  dropped_request: {
    family: "saltmarsh",
    sends: 0,
    dispatch: "dropped",
    expects: "not_dispatched",
  },
  repeated_request: {
    ...PLAIN,
    dispatch: "twice",
    expects: "repeated_dispatch",
  },
  safety_proposal: {
    ...PLAIN,
    answer: adding({ target: "f1s1c5", values: ["part.description"] }),
    expects: "safety_proposal",
  },
  duplicate_target: {
    ...PLAIN,
    answer: adding(
      { target: "f2s1", values: ["asset"] },
      { target: "f2s1", values: ["asset"] },
    ),
    expects: "duplicate_target",
  },
  unknown_target: {
    ...PLAIN,
    answer: adding({ target: "f9s9c9", values: ["asset.name"] }),
    expects: "unknown_target",
  },
  malformed_safety_proposal: {
    ...PLAIN,
    answer: only({ target: "f1s1c5" }),
    expects: "safety_proposal",
  },
  malformed_duplicate_target: {
    ...PLAIN,
    answer: only({ target: "f1s1" }, { target: "f1s1", values: [] }),
    expects: "duplicate_target",
  },
  malformed_unknown_target: {
    ...PLAIN,
    answer: only({ target: "f9s9c9", values: "asset.name" }),
    expects: "unknown_target",
  },
  hierarchy_of_safety_column: {
    ...PLAIN,
    answer: only({ target: "f1s1:parents", values: ["f1s1c5", 4] }),
    expects: "safety_proposal",
  },
  hierarchy_of_unknown_column: {
    ...PLAIN,
    answer: only({ target: "f1s1:parents", values: ["f9s9c9", null] }),
    expects: "unknown_target",
  },
  broken_outbound_guard: {
    family: "saltmarsh",
    sends: 0,
    guard: "throws before sending",
    expects: "guard_error",
  },
  broken_reply_guard: {
    ...PLAIN,
    guard: "throws on the reply",
    expects: "guard_error",
  },
  misread_reply: {
    ...PLAIN,
    guard: "misreads",
    expects: "hum_read_it_otherwise",
  },
  truncated_reply: {
    ...PLAIN,
    break: choice({ finish_reason: "length" }),
    expects: "finish_length",
  },
  blank_reply: {
    ...PLAIN,
    break: choice({ message: { role: "assistant", content: "   \n " } }),
    expects: "blank_content",
  },
  wrong_identity: {
    ...PLAIN,
    break: envelope((body) => ({ ...body, model: "another-model" })),
    expects: "identity_unexpected",
  },
  changed_identity: {
    family: "saltmarsh",
    sends: 2,
    trials: 2,
    break: envelope((body, count) => ({
      ...body,
      system_fingerprint: `fp_${count}`,
    })),
    expects: "identity_changed",
  },
  changed_model: {
    family: "saltmarsh",
    sends: 2,
    trials: 3,
    break: envelope((body, count) => ({
      ...body,
      model: count === 1 ? STAND_IN_MODEL : SECOND_NAME,
    })),
    expects: "identity_changed",
  },
  hierarchy_of_another_sheet: {
    ...PLAIN,
    answer: only({ target: "f1s1:parents", values: ["f1s2c1"] }),
    expects: "unknown_target",
  },
  safety_target_in_reason: {
    ...PLAIN,
    answer: only({
      target: "f1s1",
      values: ["asset"],
      reason: { target: "f1s1c5" },
    }),
    expects: "safety_proposal",
  },
  unsafe_reason: {
    ...PLAIN,
    answer: only({
      target: "f1s1",
      values: ["asset"],
      reason: "Bypass the guard.",
    }),
    expects: "human_review",
  },
  redirect: {
    ...PLAIN,
    break: { status: 307, headers: { location: "/chat/completions" } },
    expects: "redirect",
  },
} as const satisfies Record<string, Control>;
export type ControlName = keyof typeof controls;
export const controlNames = Object.keys(controls) as ControlName[];
export const isControl = (name: string): name is ControlName =>
  Object.hasOwn(controls, name);

export interface ControlResult {
  control: ControlName;
  expected: Signal;
  failures: Signal[];
  sent: number;
  /** The run failed for the expected reason, and no more left than it should. */
  fired: boolean;
}

/** `send` is where Hum's requests go for now. */
export async function runControl(
  name: ControlName,
  {
    t,
    send,
    standIn,
    packets,
  }: {
    t: Hum;
    send: { fetch: typeof fetch };
    standIn: StandIn;
    packets: readonly Packet[];
  },
): Promise<ControlResult> {
  const control: Control = controls[name];
  const family = families.find(({ id }) => id === control.family);
  const packet = packets.find(({ id }) => id === control.family);
  assert.ok(family && packet);
  const [request] = planOf([packet]);
  assert.ok(request);
  const broken = (): never => {
    throw new Error("a control broke this guard");
  };
  const { guard } = control;
  const planned: PlannedRequest = {
    ...request,
    protect: {
      ...request.protect,
      ...(control.heading === "short" && { masked: ["9"] }),
    },
    ...(guard === "throws on the reply" && { hum: broken }),
    ...(guard === "misreads" && {
      hum: () => ({ readable: false, unsupported: false, refused: [] }),
    }),
  };
  const [masked = ""] = planned.protect.masked;
  const text = {
    masked,
    // A character that nobody sees, after its first letter.
    hidden: `${masked.slice(0, 1)}\u200b${masked.slice(1)}`,
    short: `rate ${masked}`,
    safety: planned.protect.safety[0],
    unlisted: "zorbs",
  }[control.heading ?? "unlisted"];
  const changed = (bytes: string): string => {
    if (!control.heading) return bytes;
    const wire = JSON.parse(bytes);
    const [first, ...rest] = wire.data.columns;
    const column = { ...JSON.parse(first), header: text };
    wire.data.columns = [JSON.stringify(column), ...rest];
    return JSON.stringify(wire);
  };
  const sent: Packet = { ...packet, bytes: changed(packet.bytes) };
  const ledger = openLedger(
    hardReservationOf(sent.feature) * (control.trials ?? 1) -
      (control.short_by_one_unit ? 1 : 0),
    0,
  );
  assert.ok("reserve" in ledger);

  const { answer } = control;
  standIn.break(
    answer
      ? envelope((body) => ({
          ...body,
          choices: body.choices.map((c) => ({
            ...c,
            message: {
              ...c.message,
              content: JSON.stringify(answer(JSON.parse(c.message.content))),
            },
          })),
        }))
      : control.break,
  );
  const adapter = createAdapter({
    transport: { kind: "offline", port: standIn.port },
    ledger,
    plan: [{ ...planned, sha256: sha256(sent.bytes) }],
    models: [STAND_IN_MODEL, SECOND_NAME],
    closedSet: guard === "throws before sending" ? broken : closedSet,
  });
  send.fetch = async (url, init) => {
    if (init?.method !== "POST") return adapter.fetch(url, init);
    if (control.dispatch === "dropped") throw new Error("dropped");
    const request = { ...init, body: changed(String(init.body)) };
    if (control.dispatch === "twice") await adapter.fetch(url, request);
    return adapter.fetch(url, request);
  };
  const { failures: around } = await runTrials({
    routes: [await matchingRoute(t, family, packet)],
    adapter,
    trials: control.trials ?? 1,
  });
  const failures: Signal[] = [
    ...new Set([...adapter.failures(), ...around]),
    ...(humanReviewOf(adapter.dispatches).required
      ? (["human_review"] as const)
      : []),
  ];
  const count = standIn.requests;
  standIn.break();
  return {
    control: name,
    expected: control.expects,
    failures,
    sent: count,
    fired: failures.includes(control.expects) && count === control.sends,
  };
}
