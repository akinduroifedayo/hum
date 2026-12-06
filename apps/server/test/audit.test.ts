import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import {
  type AssetTypeDetail,
  type AuditEntryView,
  type AuditExport,
  type AuditPage,
  type Role,
  siteClock,
} from "@hum/session";
import type { Change, PushResponse } from "@hum/sync";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import {
  type AuditService,
  createAuditService,
  csvCell,
} from "../src/audit.ts";
import { assertWordsOnly, csvValues, entryValues } from "./audit-words.ts";
import {
  type SignedIn,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Invented sample data only.

describe("audit trail (#74, Foundation rule 13)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let audit: AuditService;
  let home: Site;
  let other: Site;
  let admin: SignedIn;
  let manager: SignedIn;
  let viewer: SignedIn;
  let planner: SignedIn;
  let otherSiteManager: SignedIn;
  let managerId: string;

  async function member(site: string, person: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles,
      }),
    );
  }

  const call = (who: SignedIn, path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: {
        ...h.bearer(who.token),
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });

  async function trail(
    who: SignedIn,
    query: Record<string, string> = {},
    site: Site = home,
  ): Promise<{ status: number; body: AuditPage & { error?: string } }> {
    const res = await call(
      who,
      `/api/sites/${site.id}/audit?${new URLSearchParams(query)}`,
    );
    return {
      status: res.status,
      body: (await res.json()) as AuditPage & { error?: string },
    };
  }

  async function newLocation(who: SignedIn, name: string, site: Site = home) {
    const res = await call(who, `/api/sites/${site.id}/locations`, {
      method: "POST",
      body: JSON.stringify({ name, parent_id: null }),
    });
    assert.equal(res.status, 201, await res.clone().text());
    return ((await res.json()) as { location: { id: string; code: string } })
      .location;
  }

  async function push(who: SignedIn, change: Partial<Change>) {
    const res = await call(who, "/api/sync/push", {
      method: "POST",
      body: JSON.stringify({
        changes: [
          {
            change_id: randomUUID(),
            table: "location",
            record_id: randomUUID(),
            site_id: home.id,
            op: "create",
            fields: { name: "Queued room", parent_id: null },
            base: {},
            made_at: new Date().toISOString(),
            ...change,
          },
        ],
      }),
    });
    assert.equal(res.status, 200);
    return ((await res.json()) as PushResponse).receipts[0];
  }

  before(async () => {
    h = await startSyncHarness();
    audit = createAuditService({ pool: h.appPool, backgroundAbove: 40 });
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(h.appPool),
        assetTypes: createAssetTypesService({ pool: h.appPool }),
        audit,
      },
    });
    const found = await h.pool.query<Site>(
      "SELECT * FROM site WHERE code = 'HOME'",
    );
    home = found.rows[0] as Site;
    managerId = await h.person("Mina Manager");
    const viewerId = await h.person("Vic Viewer");
    const plannerId = await h.person("Pia Planner");
    const otherId = await h.person("Oskar Other");
    await member(home.id, managerId, ["Manager"]);
    await member(home.id, viewerId, ["Viewer"]);
    // Two roles at the site: the most senior that allows the change is the one used.
    await member(home.id, plannerId, ["Planner", "Supervisor"]);
    other = await h.createSite("Other Plant", [otherId], ["Manager"]);
    admin = await h.signIn(h.admin);
    manager = await h.signIn(managerId);
    viewer = await h.signIn(viewerId);
    planner = await h.signIn(plannerId);
    otherSiteManager = await h.signIn(otherId);
  });
  after(() => h.close());

  it("lets a Manager and an Admin see the site trail, and not a Viewer", async () => {
    assert.equal((await trail(manager)).status, 200);
    assert.equal((await trail(admin)).status, 200);
    const refused = await trail(viewer);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error, "not_allowed");
    // Someone with no access to the site learns nothing about it.
    assert.equal((await trail(otherSiteManager)).status, 404);
  });

  it("keeps each site's records to its own trail, and shows company-wide changes in every one", async () => {
    const here = await newLocation(manager, "Boiler House");
    const there = await newLocation(otherSiteManager, "Far Away Store", other);
    const homeTrail = (await trail(admin)).body.entries;
    assert.ok(homeTrail.some((e) => e.recordId === here.id));
    assert.ok(!homeTrail.some((e) => e.recordId === there.id));
    const otherTrail = (await trail(otherSiteManager, {}, other)).body.entries;
    assert.ok(otherTrail.some((e) => e.recordId === there.id));
    assert.ok(!otherTrail.some((e) => e.recordId === here.id));

    // Asset types and the organisation are company-wide: in both trails, marked.
    const types = await trail(admin, { kind: "Asset types" });
    assert.ok(types.body.total > 0);
    assert.ok(types.body.entries.every((e) => e.companyWide));
    const otherTypes = await trail(
      otherSiteManager,
      { kind: "Asset types" },
      other,
    );
    assert.equal(otherTypes.body.total, types.body.total);
    const settings = await trail(admin, { kind: "Settings" });
    assert.equal(settings.body.entries[0]?.table, "organisation");
    assert.equal(settings.body.entries[0]?.companyWide, true);
  });

  it("records the role used when a person holds several, and keeps it after their roles change", async () => {
    const room = await newLocation(planner, "Pump Room");
    const company = await newLocation(admin, "Admin Office");
    await withActor(h.pool, h.admin, (tx) =>
      tx.client
        .query(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [home.id, planner.person_id],
        )
        .then((r) =>
          updateRecord(tx, "site_member", r.rows[0].id, { roles: ["Viewer"] }),
        ),
    );
    const entries = (await trail(manager, { record: room.id })).body.entries;
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.actorName, "Pia Planner");
    assert.equal(entries[0]?.actorRole, "Supervisor");
    assert.equal(entries[0]?.companyRole, false);
    assert.equal(entries[0]?.source, "Person");
    const byAdmin = (await trail(manager, { record: company.id })).body.entries;
    // First run gave Ada a company Admin role and a site Admin role: the site role acts.
    assert.equal(byAdmin[0]?.actorRole, "Admin");
  });

  it("reads site entries from before #74, which had no site, into that site's trail", async () => {
    // An entry written before 0012: the site's own change with a null site_id.
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id,
           action, before_value, after_value, sync_seq, created_at, created_by)
         VALUES ($1, NULL, 'site', $2, 'update', $3, $4, 0, now(), $5)`,
        [
          home.organisation_id,
          home.id,
          JSON.stringify({ ...home, name: "Home Plant Old" }),
          JSON.stringify({ ...home, name: "Home Plant" }),
          h.admin,
        ],
      ),
    );
    const sites = await trail(admin, { kind: "Sites" });
    const legacy = sites.body.entries.find((e) =>
      e.fields.some((f) => f.before === "Home Plant Old"),
    );
    assert.ok(legacy, "the old entry shows in the trail");
    // No role was recorded then: unknown, never today's role.
    assert.equal(legacy.actorRole, null);
    assert.equal(legacy.companyRole, false);
    const activity = await trail(viewer, { table: "site", record: home.id });
    assert.equal(activity.status, 200);
    assert.ok(activity.body.entries.some((e) => e.id === legacy.id));
    // Not in another site's trail.
    const elsewhere = await trail(otherSiteManager, { kind: "Sites" }, other);
    assert.ok(!elsewhere.body.entries.some((e) => e.id === legacy.id));
  });

  it("shows one sign-in lock to Admins without the raw sign-in, client, device or secret fields", async () => {
    const invited = await call(admin, "/api/people", {
      method: "POST",
      body: JSON.stringify({
        name: "Ira Invite",
        email: "ira.invite@example.test",
        company_role: null,
        sites: [{ site_id: home.id, roles: ["Technician"] }],
      }),
    });
    assert.equal(invited.status, 201, await invited.clone().text());
    const { person: invitee } = (await invited.json()) as {
      person: { id: string };
    };
    const changed = await call(admin, `/api/people/${invitee.id}/roles`, {
      method: "PATCH",
      body: JSON.stringify({
        scope: "site",
        site_id: home.id,
        from: ["Technician"],
        roles: ["Viewer"],
      }),
    });
    assert.equal(changed.status, 200, await changed.clone().text());
    const ended = await call(admin, `/api/people/${invitee.id}/end-access`, {
      method: "POST",
      body: "{}",
    });
    assert.equal(ended.status, 200, await ended.clone().text());
    const restored = await call(admin, `/api/people/${invitee.id}/restore`, {
      method: "POST",
      body: "{}",
    });
    assert.equal(restored.status, 200, await restored.clone().text());
    const { link } = (await restored.json()) as { link: { token: string } };
    const redeemed = await app.request(`/api/links/${link.token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        password: "Fictional-Example-Password-37",
        client: "phone",
        device_id: randomUUID(),
      }),
    });
    assert.equal(redeemed.status, 200, await redeemed.clone().text());
    const promoted = await call(admin, `/api/people/${invitee.id}/roles`, {
      method: "PATCH",
      body: JSON.stringify({
        scope: "site",
        site_id: home.id,
        from: ["Viewer"],
        roles: ["Technician"],
      }),
    });
    assert.equal(promoted.status, 200, await promoted.clone().text());
    await withActor(h.pool, "system:sign-in", async ({ client }) => {
      await client.query(
        `INSERT INTO sign_in_failure (organisation_id, email, person_id, device_id, reason, starts_lock)
         VALUES ($1, $2, $3, 'sample-device-171', 'wrong_details', false),
                ($1, $2, $3, 'sample-device-171', 'wrong_details', true)`,
        [home.organisation_id, "lock.fixture@example.test", managerId],
      );
    });
    const asAdmin = await trail(admin, { kind: "People and roles" });
    const asManager = await trail(manager, { kind: "People and roles" });
    const action = "Sign-in locked after 10 wrong tries";
    const locks = asAdmin.body.entries.filter(
      (entry) => entry.action === action,
    );
    assert.equal(locks.length, 1);
    assert.equal(locks[0]?.source, "Hum");
    assert.equal(locks[0]?.actorId, "system:sign-in");
    assert.deepEqual(locks[0]?.fields, []);
    const invitation = asAdmin.body.entries.filter(
      (entry) => entry.name === "Ira Invite",
    );
    assert.deepEqual(invitation.map((entry) => entry.action).sort(), [
      "Access ended",
      "Access restored",
      "Added to Example Foods Ltd",
      "Added to the site",
      "Invite link copied",
      "Password set from a reset link",
      "Reset link copied",
      `Roles changed at ${home.name}`,
      `Roles changed at ${home.name}`,
    ]);
    assert.deepEqual(
      invitation.find((entry) => entry.action === "Invite link copied")?.fields,
      [],
    );
    assert.deepEqual(
      invitation.find((entry) => entry.action === "Access restored")?.fields,
      [{ name: "Access", before: "Access ended", after: "Active" }],
    );
    const passwordSet = invitation.find(
      (entry) => entry.action === "Password set from a reset link",
    );
    assert.equal(passwordSet?.actorId, invitee.id);
    assert.equal(passwordSet?.actorRole, "Viewer");
    assert.equal(passwordSet?.companyRole, false);
    assert.equal((await trail(admin, { source: "Hum" })).body.total, 1);
    assert.equal((await trail(manager, { source: "Hum" })).body.total, 0);
    assert.ok(
      asAdmin.body.entries.some((entry) =>
        entry.actorEmail?.endsWith("@example.test"),
      ),
    );
    const membership = asManager.body.entries.find(
      (entry) => entry.action === "Added to the site",
    );
    assert.ok(membership);
    assert.deepEqual(
      membership.fields.map((field) => field.name),
      ["Roles"],
    );
    const asAdminWire = JSON.stringify(asAdmin.body);
    assert.doesNotMatch(
      asAdminWire,
      /Signed in|Signed out|Session ended|Sign-in failed|sample-device-171|"Device"|"Client"|"Link"|scrypt\$|"[0-9a-f]{64}"/,
    );
    assert.doesNotMatch(JSON.stringify(asManager.body), /@example\.test/);

    const exported = await call(admin, `/api/sites/${home.id}/audit/exports`, {
      method: "POST",
      body: JSON.stringify({ source: "Hum" }),
    });
    assert.equal(exported.status, 200);
    const csv = await exported.text();
    assert.match(csv, /Sign-in locked after 10 wrong tries/);
    assert.doesNotMatch(
      csv,
      /sample-device-171|Signed in|link_hash|token_hash/i,
    );
  });

  it("opens a person's Activity for an Admin only, scoped to the site", async () => {
    const path = { table: "person", record: managerId };
    assert.equal((await trail(manager, path)).status, 403);
    assert.equal((await trail(viewer, path)).status, 403);
    const asAdmin = await trail(admin, path);
    assert.equal(asAdmin.status, 200);
    assert.ok(
      asAdmin.body.entries.some((e) => e.action === "Added to the site"),
    );
    assert.deepEqual(Object.keys(asAdmin.body.activityCounts), [
      "Roles and access",
      "Details",
    ]);
    // Oskar belongs only to the other site.
    const outsider = await trail(admin, {
      table: "person",
      record: otherSiteManager.person_id,
    });
    assert.equal(outsider.status, 404);
  });

  it("gives a Viewer a record's Activity with its kinds, never another site's record", async () => {
    const room = await newLocation(manager, "Compressor Hall");
    await call(manager, `/api/locations/${room.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Compressor Hall 2" }),
    });
    const activity = await trail(viewer, {
      table: "location",
      record: room.id,
    });
    assert.equal(activity.status, 200);
    assert.equal(activity.body.total, 2);
    assert.deepEqual(activity.body.activityCounts, {
      "Field edits": 2,
      "State and moves": 0,
      Flags: 0,
      Work: 0,
      Documents: 0,
      Conflicts: 0,
    });
    assert.deepEqual(activity.body.entries[0]?.fields, [
      { name: "Name", before: "Compressor Hall", after: "Compressor Hall 2" },
    ]);
    const there = await newLocation(otherSiteManager, "Not Yours", other);
    const leak = await trail(viewer, { table: "location", record: there.id });
    assert.equal(leak.status, 404);
  });

  it("counts a saved extra field in its type's Activity at once, with that field's entry newest (#247)", async () => {
    const created = await call(admin, `/api/sites/${home.id}/asset-types`, {
      method: "POST",
      body: JSON.stringify({ name: "Sample actuator", drawing: null }),
    });
    assert.equal(created.status, 201);
    const type = ((await created.json()) as AssetTypeDetail).type;
    const before = await trail(admin, {
      table: "asset_type",
      record: type.id,
    });
    assert.equal(before.status, 200);
    const saved = await call(
      admin,
      `/api/sites/${home.id}/asset-types/${type.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          version: type.version,
          command: {
            kind: "add-field",
            field: { name: "Stroke length", kind: "text", required: false },
          },
        }),
      },
    );
    assert.equal(saved.status, 200);
    const now = ((await saved.json()) as AssetTypeDetail).type;
    assert.ok(now.version > type.version);
    assert.ok(now.fields.some((f) => f.name === "Stroke length"));
    const after = await trail(admin, {
      table: "asset_type",
      record: type.id,
    });
    assert.equal(after.body.total, before.body.total + 1);
    const newest = after.body.entries[0];
    assert.equal(newest?.recordId, type.id);
    assert.equal(newest?.actorId, h.admin);
    assert.deepEqual(newest?.fields, [
      {
        name: "Extra fields",
        before: null,
        after: "Kind: Text\nName: Stroke length\nRequired: No",
      },
    ]);
    assert.ok(
      !before.body.entries.some((e) => e.id === newest?.id),
      "the newest entry is the save, not an older one",
    );
  });

  it("describes a settled conflict in the record, site trail and CSV (#255)", async () => {
    const location = await newLocation(admin, "Audit clash bay");
    const saved = await push(admin, {
      record_id: location.id,
      op: "update",
      fields: { name: "server" },
      base: { name: 0 },
    });
    assert.equal(saved?.outcome, "applied");
    const clashed = await push(manager, {
      record_id: location.id,
      op: "update",
      fields: { name: "device" },
      base: { name: 0 },
    });
    assert.equal(clashed?.outcome, "conflict", JSON.stringify(clashed));
    const conflict = clashed.conflicts[0];
    assert.ok(conflict);
    const settled = await push(manager, {
      table: "sync_conflict",
      record_id: conflict.id,
      op: "command",
      fields: {
        kind: "settle",
        keep: "corrected",
        seen: saved.field_versions.name ?? 0,
        value: managerId,
      },
    });
    assert.equal(settled?.outcome, "applied");
    const result = await h.pool.query<{ resolved_at: Date }>(
      "SELECT resolved_at FROM sync_conflict WHERE id = $1",
      [conflict.id],
    );
    const at = result.rows[0]?.resolved_at;
    assert.ok(at);
    const expected = [
      { name: "Resolution", before: null, after: "Kept a corrected value" },
      { name: "Settled", before: null, after: siteClock(at, home.time_zone) },
      { name: "Settled by", before: null, after: "Mina Manager" },
      { name: "Status", before: "Open", after: "Settled" },
      { name: "Kept", before: null, after: managerId },
    ];
    for (const response of [
      await trail(admin),
      await trail(admin, { table: "location", record: location.id }),
    ]) {
      assert.equal(response.status, 200);
      const row = response.body.entries.find(
        (e) => e.action === "Conflict settled",
      );
      assert.ok(row);
      for (const field of expected)
        assert.deepEqual(
          row.fields.find((f) => f.name === field.name),
          field,
        );
    }
    const res = await call(manager, `/api/sites/${home.id}/audit/exports`, {
      method: "POST",
      body: JSON.stringify({ kind: "Conflicts and review" }),
    });
    assert.equal(res.status, 200);
    const csv = await res.text();
    for (const field of expected)
      assert.ok(
        csv.includes(
          `"Conflict settled","${field.name}","${field.before ?? ""}","${field.after}"`,
        ),
      );

    const edited = await call(manager, `/api/locations/${location.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: h.admin }),
    });
    assert.equal(edited.status, 200);
    for (const response of [
      await trail(admin),
      await trail(admin, { table: "location", record: location.id }),
    ]) {
      const edit = response.body.entries.find(
        (entry) => entry.recordId === location.id && entry.action === "Edited",
      );
      assert.deepEqual(
        edit?.fields.find((field) => field.name === "Name"),
        { name: "Name", before: managerId, after: h.admin },
      );
    }

    // A stored reopening can have a different actor from the prior resolver.
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "sync_conflict", conflict.id, {
        status: "open",
        resolution: null,
        resolved_value: null,
        resolved_by: null,
        resolved_at: null,
        resolved_change_id: null,
      }),
    );
    const reopened = await trail(admin, {
      table: "location",
      record: location.id,
    });
    const undo = reopened.body.entries.find(
      (e) => e.action === "Choice undone",
    );
    assert.equal(undo?.actorId, h.admin);
    assert.deepEqual(
      undo?.fields.find((f) => f.name === "Settled by"),
      {
        name: "Settled by",
        before: "Mina Manager",
        after: null,
      },
    );
    assert.deepEqual(
      undo?.fields.find((f) => f.name === "Kept"),
      {
        name: "Kept",
        before: managerId,
        after: null,
      },
    );
  });

  it("pages 50 at a time, newest first, and searches by code or name", async () => {
    for (let i = 0; i < 60; i++) await newLocation(manager, `Bay ${i}`);
    const first = await trail(manager, { kind: "Locations" });
    assert.equal(first.body.entries.length, 50);
    assert.ok(first.body.nextCursor);
    assert.ok(first.body.total >= 60);
    const second = await trail(manager, {
      kind: "Locations",
      cursor: first.body.nextCursor ?? "",
    });
    const ids = new Set(first.body.entries.map((e) => e.id));
    assert.ok(second.body.entries.every((e) => !ids.has(e.id)));
    assert.equal(
      first.body.entries.length + second.body.entries.length,
      first.body.total,
    );
    const times = [...first.body.entries, ...second.body.entries].map((e) =>
      Date.parse(e.madeAt),
    );
    assert.deepEqual(
      times,
      [...times].sort((a, b) => b - a),
    );

    const byName = await trail(manager, { q: "bay 1" });
    assert.equal(byName.body.total, 11); // Bay 1, Bay 10–19
    const code = first.body.entries[0]?.code ?? "";
    const byCode = await trail(manager, { q: code.toLowerCase() });
    assert.ok(byCode.body.entries.every((e) => e.code?.includes(code)));
    // Wildcards are text, and a one-character search searches nothing.
    assert.equal((await trail(manager, { q: "%_" })).body.total, 0);
    assert.equal(
      (await trail(manager, { q: "B" })).body.total,
      (await trail(manager)).body.total,
    );
    // Dates are whole days in the site's time zone (Europe/Berlin).
    const day = (offset: number) =>
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(
        new Date(Date.now() + offset * 24 * 60 * 60 * 1000),
      );
    const all = (await trail(manager)).body.total;
    assert.equal(
      (await trail(manager, { from: day(0), to: day(0) })).body.total,
      all,
    );
    assert.equal((await trail(manager, { from: day(1) })).body.total, 0);
    assert.equal((await trail(manager, { from: "2026-02-30" })).status, 400);
    assert.equal(
      (await trail(manager, { cursor: "bm90IGEgY3Vyc29y" })).status,
      400,
    );
    assert.equal((await trail(manager, { kind: "Nope" })).status, 400);
  });

  it("uses the device's time for an offline change, applies a resent one once, and never trusts a clock ahead", async () => {
    const made = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const change = {
      change_id: randomUUID(),
      record_id: randomUUID(),
      made_at: made.toISOString(),
    };
    const receipt = await push(manager, change);
    assert.equal(receipt?.outcome, "applied");
    // The reply was lost: the phone sends it again.
    const again = await push(manager, change);
    assert.equal(again?.replayed, true);
    const entries = (await trail(manager, { record: change.record_id })).body
      .entries;
    assert.equal(entries.length, 1);
    const entry = entries[0] as AuditEntryView;
    assert.equal(entry.offline, true);
    assert.equal(entry.clockAhead, false);
    assert.equal(entry.madeAt, made.toISOString());
    assert.ok(Date.parse(entry.receivedAt) > Date.parse(entry.madeAt));
    assert.equal(entry.actorName, "Mina Manager");
    assert.equal(entry.actorRole, "Manager");
    const stored = await h.pool.query(
      "SELECT device_id, change_id FROM audit_entry WHERE record_id = $1",
      [change.record_id],
    );
    assert.deepEqual(stored.rows, [
      { device_id: manager.device_id, change_id: change.change_id },
    ]);

    const ahead = {
      record_id: randomUUID(),
      made_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
    await push(manager, ahead);
    const late = (await trail(manager, { record: ahead.record_id })).body
      .entries[0];
    assert.equal(late?.clockAhead, true);
    assert.equal(late?.madeAt, late?.receivedAt);

    const online = { record_id: randomUUID() };
    await push(manager, online);
    const now = (await trail(manager, { record: online.record_id })).body
      .entries[0];
    assert.equal(now?.offline, false);

    const brieflyOffline = {
      record_id: randomUUID(),
      made_at: new Date(Date.now() - 2_000).toISOString(),
      made_offline: true,
    };
    assert.equal((await push(manager, brieflyOffline))?.outcome, "applied");
    const quick = (await trail(manager, { record: brieflyOffline.record_id }))
      .body.entries[0];
    assert.equal(quick?.offline, true);
    assert.equal(quick?.madeAt, brieflyOffline.made_at);

    // A Viewer's queued change is refused: it changes nothing, and a
    // Manager sees it as not applied (WO rule 21, Foundation rule 14).
    const refused = { record_id: randomUUID() };
    assert.equal((await push(viewer, refused))?.outcome, "refused");
    assert.deepEqual(
      (await trail(manager, { record: refused.record_id })).body.entries.map(
        (e) => e.action,
      ),
      ["Change not applied"],
    );
  });

  it("keeps the role held when an offline change was made across a later role change", async () => {
    const personId = await h.person("Olive Offline");
    await member(home.id, personId, ["Planner"]);
    const author = await h.signIn(personId);
    const madeAt = new Date();
    const roleChange = await call(admin, `/api/people/${personId}/roles`, {
      method: "PATCH",
      body: JSON.stringify({
        scope: "site",
        site_id: home.id,
        from: ["Planner"],
        roles: ["Manager"],
      }),
    });
    assert.equal(roleChange.status, 200, await roleChange.clone().text());
    const record = randomUUID();
    assert.equal(
      (
        await push(author, {
          record_id: record,
          made_at: madeAt.toISOString(),
          made_offline: true,
        })
      )?.outcome,
      "applied",
    );
    const result = await trail(manager, { record });
    assert.equal(result.body.entries[0]?.actorRole, "Planner");
    assert.equal(result.body.entries[0]?.actorName, "Olive Offline");
  });

  it("exports CSV with every cell quoted and no formula a spreadsheet would run", async () => {
    await newLocation(manager, '=HYPERLINK("http://example.test","x")');
    const res = await call(manager, `/api/sites/${home.id}/audit/exports`, {
      method: "POST",
      body: JSON.stringify({ q: "hyperlink" }),
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(
      res.headers.get("content-disposition") ?? "",
      /attachment; filename="hum-audit.csv"/,
    );
    const csv = await res.text();
    assert.ok(csv.includes(`"'=HYPERLINK(""http://example.test"",""x"")"`));
    assert.doesNotMatch(csv, /(^|,)"=/m);
    assert.doesNotMatch(csv, /Email/);
    assert.equal(csvCell("+1"), `"'+1"`);
    assert.equal(csvCell("@sum"), `"'@sum"`);
    assert.equal(csvCell('a "b"'), `"a ""b"""`);
    // A Viewer may not export; a record's Activity is not exportable.
    const viewerExport = await call(
      viewer,
      `/api/sites/${home.id}/audit/exports`,
      {
        method: "POST",
        body: "{}",
      },
    );
    assert.equal(viewerExport.status, 403);
    const recordExport = await call(
      manager,
      `/api/sites/${home.id}/audit/exports`,
      {
        method: "POST",
        body: JSON.stringify({ table: "site", record: home.id }),
      },
    );
    assert.equal(recordExport.status, 400);
  });

  it("prepares a large export in the background for the person who asked, and only them", async () => {
    const start = await call(manager, `/api/sites/${home.id}/audit/exports`, {
      method: "POST",
      body: JSON.stringify({ source: "Person" }),
    });
    assert.equal(start.status, 202);
    const job = (await start.json()) as AuditExport;
    assert.equal(job.state, "preparing");
    assert.ok(job.count > 40);
    await audit.idle();
    const latest = await call(manager, `/api/sites/${home.id}/audit/exports`);
    const ready = (await latest.json()) as AuditExport;
    assert.equal(ready.state, "ready");
    assert.equal(ready.id, job.id);
    assert.deepEqual(ready.filter, { source: "Person" });
    const file = await call(
      manager,
      `/api/sites/${home.id}/audit/exports/${job.id}`,
    );
    assert.equal(file.status, 200);
    const csv = await file.text();
    assert.equal(csv.trim().split("\r\n").length > job.count, true);

    // Knowing the id opens nothing for anyone else, Admin included.
    for (const who of [admin, otherSiteManager, viewer]) {
      const other = await call(
        who,
        `/api/sites/${home.id}/audit/exports/${job.id}`,
      );
      assert.notEqual(other.status, 200);
    }
    assert.equal(
      await (await call(admin, `/api/sites/${home.id}/audit/exports`)).json(),
      null,
    );

    // An Admin's export holds emails; losing Admin before download refuses it.
    const adminJob = (await (
      await call(admin, `/api/sites/${home.id}/audit/exports`, {
        method: "POST",
        body: "{}",
      })
    ).json()) as AuditExport;
    await audit.idle();
    const adminFile = await call(
      admin,
      `/api/sites/${home.id}/audit/exports/${adminJob.id}`,
    );
    assert.match(await adminFile.text(), /"Email"/);
    const managerOnly = await h.signIn(await h.person("Max Former Admin"));
    await member(home.id, managerOnly.person_id, ["Admin"]);
    const formerJob = (await (
      await call(managerOnly, `/api/sites/${home.id}/audit/exports`, {
        method: "POST",
        body: "{}",
      })
    ).json()) as AuditExport;
    await audit.idle();
    await withActor(h.pool, h.admin, async (tx) => {
      const m = await tx.client.query(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [home.id, managerOnly.person_id],
      );
      await updateRecord(tx, "site_member", m.rows[0].id, {
        roles: ["Manager"],
      });
    });
    const refused = await call(
      managerOnly,
      `/api/sites/${home.id}/audit/exports/${formerJob.id}`,
    );
    assert.equal(refused.status, 403);
  });

  it("allows one export at a time per person, fails one a restart left behind, and expires files after 7 days", async () => {
    const stuck = await withActor(h.pool, manager.person_id, (tx) =>
      createRecord(tx, "audit_export", {
        site_id: home.id,
        person_id: manager.person_id,
        filter: "{}",
        with_emails: false,
        entry_count: 99,
      }),
    );
    const busy = await call(manager, `/api/sites/${home.id}/audit/exports`, {
      method: "POST",
      body: JSON.stringify({ kind: "Flags" }),
    });
    assert.equal(busy.status, 409);
    assert.equal(
      ((await busy.json()) as { error: string }).error,
      "export_running",
    );

    const restarted = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(h.appPool),
        audit: createAuditService({
          pool: h.appPool,
          backgroundAbove: 40,
          staleAfterMs: 0,
        }),
      },
    });
    const after = await restarted.request(
      `/api/sites/${home.id}/audit/exports`,
      {
        headers: h.bearer(manager.token),
      },
    );
    const failed = (await after.json()) as AuditExport;
    assert.equal(failed.id, stuck.id);
    assert.equal(failed.state, "failed");

    // A ready file past its 7 days: the file goes, the entries stay.
    const old = await withActor(h.pool, manager.person_id, async (tx) => {
      const made = await createRecord(tx, "audit_export", {
        site_id: home.id,
        person_id: manager.person_id,
        filter: "{}",
        with_emails: false,
        entry_count: 1,
      });
      await updateRecord(tx, "audit_export", made.id, {
        state: "ready",
        finished_at: new Date(),
        expires_at: new Date(Date.now() - 1000),
        content: "old,file\r\n",
      });
      return made;
    });
    const gone = await call(
      manager,
      `/api/sites/${home.id}/audit/exports/${old.id}`,
    );
    assert.equal(gone.status, 410);
    const latest = (await (
      await call(manager, `/api/sites/${home.id}/audit/exports`)
    ).json()) as AuditExport;
    assert.equal(latest.state, "expired");
    const kept = await h.pool.query(
      "SELECT content, deleted_at FROM audit_export WHERE id = $1",
      [old.id],
    );
    assert.equal(kept.rows[0].content, null);
    assert.notEqual(kept.rows[0].deleted_at, null);
  });

  it("clears an expired file even when a newer export is the only one its owner opens", async () => {
    const owner = await h.signIn(await h.person("Ella Exporter"));
    await member(home.id, owner.person_id, ["Manager"]);
    const path = `/api/sites/${home.id}/audit/exports`;
    async function ready(expiresAt: Date, content: string) {
      return withActor(h.pool, owner.person_id, (tx) =>
        createRecord(tx, "audit_export", {
          site_id: home.id,
          person_id: owner.person_id,
          filter: "{}",
          with_emails: false,
          entry_count: 1,
          state: "ready",
          finished_at: new Date(),
          expires_at: expiresAt,
          content,
        }),
      );
    }
    const expired = await ready(new Date(Date.now() - 60_000), "old,file");
    const current = await ready(new Date(Date.now() + 60_000), "new,file");
    const latest = (await (await call(owner, path)).json()) as AuditExport;
    assert.equal(latest.id, current.id);
    await audit.expireFiles();
    await audit.expireFiles();
    const old = await h.pool.query(
      "SELECT content, deleted_at IS NOT NULL AS expired FROM audit_export WHERE id = $1",
      [expired.id],
    );
    assert.deepEqual(old.rows, [{ content: null, expired: true }]);
    assert.equal((await call(owner, `${path}/${expired.id}`)).status, 410);
    assert.equal(
      await (await call(owner, `${path}/${current.id}`)).text(),
      "new,file",
    );
  });

  it("shows every value in words, never as stored, on screen and in the CSV (#238, #255)", async () => {
    // Everything the tests above wrote: clashes, a settled and an undone
    // choice, refused changes, people, asset types, the organisation.
    const entries: AuditEntryView[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const page = await trail(admin, cursor ? { cursor } : {});
      assert.equal(page.status, 200);
      entries.push(...page.body.entries);
      cursor = page.body.nextCursor;
    }
    assert.ok(entries.some((e) => e.action === "Conflict settled"));
    // The #255 test corrected a name to text that happens to be an id, and
    // the #269 test renamed a location to another one.
    const typed = [
      ["Name", managerId],
      ["Kept", managerId],
      ["Name", h.admin],
    ] as const;
    assertWordsOnly(entryValues(entries), typed);
    const exported = await createAuditService({
      pool: h.appPool,
      backgroundAbove: Number.POSITIVE_INFINITY,
    }).startExport(admin.person_id, home.id, {});
    assert.ok("csv" in exported);
    assertWordsOnly(csvValues(exported.csv), typed);
  });

  it("never lets anyone change or delete an entry", async () => {
    await assert.rejects(
      h.appPool.query("UPDATE audit_entry SET created_by = 'someone'"),
      /add-only/,
    );
    // The app login can't delete at all; even the owner is refused.
    await assert.rejects(
      h.appPool.query("DELETE FROM audit_entry"),
      /permission denied/,
    );
    await assert.rejects(h.pool.query("DELETE FROM audit_entry"), /add-only/);
  });
});
