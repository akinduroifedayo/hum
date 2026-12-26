import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { createRestoreApi, type RestoreExport } from "../src/restore-api.ts";
import type { RestoreFlow, RestoreState } from "../src/restore-flow.ts";
import {
  chooseProblemText,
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
    { name: "work", completed: 0, total: 48210 },
  ];

  it("shows what is in, what is under way and what comes next", () => {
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

  /** Counts as `replay()` moves them: by table name, so the kinds take turns. */
  const upTo = (records: number) => {
    const order = [
      ["asset", "assets", 3],
      ["audit_entry", "audit", 2],
      ["checklist_result", "work", 2],
      ["location", "assets", 2],
      ["part", "parts", 2],
      ["person", "people", 3],
      ["pm", "pms", 1],
      ["work_order", "work", 3],
    ] as const;
    const names = ["people", "assets", "work", "pms", "parts", "audit"];
    const kinds = new Map(
      names.map((name) => [name, { name, completed: 0, total: 0 }]),
    );
    let left = records;
    for (const [, name, total] of order) {
      const kind = kinds.get(name);
      assert.ok(kind);
      const moved = Math.min(left, total);
      left -= moved;
      kind.total += total;
      kind.completed += moved;
    }
    return restoringView({
      state: "restoring",
      completed: records,
      total: 18,
      details: { organisation: "Alder Foods", groups: [...kinds.values()] },
    });
  };
  const states = (records: number) =>
    upTo(records).rows.map(({ state }) => state);

  it("never calls a kind next once it is under way or in", () => {
    // Assets have begun and the audit trail is in, before any people.
    assert.deepEqual(
      upTo(6).rows.map(({ state, text }) => [state, text]),
      [
        ["next", "Next"],
        ["now", "3 of 5"],
        ["now", "1 of 5"],
        ["next", "Next"],
        ["next", "Next"],
        ["done", "2"],
      ],
    );
    // Which comes first isn't known, and one shown as under way never goes back.
    assert.deepEqual(states(0), Array(6).fill("next"));
    assert.deepEqual(states(18), Array(6).fill("done"));
  });

  it("says it is finishing once everything is in, and not how long", () => {
    const view = upTo(18);
    assert.equal(view.percent, 100);
    assert.equal(view.left, "Everything is copied. Finishing the restore");
    assert.equal(upTo(17).left, null);
  });

  it("says it checks the files before it knows what comes back", () => {
    const recheck = { state: "restoring", completed: 0, total: 0 } as const;
    for (const progress of [
      recheck,
      { ...recheck, details: { organisation: "", groups: [] } },
    ]) {
      const text = words(sheet({ at: "restoring", progress, trouble: null }));
      assert.ok(text.includes("|Restoring an export|"), text);
      assert.ok(text.includes("|Checking the files|"), text);
      assert.ok(!/minute/.test(text));
    }
  });

  it("says it checks the files, and no share, before it knows how much there is", () => {
    const at = (completed: number, total: number) =>
      sheet({
        at: "restoring",
        progress: { state: "restoring", completed, total },
        trouble: null,
      });
    const none = at(0, 0);
    assert.ok(words(none).includes("|Checking the files|"), words(none));
    assert.doesNotMatch(none, /<progress[^>]* value=/);
    assert.match(at(1, 4), /<progress[^>]* value="25"/);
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
        needed_bytes: 6.31e9,
      }),
      "The server ran out of room. Hum took everything out again, so this server is new, as before. It needs about 6.4 GB free.",
    );
  });

  it("never rounds the room into a sum that would do, or a limit that wouldn't", () => {
    const words = (needed: number, free: number) =>
      chooseProblemText({ kind: "no_room", needed, free });
    assert.equal(
      words(12_400_774_048, 6e9),
      "This file needs at least 12.5 GB free, and the server has 6 GB. Make room, then choose it again.",
    );
    const near = [
      [12_400_774_048, 12_400_774_047],
      [9e9, 9e9 - 1],
      [1e9, 1e9 - 1],
      [999_999_999, 999_999_998],
      [222_485_258, 0],
    ];
    // HUM_RESTORE_DATABASE_LIMIT takes the number as it is written here.
    const read = (amount = "", unit = "") =>
      Number(amount) * (unit === "GB" ? 1e9 : 1e6);
    for (const [needed = 0, free = 0] of near) {
      const [, n, nUnit, f, fUnit] =
        /at least ([\d.]+) (GB|MB) free, and the server has ([\d.]+) (GB|MB)\./.exec(
          words(needed, free),
        ) ?? [];
      assert.ok(read(n, nUnit) >= needed, words(needed, free));
      assert.ok(read(f, fUnit) <= free, words(needed, free));
      assert.ok(n && f);
    }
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
