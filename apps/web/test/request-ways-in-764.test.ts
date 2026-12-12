import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseAuditEntry } from "../src/audit-api.ts";
import { type WayInLink, wayInNames } from "../src/request-ways-in-model.ts";
import { narrowTitleIsOwn, pageSection, sheetFor } from "../src/shell-model.ts";

// DESIGN.md › "Ways into a request from a work order or an asset (#764)".
// The names are tested on the model; the wiring reads the source, since
// tests can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const activity = read("audit/RecordActivity.tsx");
const entry = read("audit/AuditEntry.tsx");
const shell = read("shell/Shell.tsx");
const dock = read("shell/Dock.tsx");
const view = read("requests/RequestViewPage.tsx");
const css = read("audit.css");

const ZONE = "Europe/London";
const SENT = "2026-12-03T07:38:00.000Z";

const carried = (requestId: string, sentAt = SENT): WayInLink => ({
  requestId,
  sentAt,
  words: "Drive Motor M-304",
  kind: "carried",
});

describe("screen-reader names", () => {
  it("start with the visible words, then when the request was sent, with no ·", () => {
    const [label, title] = wayInNames(
      [
        carried("r1"),
        {
          requestId: "r2",
          sentAt: SENT,
          words: "Request approved into WO-1053",
          kind: "decision",
        },
      ],
      ZONE,
    );
    assert.equal(
      label,
      "From request, Drive Motor M-304, sent Thu 3 Dec, 07:38",
    );
    assert.equal(
      title,
      "Request approved into WO-1053, request sent Thu 3 Dec, 07:38",
    );
    assert.ok(!label?.includes("·") && !title?.includes("·"));
  });

  it("two requests that read the same are counted in sent order, oldest first", () => {
    const names = wayInNames(
      [
        carried("newer", "2026-12-03T07:38:40.000Z"),
        carried("older", "2026-12-03T07:38:05.000Z"),
      ],
      ZONE,
    );
    assert.deepEqual(names, [
      "From request, Drive Motor M-304, sent Thu 3 Dec, 07:38, 2 of 2",
      "From request, Drive Motor M-304, sent Thu 3 Dec, 07:38, 1 of 2",
    ]);
  });

  it("runs from one request share its name; another minute needs no count", () => {
    assert.deepEqual(
      wayInNames(
        [carried("r1"), carried("r1"), carried("r2", "2026-12-03T09:00:00Z")],
        ZONE,
      ),
      [
        "From request, Drive Motor M-304, sent Thu 3 Dec, 07:38",
        "From request, Drive Motor M-304, sent Thu 3 Dec, 07:38",
        "From request, Drive Motor M-304, sent Thu 3 Dec, 09:00",
      ],
    );
  });
});

describe("the asset entry's request", () => {
  const base = {
    id: "e1",
    table: "request",
    recordId: "r1",
    code: "WO-1053",
    name: "",
    kind: "Work orders",
    activityKind: "Work",
    action: "Request approved into WO-1053",
    fields: [],
    actorId: "p1",
    actorName: "Dana",
    actorRole: "Planner",
    companyRole: false,
    companyWide: false,
    madeAt: SENT,
    receivedAt: SENT,
    offline: false,
    clockAhead: false,
    source: "Person",
    reason: null,
  };

  it("is read from the page", () => {
    const parsed = parseAuditEntry({
      ...base,
      request: { id: "r1", state: "approved", sentAt: SENT },
    });
    assert.deepEqual(parsed?.request, {
      id: "r1",
      state: "approved",
      sentAt: SENT,
    });
  });

  it("is absent on every other entry", () => {
    assert.equal(parseAuditEntry(base)?.request, undefined);
  });
});

