import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  readAuditTrail,
  type Site,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  type AssetType,
  type AssetTypeCommand,
  type AssetTypeDetail,
  assetFieldsOf,
  assetValueProblem,
  formatAssetValue,
  parseAssetTypeDetail,
  parseAssetTypesView,
} from "@hum/session";
import { mayEditAssetTypes } from "../src/access.ts";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { createAuthService } from "../src/auth.ts";
import { createLocationsService } from "../src/locations.ts";
import { createPeopleService } from "../src/people.ts";
import { createSitesService } from "../src/sites.ts";
import {
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Credentials = Record<string, string>;

describe("asset types API (Foundation rules 2, 4 and 12)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let ada: Credentials;
  let mia: Credentials;
  let pia: Credentials;
  let sam: Credentials;
  let olu: Credentials;
  let home: Site;
  let away: Site;
  let ADA: string;
  let MIA: string;

  before(async () => {
    h = await startSyncHarness();
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        access: h.appPool,
        auth: h.auth,
        sync: h.sync,
        sites: createSitesService({ pool: h.appPool }),
        locations: createLocationsService({ pool: h.appPool }),
        people: createPeopleService({ pool: h.appPool, auth: h.auth }),
        assetTypes: createAssetTypesService({ pool: h.appPool }),
      },
    });
    ADA = h.admin;
    MIA = await h.person("Mia Manager", "Manager");
    const PIA = await h.person("Pia Planner", "Planner");
    const SAM = await h.person("Sam Site Manager");
    const OLU = await h.person("Olu Outsider");
    home = (await h.pool.query<Site>("SELECT * FROM site WHERE code = 'HOME'"))
      .rows[0] as Site;
    away = await h.createSite("Away Plant", [ADA, MIA, PIA, OLU]);
    await withActor(h.pool, ADA, (tx) =>
      createRecord(tx, "site_member", {
        site_id: home.id,
        person_id: SAM,
        roles: ["Manager", "Admin"],
      }),
    );
    ada = h.bearer((await h.signIn(ADA)).token);
    mia = h.bearer((await h.signIn(MIA)).token);
    pia = h.bearer((await h.signIn(PIA)).token);
    sam = h.bearer((await h.signIn(SAM)).token);
    olu = h.bearer((await h.signIn(OLU)).token);
  });
  after(() => h.close());

  function call(
    method: string,
    path: string,
    credentials: Credentials,
    body?: unknown,
  ) {
    return app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function answer(res: Response, status: number): Promise<unknown> {
    assert.equal(res.status, status, await res.clone().text());
    return res.json();
  }

  const base = (site: Site = home) => `/api/sites/${site.id}/asset-types`;

  async function list(who = ada, site = home, query = "") {
    return parseAssetTypesView(
      await answer(await call("GET", `${base(site)}${query}`, who), 200),
    );
  }

  async function detail(id: string, who = ada, site = home) {
    return parseAssetTypeDetail(
      await answer(await call("GET", `${base(site)}/${id}`, who), 200),
    );
  }

  async function create(name: string, extra: object = {}, who = mia) {
    return parseAssetTypeDetail(
      await answer(
        await call("POST", base(), who, { name, drawing: null, ...extra }),
        201,
      ),
    );
  }

  const patch = (
    type: Pick<AssetType, "id" | "version">,
    command: AssetTypeCommand,
    who = mia,
    site = home,
  ) =>
    call("PATCH", `${base(site)}/${type.id}`, who, {
      version: type.version,
      command,
    });

  async function change(
    type: Pick<AssetType, "id" | "version">,
    command: AssetTypeCommand,
    who = mia,
  ): Promise<AssetTypeDetail> {
    return parseAssetTypeDetail(
      await answer(await patch(type, command, who), 200),
    );
  }

  const places = new Map<string, Promise<string>>();
  const placeOn = (site: Site) => {
    let place = places.get(site.id);
    if (!place) {
      place = withActor(h.appPool, ADA, (tx) =>
        createRecord(tx, "location", { site_id: site.id, name: "Sample area" }),
      ).then((l) => l.id);
      places.set(site.id, place);
    }
    return place;
  };

  /** An asset written through the record helpers, as #70's API will. */
  const addAsset = async (
    site: Site,
    type: AssetType,
    values: Record<string, unknown>,
  ) => {
    const location_id = await placeOn(site);
    return withActor(h.appPool, ADA, (tx) =>
      createRecord<RecordFields & { code: string }>(tx, "asset", {
        site_id: site.id,
        location_id,
        asset_type_id: type.id,
        name: `${type.name} asset`,
        field_values: JSON.stringify(values),
      }),
    );
  };

  const field = (type: AssetType, name: string) => {
    const found = type.fields.find((f) => f.name === name);
    assert.ok(found, `${type.name} has ${name}`);
    return found;
  };

  it("first run gave the organisation the 34 starter types in its units, A–Z", async () => {
    const view = await list();
    assert.equal(view.types.length, 34);
    assert.equal(view.mayEdit, true);
    assert.ok(view.types.every((t) => t.starter && t.archivedAt === null));
    const names = view.types.map((t) => t.name);
    assert.deepEqual(
      names,
      [...names].sort((a, b) => a.localeCompare(b)),
    );
    const pump = view.types.find((t) => t.name === "Pump") as AssetType;
    assert.equal(pump.drawing, "02");
    assert.deepEqual(pump.defaults, {
      safety: 3,
      production: 4,
      quality: 3,
      repairCost: 3,
    });
    assert.equal(field(pump, "Flow rate").unit, "L/min");
    assert.deepEqual(
      field(pump, "Seal type").options?.map((o) => o.label),
      ["Mechanical", "Packing", "Magnetic drive", "Diaphragm", "Other"],
    );
    assert.equal(field(pump, "Fluid").unit, undefined);
  });

  it("a US first run starts with US units", async () => {
    const db = await freshDatabase();
    try {
      const auth = createAuthService({ pool: db.appPool });
      const first = await auth.setup({
        organisation: { name: "Imperial Works", units: "us" },
        admin: {
          name: "Una US",
          email: "una@example.test",
          password: PASSWORD,
        },
        site: {
          name: "US Plant",
          code: "USP",
          time_zone: "America/Chicago",
          currency: "USD",
        },
        client: "phone",
        device_id: randomUUID(),
      });
      assert.ok(first.ok);
      const service = createAssetTypesService({ pool: db.appPool });
      const view = await service.list(
        first.view.person.id,
        first.view.sites[0]?.id as string,
      );
      assert.ok("types" in view);
      assert.equal(view.types.length, 34);
      const pump = view.types.find((t) => t.name === "Pump") as AssetType;
      assert.equal(field(pump, "Flow rate").unit, "gpm");
      assert.equal(field(pump, "Head").unit, "ft");
    } finally {
      await db.close();
    }
  });

  it("only a company-level Manager or Admin changes types; everyone else who can see the site reads them", async () => {
    assert.equal(mayEditAssetTypes({ company: "Manager", site: [] }), true);
    assert.equal(mayEditAssetTypes({ company: "Admin", site: [] }), true);
    assert.equal(mayEditAssetTypes({ company: "Planner", site: [] }), false);
    assert.equal(
      mayEditAssetTypes({ company: null, site: ["Manager", "Admin"] }),
      false,
    );

    const [motor] = (await list()).types;
    assert.ok(motor);
    for (const reader of [pia, sam]) {
      const view = await list(reader, reader === pia ? away : home);
      assert.equal(view.types.length, 34);
      assert.equal(view.mayEdit, false);
      assert.equal(
        (await detail(motor.id, reader, reader === pia ? away : home)).mayEdit,
        false,
      );
      assert.deepEqual(
        await answer(
          await call("POST", base(reader === pia ? away : home), reader, {
            name: "Not allowed",
            drawing: null,
          }),
          403,
        ),
        { error: "role_refused" },
      );
      assert.deepEqual(
        await answer(
          await patch(
            motor,
            { kind: "set-defaults", defaults: null },
            reader,
            reader === pia ? away : home,
          ),
          403,
        ),
        { error: "role_refused" },
      );
    }
    // A site the person isn't part of, and no session at all.
    assert.deepEqual(await answer(await call("GET", base(home), olu), 404), {
      error: "not_found",
    });
    assert.deepEqual(await answer(await call("GET", base(home), {}), 401), {
      error: "signed_out",
    });
    await create("Made by the Admin", {}, ada);
  });

  it("a type is shared by every site, with each site's count and the company total", async () => {
    const made = await create("Spray booth", { drawing: "13" });
    assert.equal(made.type.starter, false);
    assert.equal(made.type.drawing, "13");
    assert.equal(made.type.defaults, null);
    await addAsset(home, made.type, {});
    await addAsset(away, made.type, {});
    await addAsset(away, made.type, {});
    const atHome = await detail(made.type.id);
    const atAway = await detail(made.type.id, pia, away);
    assert.equal(atHome.type.siteCount, 1);
    assert.equal(atAway.type.siteCount, 2);
    assert.equal(atHome.type.totalCount, 3);
    assert.equal(atAway.type.totalCount, 3);
    assert.equal(atAway.type.name, "Spray booth");
  });

  it("renaming a field keeps saved values, and any value locks its kind (false and 0 too)", async () => {
    let type = (await create("Dryer")).type;
    type = (
      await change(type, {
        kind: "add-field",
        field: { name: "Heated", kind: "boolean", required: false },
      })
    ).type;
    type = (
      await change(type, {
        kind: "add-field",
        field: { name: "Zones", kind: "number", required: false, unit: "  " },
      })
    ).type;
    const heated = field(type, "Heated");
    const zones = field(type, "Zones");
    assert.equal(zones.unit, undefined);
    const asset = await addAsset(home, type, {
      [heated.id]: false,
      [zones.id]: 0,
    });

    type = (
      await change(type, {
        kind: "edit-field",
        fieldId: heated.id,
        field: { name: "Heated drum", kind: "boolean", required: true },
      })
    ).type;
    const renamed = field(type, "Heated drum");
    assert.equal(renamed.id, heated.id);
    assert.equal(renamed.required, true);
    assert.equal(renamed.usedOn, 1);
    assert.deepEqual(renamed.samples, [{ code: asset.code, value: "No" }]);
    assert.deepEqual(field(type, "Zones").samples, [
      { code: asset.code, value: "0" },
    ]);

    for (const [f, kind] of [
      [renamed, "text"],
      [zones, "date"],
    ] as const) {
      assert.deepEqual(
        await answer(
          await patch(type, {
            kind: "edit-field",
            fieldId: f.id,
            field: { name: f.name, kind, required: false },
          }),
          400,
        ),
        { error: "invalid", field: "field.kind", problem: "kind_locked" },
      );
    }
  });

  it("removing a field keeps the actual saved values read-only, previewed with the asset codes", async () => {
    let type = (await create("Sorter")).type;
    for (const f of [
      { name: "Belt speed", kind: "number", required: false, unit: "m/s" },
      {
        name: "Finish",
        kind: "choice",
        required: false,
        options: [{ label: "Matt" }, { label: "Gloss" }],
      },
    ] as const)
      type = (
        await change(type, {
          kind: "add-field",
          field: {
            ...f,
            options: f.kind === "choice" ? [...f.options] : undefined,
          },
        })
      ).type;
    const speed = field(type, "Belt speed");
    const finish = field(type, "Finish");
    const [matt, gloss] = finish.options ?? [];
    assert.ok(matt && gloss);
    const a = await addAsset(home, type, {
      [speed.id]: 1.8,
      [finish.id]: matt.id,
    });
    const b = await addAsset(away, type, { [speed.id]: 1.4 });

    const preview = field((await detail(type.id)).type, "Belt speed");
    assert.equal(preview.usedOn, 2);
    assert.deepEqual(
      preview.samples,
      [
        { code: a.code, value: "1.8 m/s" },
        { code: b.code, value: "1.4 m/s" },
      ].sort((x, y) => x.code.localeCompare(y.code)),
    );
    // Sam belongs to Home only: the preview counts every site, shows Home's.
    const forSam = field((await detail(type.id, sam)).type, "Belt speed");
    assert.equal(forSam.usedOn, 2);
    assert.deepEqual(forSam.samples, [{ code: a.code, value: "1.8 m/s" }]);

    type = (await change(type, { kind: "remove-field", fieldId: speed.id }))
      .type;
    // Renaming an option renames it on the asset; dropping one keeps it as removed.
    type = (
      await change(type, {
        kind: "edit-field",
        fieldId: finish.id,
        field: {
          name: "Finish",
          kind: "choice",
          required: false,
          options: [{ id: gloss.id, label: "High gloss" }, { label: "Satin" }],
        },
      })
    ).type;
    assert.deepEqual(
      type.fields.map((f) => f.name),
      ["Finish"],
    );
    const [removed] = type.removedFields;
    assert.equal(removed?.id, speed.id);
    assert.equal(removed?.removedBy, "Mia Manager");
    assert.equal(removed?.usedOn, 2);
    assert.deepEqual(
      field(type, "Finish").options?.map((o) => [o.label, o.removed]),
      [
        ["High gloss", false],
        ["Satin", false],
        ["Matt", true],
      ],
    );
    const stored = await h.pool.query<{
      field_values: Record<string, unknown>;
    }>("SELECT field_values FROM asset WHERE id = $1", [a.id]);
    const values = stored.rows[0]?.field_values as Record<
      string,
      string | number
    >;
    assert.deepEqual(values, { [speed.id]: 1.8, [finish.id]: matt.id });

    // What #70's form gets from the shared model: live fields to fill in, and
    // the removed field read-only with its value.
    const shown = assetFieldsOf(type, values);
    assert.deepEqual(
      shown.removed.map((r) => [r.field.name, r.text]),
      [["Belt speed", "1.8 m/s"]],
    );
    const live = shown.live[0];
    assert.ok(live);
    assert.equal(assetValueProblem(live.field, live.value), "not_offered");
    assert.equal(assetValueProblem(live.field, gloss.id), null);
    assert.equal(formatAssetValue(live.field, live.value as string), "Matt");
  });

  it("starter types never archive; a custom type with assets can't; an empty one archives and comes back", async () => {
    const view = await list();
    const motor = view.types.find((t) => t.name === "Motor") as AssetType;
    assert.deepEqual(
      await answer(await patch(motor, { kind: "archive" }), 409),
      {
        error: "starter_locked",
      },
    );

    const used = (await create("Used custom")).type;
    await addAsset(away, used, {});
    assert.deepEqual(
      await answer(await patch(used, { kind: "archive" }), 409),
      {
        error: "type_in_use",
        assets: 1,
      },
    );

    const spare = (await create("Spare custom")).type;
    const archived = (await change(spare, { kind: "archive" })).type;
    assert.ok(archived.archivedAt);
    assert.ok(!(await list()).types.some((t) => t.id === spare.id));
    const browse = await list(ada, home, "?archived=include");
    assert.ok(browse.types.some((t) => t.id === spare.id && t.archivedAt));
    assert.deepEqual(
      await answer(
        await patch(archived, {
          kind: "edit-type",
          name: "Changed while archived",
          drawing: null,
        }),
        409,
      ),
      { error: "archived" },
    );
    await assert.rejects(addAsset(home, archived, {}), {
      message: "asset_type_archived",
    });
    // Its name stays taken, and says why.
    assert.deepEqual(
      await answer(
        await call("POST", base(), mia, {
          name: "spare CUSTOM",
          drawing: null,
        }),
        400,
      ),
      { error: "invalid", field: "name", problem: "taken_archived" },
    );
    const back = await change(archived, { kind: "restore" });
    assert.equal(back.type.archivedAt, null);
    assert.deepEqual(
      back.activity.map((a) => a.action),
      ["restore", "archive", "create"],
    );
    await addAsset(home, back.type, {});
  });

  it("every change is in the audit trail and the type's Activity, newest first", async () => {
    let type = (await create("Audited", { drawing: "01" })).type;
    type = (
      await change(type, {
        kind: "edit-type",
        name: "Audited type",
        drawing: "02",
      })
    ).type;
    type = (
      await change(type, {
        kind: "set-defaults",
        defaults: { safety: 2, production: 5, quality: 1, repairCost: 3 },
      })
    ).type;
    for (const name of ["First", "Second"])
      type = (
        await change(type, {
          kind: "add-field",
          field: { name, kind: "text", required: false },
        })
      ).type;
    const second = field(type, "Second");
    type = (
      await change(type, {
        kind: "move-field",
        fieldId: second.id,
        direction: "up",
      })
    ).type;
    assert.deepEqual(
      type.fields.map((f) => f.name),
      ["Second", "First"],
    );
    // Moving the top field up changes nothing and writes nothing.
    const still = await change(type, {
      kind: "move-field",
      fieldId: second.id,
      direction: "up",
    });
    assert.equal(still.type.version, type.version);
    const done = await change(type, {
      kind: "edit-field",
      fieldId: second.id,
      field: { name: "Second field", kind: "text", required: false },
    });
    type = (
      await change(done.type, { kind: "remove-field", fieldId: second.id })
    ).type;
    const { activity } = await detail(type.id, sam);
    assert.deepEqual(
      activity.map((a) => a.action),
      [
        "remove-field",
        "edit-field",
        "move-field",
        "add-field",
        "add-field",
        "set-defaults",
        "edit-type",
        "create",
      ],
    );
    assert.ok(activity.every((a) => a.actor === "Mia Manager"));
    const rename = activity.find((a) => a.action === "edit-type");
    assert.deepEqual(rename?.before, { name: "Audited", drawing: "01" });
    assert.deepEqual(rename?.after, { name: "Audited type", drawing: "02" });
    assert.deepEqual(activity.find((a) => a.action === "move-field")?.after, [
      "Second",
      "First",
    ]);
    const trail = await readAuditTrail(h.pool, "asset_type", type.id);
    assert.equal(trail.length, 8);
    assert.ok(trail.every((e) => e.created_by === MIA && e.site_id === null));
  });

  it("a change sent against an older version is refused with the type as it is now", async () => {
    const type = (await create("Contested")).type;
    const first = await change(
      type,
      { kind: "edit-type", name: "Contested A", drawing: null },
      ada,
    );
    const res = await patch(type, {
      kind: "edit-type",
      name: "Contested B",
      drawing: null,
    });
    const body = (await answer(res, 409)) as {
      error: string;
      current: unknown;
    };
    assert.equal(body.error, "version_conflict");
    const current = parseAssetTypeDetail(body.current);
    assert.equal(current.type.name, "Contested A");
    assert.equal(current.type.version, first.type.version);
  });

  it("answers stable typed errors with a field for each validation problem", async () => {
    const type = (await create("Validated")).type;
    const invalid = async (res: Response) => answer(res, 400);
    assert.deepEqual(
      await invalid(
        await call("POST", base(), mia, { name: "  ", drawing: null }),
      ),
      {
        error: "invalid",
        field: "name",
        problem: "blank",
      },
    );
    assert.deepEqual(
      await invalid(
        await call("POST", base(), mia, { name: "PUMP", drawing: null }),
      ),
      {
        error: "invalid",
        field: "name",
        problem: "taken",
      },
    );
    assert.deepEqual(
      await invalid(
        await call("POST", base(), mia, { name: "Odd", drawing: "35" }),
      ),
      {
        error: "invalid",
        field: "drawing",
        problem: "bad_drawing",
      },
    );
    assert.deepEqual(
      await invalid(
        await call("POST", base(), mia, {
          name: "Copy",
          drawing: null,
          copyFromId: randomUUID(),
        }),
      ),
      { error: "invalid", field: "copyFromId", problem: "copy_missing" },
    );
    assert.deepEqual(
      await invalid(await call("POST", base(), mia, { name: "Odd", extra: 1 })),
      {
        error: "bad_request",
      },
    );
    const fieldProblem = async (f: object) =>
      invalid(await patch(type, { kind: "add-field", field: f as never }));
    assert.deepEqual(
      await fieldProblem({ name: "Make", kind: "text", required: false }),
      {
        error: "invalid",
        field: "field.name",
        problem: "standard_field",
      },
    );
    assert.deepEqual(
      await fieldProblem({
        name: "Mode",
        kind: "choice",
        required: false,
        options: [{ label: "Only" }],
      }),
      { error: "invalid", field: "field.options", problem: "too_few_options" },
    );
    assert.deepEqual(
      await fieldProblem({
        name: "Mode",
        kind: "choice",
        required: false,
        options: [{ label: "A" }, { label: " a " }],
      }),
      { error: "invalid", field: "field.options", problem: "option_taken" },
    );
    assert.deepEqual(
      await fieldProblem({ name: "Mode", kind: "colour", required: false }),
      {
        error: "invalid",
        field: "field.kind",
        problem: "bad_kind",
      },
    );
    assert.deepEqual(
      await invalid(
        await patch(type, {
          kind: "set-defaults",
          defaults: { safety: 6, production: 1, quality: 1, repairCost: 1 },
        }),
      ),
      { error: "invalid", field: "defaults", problem: "bad_answers" },
    );
    assert.deepEqual(
      await answer(
        await patch(type, { kind: "remove-field", fieldId: randomUUID() }),
        409,
      ),
      { error: "field_not_found" },
    );
    assert.deepEqual(
      await answer(await call("GET", `${base()}/${randomUUID()}`, ada), 404),
      {
        error: "not_found",
      },
    );
    // A type of the organisation is not found through a site the person can't see.
    assert.deepEqual(
      await answer(await call("GET", `${base()}/${type.id}`, olu), 404),
      {
        error: "not_found",
      },
    );
  });

  it("copying a type copies its live fields with new ids and no defaults", async () => {
    const pump = (await list()).types.find(
      (t) => t.name === "Pump",
    ) as AssetType;
    const copy = (await create("Dosing pump", { copyFromId: pump.id })).type;
    assert.deepEqual(
      copy.fields.map((f) => [
        f.name,
        f.kind,
        f.unit,
        f.options?.map((o) => o.label),
      ]),
      pump.fields.map((f) => [
        f.name,
        f.kind,
        f.unit,
        f.options?.map((o) => o.label),
      ]),
    );
    const ids = new Set(
      pump.fields.flatMap((f) => [f.id, ...(f.options ?? []).map((o) => o.id)]),
    );
    assert.ok(
      copy.fields.every(
        (f) => !ids.has(f.id) && (f.options ?? []).every((o) => !ids.has(o.id)),
      ),
    );
    assert.equal(copy.defaults, null);
  });
});
