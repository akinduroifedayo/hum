import assert from "node:assert/strict";
import { readClosedBody } from "../import-ai-closed-set.ts";
import type { PlannedRequest } from "./adapter.ts";
import { families } from "./corpus/registry.ts";
import { reviewProtected } from "./corpus/review-keys.ts";
import type { Feature } from "./envelope.ts";
import { estimateOf } from "./ledger.ts";
import { type Packet, sha256 } from "./packets.ts";
import { chatBody } from "./provider.ts";
import { protectionOf } from "./targets.ts";

/** A category list holds no file's text, so any protected text of the whole corpus is out of place in one. */
export function planOf(packets: readonly Packet[]): PlannedRequest[] {
  const own = new Map(families.map((f) => [f.id, protectionOf(f)]));
  const every = [...own.values()];
  const all = {
    masked: [
      ...reviewProtected.masked,
      ...every.flatMap(({ masked }) => masked),
    ],
    safety: [
      ...reviewProtected.safety,
      ...every.flatMap(({ safety }) => safety),
    ],
    safetyTargets: [],
  };
  return packets.map(({ id, feature, bytes, hum }) => ({
    id,
    feature,
    sha256: sha256(bytes),
    protect: own.get(id) ?? all,
    hum,
  }));
}

export const sentBytes = ({ feature, bytes }: Packet): number =>
  Buffer.byteLength(chatBody(feature, bytes));
export const estimatedCost = (packet: Packet): number =>
  estimateOf(packet.feature, sentBytes(packet));

const KINDS = [
  "location",
  "asset",
  "part",
  "person",
  "meter",
  "pm",
  "work_order",
];
const RESULTS = [
  "new",
  "refreshed",
  "no_change",
  "skipped",
  "left_out",
  "error",
];
const JOB =
  /^import_(?:summary|review\.(?:all|new|refreshed|no_change|skipped|left_out|error|blocked|missing|decisions))$/;

/** The same check for a list of categories: Hum's own names, listed here again by hand, and no other key. */
function readClosedQuestion(body: string): void {
  const { feature, data, ...rest } = JSON.parse(body);
  const { question, sources, ...others } = data;
  assert.deepEqual([rest, others], [{}, {}]);
  assert.equal(feature, "ask_hum");
  assert.match(question, JOB);
  for (const text of sources) {
    const { id, about, result, state, reason, kind, what, required, ...more } =
      JSON.parse(text);
    assert.deepEqual(more, {});
    assert.equal(typeof required, "boolean");
    if (about === "decisions") {
      assert.match(what, /^[a-z_]{1,20}$/);
      assert.equal(id, `decisions.${what}`);
      continue;
    }
    assert.equal(about, "records");
    assert.ok(RESULTS.includes(result));
    assert.ok(state === undefined || /^(?:blocked|missing)$/.test(state));
    assert.ok(reason === undefined || /^[a-z_]{1,24}$/.test(reason));
    assert.ok(kind === undefined || KINDS.includes(kind));
    assert.equal(id, [result, state, reason, kind].filter(Boolean).join("."));
  }
}

export function closedSet(feature: Feature, gatewayBytes: string): boolean {
  try {
    if (feature === "ask_hum") readClosedQuestion(gatewayBytes);
    else readClosedBody(gatewayBytes);
    return true;
  } catch {
    return false;
  }
}
