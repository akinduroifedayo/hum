import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

type Row = RecordFields & Record<string, unknown>;

// Invented sample data only.
const ADMIN = "person:ada-admin";
const LINK_HASH = "f".repeat(64);

describe("people tables (#66)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let site: Site;

  before(async () => {
    ({ pool, close } = await freshDatabase());
    org = await withActor(pool, ADMIN, (tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
    site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Plant D02",
        code: "D02",
        time_zone: "UTC",
        currency: "EUR",
      }),
    );
  });
  after(() => close());

  const person = (values: Record<string, unknown> = {}) =>
    withActor(pool, ADMIN, (tx) =>
      createRecord<Row>(tx, "person", {
        organisation_id: org.id,
        name: "Ben Okafor",
        ...values,
      }),
    );

  const login = (personId: string, values: Record<string, unknown> = {}) =>
    withActor(pool, ADMIN, (tx) =>
      createRecord<Row>(tx, "login", {
        organisation_id: org.id,
        person_id: personId,
        email: `${personId}@example.test`,
        ...values,
      }),
    );

  it("ending access sets when and by whom together", async () => {
    await assert.rejects(
      person({ access_ended_at: new Date() }),
      /person_access_ended_together/,
    );
    await assert.rejects(
      person({ access_ended_by: ADMIN }),
      /person_access_ended_together/,
    );
    const ended = await person({
      access_ended_at: new Date(),
      access_ended_by: ADMIN,
    });
    assert.equal(ended.access_ended_by, ADMIN);
  });

  it("a login may wait for its password, and holds a link's hash, kind and expiry together", async () => {
    const p = await person();
    await assert.rejects(
      login(p.id, { link_hash: LINK_HASH, link_kind: "invite" }),
      /login_link_together/,
    );
    await assert.rejects(
      login(p.id, {
        link_hash: LINK_HASH,
        link_kind: "welcome",
        link_expires_at: new Date(),
      }),
      /login_link_kind_check/,
    );
    const created = await login(p.id, {
      link_hash: LINK_HASH,
      link_kind: "invite",
      link_expires_at: new Date(),
    });
    assert.equal(created.password_hash, null);

    const other = await person();
    await assert.rejects(
      login(other.id, {
        link_hash: LINK_HASH,
        link_kind: "reset",
        link_expires_at: new Date(),
      }),
      /login_link_once/,
    );
  });

  it("the link's hash never reaches the audit trail", async () => {
    const p = await person();
    const created = await login(p.id, {
      link_hash: "e".repeat(64),
      link_kind: "invite",
      link_expires_at: new Date(),
    });
    await withActor(pool, ADMIN, (tx) =>
      updateRecord(tx, "login", created.id, {
        link_hash: "d".repeat(64),
        link_kind: "reset",
      }),
    );
    const trail = await readAuditTrail(pool, "login", created.id);
    assert.deepEqual(
      trail.map((e) => [
        e.before_value?.link_hash,
        e.after_value.link_hash,
        e.after_value.link_kind,
      ]),
      [
        [undefined, "[redacted]", "invite"],
        ["[redacted]", "[redacted]", "reset"],
      ],
    );
  });

  it("a session can end because access ended", async () => {
    const p = await person();
    const s = await withActor(pool, ADMIN, (tx) =>
      createRecord(tx, "auth_session", {
        organisation_id: org.id,
        person_id: p.id,
        device_id: "device-1",
        client: "phone",
        token_hash: "c".repeat(64),
      }),
    );
    await assert.rejects(
      withActor(pool, ADMIN, (tx) =>
        removeRecord(tx, "auth_session", s.id, { ended_reason: "fired" }),
      ),
      /auth_session_ended_reason_check/,
    );
    const ended = await withActor(pool, ADMIN, (tx) =>
      removeRecord(tx, "auth_session", s.id, { ended_reason: "access_ended" }),
    );
    assert.ok(ended.deleted_at);
  });

  it("site roles are built-in role names only, empty by default", async () => {
    const member = (personId: string, roles?: unknown) =>
      withActor(pool, ADMIN, (tx) =>
        createRecord<Row>(tx, "site_member", {
          site_id: site.id,
          person_id: personId,
          ...(roles === undefined ? {} : { roles }),
        }),
      );
    assert.deepEqual((await member((await person()).id)).roles, []);
    const both = await member((await person()).id, ["Planner", "Team lead"]);
    assert.deepEqual(both.roles, ["Planner", "Team lead"]);
    await assert.rejects(
      member((await person()).id, ["Planner", "Chief"]),
      /site_member_roles_built_in/,
    );
    await assert.rejects(
      member((await person()).id, ["Planner", null]),
      /site_member_roles_built_in/,
    );
  });
});
