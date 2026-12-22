import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const EDITORS = "0135_report_run_editors.sql";
const SHARING = "0137_report_run_sharing.sql";
const OWNERSHIP = "0139_report_ownership.sql";

async function databaseBefore(next: string, skipped?: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  const add = (file: string) =>
    fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  for (const file of fs.readdirSync(migrationsDir))
    if (file.endsWith(".sql") && file < next && file !== skipped) add(file);
  return { dir, add, ...(await freshDatabase(dir)) };
}

it("ends earlier results of saved reports, whether or not 0136 ran first", async () => {
  const { dir, add, pool, close } = await databaseBefore(SHARING, EDITORS);
  try {
    const { site, person } = await withActor(
      pool,
      "person:ada-admin",
      async (tx) => {
        const org = await createRecord<Organisation>(tx, "organisation", {
          name: "Example Bottling",
        });
        const made = await createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name: "Example Bottling 1",
          code: "E1",
          time_zone: "UTC",
          currency: "USD",
        });
        const owner = await createRecord<RecordFields>(tx, "person", {
          organisation_id: org.id,
          name: "Sample Owner",
        });
        return { site: made.id, person: owner.id };
      },
    );
    const definition = JSON.stringify({ charts: [] });
    const own = { site_id: site, person_id: person, name: "Backlog" };
    const report = randomUUID();
    const run = (report_id: string | null, fields: object | null) =>
      withActor(pool, person, async (tx) => {
        const { id } = await createRecord(tx, "report_run", {
          ...own,
          report_id,
          definition,
          charts_total: 1,
        });
        if (fields) await updateRecord(tx, "report_run", id, { ...fields });
        return id;
      });
    await withActor(pool, person, (tx) =>
      createRecord(tx, "report", { ...own, id: report, definition }),
    );
    const at = new Date();
    const ready = {
      state: "ready",
      finished_at: at,
      expires_at: at,
      content: "[]",
    };
    const cancelled = { state: "cancelled", finished_at: at };
    const saved = await run(report, ready);
    const stopped = await run(report, cancelled);
    const unsaved = await run(null, ready);
    const running = await run(report, null);

    add(EDITORS);
    add(SHARING);
    assert.deepEqual(await migrate(pool, dir), [EDITORS, SHARING]);
    const { rows } = await pool.query<{ id: string }>(
      "SELECT id, state, editors_only, content FROM report_run",
    );
    const now = new Map(rows.map(({ id, ...rest }) => [id, rest]));
    const hidden = { editors_only: true, content: null };
    assert.deepEqual(now.get(saved), { state: "expired", ...hidden });
    assert.deepEqual(now.get(stopped), { state: "cancelled", ...hidden });
    assert.deepEqual(now.get(running), { state: "failed", ...hidden });
    assert.deepEqual(now.get(unsaved), {
      state: "ready",
      editors_only: false,
      content: [],
    });
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("ends previews for good at the upgrade when the report's owner had already left", async () => {
  const { dir, add, pool, close } = await databaseBefore(OWNERSHIP);
  try {
    const admin = "person:ada-admin";
    const { org, site } = await withActor(pool, admin, async (tx) => {
      const made = await createRecord<Organisation>(tx, "organisation", {
        name: "Example Bottling",
      });
      const place = await createRecord<Site>(tx, "site", {
        organisation_id: made.id,
        name: "Example Bottling 1",
        code: "E1",
        time_zone: "UTC",
        currency: "USD",
      });
      return { org: made.id, site: place.id };
    });
    const planner = (name: string) =>
      withActor(pool, admin, async (tx) => {
        const { id } = await createRecord(tx, "person", {
          organisation_id: org,
          name,
        });
        const member = await createRecord(tx, "site_member", {
          site_id: site,
          person_id: id,
          roles: ["Planner"],
        });
        return { id, member: member.id };
      });
    const change = (table: string, id: string, fields: object) =>
      withActor(pool, admin, (tx) =>
        updateRecord(tx, table, id, { ...fields }),
      );
    const ended = await planner("Sample Ended Owner");
    const moved = await planner("Sample Moved Owner");
    const present = await planner("Sample Present Owner");
    const editor = await planner("Sample Editor");
    const helper = await planner("Sample Helper");

    const definition = JSON.stringify({ charts: [] });
    const sharedReport = (owner: string) =>
      withActor(pool, owner, async (tx) => {
        const { id } = await createRecord(tx, "report", {
          site_id: site,
          person_id: owner,
          name: "Backlog",
          definition,
        });
        for (const person of [editor.id, helper.id])
          await createRecord(tx, "report_grant", {
            site_id: site,
            report_id: id,
            person_id: person,
            access: "editor",
          });
        return id;
      });
    const result = "Sample private result";
    const run = (
      person: string,
      report: string,
      editors_only: boolean,
      state: "ready" | "running",
    ) =>
      withActor(pool, person, async (tx) => {
        const { id } = await createRecord(tx, "report_run", {
          site_id: site,
          person_id: person,
          report_id: report,
          editors_only,
          name: "Backlog",
          definition,
          charts_total: 1,
        });
        if (state === "ready")
          await updateRecord(tx, "report_run", id, {
            state,
            finished_at: new Date(),
            expires_at: new Date(Date.now() + 60 * 60 * 1000),
            content: JSON.stringify([result]),
          });
        return id;
      });
    const endedReport = await sharedReport(ended.id);
    const movedReport = await sharedReport(moved.id);
    const presentReport = await sharedReport(present.id);
    const keeping = new Map([
      [await run(editor.id, endedReport, false, "ready"), "ready"],
      [await run(editor.id, presentReport, true, "ready"), "ready"],
      [await run(helper.id, presentReport, true, "running"), "running"],
    ]);
    const closing = new Map([
      [await run(editor.id, endedReport, true, "ready"), "expired"],
      [await run(editor.id, movedReport, true, "ready"), "expired"],
      [await run(editor.id, endedReport, true, "running"), "failed"],
    ]);
    const runs = async () => {
      const { rows } = await pool.query<{
        id: string;
        state: string;
        content: unknown;
        open: boolean;
      }>(
        `SELECT id, state, content, hum_report_run_open(id, person_id) AS open
         FROM report_run`,
      );
      return new Map(rows.map(({ id, ...rest }) => [id, rest]));
    };
    const trail = (id: string) => readAuditTrail(pool, "report_run", id);

    await change("person", ended.id, {
      access_ended_at: new Date(),
      access_ended_by: admin,
    });
    await change("site_member", moved.member, { roles: [] });
    const before = await runs();
    const trails = new Map<string, number>();
    for (const id of [...closing.keys(), ...keeping.keys()]) {
      assert.equal(before.get(id)?.open, true);
      trails.set(id, (await trail(id)).length);
    }

    add(OWNERSHIP);
    assert.deepEqual(await migrate(pool, dir), [OWNERSHIP]);
    const upgraded = await runs();
    for (const [id, state] of closing)
      assert.deepEqual(upgraded.get(id), { state, content: null, open: false });

    await change("person", ended.id, {
      access_ended_at: null,
      access_ended_by: null,
    });
    await change("site_member", moved.member, { roles: ["Planner"] });
    const returned = await runs();
    for (const [id, state] of closing) {
      assert.deepEqual(returned.get(id), { state, content: null, open: true });
      const entries = await trail(id);
      assert.equal(entries.length, (trails.get(id) ?? 0) + 1);
      const last = entries.at(-1);
      assert.deepEqual(
        [last?.action, last?.created_by, last?.source],
        ["update", "system:reports", "hum"],
      );
      assert.equal(last?.before_value?.content, "[redacted]");
      assert.equal(last?.after_value.content, "[redacted]");
    }
    for (const [id, state] of keeping) {
      const content = state === "ready" ? [result] : null;
      assert.deepEqual(returned.get(id), { state, content, open: true });
      assert.equal((await trail(id)).length, trails.get(id));
    }
    const { rows: leaks } = await pool.query(
      `SELECT id FROM audit_entry
       WHERE strpos(concat(before_value, after_value), $1) > 0`,
      [result],
    );
    assert.deepEqual(leaks, []);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
