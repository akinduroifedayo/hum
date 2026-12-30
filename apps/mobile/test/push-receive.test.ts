import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PushWake } from "@hum/session";
import {
  decide,
  notificationRequest,
  PLACEHOLDER_ID,
  type Shown,
  tapTarget,
  wakePosting,
} from "../src/push/receive.ts";

const WAKE = "0b6f4c1e-3a52-4d7e-9c11-5e2a7b8d9f01";
const OTHER_WAKE = "7d2e9a40-18c3-4b6f-a5d2-c3e4f5061728";
const ORDER = "a1b2c3d4-0000-4000-8000-000000000001";
const ROW = "a1b2c3d4-0000-4000-8000-0000000000aa";
const SITE = "5e1f2a3b-4c5d-4e6f-8a7b-9c0d1e2f3a4b";

const fetchWake: PushWake = { wakeId: WAKE, sealed: null };
const sealedWake: PushWake = { wakeId: WAKE, sealed: "c2VhbGVk" };

function sealedText(fields: Record<string, unknown> = {}): string {
  return JSON.stringify({
    title: "WO-0042 Conveyor 3 belt slipping",
    body: "Assigned to you",
    notification_id: ROW,
    record_table: "work_order",
    record_id: ORDER,
    site_id: SITE,
    code: "WO-0042",
    ...fields,
  });
}

function wakeAnswer(fields: Record<string, unknown> = {}) {
  return {
    wake_id: WAKE,
    text: { title: "WO-0042 Conveyor 3 belt slipping", body: "Moved to Ready" },
    notification: {
      id: ROW,
      record_table: "work_order",
      record_id: ORDER,
      site_id: SITE,
      code: "WO-0042",
    },
    ...fields,
  };
}

const placeholder: Shown = { kind: "placeholder" };

