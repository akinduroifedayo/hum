import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { createRestoreApi, type RestoreExport } from "../src/restore-api.ts";
import type { RestoreFlow, RestoreState } from "../src/restore-flow.ts";
import {
  refusalView,
  restoringView,
  stoppedText,
  uploadLine,
} from "../src/restore-model.ts";
import "./drive-component.ts";

// What the restore sheet says (#1487). DESIGN.md › Full export and restore.

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { RestoreSheet } = await import("../src/auth/RestoreSheet.tsx");

const GB = 1024 ** 3;
const found: RestoreExport = {
  organisation: "Alder Foods",
  sites: ["Alder Mill", "Birch Mill"],
  made_at: "2026-12-24T09:40:00Z",
  made_by: "Ines Vale",
  records: 512138,
  files: 8214,
  bytes: 4.2 * GB,
  version: "1.4",
  current_version: "1.6",
  older: true,
  admins: [{ id: "a1", name: "Ines Vale", email: "ines@alder.example" }],
};

const sheet = (step: RestoreState["step"], more: Partial<RestoreState> = {}) =>
  renderToStaticMarkup(
    createElement(RestoreSheet, {
      state: {
        step,
        fileName: "alder-export.zip",
        found,
        personId: "a1",
        password: "",
        ...more,
      },
      flow: {} as RestoreFlow,
      online: true,
      timeZone: "UTC",
      onBack: () => {},
      onSignIn: () => {},
    }),
  );
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|")
    .replaceAll("&#x27;", "'");

describe("the file", () => {
  it("counts what is uploaded in the unit of the whole", () => {
    assert.equal(
      uploadLine(1.6 * GB, 4.2 * GB, false),
      "Uploading, 1.6 of 4.2 GB",
    );
    assert.equal(
      uploadLine(0.1 * GB, 9 * GB, true),
      "Waiting for the connection, 0.1 of 9 GB",
    );
  });

  it("lists what a checked export holds, and says Hum brings an older one up to date", () => {
    const text = words(sheet({ at: "checked" }));
    for (const part of [
      "|alder-export.zip|Change|",
      "|Alder Foods|Alder Mill, Birch Mill|",
      "|24 Dec at 09:40 by Ines Vale|",
      "|512,138 records, 8,214 files, 4.2 GB|",
      "|Version 1.4. This server runs 1.6 and brings it up to date|",
    ])
      assert.ok(text.includes(part), `${part} in ${text}`);
  });
});

describe("a refusal", () => {
  const files = (changed: number, missing: number) =>
    [...Array(changed + missing)].map((_, i) => ({
      path: `files/${i}.jpg`,
      problem: i < changed ? ("changed" as const) : ("missing" as const),
    }));

  it("says how many files are changed and how many are missing", () => {
    const reason = (changed: number, missing: number) =>
      refusalView({ error: "damaged", files: files(changed, missing) }, "a.zip")
        .before;
    assert.equal(
      reason(1, 0),
      "One file isn’t the same as when the export was made. It was damaged or changed since.",
    );
    assert.equal(reason(0, 3), "Three files that belong in it are missing.");
    assert.equal(
      reason(2, 1),
      "Two files aren’t the same as when the export was made. They were damaged or changed since. One file that belongs in it is missing.",
    );
    assert.match(reason(0, 17), /^17 files/);
  });

  it("names five files, and how many more there are", () => {
    const text = words(
      sheet({
        at: "refused",
        refusal: { error: "damaged", files: files(2, 15) },
      }),
    );
    assert.ok(text.includes("|files/4.jpg|Missing|"));
    assert.ok(!text.includes("files/5.jpg"));
    assert.ok(text.includes("|Show 12 more|"));
    assert.ok(!text.includes("Step 1 of 3"));
  });

  it("never says to update to the Hum this server already runs", () => {
    const newer = (found?: string, supported?: string) =>
      refusalView({ error: "newer", found, supported }, null).before;
    assert.equal(
      newer("1.8", "1.6"),
      "It was made with Hum 1.8, and this server runs Hum 1.6. Update this server to 1.8 or later, then choose the file again.",
    );
    assert.equal(newer("1.6", "1.6"), newer());
  });
});

describe("restoring", () => {
  const groups = [
    { name: "people", completed: 212, total: 212 },
    { name: "assets", completed: 7204, total: 10946 },
    { name: "work", completed: 0, total: 0 },
  ];

  it("shows the kinds in order, and nothing after the one under way as done", () => {
    const view = restoringView({
      state: "restoring",
      completed: 1,
      total: 3,
      remaining_seconds: 1500,
      details: { organisation: "Alder Foods", groups },
    });
    assert.equal(view.title, "Restoring Alder Foods");
    assert.equal(view.left, "About 25 minutes left");
    assert.deepEqual(
      view.rows.map(({ state, text }) => [state, text]),
      [
        ["done", "212"],
        ["now", "7,204 of 10,946"],
        ["next", "Next"],
      ],
    );
  });

  it("names no company to another browser", () => {
    const text = words(
      sheet(
        {
          at: "restoring",
          progress: { state: "restoring", completed: 1, total: 3 },
          trouble: null,
        },
        { found: null, fileName: null },
      ),
    );
    assert.ok(text.includes("|Restoring an export|"));
    assert.ok(!text.includes("Alder"));
  });

  it("says why it stopped and how much room it needs", () => {
    assert.equal(
      stoppedText({
        state: "stopped",
        reason: "no_room",
        can_retry: true,
        needed_bytes: 9 * GB,
      }),
      "The server ran out of room. Hum took everything out again, so this server is new, as before. It needs about 9 GB free.",
    );
  });
});

describe("the calls it makes", () => {
  it("sends a part as bytes, with only its offset in the address", async () => {
    const sent: [string, RequestInit][] = [];
    const api = createRestoreApi(async (path, init) => {
      sent.push([String(path), init ?? {}]);
      return Response.json(
        { error: "offset", received: 4, files: [{ path: 1 }] },
        { status: 409 },
      );
    });
    const bytes = new TextEncoder().encode("abcd").buffer;
    const answer = await api.part(8, bytes, new AbortController().signal);
    const [path, init] = sent[0] ?? ["", {}];
    assert.equal(path, "/api/setup/restore/part?offset=8");
    assert.equal(init.method, "PUT");
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.body, bytes);
    assert.deepEqual(init.headers, {
      "content-type": "application/octet-stream",
    });
    assert.deepEqual(answer, {
      ok: false,
      error: { error: "offset", received: 4, files: [] },
    });
  });
});
