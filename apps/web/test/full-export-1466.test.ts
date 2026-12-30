import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type FullExport,
  type FullExportPage,
  sampleSession,
  withRole,
} from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createFullExportApi } from "../src/full-export-api.ts";
import {
  contentsRows,
  contentsShown,
  earlierRows,
  failureEffect,
  finishedToast,
  mayMakeFullExport,
  panelView,
} from "../src/full-export-model.ts";
import type { StartState } from "../src/full-export-watch.ts";
import { emailLink } from "../src/links.ts";
import "./drive-component.ts";

// Settings › Full export (#1466): the words and states of DESIGN.md, "Full
// export and restore". Invented people and times.

const { FullExportPage: Page } = await import(
  "../src/full-export/FullExportPage.tsx"
);

const clock = {
  timeZone: "Europe/Berlin",
  now: new Date("2026-12-24T09:30:00Z"),
};
const made: FullExport = {
  id: "0b7f8f1c-9a55-4c44-9d9e-0d3b3f0a1c11",
  state: "building",
  started_at: "2026-12-24T08:40:00Z",
  started_by: { id: "p1", name: "Priya Natarajan" },
  snapshot_at: "2026-12-24T08:40:00Z",
  step: { group: "files", done: 3108, total: 8214 },
  progress: 0.427,
  finished_at: null,
  failure: null,
  needed_bytes: 4_509_715_661,
  byte_size: null,
  expires_at: null,
  file_deleted_at: null,
  contents: {
    people: 48,
    assets: 1204,
    work: 9,
    pms: 1,
    parts: 2,
    files: 8214,
    audit: 107,
  },
};
const ready: FullExport = {
  ...made,
  state: "ready",
  step: null,
  progress: 0,
  finished_at: "2026-12-24T09:28:00Z",
  byte_size: 4_509_715_661,
  expires_at: "2026-12-31T09:28:00Z",
};
const failed: FullExport = {
  ...made,
  state: "failed",
  step: null,
  finished_at: "2026-12-24T09:12:00Z",
  failure: "no_room",
};
const page = (over: Partial<FullExportPage> = {}): FullExportPage => ({
  organisation: "Northfield Foods",
  emails: true,
  latest: null,
  earlier: [],
  last_minutes: null,
  ...over,
});

describe("the export panel", () => {
  it("offers a first export, and says how long the last one took", () => {
    const first = panelView(page(), clock);
    assert.equal(first.title, "Take everything as it is now");
    assert.match(first.body, /Everyone can keep working\.$/);
    assert.deepEqual(first.actions, [
      { label: "Make a full export", href: null },
    ]);
    assert.match(
      panelView(page({ last_minutes: 48 }), clock).body,
      /The last one took 48 minutes\.$/,
    );
    assert.match(
      panelView(page({ last_minutes: 1 }), clock).body,
      /The last one took 1 minute\.$/,
    );
  });

  it("shows how far a build is, with no button for anyone", () => {
    const view = panelView(page({ latest: made }), clock);
    assert.equal(
      view.body,
      "It holds Hum as it was at 09:40. Everyone can keep working, and you can leave this page. Hum emails you when it’s ready.",
    );
    assert.deepEqual(view.progress, {
      percent: 42,
      group: "Photos, documents and recordings",
      line: "Photos, documents and recordings, 3,108 of 8,214",
      started: "Started 09:40 by Priya Natarajan",
    });
    assert.deepEqual(view.actions, []);
    assert.match(
      panelView(page({ latest: made, emails: false }), clock).body,
      /Come back to this page when it’s ready\.$/,
    );
    // Past midnight the time alone would be the wrong day's.
    assert.match(
      panelView(page({ latest: made }), {
        ...clock,
        now: new Date("2026-12-25T00:10:00Z"),
      }).body,
      /as it was on 24 Dec at 09:40\./,
    );
  });

  it("links a finished file, and says until when", () => {
    const view = panelView(page({ latest: ready }), clock);
    assert.equal(
      view.body,
      "Hum as it was on 24 Dec at 09:40. One ZIP file, 4.2 GB, made by Priya Natarajan.",
    );
    assert.deepEqual(view.deadline, {
      by: "Download it by 31 Dec, 10:28.",
      after: "After that Hum deletes the file.",
    });
    assert.deepEqual(view.actions, [
      { label: "Download 4.2 GB", href: `/api/full-exports/${made.id}/file` },
      { label: "Make a new one", href: null },
    ]);
  });

  it("says what went wrong, when, and that nothing changed", () => {
    const body = (over: Partial<FullExport>) =>
      panelView(page({ latest: { ...failed, ...over } }), clock).body;
    assert.equal(
      body({}),
      "The server ran out of room at 10:12. The export needs about 4.2 GB free. Nothing in Hum changed, and the unfinished file was deleted.",
    );
    assert.equal(
      body({ failure: "unknown" }),
      "Something went wrong on the server at 10:12. Nothing in Hum changed, and the unfinished file was deleted.",
    );
    assert.match(
      body({ failure: "access" }),
      /^Hum stopped it at 10:12, because Priya Natarajan is no longer an Admin for all sites\./,
    );
  });

  it("says when an expired file was deleted, and links nothing", () => {
    const view = panelView(
      page({
        latest: {
          ...ready,
          state: "expired",
          file_deleted_at: "2026-12-31T09:28:00Z",
        },
      }),
      clock,
    );
    assert.equal(view.body, "Hum deleted the file on 31 Dec at 10:28.");
    assert.deepEqual(view.actions, [{ label: "Make a new one", href: null }]);
  });
});