describe("the links", () => {
  it("the carry-over label and the decision title are the only links, with role link and a name", () => {
    for (const source of [activity, entry]) {
      assert.match(source, /role="link"\s+className="request-way-in"/);
      assert.match(source, /aria-label=\{(link\.)?name\}/);
    }
    assert.match(activity, /<CarriedLabel/);
    assert.doesNotMatch(
      activity,
      /<p className="comment-carried">\{line\.label\}<\/p>/,
    );
  });

  it("each run of carried comments links to its own request", () => {
    // Each link passes its own line (#768 anchors a return to it); the
    // line's request is `anchorFor`'s, tested in activity-return-768.
    assert.match(activity, /onOpen=\{openRequest\?\.\(line\)\}/);
    assert.match(activity, /onOpen: openRequest\(line\)/);
    assert.match(activity, /onOpenRequest\?\.\(\s+anchor\.requestId,/);
  });

  it("decision entries take the #706 change-entry icons", () => {
    assert.match(
      entry,
      /entry\.request\s*\?\s*STATE_ICON\[entry\.request\.state\]/,
    );
  });

  it("the work order names itself by code, the asset by name", () => {
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /requestSource=\{codeOf\(order\)\}/,
    );
    assert.match(
      read("locations/AssetPage.tsx"),
      /requestSource=\{asset\.name\}/,
    );
  });

  it("keep their type and colour and add the work order link underline and focus ring", () => {
    const rule = css.slice(css.indexOf(".request-way-in {"));
    assert.match(rule, /color: inherit;\s+font: inherit;/);
    assert.match(rule, /text-decoration-color: var\(--border-strong\);/);
    assert.match(rule, /text-underline-offset: 3px;/);
    assert.match(
      css,
      /\.request-way-in:hover \{\s+text-decoration-color: currentColor;/,
    );
    assert.match(
      css,
      /\.request-way-in:focus-visible \{\s+outline: var\(--focus-width\) solid var\(--focus-ring\);/,
    );
  });

  it("are 44px tall at 200% text at any window width, not by a width rule", () => {
    // Premise note on #788: a width rule always has a cutoff that a wide enough
    // window passes. 200% text is the root font size, which the shell already
    // reads for its sheet (sheetFor), so the 44px rule hangs off that.
    for (const width of [1280, 1600, 1920, 2560]) {
      assert.equal(sheetFor(width, 32), true, `${width}px at 32px`);
    }
    assert.equal(sheetFor(1600, 16), false);
    assert.match(shell, /\$\{sheet \? " has-touch-targets" : ""\}/);
    assert.match(
      css,
      /\.shell\.has-touch-targets \.request-way-in \{[^}]*min-height: var\(--action-tile\);/,
    );
    const rules = css.slice(css.indexOf(".request-way-in {"));
    assert.doesNotMatch(rules, /@media \(max-width: [^)]*em\)/);
    assert.doesNotMatch(css, /\.shell\.is-narrow \.request-way-in/);
  });
});

describe("opening", () => {
  it("always opens the read-only view, Planners included, never Triage", () => {
    const open = shell.slice(shell.indexOf("onOpenRequest: hasRequestView"));
    const body = open.slice(0, open.indexOf(": undefined,"));
    assert.match(body, /setRequestView\(\{/);
    assert.match(body, /source: way\.source/);
    assert.doesNotMatch(body, /requestRoute|setRequestsOpening/);
  });

  it("the crumb's first word is the source, and Back returns to it", () => {
    assert.match(view, /\{source \?\? words\.notifications\}/);
    assert.match(view, /source \? \{ onNotifications: props\.onBack \}/);
    assert.match(
      shell,
      /source\?\.table === "work_order"\)\s+openWorkOrder\(source\.recordId\)/,
    );
    // #768: the asset is read again (access rechecked) before it shows.
    assert.match(
      shell,
      /source\?\.table === "asset"\) \{\s+assets\.recheck\(\);\s+setPage\("assets"\);/,
    );
  });
});

describe("navigation while the request view shows (gap c)", () => {
  it("selects no section and titles the narrow header Request", () => {
    assert.equal(pageSection.request, null);
    assert.ok(narrowTitleIsOwn("request"));
    assert.match(dock, /request: t\("web\.requestView\.request"\)/);
    assert.match(shell, /page=\{requestView \? "request" : page\}/);
  });
});
