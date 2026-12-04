import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "@hum/db";
import { type LabelLookup, type LabelRef, labelToken } from "@hum/session";
import { PDFDocument } from "pdf-lib";
import { createAuditService } from "../src/audit.ts";
import { count, type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Row = RecordFields & { code: string };

describe("QR labels (#73)", () => {
  let h: SyncHarness;
  let plant: Site;
  let other: Site;
  let pump: Row;
  let room: Row;
  let elsewhere: Row;
  let tech: string;
  let viewer: string;
  let planner: string;
  let outsider: string;
  const tokens = new Map<string, string>();

  const as = async (person: string) => {
    let token = tokens.get(person);
    if (!token) {
      token = (await h.signIn(person)).token;
      tokens.set(person, token);
    }
    return token;
  };
  const get = async (path: string, person: string) =>
    h.app.request(`http://hum.test${path}`, {
      headers: h.bearer(await as(person)),
    });
  const send = async (
    method: string,
    path: string,
    person: string,
    body: unknown,
  ) =>
    h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(await as(person)),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify(body),
    });
  const lookup = async (ref: LabelRef, person: string): Promise<LabelLookup> =>
    (
      await get(`/api/labels/${labelToken(ref)}`, person)
    ).json() as Promise<LabelLookup>;
  const prints = () => count(h.pool, "SELECT count(*) AS n FROM label_print");

  before(async () => {
    h = await startSyncHarness();
    tech = await h.person("Example Technician");
    viewer = await h.person("Example Viewer");
    planner = await h.person("Example Planner");
    outsider = await h.person("Example Outsider");
    plant = await h.createSite("Example Plant", [tech], ["Technician"]);
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: plant.id,
        person_id: viewer,
        roles: ["Viewer"],
      });
      await createRecord(tx, "site_member", {
        site_id: plant.id,
        person_id: planner,
        roles: ["Planner"],
      });
    });
    other = await h.createSite("Example Depot", [outsider], ["Technician"]);
    [room, pump, elsewhere] = await withActor(h.pool, h.admin, async (tx) => {
      const room = await createRecord<Row>(tx, "location", {
        name: "Pump room",
        site_id: plant.id,
      });
      const pump = await createRecord<Row>(tx, "asset", {
        name: "Transfer pump P-101",
        site_id: plant.id,
        location_id: room.id,
      });
      const depot = await createRecord<Row>(tx, "location", {
        name: "Depot bay",
        site_id: other.id,
      });
      return [room, pump, depot];
    });
  });
  after(() => h.close());

  describe("lookup", () => {
    it("opens a record the person may read", async () => {
      assert.deepEqual(await lookup({ kind: "asset", id: pump.id }, tech), {
        outcome: "found",
        site_id: plant.id,
        record: {
          kind: "asset",
          id: pump.id,
          name: "Transfer pump P-101",
          code: pump.code,
        },
      });
      assert.equal(
        (await lookup({ kind: "location", id: room.id }, viewer)).outcome,
        "found",
      );
    });

    it("says only no_access for a site of the organisation the person isn't part of", async () => {
      const answer = await lookup({ kind: "asset", id: pump.id }, outsider);
      assert.deepEqual(answer, { outcome: "no_access" });
      assert.deepEqual(
        await lookup({ kind: "location", id: elsewhere.id }, tech),
        {
          outcome: "no_access",
        },
      );
    });

    it("says unknown for an id Hum doesn't have, the wrong kind, a removed record or another organisation's", async () => {
      const foreign = await withActor(h.pool, h.admin, async (tx) => {
        const organisation = await createRecord(tx, "organisation", {
          name: "Example Materials",
        });
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: organisation.id,
          name: "Other Company Plant",
          code: "OTHER",
          time_zone: "Europe/Berlin",
          currency: "EUR",
        });
        return createRecord<Row>(tx, "location", {
          name: "Their room",
          site_id: site.id,
        });
      });
      const gone = await withActor(h.pool, h.admin, async (tx) => {
        const row = await createRecord<Row>(tx, "location", {
          name: "Old store",
          site_id: plant.id,
        });
        await removeRecord(tx, "location", row.id);
        return row;
      });
      for (const ref of [
        { kind: "asset" as const, id: randomUUID() },
        { kind: "location" as const, id: pump.id },
        { kind: "location" as const, id: gone.id },
        { kind: "location" as const, id: foreign.id },
      ])
        assert.deepEqual(await lookup(ref, tech), { outcome: "unknown" });
      assert.deepEqual(
        await (await get("/api/labels/not-a-token", tech)).json(),
        {
          outcome: "unknown",
        },
      );
    });

    it("answers nothing with no session", async () => {
      const res = await h.app.request(
        `http://hum.test/api/labels/${labelToken({ kind: "asset", id: pump.id })}`,
      );
      assert.equal(res.status, 401);
    });
  });

  describe("web print", () => {
    const entries = () => [
      { kind: "asset", id: pump.id, copies: 2 },
      { kind: "location", id: room.id, copies: 1 },
    ];
    const options = { size: "sheet", stock: "avery_5163", cut_guides: false };

    it("makes the PDF and records one audit entry for the attempt", async () => {
      const before = await prints();
      const res = await send("POST", `/api/sites/${plant.id}/labels`, tech, {
        entries: entries(),
        options,
        handoff: "print",
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "application/pdf");
      assert.equal(res.headers.get("x-hum-labels"), "3");
      const pdf = await PDFDocument.load(
        new Uint8Array(await res.arrayBuffer()),
      );
      assert.equal(pdf.getPageCount(), 1);
      assert.equal(await prints(), before + 1);
      const audit = await h.pool.query<{
        id: string;
        site_id: string;
        action: string;
        actor_role: string;
        after_value: {
          entries: unknown[];
          label_count: number;
          handoff: string;
        };
      }>(
        `SELECT id::text, site_id::text, action, actor_role, after_value FROM audit_entry
         WHERE table_name = 'label_print' ORDER BY id DESC LIMIT 1`,
      );
      const entry = audit.rows[0];
      assert.equal(entry?.site_id, plant.id);
      assert.equal(entry?.action, "create");
      assert.equal(entry?.actor_role, "Technician");
      assert.equal(entry?.after_value.label_count, 3);
      assert.equal(entry?.after_value.handoff, "print");
      const trail = await createAuditService({ pool: h.appPool }).page(
        h.admin,
        plant.id,
        { q: "QR labels" },
      );
      assert.ok(!("error" in trail));
      const shown = trail.entries.find((e) => e.id === entry?.id);
      assert.equal(shown?.action, "Opened QR labels for print");
      assert.equal(shown?.actorName, "Example Technician");
      assert.deepEqual(shown?.fields, [
        { name: "Labels", before: null, after: "3" },
        { name: "Size", before: null, after: "Office printer sheet" },
        { name: "Paper stock", before: null, after: "Avery 5163 · Letter" },
      ]);
      assert.deepEqual(entry?.after_value.entries, [
        {
          kind: "asset",
          id: pump.id,
          code: pump.code,
          name: "Transfer pump P-101",
          copies: 2,
        },
        {
          kind: "location",
          id: room.id,
          code: room.code,
          name: "Pump room",
          copies: 1,
        },
      ]);
    });

    it("refuses a whole batch for a role that can't print, and records nothing", async () => {
      const before = await prints();
      const res = await send("POST", `/api/sites/${plant.id}/labels`, viewer, {
        entries: entries(),
        options,
        handoff: "download",
      });
      assert.equal(res.status, 403);
      assert.deepEqual(await res.json(), { error: "role_refused" });
      const away = await send(
        "POST",
        `/api/sites/${plant.id}/labels`,
        outsider,
        {
          entries: entries(),
          options,
          handoff: "download",
        },
      );
      assert.equal(away.status, 404);
      assert.equal(await prints(), before);
    });

    it("refuses a batch holding a record not live at the site, naming only what was sent", async () => {
      const before = await prints();
      const res = await send("POST", `/api/sites/${plant.id}/labels`, tech, {
        entries: [
          ...entries(),
          { kind: "location", id: elsewhere.id, copies: 1 },
        ],
        options,
        handoff: "print",
      });
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), {
        error: "labels_missing",
        missing: [{ kind: "location", id: elsewhere.id }],
      });
      assert.equal(await prints(), before);
    });

    it("refuses out-of-bounds batches before any work", async () => {
      for (const body of [
        {
          entries: [{ kind: "asset", id: pump.id, copies: 0 }],
          options,
          handoff: "print",
        },
        {
          entries: [{ kind: "asset", id: pump.id, copies: 100 }],
          options,
          handoff: "print",
        },
        { entries: [], options, handoff: "print" },
        { entries: entries(), options, handoff: "share" },
      ]) {
        const res = await send(
          "POST",
          `/api/sites/${plant.id}/labels`,
          tech,
          body,
        );
        assert.equal(res.status, 400);
      }
    });

    it("prints a 1,248-label batch: 125 pages", async () => {
      const assets = await withActor(h.pool, h.admin, async (tx) => {
        const made: Row[] = [];
        for (let i = 0; i < 13; i++)
          made.push(
            await createRecord<Row>(tx, "asset", {
              name: `Conveyor roller section ${i} with a long descriptive name`,
              site_id: plant.id,
              location_id: room.id,
            }),
          );
        return made;
      });
      const res = await send("POST", `/api/sites/${plant.id}/labels`, tech, {
        entries: assets.map((a) => ({ kind: "asset", id: a.id, copies: 96 })),
        options,
        handoff: "download",
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("x-hum-pages"), "125");
      assert.match(res.headers.get("content-disposition") ?? "", /^attachment/);
    });

    it("keeps each recorded print as it was", async () => {
      const id = (
        await h.pool.query<{ id: string }>("SELECT id FROM label_print LIMIT 1")
      ).rows[0]?.id;
      await assert.rejects(
        withActor(h.pool, h.admin, (tx) =>
          updateRecord(tx, "label_print", id ?? "", { handoff: "share" }),
        ),
        /label_print_fixed/,
      );
    });
  });

  describe("phone print, recorded through sync", () => {
    const phonePrint = (copies = 1) => ({
      handoff: "share",
      size: "small",
      stock: "avery_l7173",
      cut_guides: false,
      label_count: copies,
      entries: [
        {
          kind: "asset",
          id: randomUUID(),
          code: null,
          name: "Case Sealer",
          copies,
        },
      ],
    });

    it("records a print made with no signal once, however often it is sent", async () => {
      const phone = await h.device(tech, "tech-print");
      await phone.engine.pull();
      const before = await prints();
      const print = phonePrint(2);
      const printed = print.entries[0];
      assert.ok(printed);
      const { record_id } = phone.store.create("label_print", plant.id, print);
      const [entry] = phone.store.outbox();
      assert.ok(entry);
      await phone.transport.push({ changes: [entry.change] });
      const replay = await phone.transport.push({ changes: [entry.change] });
      assert.equal(replay.receipts[0]?.replayed, true);
      await phone.engine.syncUntilDrained();
      assert.equal(await prints(), before + 1);
      assert.equal(phone.store.pendingCount(), 0);

      const other = await h.device(viewer, "viewer-after-offline-print");
      await other.engine.pull();
      const savedPrint = other.store.record("label_print", record_id);
      assert.deepEqual(savedPrint?.data.entries, [
        {
          kind: printed.kind,
          id: printed.id,
          code: null,
          copies: printed.copies,
        },
      ]);
      assert.deepEqual(
        await lookup({ kind: "asset", id: printed.id }, viewer),
        {
          outcome: "unknown",
        },
      );
    });

    it("refuses a print from a role that can't print, and grants no record writes", async () => {
      const viewing = await h.device(viewer, "viewer-print");
      await viewing.engine.pull();
      const before = await prints();
      const { record_id } = viewing.store.create(
        "label_print",
        plant.id,
        phonePrint(),
      );
      await viewing.engine.syncUntilDrained();
      assert.equal(
        viewing.store.recordSyncState("label_print", record_id),
        "needs_review",
      );
      assert.equal(await prints(), before);

      const printing = await h.device(tech, "tech-edit");
      await printing.engine.pull();
      printing.store.update("asset", pump.id, {
        name: "Renamed by a technician",
      });
      await printing.engine.syncUntilDrained();
      assert.equal(
        printing.store.recordSyncState("asset", pump.id),
        "needs_review",
      );
    });

    it("refuses a print whose entries don't add up", async () => {
      const phone = await h.device(tech, "tech-bad-print");
      await phone.engine.pull();
      const { record_id } = phone.store.create("label_print", plant.id, {
        ...phonePrint(2),
        label_count: 5,
      });
      await phone.engine.syncUntilDrained();
      assert.equal(
        phone.store.recordSyncState("label_print", record_id),
        "needs_review",
      );
    });
  });

  describe("editing codes", () => {
    it("normalises a code, keeps the label link, and lets lookups find the new code", async () => {
      const res = await send("PATCH", `/api/assets/${pump.id}`, planner, {
        code: " pump-07 ",
      });
      assert.equal(res.status, 200);
      const found = await lookup({ kind: "asset", id: pump.id }, tech);
      assert.equal(found.outcome === "found" && found.record.code, "PUMP-07");
    });

    it("refuses a code another asset or location at the site has", async () => {
      const res = await send("PATCH", `/api/locations/${room.id}`, planner, {
        code: "PUMP-07",
      });
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "code_taken" });
      const same = await send("PATCH", `/api/locations/${room.id}`, planner, {
        code: room.code,
      });
      assert.equal(same.status, 200);
    });

    it("lets another site use the same code", async () => {
      const res = await send(
        "PATCH",
        `/api/locations/${elsewhere.id}`,
        h.admin,
        {
          code: "PUMP-07",
        },
      );
      assert.equal(res.status, 200);
    });

    it("refuses a malformed code or one shaped like the other kind's", async () => {
      for (const [path, code, problem] of [
        [`/api/assets/${pump.id}`, "LOC-0001", "reserved"],
        [`/api/locations/${room.id}`, "AST-0001", "reserved"],
        [`/api/assets/${pump.id}`, "", "blank"],
        [`/api/assets/${pump.id}`, "PUMP 7", "characters"],
        [`/api/assets/${pump.id}`, "P".repeat(13), "too_long"],
      ] as const) {
        const res = await send("PATCH", path, planner, { code });
        assert.equal(res.status, 400, code);
        assert.deepEqual(await res.json(), {
          error: "invalid",
          field: "code",
          problem,
        });
      }
    });

    it("refuses a role that can't edit assets, and a create that sends a code", async () => {
      const res = await send("PATCH", `/api/assets/${pump.id}`, tech, {
        code: "PUMP-08",
      });
      assert.equal(res.status, 403);
      const create = await send(
        "POST",
        `/api/sites/${plant.id}/locations`,
        planner,
        {
          name: "Workshop",
          parent_id: null,
          code: "WS-1",
        },
      );
      assert.equal(create.status, 400);
    });

    it("keeps giving the next free server code after a person edits one", async () => {
      await send("PATCH", `/api/assets/${pump.id}`, planner, {
        code: "AST-0100",
      });
      const res = await send("POST", `/api/sites/${plant.id}/assets`, planner, {
        name: "Spare pump",
        location_id: room.id,
        parent_id: null,
        asset_type_id: null,
        make: null,
        model: null,
        serial_number: null,
        installed_on: null,
        field_values: {},
      });
      assert.equal(res.status, 201);
      assert.equal(
        ((await res.json()) as { asset: Row }).asset.code,
        "AST-0101",
      );
    });

    it("lets a phone recode an existing record offline, and keeps new codes server-assigned", async () => {
      const phone = await h.device(planner, "planner-code");
      await phone.engine.pull();
      phone.store.update("location", room.id, { code: "PHONE-1" });
      phone.store.update("asset", pump.id, { code: "PHONE-2" });
      assert.equal(phone.store.pendingCount(), 2);
      await phone.engine.syncUntilDrained();
      for (const [kind, id, code] of [
        ["location", room.id, "PHONE-1"],
        ["asset", pump.id, "PHONE-2"],
      ] as const) {
        const found = await lookup({ kind, id }, tech);
        assert.equal(found.outcome === "found" && found.record.code, code);
      }
      const { record_id } = phone.store.create("location", plant.id, {
        name: "Workshop",
        parent_id: null,
        code: "NEW-CODE",
      });
      await phone.engine.syncUntilDrained();
      assert.equal(
        phone.store.recordSyncState("location", record_id),
        "needs_review",
      );
      assert.deepEqual(
        await lookup({ kind: "location", id: record_id }, tech),
        {
          outcome: "unknown",
        },
      );
    });
  });
});
