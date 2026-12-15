import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_SITE_REQUESTS,
  MAX_REQUEST_TEXT,
  parseNewRequest,
  parsePublicLabel,
  parseRequestSendError,
  parseRequestStatus,
  parseStopEmails,
  requestEmailOf,
  requestLink,
  requestTokenFromPath,
  siteRequestChangesOf,
  siteRequestsOf,
} from "../src/requests.ts";

const ID = "6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b";
const PHOTO = {
  id: "7a1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b",
  byte_size: 200_000,
  part_size: 1024 * 1024,
  digest: "a".repeat(64),
};
const LABEL = "aAAAAAAAAAAAAAAAAAAAAAA";

describe("request settings (Roles rule 7)", () => {
  it("default to sign-in off, 10 a label, 5 a device and 5 photos", () => {
    assert.deepEqual(siteRequestsOf({}), {
      request_sign_in_required: false,
      request_limit_per_code: 10,
      request_limit_per_device: 5,
      request_photo_limit: 5,
    });
    assert.deepEqual(siteRequestsOf(null), DEFAULT_SITE_REQUESTS);
  });

  it("take whole numbers in range and refuse anything else by field", () => {
    assert.deepEqual(
      siteRequestChangesOf({
        request_sign_in_required: true,
        request_limit_per_code: 1,
        request_photo_limit: 20,
      }),
      {
        request_sign_in_required: true,
        request_limit_per_code: 1,
        request_photo_limit: 20,
      },
    );
    for (const [field, value] of [
      ["request_limit_per_code", 0],
      ["request_limit_per_device", 1001],
      ["request_photo_limit", 21],
      ["request_photo_limit", 2.5],
      ["request_limit_per_code", "10"],
    ] as const)
      assert.deepEqual(siteRequestChangesOf({ [field]: value }), {
        field,
        problem: "bad_limit",
      });
    assert.deepEqual(siteRequestChangesOf({ request_sign_in_required: 1 }), {
      field: "request_sign_in_required",
      problem: "bad_switch",
    });
  });
});

describe("request links", () => {
  it("are `<server>/r/<22 base64url characters>`", () => {
    const token = "7Kq2-Hx9P_abcdefghijkl";
    assert.equal(
      requestLink("https://hum.app", token),
      `https://hum.app/r/${token}`,
    );
    assert.equal(requestTokenFromPath(`/r/${token}`), token);
    assert.equal(requestTokenFromPath(`/r/${token}/`), token);
  });

  it("read nothing from a path of another shape", () => {
    for (const path of [
      "/r/short",
      "/r/7Kq2-Hx9P_abcdefghijkl!",
      "/q/7Kq2-Hx9P_abcdefghijkl",
      "/r/",
    ])
      assert.equal(requestTokenFromPath(path), null);
  });
});

describe("a new request at the boundary", () => {
  const body = {
    id: ID,
    label: LABEL,
    description: "  Squeal from the drive end  ",
    photos: [PHOTO],
  };

  it("is trimmed, with ids in lower case", () => {
    assert.deepEqual(parseNewRequest({ ...body, id: ID.toUpperCase() }), {
      id: ID,
      label: LABEL,
      description: "Squeal from the drive end",
      photos: [PHOTO],
    });
  });

  it("needs words, at most MAX_REQUEST_TEXT of them after trimming", () => {
    assert.deepEqual(parseNewRequest({ ...body, description: " \n " }), {
      error: "invalid",
      field: "description",
      problem: "blank",
    });
    assert.deepEqual(
      parseNewRequest({
        ...body,
        description: "x".repeat(MAX_REQUEST_TEXT + 1),
      }),
      { error: "invalid", field: "description", problem: "too_long" },
    );
    assert.equal(
      "error" in
        parseNewRequest({
          ...body,
          description: ` ${"x".repeat(MAX_REQUEST_TEXT)} `,
        }),
      false,
    );
  });

  it("refuses unknown keys, bad ids and malformed photos", () => {
    const refused = (b: unknown) => "error" in parseNewRequest(b);
    assert.ok(refused({ ...body, phone: "555-0100" }));
    assert.ok(refused({ ...body, id: "not-a-uuid" }));
    assert.ok(refused({ ...body, photos: [{ ...PHOTO, part_size: 1000 }] }));
    assert.ok(refused({ ...body, photos: [{ ...PHOTO, digest: "zz" }] }));
    assert.ok(refused({ ...body, photos: [PHOTO, PHOTO] }));
    assert.ok(refused({ ...body, photos: [{ ...PHOTO, id: ID }] }));
    assert.ok(refused({ ...body, photos: [{ ...PHOTO, byte_size: 0 }] }));
  });

  it("keeps an email for updates trimmed, and a blank one as none (#288)", () => {
    assert.deepEqual(
      parseNewRequest({ ...body, email: "  dana.reyes@example.com " }),
      {
        id: ID,
        label: LABEL,
        description: "Squeal from the drive end",
        photos: [PHOTO],
        email: "dana.reyes@example.com",
      },
    );
    for (const blank of ["", "   ", null])
      assert.equal(
        "email" in parseNewRequest({ ...body, email: blank }),
        false,
      );
  });

  it("refuses an email that isn't one address of at most 254 characters", () => {
    for (const email of [
      "dana",
      "dana@example",
      "dana reyes@example.com",
      "a@b@example.com",
      "dana@exa\u0000mple.com",
      `${"d".repeat(243)}@example.com`,
      42,
    ])
      assert.deepEqual(parseNewRequest({ ...body, email }), {
        error: "invalid",
        field: "email",
        problem: "bad_email",
      });
    const longest = `${"d".repeat(242)}@example.com`;
    assert.equal(longest.length, 254);
    assert.equal(requestEmailOf(longest), longest);
  });
});

