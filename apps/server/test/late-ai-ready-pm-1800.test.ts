import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { createApp } from "../src/app.ts";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import { createPmsService } from "../src/pms.ts";
import { h, press, site } from "./approval-harness.ts";
import {
  beforeSwitching,
  gatedAi,
  setAi,
  whileSwitching,
} from "./late-ai-race.ts";
import { count, services } from "./sync-harness.ts";

// A PM draft that was ready before AI was switched off (#1800): nobody reads,
// edits or approves it, and the PM is built by hand. Invented data.

const OFF = [
  { mode: "off" },
  { mode: "on", features: { pm_drafts: false } },
] as const;
const NOT_FOUND = { error: "not_found" };

describe("a ready PM draft", () => {
  let ai: ReturnType<typeof gatedAi>;
  let drafts: ReturnType<typeof createPmDraftsService>;
  let planner = "";
  let reader = "";
  const set = (change: Parameters<typeof setAi>[3]) =>
    setAi(h.appPool, h.admin, site, change);
  const on = () => set({ mode: "on", features: { pm_drafts: true } });

  before(async () => {
    const member = async (name: string, role: string) => {
      const person_id = await h.person(name);
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id,
          roles: [role],
        }),
      );
      return person_id;
    };
    planner = await member("Sample Draft Planner", "Planner");
    reader = await member("Sample Draft Reader", "Supervisor");
    ai = gatedAi(h.appPool);
    const cite = { page: null, heading: null, why: "You wrote it." };
    ai.reply = () => ({
      fields: {
        title: {
          value: "Check the drive belt",
          quote: "check the drive belt",
          ...cite,
        },
        interval_days: { value: 30, quote: "every month", ...cite },
        lead_days: { value: 5, quote: "every month", ...cite },
      },
      checklist: [
        {
          section: "Checks",
          kind: "pass_fail",
          title: "Belt tension",
          required: true,
          reading_min: null,
          reading_max: null,
          reading_unit: null,
          quote: "check the drive belt",
          ...cite,
        },
      ],
      parts: [],
    });
    drafts = createPmDraftsService({
      pool: h.appPool,
      gateway: ai.gateway,
      pms: createPmsService(h.appPool),
      pagesOf: async () => ({ problem: "no_text" }),
    });
  });
  beforeEach(on);

  const drafted = async () => {
    const made = await drafts.create(planner, site, {
      asset_id: press,
      description: "Please check the drive belt every month",
      start_on: "2027-02-01",
    });
    assert.ok("draft" in made && made.draft, JSON.stringify(made));
    return made.draft;
  };
  const stored = async (id: string) =>
    (
      await h.pool.query(
        `SELECT d.*, (SELECT count(*)::int FROM pm_ai_field x WHERE x.draft_id = d.id) AS decisions,
           (SELECT count(*)::int FROM audit_entry e
             WHERE e.table_name = 'pm_ai_draft' AND e.record_id = d.id) AS entries
         FROM pm_ai_draft d WHERE d.id = $1`,
        [id],
      )
    ).rows[0];
  const pms = () => count(h.pool, "SELECT count(*) AS n FROM pm");
  const approval = (revision: number) => ({ revision, procedure_id: null });

  /** Whether each way of reading gives the draft: lists, one, the API. */
  const reads = async (id: string) => {
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: { ...services(h.appPool), pmDrafts: drafts },
    });
    const got: boolean[] = [];
    for (const person of [planner, reader]) {
      const list = await drafts.list(person, site);
      assert.ok("drafts" in list && list.drafts);
      got.push(list.drafts.some((d) => d.id === id));
      const one = await drafts.detail(person, site, id);
      if (!("draft" in one)) assert.deepEqual(one, NOT_FOUND);
      got.push("draft" in one);
      const { token } = await h.signIn(person);
      for (const path of ["", `/${id}`]) {
        const res = await app.request(
          `http://hum.test/api/sites/${site}/pm-drafts${path}`,
          { headers: h.bearer(token) },
        );
        got.push((await res.text()).includes(id));
      }
    }
    return got;
  };

  it("is read by no one while AI or its feature is off, and comes back with its edits", async () => {
    const draft = await drafted();
    const edited = await drafts.decide(planner, site, draft.id, {
      field: "title",
      decision: "edit",
      value: "Check and tension the drive belt",
      revision: 0,
    });
    assert.ok("draft" in edited, JSON.stringify(edited));
    const all = (value: boolean) => Array(8).fill(value);
    assert.deepEqual(await reads(draft.id), all(true));
    const before = await stored(draft.id);
    for (const off of OFF) {
      await set(off);
      assert.deepEqual(await reads(draft.id), all(false), JSON.stringify(off));
      assert.deepEqual(await reads(draft.id), all(false), "read again");
      assert.deepEqual(await stored(draft.id), before, "kept as it was");
      await on();
      assert.deepEqual(await reads(draft.id), all(true));
    }
    const back = await drafts.detail(reader, site, draft.id);
    assert.ok("draft" in back && back.draft);
    assert.equal(
      back.draft.fields.find((f) => f.key === "title")?.value,
      "Check and tension the drive belt",
    );
    await set({ features: { ask_hum: false } });
    assert.deepEqual(await reads(draft.id), all(true), "an unrelated feature");
    await set({ features: { ask_hum: true } });
  });

  it("is not accepted while AI is off: by field, by an edit, by checklist line, whole, or rejected unseen", async () => {
    const draft = await drafted();
    const before = await stored(draft.id);
    const made = await pms();
    for (const off of OFF) {
      await set(off);
      for (const decision of [
        { field: "title", decision: "confirm" },
        { field: "interval_days", decision: "edit", value: 20 },
        { field: "checklist.1", decision: "confirm" },
        { field: "lead_days", decision: "clear" },
      ])
        assert.deepEqual(
          await drafts.decide(planner, site, draft.id, {
            ...decision,
            revision: 0,
          }),
          NOT_FOUND,
          decision.field,
        );
      assert.deepEqual(
        await drafts.approve(planner, site, draft.id, approval(0)),
        NOT_FOUND,
      );
      assert.deepEqual(
        await drafts.reject(planner, site, draft.id, {
          reason: "Not needed",
          revision: 0,
        }),
        NOT_FOUND,
      );
    }
    assert.deepEqual(await stored(draft.id), before);
    assert.equal(await pms(), made);
  });

  it("is refused when the switch is saved first, and made when the accept is", async () => {
    for (const off of OFF) {
      await on();
      const draft = await drafted();
      const before = await stored(draft.id);
      const accept = (revision: number) => () =>
        drafts.approve(planner, site, draft.id, approval(revision));
      const decide = () =>
        drafts.decide(planner, site, draft.id, {
          field: "title",
          decision: "confirm",
          revision: 0,
        });
      const switching = <T>(act: () => Promise<T>) =>
        whileSwitching<T>(h.pool, h.admin, site, off, act);
      assert.deepEqual(await switching(decide), NOT_FOUND);
      await on();
      assert.deepEqual(await switching(accept(0)), NOT_FOUND);
      await on();
      assert.deepEqual(await stored(draft.id), before);
      const made = await pms();
      const { answer, waited } = await beforeSwitching<object>(
        h.pool,
        ["SELECT 1 FROM pm_ai_draft WHERE id = $1 FOR UPDATE", [draft.id]],
        accept(0),
        () => set(off),
      );
      assert.ok("pm" in answer, JSON.stringify(answer));
      assert.ok(waited, "the switch waits for the whole of it");
      assert.equal(await pms(), made + 1);
      // A decided one is a record, read as before.
      const one = await drafts.detail(reader, site, draft.id);
      assert.ok("draft" in one && one.draft?.state === "approved");
    }
  });
});
