import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Json } from "@hum/sync";
import type { LocalRecord } from "@hum/sync/device";
import { shownLinkedStatus } from "../src/requests/linked.ts";

// A request's `Work order status` line (#861): one decision for the Today
// row and the request's page, from data this person may read.

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a02";
const WO = "30000000-0000-4000-8000-000000000001";

function storeOf(rows: Record<string, LocalRecord[]>) {
  return { confirmedRecords: (table: string) => rows[table] ?? [] };
}

function record(
  table: string,
  data: Record<string, Json>,
  site = SITE,
): LocalRecord {
  return {
    table,
    id: WO,
    site_id: site,
    version: 1,
    field_versions: {},
    data: { id: WO, site_id: site, ...data },
  };
}

const approved = { state: "approved" as const, work_order_id: WO };
const fresh = { fresh: true, readsSite: false, siteId: SITE };

describe("a request's linked status (#861)", () => {
  const projected = storeOf({
    request_work_order: [record("request_work_order", { status: "planned" })],
  });

  it("reads the Requester projection from a fresh pull only", () => {
    assert.equal(shownLinkedStatus(projected, approved, fresh), "planned");
    assert.equal(
      shownLinkedStatus(
        projected,
        { state: "merged", work_order_id: WO },
        fresh,
      ),
      "planned",
    );
    // Offline or after a failed refresh, access can't be checked.
    assert.equal(
      shownLinkedStatus(projected, approved, { ...fresh, fresh: false }),
      null,
    );
  });

  it("never shows one for Sent, Rejected or an unlinked request", () => {
    for (const state of ["sent", "rejected"] as const)
      assert.equal(
        shownLinkedStatus(projected, { state, work_order_id: WO }, fresh),
        null,
      );
    assert.equal(
      shownLinkedStatus(
        projected,
        { state: "approved", work_order_id: null },
        fresh,
      ),
      null,
    );
  });

  it("falls back to the confirmed site work order for a site reader", () => {
    const pulled = storeOf({
      work_order: [
        record("work_order", {
          status: "in_progress",
          code: "WO-12",
          lead_id: "a0000000-0000-4000-8000-000000000002",
        }),
      ],
    });
    const reader = { ...fresh, readsSite: true };
    // Only the status leaves: no ID, code or who.
    assert.equal(shownLinkedStatus(pulled, approved, reader), "in_progress");
    // Without the read capability, or offline, nothing.
    assert.equal(shownLinkedStatus(pulled, approved, fresh), null);
    assert.equal(
      shownLinkedStatus(pulled, approved, { ...reader, fresh: false }),
      null,
    );
    // Another site's row, or a deleted one, isn't this request's.
    assert.equal(
      shownLinkedStatus(pulled, approved, { ...reader, siteId: OTHER }),
      null,
    );
    const deleted = storeOf({
      work_order: [
        record("work_order", {
          status: "planned",
          deleted_at: "2026-12-01T00:00:00Z",
        }),
      ],
    });
    assert.equal(shownLinkedStatus(deleted, approved, reader), null);
  });

  it("is the one decision for the Today row and the request's page", () => {
    const source = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /linked: \(request, fresh\) =>\s*shownLinkedStatus\(ownRequests\.store, request, \{\s*fresh,\s*readsSite: ownRequests\.readsSite,/,
    );
    const page = source("requests/MyRequests.tsx");
    assert.match(
      page,
      /const status = shownLinkedStatus\(store, request, \{\s*fresh: shell\.connection === "online" && !shell\.syncError,\s*readsSite,/,
    );
    assert.doesNotMatch(page, /\blinkedStatus\(store/);
    const model = source("home/role-today.ts");
    assert.match(model, /const linked = requests\.linked\(request, fresh\);/);
    assert.match(
      model,
      /const fresh = input\.sync\.online && !input\.sync\.syncError;/,
    );
  });
});
