import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseRequestRefusals,
  type RequestRefusal,
} from "../src/requests-api.ts";
import { requestRefusalView } from "../src/requests-model.ts";

// A sender's refused changes on their request page (#304).

const refusal = (over: Partial<RequestRefusal> = {}): RequestRefusal => ({
  change_id: "c1",
  table_name: "request",
  record_id: "r1",
  op: "update",
  fields: { description: " " },
  reason: "invalid",
  detail: "request_description_invalid",
  received_at: "2026-12-07T10:00:00.000Z",
  correctable: true,
  ...over,
});

describe("what a sender may do with a refused change on their request (#304)", () => {
  it("offers Correct and resend only for text refused for its value, while the request is Sent", () => {
    assert.deepEqual(requestRefusalView(refusal(), "sent"), {
      kind: "text",
      correct: true,
      newRequest: false,
    });
  });

  it("is Discard only for a role refusal, a request gone, or a photo", () => {
    assert.deepEqual(
      requestRefusalView(
        refusal({ reason: "not_allowed", detail: null, correctable: false }),
        "sent",
      ),
      { kind: "role", correct: false, newRequest: false },
    );
    assert.equal(
      requestRefusalView(
        refusal({ reason: "unknown_record", detail: null, correctable: false }),
        "sent",
      ).kind,
      "gone",
    );
    assert.deepEqual(
      requestRefusalView(
        refusal({
          table_name: "media",
          op: "create",
          fields: { kind: "photo" },
          reason: "field_not_writable",
          detail: "request_id",
          correctable: false,
        }),
        "sent",
      ),
      { kind: "role", correct: false, newRequest: false },
    );
  });

  it("is Discard only once decided, and points to a new request from the same label", () => {
    for (const state of ["approved", "merged", "rejected"] as const)
      assert.deepEqual(
        requestRefusalView(
          refusal({ detail: "request_decided", correctable: false }),
          state,
        ),
        { kind: "decided", correct: false, newRequest: true },
      );
    // Text refused while Sent, then decided: no correcting it now.
    assert.equal(requestRefusalView(refusal(), "rejected").correct, false);
  });

  it("reads Hum's answer, keeping only a photo's kind and the typed text", () => {
    const parsed = parseRequestRefusals({
      request_id: "r1",
      site_id: "s1",
      state: "sent",
      description_version: 3,
      refusals: [
        refusal(),
        {
          ...refusal({ change_id: "c2", table_name: "media" }),
          fields: { kind: "photo", digest: "ab12" },
        },
        { change_id: 7 },
      ],
    });
    assert.equal(parsed?.description_version, 3);
    assert.deepEqual(
      parsed?.refusals.map((r) => [r.change_id, r.fields]),
      [
        ["c1", { description: " " }],
        ["c2", { kind: "photo" }],
      ],
    );
    assert.equal(parseRequestRefusals({ refusals: [] }), null);
  });
});