it("lists what is in it, with counts once they are known", () => {
  assert.deepEqual(
    contentsRows(null).map((r) => [r.label, r.count]),
    [
      ["People, crews and roles", null],
      ["Assets and locations", null],
      ["Work orders and requests", null],
      ["PMs and routes", null],
      ["Parts, stock and purchasing", null],
      ["Photos, documents and recordings", null],
      ["Audit trail", null],
    ],
  );
  const contents = {
    people: 48,
    assets: 1204,
    work: 0,
    pms: 1,
    parts: 2,
    files: 3,
    audit: 512138,
  };
  assert.equal(contentsRows(contents)[6]?.count, "512,138");
});

describe("whose counts the page lists", () => {
  const file = made.contents;
  assert.ok(file);
  const live = { ...file, assets: 1205, audit: 110 };

  it("the export's own, while it is built and while its file is kept", () => {
    for (const latest of [made, ready])
      for (const counted of [live, null])
        assert.deepEqual(contentsShown(page({ latest }), counted), {
          contents: file,
          live: false,
        });
  });

  it("none, rather than Hum's of today, until a build has counted", () => {
    const latest = { ...made, contents: null };
    assert.deepEqual(contentsShown(page({ latest }), live), {
      contents: null,
      live: false,
    });
  });

  it("Hum's of today with no export, a failed one or an expired one", () => {
    const expired: FullExport = { ...ready, state: "expired" };
    for (const latest of [null, failed, expired])
      for (const counted of [live, null])
        assert.deepEqual(contentsShown(page({ latest }), counted), {
          contents: counted,
          live: true,
        });
  });

  it("asks for nothing until it knows which", () => {
    assert.deepEqual(contentsShown(null, live), {
      contents: null,
      live: false,
    });
  });
});

it("lists earlier exports with their file while it is kept", () => {
  const rows = earlierRows(
    page({
      earlier: [
        ready,
        {
          ...ready,
          id: "old",
          state: "expired",
          file_deleted_at: "2026-10-01T09:00:00Z",
        },
      ],
    }),
    clock.timeZone,
  );
  assert.equal(rows[0]?.when, "24 Dec, 09:40");
  assert.equal(
    rows[0]?.download?.label,
    "Download the export of 24 Dec, 09:40",
  );
  assert.equal(rows[0]?.deleted, null);
  assert.equal(rows[1]?.download, null);
  assert.equal(rows[1]?.deleted, "Deleted 1 Oct");
});

it("offers no start, and says nothing failed, while Hum's answer isn't known", () => {
  const panel = (start: StartState, latest: FullExport | null) =>
    renderToStaticMarkup(
      createElement(Page, {
        exports: {
          page: page({ latest }),
          counted: null,
          settled: true,
          failed: false,
          start,
          enter: () => () => {},
          reload() {},
          begin: async () => false,
        },
        restored: { list: null, known: true, failed: false },
        openRestored: {},
        organisation: "Northfield Foods",
        siteName: "Dallas Plant 02",
        timeZone: "Europe/Berlin",
        online: true,
        layout: "wide",
        nav: {},
      } as never),
    );
  const actions = (html: string) =>
    /<div class="fx-actions">.*?<\/div>/.exec(html)?.[0] ?? "";
  for (const start of ["sending", "checking"] as const) {
    const html = panel(start, ready);
    assert.match(
      actions(html),
      /<a class="hum-btn hum-btn--primary" href="[^"]+" download="">/,
    );
    assert.match(
      actions(html),
      /<button [^>]*disabled="" aria-busy="true">.*Starting…<\/button>/,
    );
    assert.doesNotMatch(html, /role="alert"|couldn’t start/);
    assert.match(actions(panel(start, null)), /disabled="" aria-busy="true"/);
  }
  const failed = panel("failed", null);
  assert.match(failed, /role="alert">[^<]*couldn’t start/);
  assert.doesNotMatch(actions(failed), /disabled=""/);
});

