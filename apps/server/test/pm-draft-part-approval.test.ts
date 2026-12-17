import assert from "node:assert/strict";
import { test } from "node:test";
import type { PmDraftDecided, PmDraftProposal } from "@hum/session";
import type { Pool } from "pg";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import type { createPmsService } from "../src/pms.ts";

const site = "11111111-1111-4111-8111-111111111111";
const partId = "22222222-2222-4222-8222-222222222222";
const original = { name: "Two retaining rings", quantity: 2 };
const confirmed = {
  part_id: partId,
  part_code: "PRT-0002",
  name: "Retaining ring",
  stock_unit: "each",
  quantity: 2,
};

function review() {
  const proposal: PmDraftProposal = {
    fields: [
      {
        key: "parts.1",
        value: original,
        why: "The source names it.",
        source: { kind: "description", quote: "Two retaining rings" },
      },
    ],
    safety_left_out: [],
  };
  const decisions: PmDraftDecided[] = [];
  let state = "ready";
  let unit: string | null = "each";
  let saved: unknown = null;
  let partLocked = false;
  const query = async (sql: string, values: unknown[] = []) => {
    let rows: unknown[] = [];
    if (sql.startsWith("SELECT 1 FROM site")) rows = [{}];
    else if (sql.includes("AS site_roles")) {
      rows = [
        { id: "planner", site_roles: [{ site_id: site, roles: ["Planner"] }] },
      ];
    } else if (sql.startsWith("SELECT d.*")) {
      rows = [{ site_id: site, proposal, decisions, state }];
    } else if (sql.includes("FROM part p")) {
      if (sql.includes("FOR SHARE OF p")) {
        assert.deepEqual(values, [site, [partId]]);
        partLocked = true;
      }
      if (unit !== null)
        rows = [
          {
            id: partId,
            code: confirmed.part_code,
            name: confirmed.name,
            stock_unit: unit,
          },
        ];
    } else if (sql.startsWith('INSERT INTO "pm_ai_field"')) {
      decisions.push({
        field: values[2] as PmDraftDecided["field"],
        decision: values[3] as PmDraftDecided["decision"],
        saved_value: JSON.parse(String(values[4])),
        decided_by_name: "Sample Planner",
        decided_at: "2026-12-16T00:00:00Z",
      });
      rows = [decisions.at(-1)];
    } else if (sql.startsWith('UPDATE "pm_ai_draft"')) {
      state = "approved";
      rows = [{ state }];
    } else if (sql === "COMMIT" || sql === "ROLLBACK") partLocked = false;
    return { rowCount: rows.length, rows };
  };
  const client = { query, release() {} };
  const pool = { query, connect: async () => client } as unknown as Pool;
  const pms = {
    save: async (
      _person: string,
      _site: string,
      _id: null,
      body: { parts: object[] },
    ) => {
      assert.equal(partLocked, true);
      saved = body.parts.map((part) => ({ ...part, stock_unit: unit }));
      return { pm: { parts: saved } };
    },
    detail: async () => ({ pm: { parts: saved } }),
  } as unknown as ReturnType<typeof createPmsService>;
  const drafts = createPmDraftsService({
    pool,
    pms,
    gateway: {
      ready: async () => false,
      send: async () => ({ sent: false, reason: "site_off" }),
    },
    pagesOf: async () => ({ problem: "busy" }),
  });
  return {
    decide: (revision: number, value: unknown) =>
      drafts.decide("planner", site, "draft", {
        revision,
        field: "parts.1",
        decision: "edit",
        value,
      }),
    approve: (revision: number) =>
      drafts.approve("planner", site, "draft", {
        revision,
        procedure_id: null,
      }),
    changeUnit: (next: string | null) => {
      assert.equal(partLocked, false);
      unit = next;
    },
    saved: () => saved,
  };
}

test("approval refuses a changed stock unit until the planner confirms it explicitly", async () => {
  const draft = review();
  const first = await draft.decide(0, confirmed);
  assert.ok("draft" in first);
  assert.equal(first.draft.revision, 1);
  assert.deepEqual(first.draft.fields[0]?.value, confirmed);
  draft.changeUnit("box of 12");

  const changed = { error: "pm_draft_part_changed", field: "parts.1" };
  assert.deepEqual(await draft.approve(1), changed);
  assert.equal(draft.saved(), null);
  assert.deepEqual(await draft.decide(1, confirmed), changed);
  assert.deepEqual(
    await draft.decide(1, { part_id: partId, quantity: 2 }),
    changed,
  );

  const current = { ...confirmed, stock_unit: "box of 12", quantity: 1 };
  const reconfirmed = await draft.decide(1, current);
  assert.ok("draft" in reconfirmed);
  assert.equal(reconfirmed.draft.revision, 2);
  assert.deepEqual(reconfirmed.draft.fields[0]?.ai_value, original);
  assert.deepEqual(reconfirmed.draft.fields[0]?.value, current);
  assert.deepEqual(await draft.approve(1), { error: "pm_draft_changed" });
  assert.deepEqual(await draft.approve(2), { pm: { parts: [current] } });
});

test("a catalogue edit before the first confirmation refuses the stale picker value", async () => {
  const draft = review();
  draft.changeUnit("box of 12");
  assert.deepEqual(await draft.decide(0, confirmed), {
    error: "pm_draft_part_changed",
    field: "parts.1",
  });
  assert.deepEqual(await draft.approve(0), {
    error: "pm_draft_part_unlinked",
    fields: ["parts.1"],
  });
  assert.equal(draft.saved(), null);
});

test("approval identifies an item that became unavailable", async () => {
  const draft = review();
  const first = await draft.decide(0, confirmed);
  assert.ok("draft" in first);
  draft.changeUnit(null);
  assert.deepEqual(await draft.approve(1), {
    error: "bad_request",
    field: "parts.1",
    problem: "part_not_found",
  });
  assert.equal(draft.saved(), null);
});
