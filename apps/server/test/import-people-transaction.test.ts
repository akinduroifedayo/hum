import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { type ImportedInviteResult, parseImportedPeople } from "@hum/session";
import {
  mergePeople,
  type PersonMention,
  previewPeople,
} from "../src/import-people.ts";
import {
  addImportedEmail,
  planPeopleUndo,
  storeReviewedPeople,
  writePeopleUndo,
} from "../src/import-person-store.ts";
import { createPeopleService } from "../src/people.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

describe("People in an import transaction (#1483)", () => {
  let h: SyncHarness,
    admin: string,
    site: string,
    other: string,
    manager: string;
  let number = 0;
  before(async () => {
    h = await startSyncHarness();
    admin = await h.person("Sorrel", "Admin");
    manager = await h.person("Nettle", "Manager");
    site = (await h.createSite("Hill", [])).id;
    other = (await h.createSite("Orchard", [])).id;
  });
  after(() => h.close());
  function run<T>(fn: (tx: ActorTx) => Promise<T>, actor = admin) {
    return withActor(h.appPool, actor, fn);
  }
  async function batch(tx: ActorTx, id: string, at = site) {
    await createRecord(tx, "import_batch", {
      id,
      site_id: at,
      number: ++number,
      kind: "asset",
      file_name: "set.zip",
      headers: "[]",
      columns: "[]",
      digest: "b".repeat(64),
    });
  }
  function mention(
    name: string,
    row: number,
    email: string | null = null,
    field: PersonMention["field"] = "person",
  ): PersonMention {
    return {
      name,
      email,
      source: field === "person" ? "people.csv" : "jobs.csv",
      row,
      source_id: String(row),
      field,
    };
  }
  async function save(name: string, email: string | null = null) {
    const batchId = randomUUID();
    return run(async (tx) => {
      await batch(tx, batchId);
      const result = await storeReviewedPeople(
        tx,
        site,
        batchId,
        previewPeople([mention(name, 2, email)], []).map((match) => ({
          match,
        })),
      );
      const first = result[0];
      assert.ok(first);
      return { id: first.id, batchId };
    });
  }
  it("replays the chosen merge, returns attribution and leaves existing people untouched", async () => {
    const input = [
      mention("Sage", 2, "sage@example.invalid"),
      mention("Sage", 3, null, "assigned_to"),
      mention("Saige", 4, null, "completed_by"),
      mention("Alias", 5, "sorrel@example.test"),
      mention("Holly", 6),
    ];
    const current = previewPeople(input, [
      { id: admin, name: "Sorrel", email: "sorrel@example.test" },
    ]);
    const keep = current.find((p) => p.name === "Sage"),
      other = current.find((p) => p.name === "Saige");
    assert.ok(keep && other);
    const merged = mergePeople(current, keep, other);
    assert.ok(Array.isArray(merged));
    const reviewed = merged.map((match) => ({
      match,
      rate: match.email ? "47.89" : null,
    }));
    await assert.rejects(
      run(async (tx) => {
        const unconfirmed = randomUUID();
        await batch(tx, unconfirmed);
        await storeReviewedPeople(tx, site, unconfirmed, reviewed);
      }),
      /preview_changed/,
    );
    const id = randomUUID();
    const result = await run(async (tx) => {
      await batch(tx, id);
      return storeReviewedPeople(tx, site, id, reviewed, [{ keep, other }]);
    });
    const sage = result.find(
      (r) => r.action === "new" && r.origins.length === 3,
    );
    assert.ok(sage);
    assert.deepEqual(
      sage.origins,
      input.slice(0, 3).map(({ source, row, source_id, field }) => ({
        source,
        row,
        source_id,
        field,
      })),
    );
    assert.equal(result.find((r) => r.action === "no_change")?.id, admin);
    assert.doesNotMatch(JSON.stringify(result), /@|47\.89/);
    const rows = await h.pool.query(
      "SELECT p.name, p.company_role, i.rate, l.id AS login FROM import_person i JOIN person p USING(id) LEFT JOIN login l ON l.person_id=p.id WHERE i.batch_id=$1 ORDER BY p.name",
      [id],
    );
    assert.deepEqual(rows.rows, [
      { name: "Holly", company_role: null, rate: null, login: null },
      { name: "Sage", company_role: null, rate: "47.89", login: null },
    ]);
    await assert.rejects(
      run(async (tx) => {
        const stale = randomUUID();
        await batch(tx, stale);
        await storeReviewedPeople(tx, site, stale, reviewed, [{ keep, other }]);
      }),
      /preview_changed/,
    );
  });

  it("rolls back earlier rows, refuses unrelated sites, stale previews and non-Admins", async () => {
    const id = randomUUID();
    const rows = previewPeople(
      [mention("Rowan", 2), mention("Sprig", 3)],
      [],
    ).map((match, i) => ({ match, rate: i === 1 ? "-1" : null }));
    await assert.rejects(
      run(async (tx) => {
        await batch(tx, id);
        await storeReviewedPeople(tx, site, id, rows);
      }),
      /invalid/,
    );
    assert.equal(
      (await h.pool.query("SELECT 1 FROM person WHERE name='Rowan'")).rowCount,
      0,
    );
    assert.equal(
      (await h.pool.query("SELECT 1 FROM import_batch WHERE id=$1", [id]))
        .rowCount,
      0,
    );
    const saved = await save("Elmtree");
    await assert.rejects(
      run((tx) => planPeopleUndo(tx, other, saved.batchId)),
      /not_found/,
    );
    await assert.rejects(
      run((tx) => planPeopleUndo(tx, site, saved.batchId), manager),
      /role_refused/,
    );
    await assert.rejects(
      run((tx) => storeReviewedPeople(tx, site, saved.batchId, [])),
      /not_new_batch/,
    );
    await assert.rejects(
      run(async (tx) => {
        await batch(tx, id);
        await storeReviewedPeople(tx, site, id, []);
      }, manager),
      /role_refused/,
    );
    const old = await run((tx) => planPeopleUndo(tx, site, saved.batchId));
    await run((tx) =>
      addImportedEmail(tx, site, saved.id, "elmtree@example.invalid"),
    );
    await assert.rejects(
      run((tx) => writePeopleUndo(tx, site, saved.batchId, old)),
      /preview_changed/,
    );
  });

  it("blocks surviving links, rejects tampered removals and audits only the batch's own soft removals", async () => {
    const noise = async () =>
      Promise.all(
        [
          "hum_event",
          "notification",
          "notification_item",
          "mail_queue",
          "mail_delivery",
        ].map(
          async (table) =>
            (await h.pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count,
        ),
      );
    const before = await noise();
    const { id, batchId } = await save("Gorse", "gorse@example.invalid");
    const outside = await save("Rush");
    const plan = () => run((tx) => planPeopleUndo(tx, site, batchId));
    const first = await plan();
    const link = await run((tx) =>
      createRecord(tx, "site_member", {
        site_id: other,
        person_id: id,
        roles: ["Viewer"],
      }),
    );
    const blocked = await plan();
    assert.deepEqual(blocked.blocked, [{ id, name: "Gorse" }]);
    await assert.rejects(
      run((tx) => writePeopleUndo(tx, site, batchId, first)),
      /preview_changed/,
    );
    await assert.rejects(
      run((tx) => writePeopleUndo(tx, site, batchId, blocked)),
      /blocked/,
    );
    await run((tx) => removeRecord(tx, "site_member", link.id));
    await assert.rejects(
      run((tx) =>
        writePeopleUndo(tx, site, batchId, {
          ...first,
          remove: [{ id: outside.id, version: 1, personVersion: 1 }],
        }),
      ),
      /preview_changed/,
    );
    await assert.rejects(
      run(async (tx) => {
        await writePeopleUndo(tx, site, batchId, first);
        throw new Error("cancel");
      }),
      /cancel/,
    );
    assert.deepEqual(await plan(), first);
    await run((tx) => writePeopleUndo(tx, site, batchId, first));
    assert.deepEqual((await plan()).remove, []);
    await assert.rejects(
      run((tx) => writePeopleUndo(tx, site, batchId, first)),
      /preview_changed/,
    );
    assert.deepEqual(await noise(), before);
    for (const table of ["person", "import_person"]) {
      const audit = await readAuditTrail(h.pool, table, id);
      assert.deepEqual(
        audit.map((a) => a.action),
        ["create", "remove"],
      );
      for (const a of audit) {
        assert.equal(a.source, "import");
        assert.equal(a.source_id, batchId);
        assert.equal(a.source_by_id, admin);
        assert.equal(a.actor_role, "Admin");
        assert.doesNotMatch(JSON.stringify(a), /gorse@example/);
      }
      assert.equal((await readAuditTrail(h.pool, table, outside.id)).length, 1);
    }
  });
  async function linkedOrder(tx: ActorTx, at: string, person: string) {
    const location = await createRecord(tx, "location", {
      site_id: at,
      name: "Pump room",
    });
    return createRecord(tx, "work_order", {
      site_id: at,
      location_id: location.id,
      title: "Check outlet valve",
      work_type: "corrective",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      lead_id: person,
    });
  }

  // Exercise a surviving historical assignment without disabling assignment checks.
  async function historicalOrder(tx: ActorTx, at: string, person: string) {
    const member = await createRecord(tx, "site_member", {
      site_id: at,
      person_id: person,
      roles: ["Technician"],
    });
    const order = await linkedOrder(tx, at, person);
    await removeRecord(tx, "site_member", member.id);
    return order.id;
  }

  it("previews a same-batch work link but rechecks it before removing the person", async () => {
    const batchId = randomUUID();
    const { id, work } = await run(async (tx) => {
      await batch(tx, batchId);
      const [person] = await storeReviewedPeople(
        tx,
        site,
        batchId,
        previewPeople([mention("Hazel", 2)], []).map((match) => ({ match })),
      );
      assert.ok(person);
      return {
        id: person.id,
        work: await historicalOrder(tx, site, person.id),
      };
    });
    const plan = (orders: string[]) =>
      run((tx) => planPeopleUndo(tx, site, batchId, orders));
    assert.deepEqual((await plan([])).blocked, [{ id, name: "Hazel" }]);
    await assert.rejects(
      run((tx) => removeRecord(tx, "work_order", work)),
      /work_order_kept/,
    );
    const preview = await plan([work]);
    assert.deepEqual(
      preview.remove.map((p) => p.id),
      [id],
    );
    await assert.rejects(
      run((tx) => writePeopleUndo(tx, site, batchId, preview)),
      /preview_changed/,
    );
    const unrelated = await run((tx) => historicalOrder(tx, other, id));
    assert.deepEqual((await plan([work, unrelated])).blocked, [
      { id, name: "Hazel" },
    ]);
    await run(async (tx) => {
      await updateRecord(tx, "work_order", unrelated, { lead_id: null });
      await updateRecord(tx, "work_order", work, { lead_id: null });
      await writePeopleUndo(tx, site, batchId, preview);
    });
    assert.deepEqual((await plan([])).remove, []);
  });

  it("never discounts an unrelated order at the same site even when its ID is supplied", async () => {
    const { id, batchId } = await save("Heather");
    await assert.rejects(
      run((tx) => linkedOrder(tx, site, id)),
      /work_order_person_invalid/,
    );
    const work = await run((tx) => historicalOrder(tx, site, id));
    const plan = await run((tx) => planPeopleUndo(tx, site, batchId, [work]));
    assert.deepEqual(plan.blocked, [{ id, name: "Heather" }]);
  });

  it("serializes opposite file orders across sites without revealing the other site's holder", async () => {
    const people = ["Myrtle", "Birch"].map((name) => ({
      name,
      email: `${name.toLowerCase()}@example.invalid`,
    }));
    const attempt = (at: string, order: typeof people) =>
      run(async (tx) => {
        const id = randomUUID();
        await batch(tx, id, at);
        const mentions = order.map(({ name, email }, i) =>
          mention(name, i + 2, email),
        );
        return storeReviewedPeople(
          tx,
          at,
          id,
          previewPeople(mentions, []).map((match) => ({ match })),
        );
      });
    const outcomes = await Promise.allSettled([
      attempt(site, people),
      attempt(other, [...people].reverse()),
    ]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    for (const o of outcomes)
      if (o.status === "rejected")
        assert.match(o.reason.message, /unavailable/);
    const saved = await h.pool.query(
      "SELECT DISTINCT batch_id FROM import_person WHERE email=ANY($1::text[])",
      [people.map((p) => p.email)],
    );
    assert.equal(saved.rowCount, 1);
  });

  function invite(id: string, email: string) {
    return createPeopleService({
      pool: h.appPool,
      auth: h.auth,
    }).inviteImported(admin, site, {
      site_id: site,
      roles: ["Technician"],
      people: [{ id, email }],
    });
  }
  it("keeps invited and signed-in people, even after access ends, and removes only the rest", async () => {
    const batchId = randomUUID();
    const email = "fern@example.invalid";
    const second = "pinecone@example.invalid";
    const rows = previewPeople(
      [
        mention("Fern", 2, email),
        mention("Pinecone", 3, second),
        mention("Lily", 4),
      ],
      [],
    ).map((match) => ({ match }));
    const [fern, pine, lily] = await run(async (tx) => {
      await batch(tx, batchId);
      return storeReviewedPeople(tx, site, batchId, rows);
    });
    assert.ok(fern && pine && lily);
    const stale = await run((tx) => planPeopleUndo(tx, site, batchId));
    const issued = await invite(fern.id, email);
    assert.ok("results" in issued && issued.results[0]?.status === "invited");
    const response = await h.app.request(
      `http://hum.test/api/links/${issued.results[0].link.token}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          password: "invented valley cable latch",
          client: "phone",
          device_id: randomUUID(),
        }),
      },
    );
    assert.equal(response.status, 200);
    const ended = await createPeopleService({
      pool: h.appPool,
      auth: h.auth,
    }).endAccess(admin, fern.id);
    assert.ok("access" in ended && ended.access === "ended");
    const next = await invite(pine.id, second);
    assert.ok("results" in next && next.results[0]?.status === "invited");
    await assert.rejects(
      run((tx) => writePeopleUndo(tx, site, batchId, stale)),
      /preview_changed/,
    );
    const plan = await run((tx) => planPeopleUndo(tx, site, batchId));
    assert.deepEqual(
      plan.remove.map((p) => p.id),
      [lily.id],
    );
    const kept = await run((tx) => writePeopleUndo(tx, site, batchId, plan));
    assert.deepEqual(kept.map((p) => p.name).sort(), ["Fern", "Pinecone"]);
    const after = await h.pool.query(
      "SELECT p.id FROM person p JOIN login l ON l.person_id=p.id WHERE p.id=ANY($1::uuid[]) AND p.deleted_at IS NULL",
      [[fern.id, pine.id, lily.id]],
    );
    assert.equal(after.rowCount, 2);
  });

  it("keeps one identity from the store to the list, first sign-in and history, and changes nobody it matched", async () => {
    const email = "teasel@example.invalid";
    const matched = () =>
      Promise.all(
        [
          "SELECT * FROM person WHERE id=$1::uuid",
          "SELECT * FROM login WHERE person_id=$1::uuid",
          "SELECT * FROM site_member WHERE person_id::text=$1::text ORDER BY id",
          "SELECT * FROM labour_rate WHERE person_id::text=$1::text ORDER BY id",
          "SELECT * FROM audit_entry WHERE record_id::text IN (SELECT $1::text UNION ALL SELECT id::text FROM login WHERE person_id=$1::uuid) ORDER BY id",
        ].map(async (sql) => (await h.pool.query(sql, [admin])).rows),
      );
    const token = (await h.signIn(admin)).token;
    const call = (path: string, method = "GET", body?: unknown, as = token) =>
      h.app.request(`http://hum.test/api${path}`, {
        method,
        headers: { "content-type": "application/json", ...h.bearer(as) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    const before = await matched();
    const batchId = randomUUID();
    const reviewed = previewPeople(
      [
        mention("Teasel", 2, email),
        mention("Teasel", 3, null, "completed_by"),
        mention("Sorrel", 4, "sorrel@example.test"),
      ],
      [{ id: admin, name: "Sorrel", email: "sorrel@example.test" }],
    ).map((match) => ({ match, rate: match.email === email ? "61.23" : null }));
    const { id, order } = await run(async (tx) => {
      await batch(tx, batchId);
      const stored = await storeReviewedPeople(tx, site, batchId, reviewed);
      const added = stored.find((p) => p.action === "new");
      assert.ok(added);
      return { id: added.id, order: await historicalOrder(tx, site, added.id) };
    });
    assert.deepEqual(await matched(), before);

    const listed = await call(`/people?site=${site}&include=not_invited`);
    const waiting = parseImportedPeople(await listed.json());
    assert.equal(waiting.find((p) => p.name === "Teasel")?.id, id);
    const history = async () => ({
      order: await (await call(`/work-orders/${order}`)).json(),
      audit: await readAuditTrail(h.pool, "work_order", order),
    });
    const was = await history();
    assert.equal(
      (was.order as { work_order: { lead_id: string } }).work_order.lead_id,
      id,
    );
    assert.doesNotMatch(JSON.stringify(was), /teasel@example|61\.23/);

    const issued = await call(`/sites/${site}/people/invite`, "POST", {
      site_id: site,
      roles: ["Technician"],
      people: [{ id, email }],
    });
    assert.equal(issued.status, 200);
    const [result] = (
      (await issued.json()) as { results: ImportedInviteResult[] }
    ).results;
    assert.ok(result?.status === "invited");
    const joined = await call(`/links/${result.link.token}`, "POST", {
      password: "invented valley cable latch",
      client: "phone",
      device_id: randomUUID(),
    });
    assert.equal(joined.status, 200);
    const session = await call(
      "/session",
      "GET",
      undefined,
      ((await joined.json()) as { token: string }).token,
    );
    const { person } = (await session.json()) as {
      person: { id: string; name: string };
    };
    assert.deepEqual([person.id, person.name], [id, "Teasel"]);
    assert.deepEqual(await history(), was);
    // Every login's own audit row has its email; no other copy may.
    const copies = await h.pool.query(
      `SELECT to_jsonb(a) AS copy FROM audit_entry a WHERE table_name <> 'login'
       UNION ALL SELECT to_jsonb(e) FROM hum_event e`,
    );
    const text = JSON.stringify(copies.rows);
    assert.ok(text.includes(id));
    assert.ok(!text.includes(email) && !text.includes(result.link.token));
  });

  it("allows exactly one of a racing invitation and removal to commit", async () => {
    const email = "speedwell@example.invalid";
    const { id, batchId } = await save("Speedwell", email);
    const plan = await run((tx) => planPeopleUndo(tx, site, batchId));
    const [issued, undo] = await Promise.allSettled([
      invite(id, email),
      run((tx) => writePeopleUndo(tx, site, batchId, plan)),
    ]);
    assert.ok(issued.status === "fulfilled" && "results" in issued.value);
    const invited = issued.value.results[0]?.status === "invited";
    assert.equal(undo.status === "rejected", invited);
    if (undo.status === "rejected")
      assert.match(undo.reason.message, /preview_changed/);
    const found = await h.pool.query(
      "SELECT i.deleted_at IS NULL AS pending_row,p.deleted_at IS NULL AS person,l.id IS NOT NULL AS login FROM import_person i JOIN person p USING(id) LEFT JOIN login l ON l.person_id=p.id WHERE i.id=$1",
      [id],
    );
    assert.deepEqual(found.rows, [
      { pending_row: invited, person: invited, login: invited },
    ]);
  });
});