describe("decide", () => {
  it("shows the upgrade's approvals, whose tap opens no record (#1481)", () => {
    const words = {
      title: "Approvals",
      body: "3 work orders from before the upgrade wait for your approval.",
    };
    const about = { record_table: "site", record_id: SITE, code: null };
    const shown = { kind: "text", ...words, record: null, notificationId: ROW };
    assert.deepEqual(
      decide(sealedWake, sealedText({ ...words, ...about }), null),
      shown,
    );
    const notification = { id: ROW, site_id: SITE, ...about };
    assert.deepEqual(
      decide(fetchWake, null, wakeAnswer({ text: words, notification })),
      shown,
    );
  });

  it("shows the sealed text the phone opened", () => {
    assert.deepEqual(decide(sealedWake, sealedText(), null), {
      kind: "text",
      title: "WO-0042 Conveyor 3 belt slipping",
      body: "Assigned to you",
      record: { table: "work_order", id: ORDER, siteId: SITE, code: "WO-0042" },
      notificationId: ROW,
    });
  });

  it("prefers the opened text over a fetched answer", () => {
    const shown = decide(sealedWake, sealedText(), wakeAnswer());
    assert.equal(shown.kind === "text" && shown.body, "Assigned to you");
  });

  it("shows the text the phone fetched for this wake", () => {
    assert.deepEqual(decide(fetchWake, null, wakeAnswer()), {
      kind: "text",
      title: "WO-0042 Conveyor 3 belt slipping",
      body: "Moved to Ready",
      record: { table: "work_order", id: ORDER, siteId: SITE, code: "WO-0042" },
      notificationId: ROW,
    });
  });

  it("falls back to the fetched text when the sealed text is malformed", () => {
    for (const bad of [
      "not json",
      JSON.stringify(["a list"]),
      sealedText({ body: "" }),
      sealedText({ title: 7 }),
      sealedText({ record_id: undefined }),
      sealedText({ notification_id: null }),
    ]) {
      const shown = decide(sealedWake, bad, wakeAnswer());
      assert.equal(shown.kind === "text" && shown.body, "Moved to Ready", bad);
    }
  });

  it("reads a missing site or code as none, from either source", () => {
    const none = { siteId: null, code: null };
    for (const shown of [
      decide(
        sealedWake,
        sealedText({ site_id: undefined, code: undefined }),
        null,
      ),
      decide(sealedWake, sealedText({ site_id: null, code: null }), null),
      decide(sealedWake, sealedText({ site_id: 7, code: "" }), null),
      decide(
        fetchWake,
        null,
        wakeAnswer({
          notification: {
            id: ROW,
            record_table: "work_order",
            record_id: ORDER,
          },
        }),
      ),
    ])
      assert.deepEqual(shown.kind === "text" && shown.record, {
        table: "work_order",
        id: ORDER,
        ...none,
      });
  });

  it("shows the placeholder when the sealed text is malformed and nothing was fetched", () => {
    for (const bad of ["{", "null", 42, sealedText({ record_table: "" })])
      assert.deepEqual(decide(sealedWake, bad, null), placeholder);
  });

  it("refuses an answer for another wake", () => {
    assert.deepEqual(
      decide(fetchWake, null, wakeAnswer({ wake_id: OTHER_WAKE })),
      placeholder,
    );
  });

  it("refuses a malformed wake answer", () => {
    for (const bad of [
      "WO-0042",
      [],
      wakeAnswer({ text: { title: "Line 2" } }),
      wakeAnswer({ text: null }),
      wakeAnswer({ notification: { id: ROW, record_table: "work_order" } }),
      wakeAnswer({ wake_id: undefined }),
    ])
      assert.deepEqual(decide(fetchWake, null, bad), placeholder);
  });

  it("shows the placeholder when there is no text at all", () => {
    assert.deepEqual(decide(fetchWake, null, null), placeholder);
    assert.deepEqual(decide(sealedWake, undefined, undefined), placeholder);
  });

  it("keeps the text but no record when the phone opens no page for it", () => {
    const shown = decide(
      sealedWake,
      sealedText({ record_table: "document", title: "Pump P-7 manual" }),
      null,
    );
    assert.equal(shown.kind, "text");
    assert.equal(shown.kind === "text" && shown.record, null);
    assert.equal(shown.kind === "text" && shown.title, "Pump P-7 manual");
  });

  it("opens a rule Hum paused (#1760)", () => {
    const shown = decide(
      sealedWake,
      sealedText({ record_table: "automation_rule", code: null }),
      null,
    );
    assert.deepEqual(shown.kind === "text" && shown.record, {
      table: "automation_rule",
      id: ORDER,
      siteId: SITE,
      code: null,
    });
  });

  it("opens an equipment flag", () => {
    const shown = decide(
      sealedWake,
      sealedText({
        record_table: "equipment_flag",
        record_id: "flag-9",
        code: null,
      }),
      null,
    );
    assert.deepEqual(shown.kind === "text" && shown.record, {
      table: "equipment_flag",
      id: "flag-9",
      siteId: SITE,
      code: null,
    });
  });

  it("gives text with no code or title the placeholder heading", () => {
    const shown = decide(fetchWake, null, {
      ...wakeAnswer(),
      text: { title: "", body: "Moved to Ready" },
    });
    assert.equal(shown.kind === "text" && shown.title, "Hum");
  });
});

const text = decide(fetchWake, null, wakeAnswer());
const docText = decide(
  sealedWake,
  sealedText({ record_table: "document" }),
  null,
);