it("requests heading focus only inside the guarded Full export toast action", () => {
  const shell = readFileSync(
    new URL("../src/shell/Shell.tsx", import.meta.url),
    "utf8",
  );
  const start = shell.indexOf("const fullExports = useFullExport(");
  const watch = shell.slice(start, shell.indexOf("onSignedOut:", start));
  assert.match(
    watch,
    /onOpen: \(\) =>\s*guard\(\(\) => \{\s*setPage\("full-export"\);\s*setLanding\(document\.body\);/,
  );
});

it("tells only the Admin who started it that it ended", () => {
  const was = page({ latest: made });
  assert.deepEqual(finishedToast(was, page({ latest: ready }), "p1"), {
    text: "The full export is ready",
    done: true,
  });
  assert.deepEqual(finishedToast(was, page({ latest: failed }), "p1"), {
    text: "Couldn’t finish the full export",
    done: false,
  });
  assert.equal(finishedToast(was, page({ latest: ready }), "p2"), null);
  assert.equal(finishedToast(was, was, "p1"), null);
  assert.equal(finishedToast(null, page({ latest: ready }), "p1"), null);
  assert.equal(
    finishedToast(page({ latest: ready }), page({ latest: ready }), "p1"),
    null,
  );
  // Nobody saw it being built: only a start of this person's can own it.
  const older = { ...ready, id: "older", started_at: "2026-12-23T08:40:00Z" };
  const now = page({ latest: ready, earlier: [older] });
  assert.equal(finishedToast(null, now, "p1", { after: older })?.done, true);
  assert.equal(finishedToast(null, now, "p2", { after: older }), null);
  assert.equal(finishedToast(null, now, "p1", { after: ready }), null);
});

it("is for an Admin of all sites, not one site's Admin", () => {
  assert.equal(
    mayMakeFullExport({ ...sampleSession, companyRole: "Admin" }),
    true,
  );
  assert.equal(
    mayMakeFullExport({ ...sampleSession, companyRole: "Manager" }),
    false,
  );
  assert.equal(
    mayMakeFullExport({
      ...withRole(sampleSession, "Admin"),
      companyRole: null,
    }),
    false,
  );
});

it("opens the page from an email's link, and nothing else on that address", () => {
  assert.deepEqual(emailLink("?page=full-export"), { kind: "full-export" });
  assert.equal(emailLink("?page=full-exports"), null);
});

it("reads the server's answers, and refuses one it doesn't know", async () => {
  const answers = [
    page({ latest: made, earlier: [ready] }),
    { ...page(), latest: { ...made, state: "paused" } },
    page({ latest: { ...made, contents: null } }),
    {
      ...page(),
      latest: { ...made, contents: { ...made.contents, pms: "1" } },
    },
    { ...page(), latest: { ...made, contents: undefined } },
  ];
  const sent: [string, RequestInit | undefined][] = [];
  const api = createFullExportApi(async (url, init) => {
    sent.push([String(url), init]);
    return Response.json(answers.shift());
  });
  const first = await api.start("site-1", ready.id);
  assert.deepEqual(first, {
    ok: true,
    value: page({ latest: made, earlier: [ready] }),
  });
  assert.equal(sent[0]?.[0], "/api/full-exports");
  assert.equal(
    sent[0]?.[1]?.body,
    JSON.stringify({ site_id: "site-1", after: ready.id }),
  );
  assert.equal((await api.page("person")).ok, false);
  assert.equal((await api.page("person")).ok, true);
  assert.equal((await api.page("person")).ok, false);
  assert.equal((await api.page("person")).ok, false);
  const gone = await createFullExportApi(async () =>
    Response.json({ error: "not_found" }, { status: 404 }),
  ).page("person");
  assert.ok(!gone.ok);
  assert.equal(failureEffect(gone.error), "refused");
  assert.equal(
    failureEffect({ error: "server_error", status: 401 }),
    "signed_out",
  );
});