describe("answers from the public routes", () => {
  const form = {
    site: "Dallas Plant 02",
    place: {
      kind: "asset",
      name: "Drive Motor M-304",
      code: "AST-0304",
      path: ["Packaging", "Line 3"],
    },
    photo_limit: 5,
    emails: true,
  };

  it("read each label outcome", () => {
    for (const allows_anonymous of [true, false]) {
      const label = { outcome: "form", form, allows_anonymous };
      assert.deepEqual(parsePublicLabel(label), label);
    }
    assert.deepEqual(parsePublicLabel({ outcome: "no_access" }), {
      outcome: "no_access",
    });
    assert.deepEqual(
      parsePublicLabel({
        outcome: "label_limit",
        form,
        limit: 10,
        free_at: "2026-12-05T10:41:00.000Z",
      }),
      {
        outcome: "label_limit",
        form,
        limit: 10,
        free_at: "2026-12-05T10:41:00.000Z",
      },
    );
    assert.throws(() => parsePublicLabel({ outcome: "secret" }));
    const { emails: _, ...older } = form;
    const read = parsePublicLabel({ outcome: "form", form: older });
    assert.equal(read.outcome, "form");
    assert.equal(read.form.emails, false);
    assert.equal(read.allows_anonymous, false);
  });

  it("read the limits with their numbers and times", () => {
    assert.deepEqual(
      parseRequestSendError({
        error: "device_limit",
        limit: 1,
        free_at: "2026-12-05T10:26:00.000Z",
      }),
      { error: "device_limit", limit: 1, free_at: "2026-12-05T10:26:00.000Z" },
    );
    assert.equal(
      parseRequestSendError({ error: "device_limit", limit: "x" }),
      null,
    );
  });

  it("read every request state", () => {
    const status = {
      site: { name: "Dallas Plant 02", time_zone: "America/Chicago" },
      place: form.place,
      label: LABEL,
      description: "Squeal",
      sent_at: "2026-12-03T15:41:00.000Z",
      photos: [{ id: PHOTO.id, verified: true }],
    };
    for (const decision of [
      { state: "sent" },
      {
        state: "approved",
        decided_at: "2026-12-03T16:05:00.000Z",
        work_order_status: "in_progress",
      },
      {
        state: "merged",
        decided_at: "2026-12-03T16:05:00.000Z",
        work_order_status: "scheduled",
      },
      {
        state: "rejected",
        decided_at: "2026-12-03T16:05:00.000Z",
        reason: "Guard rubbing, not the motor.",
      },
    ])
      assert.deepEqual(
        parseRequestStatus({ ...status, decision }).decision,
        decision,
      );
    assert.throws(() =>
      parseRequestStatus({
        ...status,
        decision: {
          state: "approved",
          decided_at: "2026-12-03T16:05:00.000Z",
          work_order_status: "lost",
        },
      }),
    );
  });

  it("read the email state, never an address, and none when absent (#288)", () => {
    const status = {
      site: { name: "Dallas Plant 02", time_zone: "America/Chicago" },
      place: form.place,
      label: LABEL,
      description: "Squeal",
      sent_at: "2026-12-03T15:41:00.000Z",
      photos: [],
      decision: { state: "sent" },
    };
    assert.equal(
      parseRequestStatus({ ...status, email_updates: "stopped" }).email_updates,
      "stopped",
    );
    assert.equal(parseRequestStatus(status).email_updates, "none");
    assert.equal(parseStopEmails({ email_updates: "stopped" }), "stopped");
    assert.throws(() => parseStopEmails({ address: "dana@example.com" }));
  });
});