describe("notificationRequest", () => {
  it("gives a placeholder the fixed identifier, the placeholder words and the wake", () => {
    assert.deepEqual(notificationRequest(placeholder, WAKE, false), {
      identifier: PLACEHOLDER_ID,
      content: {
        title: "Hum",
        body: "New activity in Hum",
        data: { hum_wake: WAKE },
        sound: "default",
      },
    });
  });

  it("identifies text by its wake and carries the record for the tap", () => {
    assert.deepEqual(notificationRequest(text, WAKE, false), {
      identifier: WAKE,
      content: {
        title: "WO-0042 Conveyor 3 belt slipping",
        body: "Moved to Ready",
        data: {
          hum_wake: WAKE,
          hum_notification: ROW,
          hum_record_table: "work_order",
          hum_record_id: ORDER,
          hum_site_id: SITE,
          hum_record_code: "WO-0042",
        },
        sound: "default",
      },
    });
  });

  it("leaves out a site or code Hum didn't send", () => {
    const bare = decide(
      sealedWake,
      sealedText({ site_id: null, code: null }),
      null,
    );
    assert.deepEqual(notificationRequest(bare, WAKE, false).content.data, {
      hum_wake: WAKE,
      hum_notification: ROW,
      hum_record_table: "work_order",
      hum_record_id: ORDER,
    });
  });

  it("carries no record when the phone opens no page for it", () => {
    assert.deepEqual(notificationRequest(docText, WAKE, false).content.data, {
      hum_wake: WAKE,
      hum_notification: ROW,
    });
  });

  it("is silent when asked", () => {
    assert.equal(notificationRequest(text, WAKE, true).content.sound, false);
    assert.equal(
      notificationRequest(placeholder, WAKE, true).content.sound,
      false,
    );
  });
});

describe("wakePosting", () => {
  it("keeps in-time text separate from the shared placeholder slot", () => {
    assert.deepEqual(
      wakePosting(text, WAKE, "in_time", true),
      notificationRequest(text, WAKE, false),
    );
  });

  it("hands late text to the native slot with its wake ID and no sound", () => {
    assert.deepEqual(wakePosting(text, WAKE, "late", true), {
      ...notificationRequest(text, WAKE, true),
      identifier: PLACEHOLDER_ID,
    });
  });

  it("considers only generic in-time content after sign-out", () => {
    const fallback = wakePosting(text, WAKE, "in_time", false);
    assert.deepEqual(fallback?.content.data, {
      hum_wake: WAKE,
      hum_keep_placeholder: "1",
    });
    assert.deepEqual(tapTarget(fallback?.content.data), { kind: "inbox" });
    assert.equal(wakePosting(text, WAKE, "late", false), null);
    assert.equal(wakePosting(placeholder, WAKE, "late", true), null);
  });
});

describe("tapTarget", () => {
  it("opens the record from Android's local notification data", () => {
    assert.deepEqual(
      tapTarget({
        hum_record_table: "work_order",
        hum_record_id: ORDER,
        hum_site_id: SITE,
        hum_record_code: "WO-0042",
      }),
      {
        kind: "record",
        table: "work_order",
        id: ORDER,
        siteId: SITE,
        code: "WO-0042",
      },
    );
  });

  it("opens the record with no site or code from an older push", () => {
    assert.deepEqual(
      tapTarget({ hum_record_table: "work_order", hum_record_id: ORDER }),
      {
        kind: "record",
        table: "work_order",
        id: ORDER,
        siteId: null,
        code: null,
      },
    );
  });

  it("opens the record from the iOS payload's body entry", () => {
    assert.deepEqual(
      tapTarget({
        hum_wake: WAKE,
        body: {
          hum_record_table: "equipment_flag",
          hum_record_id: "flag-9",
          hum_site_id: SITE,
        },
      }),
      {
        kind: "record",
        table: "equipment_flag",
        id: "flag-9",
        siteId: SITE,
        code: null,
      },
    );
  });

  it("opens the Inbox for a placeholder on either platform", () => {
    assert.deepEqual(tapTarget({ hum_wake: WAKE }), { kind: "inbox" });
    assert.deepEqual(tapTarget(null), { kind: "inbox" });
    assert.deepEqual(tapTarget(undefined), { kind: "inbox" });
    assert.deepEqual(tapTarget({}), { kind: "inbox" });
  });

  it("opens the Inbox for data that isn't a record", () => {
    for (const bad of [
      "work_order",
      [ORDER],
      { hum_record_table: "work_order" },
      { hum_record_table: "", hum_record_id: ORDER },
      { hum_record_table: 3, hum_record_id: ORDER },
      { body: "WO-0042" },
    ])
      assert.deepEqual(tapTarget(bad), { kind: "inbox" });
  });
});
