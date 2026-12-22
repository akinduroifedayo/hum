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
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const EDITORS = "0135_report_run_editors.sql";
const SHARING = "0137_report_run_sharing.sql";

it("ends earlier results of saved reports, whether or not 0136 ran first", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  const add = (file: string) =>
    fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  for (const file of fs.readdirSync(migrationsDir))
    if (file.endsWith(".sql") && file < SHARING && file !== EDITORS) add(file);
  const { pool, close } = await freshDatabase(dir);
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
