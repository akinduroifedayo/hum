import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PushWake } from "@hum/session";
import {
  decide,
  notificationRequest,
  PLACEHOLDER_ID,
  type Presented,
  posting,
  type Shown,
  signedOutPosting,
  tapTarget,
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

const placeholderRow = (wakeId: string): Presented => ({
  identifier: PLACEHOLDER_ID,
  title: "Hum",
  body: "New activity in Hum",
  data: { hum_wake: wakeId },
});
const ownPlaceholder = placeholderRow(WAKE);
const newerPlaceholder = placeholderRow(OTHER_WAKE);
const otherText: Presented = {
  identifier: OTHER_WAKE,
  title: "WO-0007 Dock door 2 sensor",
  body: "Moved to Ready",
  data: { hum_wake: OTHER_WAKE, hum_notification: ROW },
};
/** Late text for the other wake, holding the placeholder's place. */
const lateTextInPlace: Presented = {
  ...otherText,
  identifier: PLACEHOLDER_ID,
};
const silentText = notificationRequest(text, WAKE, true);

describe("posting", () => {
  it("posts text in time with sound", () => {
    assert.deepEqual(posting(text, WAKE, "in_time", [ownPlaceholder]), [
      notificationRequest(text, WAKE, false),
    ]);
  });

  it("posts a placeholder with sound when none is showing", () => {
    assert.deepEqual(posting(placeholder, WAKE, "in_time", [otherText]), [
      notificationRequest(placeholder, WAKE, false),
    ]);
  });

  it("posts a placeholder silently when one is already showing", () => {
    const [post, ...rest] = posting(placeholder, WAKE, "in_time", [
      newerPlaceholder,
    ]);
    assert.deepEqual(rest, []);
    assert.equal(post?.identifier, PLACEHOLDER_ID);
    assert.equal(post?.content.sound, false);
    assert.deepEqual(post?.content.data, { hum_wake: WAKE });
  });

  it("moves late text in the placeholder's place to its own row, then posts the placeholder with sound", () => {
    assert.deepEqual(posting(placeholder, WAKE, "in_time", [lateTextInPlace]), [
      {
        identifier: OTHER_WAKE,
        content: {
          title: "WO-0007 Dock door 2 sensor",
          body: "Moved to Ready",
          data: { hum_wake: OTHER_WAKE, hum_notification: ROW },
          sound: false,
        },
      },
      notificationRequest(placeholder, WAKE, false),
    ]);
  });

  it("replaces this wake's placeholder in place with late text, silently", () => {
    assert.deepEqual(posting(text, WAKE, "late", [otherText, ownPlaceholder]), [
      { ...silentText, identifier: PLACEHOLDER_ID },
    ]);
    assert.equal(silentText.content.sound, false);
  });

  it("posts nothing for late text once its placeholder is gone", () => {
    for (const tray of [
      [],
      [otherText],
      [newerPlaceholder],
      [lateTextInPlace],
      [{ identifier: PLACEHOLDER_ID, title: null, body: null, data: null }],
    ])
      assert.deepEqual(posting(text, WAKE, "late", tray), []);
  });

  it("posts nothing more for a late placeholder", () => {
    assert.deepEqual(posting(placeholder, WAKE, "late", [ownPlaceholder]), []);
  });
});

describe("signedOutPosting", () => {
  it("posts the placeholder in time when none is showing", () => {
    assert.deepEqual(signedOutPosting(WAKE, "in_time", [otherText]), [
      notificationRequest(placeholder, WAKE, false),
    ]);
  });

  it("leaves a placeholder already showing", () => {
    assert.deepEqual(signedOutPosting(WAKE, "in_time", [newerPlaceholder]), []);
  });

  it("still moves late text out of the placeholder's place", () => {
    assert.deepEqual(
      signedOutPosting(WAKE, "in_time", [lateTextInPlace]).map(
        (p) => p.identifier,
      ),
      [OTHER_WAKE, PLACEHOLDER_ID],
    );
  });

  it("posts nothing late", () => {
    assert.deepEqual(signedOutPosting(WAKE, "late", [ownPlaceholder]), []);
    assert.deepEqual(signedOutPosting(WAKE, "late", []), []);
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
