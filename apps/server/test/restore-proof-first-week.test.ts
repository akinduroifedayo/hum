import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { updateRecord, withActor } from "@hum/db";
import { firstWeekProgress, parseFirstWeek } from "@hum/session";
import { createApp } from "../src/app.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";
import {
  firstWeekCalls,
  firstWeekRecord,
  seedFirstWeek,
} from "./restore-proof-first-week.ts";
import { services } from "./sync-harness.ts";

it("restores the first Admin's part-done list before sign-in and resumes it only for them (#1508)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-week-"));
  const path = join(dir, "plant.zip");
  let other!: string;
  let source!: Awaited<ReturnType<typeof seedFirstWeek>>;
  let before!: Awaited<ReturnType<typeof firstWeekRecord>>;
  const admin = await fixture(path, async (pool, owner, _site, _local, h) => {
    other = await h.person("Lia Mill", "Admin");
    source = await seedFirstWeek(h.app, (await h.signIn(owner)).token);
    before = await firstWeekRecord(pool);
    assert.equal(before.owner, owner);
    assert.equal(before.site, source.list.site_id);
    assert.equal(before.report, source.report);
  });

  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const target = await restoreDatabase();
  t.after(() => target.close());
  const password = "Glintmill red pin 2026!";
  const client = await target.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId: admin, passwordHash: await hashPassword(password) },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  const compare = async () => {
    const restored = await firstWeekRecord(target.app);
    const name = `first_week_list ${before.id}`;
    const changed = Object.keys(before.fields).filter(
      (key) => !isDeepStrictEqual(before.fields[key], restored.fields[key]),
    );
    if (changed.length) assert.fail(`${name}: ${changed.join(", ")}`);
    assert.deepEqual(restored, before, name);
  };
  await compare();

  const api = services(target.app);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  const signed = await api.auth.signIn({
    email: "ada@example.test",
    password,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(signed.ok);
  const call = firstWeekCalls(app, signed.token);
  const list = parseFirstWeek(await call("GET", "/first-week"));
  assert.notEqual(list.install, source.list.install);
  assert.deepEqual(list, { ...source.list, install: list.install });
  assert.equal(firstWeekProgress(list.steps).next, "labels");

  const reset = await api.people.issueLink(admin, other);
  assert.ok("link" in reset);
  const second = await api.people.useLink(
    reset.link.token,
    password,
    "phone",
    randomUUID(),
  );
  assert.ok(second.ok);
  assert.equal(second.view.person.id, other);
  const denied = firstWeekCalls(app, second.token);
  assert.deepEqual(await denied("GET", "/first-week", undefined, 404), {
    error: "not_found",
  });
  await compare();

  // Change just the visibility choice in the disposable copy.
  await withActor(target.app, admin, (tx) =>
    updateRecord(tx, "first_week_list", before.id, { hidden: false }),
  );
  await assert.rejects(
    compare,
    new RegExp(`first_week_list ${before.id}: .*hidden`),
  );
});
