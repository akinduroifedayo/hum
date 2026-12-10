import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseAuditEntry } from "../src/audit/types.ts";

// DESIGN.md › "Ways into a request from a work order or an asset (#764)" ›
// Phones: decided requests show on their asset's Activity as plain text, with
// the server's titles and the #706 change-entry icons.

const SENT = "2026-12-03T07:38:00.000Z";
const base = {
  id: "e1",
  table: "request",
  recordId: "r1",
  code: "WO-1042",
  name: "",
  kind: "Work orders",
  activityKind: "Work",
  action: "Request merged into WO-1042",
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

describe("a decided request on the phone's asset Activity", () => {
  it("reads the request's state and sent time", () => {
    assert.deepEqual(
      parseAuditEntry({
        ...base,
        request: { id: "r1", state: "merged", sentAt: SENT },
      }).request,
      { id: "r1", state: "merged", sentAt: SENT },
    );
    assert.equal(parseAuditEntry(base).request, undefined);
  });

  it("refuses a state that isn't a decision", () => {
    assert.throws(() =>
      parseAuditEntry({
        ...base,
        request: { id: "r1", state: "sent", sentAt: SENT },
      }),
    );
  });

  it("uses the change-entry icons and is plain text, never a link", () => {
    const ui = readFileSync(
      new URL("../src/audit/ui.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      ui,
      /approved: "status-approved",\s+merged: "link",\s+rejected: "close",/,
    );
    assert.match(
      ui,
      /entry\.request\s*\?\s*requestIcons\[entry\.request\.state\]/,
    );
    const icons = readFileSync(
      new URL("../src/shell/icons.tsx", import.meta.url),
      "utf8",
    );
    assert.match(icons, /\n {2}link: \{/);
  });

  it("renders the entry without a button, focus stop or entry sheet", () => {
    const ui = readFileSync(
      new URL("../src/audit/ui.tsx", import.meta.url),
      "utf8",
    );
    const row = ui.slice(ui.indexOf("export function EntryRow("));
    const body = row.slice(0, row.indexOf("\n}\n"));
    assert.match(
      body,
      /if \(entry\.request\) return <View style=\{styles\.entry\}>\{body\}<\/View>;/,
    );
  });
});
