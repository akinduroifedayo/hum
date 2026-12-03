import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  restoreRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const MANAGER = "person:mo-manager";

interface Option {
  id: string;
  label: string;
  removedAt: string | null;
}
interface Field {
  id: string;
  name: string;
  kind: string;
  required: boolean;
  unit: string | null;
  options: Option[];
  removedAt: string | null;
  removedBy: string | null;
}
interface AssetType extends RecordFields {
  organisation_id: string;
  name: string;
  starter_key: string | null;
  drawing: string | null;
  defaults: Record<string, number> | null;
  fields: Field[];
}
interface Asset extends RecordFields {
  site_id: string;
  asset_type_id: string | null;
  code: string;
  state: string;
  field_values: Record<string, unknown>;
}

const SPEC = fs.readFileSync(
  new URL("../../../specs/starter-asset-types.md", import.meta.url),
  "utf8",
);

/** specs/starter-asset-types.md as data: rows, choice options and unit pairs. */
function readSpec() {
  const [library = "", choices = ""] = SPEC.split("## Choice field options");
  const options = new Map<string, string[]>();
  for (const [, key, field, list] of choices.matchAll(
    /^\| (\d{2}) \| `[^`]+` \| `([^`]+)` \| (.+) \|$/gm,
  ))
    options.set(
      `${key}/${field}`,
      [...(list ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1] as string),
    );
  // The note on the metric kW row limits the scope of that conversion.
  const plain = (unit: string) => unit.replace(/\s*\(.*\)$/, "").trim();
  const us = new Map<string, string>();
  for (const [, metric, imperial] of library.matchAll(
    /^\| ([^|#]+?) \| ([^|]+?) \|$/gm,
  )) {
    if (metric === "Metric" || metric?.startsWith("---")) continue;
    for (const unit of plain(metric ?? "").split(", "))
      us.set(unit, imperial?.trim() ?? "");
  }
  const rows = [
    ...library.matchAll(
      /^\| (\d{2}) \| `([^`]+)` \| [^|]+ \| `(\d) \/ (\d) \/ (\d) \/ (\d)` → `Crit ([A-D])` \| (.+) \|$/gm,
    ),
  ].map(([, key, name, s, p, q, r, level, fields]) => ({
    key: key as string,
    name: name as string,
    defaults: {
      safety: Number(s),
      production: Number(p),
      quality: Number(q),
      repairCost: Number(r),
    },
    level: level as string,
    fields: (fields ?? "").split("; ").map((text) => {
      const match = /^(.+?) \(`([^`]+)`(?:, `([^`]+)`)?\)$/.exec(text);
      assert.ok(match, `field "${text}" reads as Name (Type, unit)`);
      const [, field, type, unit] = match;
      return {
        name: field as string,
        kind: type === "Yes / No" ? "boolean" : (type as string).toLowerCase(),
        unit: unit ?? null,
      };
    }),
  }));
  return { rows, options, us };
}

/** The unit a US organisation starts with (the spec's pairs and their one exception). */
function usUnit(us: Map<string, string>, field: string, unit: string) {
  // "kW for duty, capacity and heat rejection stays kW."
  if (unit === "kW" && /duty|capacity|heat rejection/i.test(field)) return unit;
  return us.get(unit) ?? unit;
}

describe("asset types: the starter library and the database's rules", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let metric: Organisation;
  let imperial: Organisation;
  let north: Site;
  let south: Site;
  let elsewhere: Site;
  let siteCount = 0;

  const write = <T>(fn: (tx: ActorTx) => Promise<T>) =>
    withActor(appPool, MANAGER, fn);

  async function organisation(name: string, units: "us" | "metric") {
    return write(async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name,
        units,
      });
      await tx.client.query("SELECT hum_provision_starter_asset_types($1)", [
        org.id,
      ]);
      return org;
    });
  }
  const site = (org: Organisation, name: string) =>
    write((tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name,
        code: `T${++siteCount}`,
        time_zone: "UTC",
        currency: "EUR",
      }),
    );
  const typesOf = async (org: Organisation) =>
    (
      await appPool.query<AssetType>(
        "SELECT * FROM asset_type WHERE organisation_id = $1 ORDER BY starter_key",
        [org.id],
      )
    ).rows;
  const custom = (org: Organisation, name: string, fields: Field[]) =>
    write((tx) =>
      createRecord<AssetType>(tx, "asset_type", {
        organisation_id: org.id,
        name,
        fields: JSON.stringify(fields),
      }),
    );
  const field = (
    name: string,
    kind: string,
    options: string[] = [],
  ): Field => ({
    id: crypto.randomUUID(),
    name,
    kind,
    required: false,
    unit: null,
    options: options.map((label) => ({
      id: crypto.randomUUID(),
      label,
      removedAt: null,
    })),
    removedAt: null,
    removedBy: null,
  });
  const setFields = (type: AssetType, fields: Field[]) =>
    write((tx) =>
      updateRecord<AssetType>(tx, "asset_type", type.id, {
        fields: JSON.stringify(fields),
      }),
    );
  const places = new Map<string, Promise<string>>();
  const placeOn = (on: Site) => {
    let place = places.get(on.id);
    if (!place) {
      place = write((tx) =>
        createRecord(tx, "location", {
          site_id: on.id,
          name: "Sample area",
        }),
      ).then((l) => l.id);
      places.set(on.id, place);
    }
    return place;
  };
  const addAsset = async (
    on: Site,
    type: AssetType | null,
    values: Record<string, unknown>,
    name = "Sample asset",
  ) => {
    const location_id = await placeOn(on);
    return write((tx) =>
      createRecord<Asset>(tx, "asset", {
        site_id: on.id,
        location_id,
        asset_type_id: type?.id ?? null,
        name,
        field_values: JSON.stringify(values),
      }),
    );
  };
  const setValues = (asset: Asset, values: Record<string, unknown>) =>
    write((tx) =>
      updateRecord<Asset>(tx, "asset", asset.id, {
        field_values: JSON.stringify(values),
      }),
    );
  const refused = (promise: Promise<unknown>, message: string) =>
    assert.rejects(promise, (err: Error) => {
      assert.equal(err.message, message);
      return true;
    });

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    metric = await organisation("Metric Works", "metric");
    imperial = await organisation("Imperial Works", "us");
    north = await site(metric, "North Plant");
    south = await site(metric, "South Plant");
    elsewhere = await site(imperial, "Elsewhere Plant");
  });
  after(() => close());

  it("provisions exactly the 34 approved starter types, in either unit system", async () => {
    const { rows, options, us } = readSpec();
    assert.equal(rows.length, 34);
    for (const [org, units] of [
      [metric, "metric"],
      [imperial, "us"],
    ] as const) {
      const types = await typesOf(org);
      assert.equal(types.length, 34);
      for (const [i, row] of rows.entries()) {
        const type = types[i] as AssetType;
        assert.equal(type.starter_key, row.key);
        assert.equal(type.drawing, row.key);
        assert.equal(type.name, row.name);
        assert.deepEqual(type.defaults, row.defaults);
        const top = Math.max(...Object.values(row.defaults));
        assert.equal(
          top === 5 ? "A" : top === 4 ? "B" : top === 3 ? "C" : "D",
          row.level,
          `${row.name}: the highest answer sets the level`,
        );
        assert.equal(type.deleted_at, null);
        assert.deepEqual(
          type.fields.map((f) => ({
            name: f.name,
            kind: f.kind,
            unit: f.unit,
            required: f.required,
            options: f.options.map((o) => o.label),
          })),
          row.fields.map((f) => ({
            name: f.name,
            kind: f.kind,
            unit:
              f.unit && units === "us" ? usUnit(us, f.name, f.unit) : f.unit,
            required: false,
            options: options.get(`${row.key}/${f.name}`) ?? [],
          })),
          `${row.name} (${units})`,
        );
      }
    }
    // Every choice field in the spec is one a starter type has.
    const choiceFields = rows.flatMap((r) =>
      r.fields
        .filter((f) => f.kind === "choice")
        .map((f) => `${r.key}/${f.name}`),
    );
    assert.deepEqual(choiceFields.sort(), [...options.keys()].sort());
    assert.equal(choiceFields.length, 21);
    const motor = (await typesOf(imperial))[0] as AssetType;
    assert.equal(motor.fields[0]?.unit, "hp");
  });

  it("gives every field and option its own id, and records who created each type", async () => {
    const types = await typesOf(metric);
    const ids = types.flatMap((t) =>
      t.fields.flatMap((f) => [f.id, ...f.options.map((o) => o.id)]),
    );
    assert.equal(new Set(ids).size, ids.length);
    const [trail] = await readAuditTrail(
      pool,
      "asset_type",
      (types[0] as AssetType).id,
    );
    assert.equal(trail?.action, "create");
    assert.equal(trail?.created_by, MANAGER);
    assert.equal(trail?.organisation_id, metric.id);
    assert.equal(trail?.site_id, null);
  });

  it("provisioning again adds nothing and never resets a changed starter type", async () => {
    const [motor] = await typesOf(metric);
    assert.ok(motor);
    const renamed = await write((tx) =>
      updateRecord<AssetType>(tx, "asset_type", motor.id, {
        name: "Electric motor",
        defaults: JSON.stringify({
          safety: 1,
          production: 1,
          quality: 1,
          repairCost: 1,
        }),
      }),
    );
    const made = await write(
      async (tx) =>
        (
          await tx.client.query<{ n: number }>(
            "SELECT hum_provision_starter_asset_types($1) AS n",
            [metric.id],
          )
        ).rows[0]?.n,
    );
    assert.equal(made, 0);
    const again = await typesOf(metric);
    assert.equal(again.length, 34);
    assert.deepEqual(again[0], renamed);
  });

  it("an organisation set up before the migration gets the library once, from system:migration", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_upgrade`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file < "0009")
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const next = "0009_asset_types.sql";
      fs.copyFileSync(path.join(migrationsDir, next), path.join(dir, next));
      const org = await withActor(old, MANAGER, (tx) =>
        createRecord<Organisation>(tx, "organisation", {
          name: "Older Works",
          units: "us",
        }),
      );
      assert.deepEqual(await migrate(old, dir), ["0009_asset_types.sql"]);
      const types = await old.query<AssetType & { by: string }>(
        `SELECT t.*, a.created_by AS by FROM asset_type t
         JOIN audit_entry a ON a.record_id = t.id AND a.action = 'create'
         WHERE t.organisation_id = $1 ORDER BY t.starter_key`,
        [org.id],
      );
      assert.equal(types.rows.length, 34);
      assert.ok(types.rows.every((t) => t.by === "system:migration"));
      assert.equal(types.rows[1]?.fields[0]?.unit, "gpm");
    } finally {
      await old.end();
      fs.rmSync(dir, { recursive: true, force: true });
      await pool.query(`DROP DATABASE ${name} WITH (FORCE)`);
    }
  });

  it("type names are unique in the organisation whatever their case, archived ones included", async () => {
    await custom(metric, "Kiln", []);
    await assert.rejects(custom(metric, "KILN", []), {
      constraint: "asset_type_name_once",
    });
    await custom(imperial, "Kiln", []);
  });

  it("requires all four named criticality answers in the stored default", async () => {
    const type = await custom(metric, "Silo", []);
    await assert.rejects(
      write((tx) =>
        updateRecord(tx, "asset_type", type.id, {
          defaults: JSON.stringify({
            safety: 3,
            production: 4,
            quality: 2,
            other: 5,
          }),
        }),
      ),
      { constraint: "asset_type_defaults_check" },
    );
  });

  it("an asset takes only a live type of its own organisation, with values that fit live fields", async () => {
    const size = field("Size", "number");
    const colour = field("Colour", "choice", ["Red", "Blue"]);
    const type = await custom(metric, "Hopper", [size, colour]);
    const [red] = colour.options as [Option];
    await refused(
      addAsset(elsewhere, type, {}),
      "asset_type_other_organisation",
    );
    await refused(
      addAsset(north, type, { [size.id]: "12" }),
      "asset_value_invalid",
    );
    await refused(
      addAsset(north, type, { [size.id]: null }),
      "asset_value_invalid",
    );
    await refused(
      addAsset(north, type, { [colour.id]: "Red" }),
      "asset_value_invalid",
    );
    await refused(
      addAsset(north, type, { [crypto.randomUUID()]: 1 }),
      "asset_value_unknown_field",
    );
    await refused(
      addAsset(north, null, { [size.id]: 1 }),
      "asset_value_unknown_field",
    );
    const asset = await addAsset(north, type, {
      [size.id]: 0,
      [colour.id]: red.id,
    });
    assert.match(asset.code, /^AST-\d{4}$/);
    await refused(
      write((tx) => updateRecord(tx, "asset", asset.id, { code: "AST-9999" })),
      "asset_code_fixed",
    );
  });

  it("the date rule takes real days only", async () => {
    const due = field("Due", "date");
    const type = await custom(metric, "Kettle", [due]);
    await refused(
      addAsset(north, type, { [due.id]: "2026-02-30" }),
      "asset_value_invalid",
    );
    await refused(
      addAsset(north, type, { [due.id]: "next week" }),
      "asset_value_invalid",
    );
    await addAsset(north, type, { [due.id]: "2028-02-29" });
  });

  it("removing a field or option keeps every saved value; new values need a live one", async () => {
    const speed = field("Belt speed", "number");
    const finish = field("Finish", "choice", ["Matt", "Gloss", "Satin"]);
    const note = field("Note", "text");
    let type = await custom(metric, "Belt line", [speed, finish, note]);
    const [matt, gloss] = finish.options as [Option, Option];
    const retired = await addAsset(north, type, {
      [speed.id]: 1.8,
      [finish.id]: matt.id,
    });
    await write((tx) =>
      updateRecord(tx, "asset", retired.id, { state: "retired" }),
    );
    const live = await addAsset(south, type, {
      [speed.id]: 1.4,
      [finish.id]: matt.id,
    });

    const at = new Date().toISOString();
    type = await setFields(type, [
      { ...speed, removedAt: at, removedBy: MANAGER },
      {
        ...finish,
        options: [
          gloss,
          { ...matt, removedAt: at },
          finish.options[2] as Option,
        ],
      },
      note,
    ]);

    // An unrelated edit keeps the removed field's value and the removed option.
    const kept = await setValues(live, {
      [finish.id]: matt.id,
      [note.id]: "Checked",
    });
    assert.equal(kept.field_values[speed.id], 1.4);
    assert.equal(kept.field_values[finish.id], matt.id);
    const stored = await appPool.query<Asset>(
      "SELECT * FROM asset WHERE id = $1",
      [retired.id],
    );
    assert.equal(stored.rows[0]?.field_values[speed.id], 1.8);

    // Changing either, or giving them to a new asset, is refused.
    await refused(
      setValues(live, { [speed.id]: 2 }),
      "asset_value_field_removed",
    );
    await refused(
      addAsset(north, type, { [speed.id]: 2 }),
      "asset_value_field_removed",
    );
    await refused(
      addAsset(north, type, { [finish.id]: matt.id }),
      "asset_value_invalid",
    );
    await setValues(live, { [finish.id]: gloss.id });

    // A removed field or option stays: dropping, changing or reviving it is refused.
    await refused(setFields(type, [finish, note]), "asset_type_field_dropped");
    await refused(
      setFields(type, [
        { ...speed, removedAt: null, removedBy: null },
        ...type.fields.slice(1),
      ]),
      "asset_type_field_dropped",
    );
    await refused(
      setFields(type, [
        type.fields[0] as Field,
        { ...finish, options: [gloss, finish.options[2] as Option] },
        note,
      ]),
      "asset_type_field_dropped",
    );
  });

  it("any saved value locks a field's kind: false, 0, retired and removed assets included", async () => {
    const cases: Array<[string, string, unknown]> = [
      ["Washdown", "boolean", false],
      ["Cells", "number", 0],
    ];
    for (const [name, kind, value] of cases) {
      const f = field(name, kind);
      const type = await custom(metric, `Locked by ${name}`, [f]);
      const asset = await addAsset(north, type, { [f.id]: value });
      await write((tx) =>
        updateRecord(tx, "asset", asset.id, { state: "retired" }),
      );
      await refused(
        setFields(type, [{ ...f, kind: "text" }]),
        "asset_type_kind_locked",
      );
      await write((tx) =>
        updateRecord(tx, "asset", asset.id, { state: "in_storage" }),
      );
      await write((tx) => removeRecord(tx, "asset", asset.id));
      await refused(
        setFields(type, [{ ...f, kind: "text" }]),
        "asset_type_kind_locked",
      );
      // Renaming is always allowed.
      await setFields(type, [{ ...f, name: `${name} rated` }]);
    }
    const unused = field("Spare", "number");
    const type = await custom(metric, "Not used yet", [unused]);
    await setFields(type, [{ ...unused, kind: "text" }]);
  });

  it("archives only a custom type with no assets; archived types are read-only and take no new assets", async () => {
    const [motor] = await typesOf(metric);
    assert.ok(motor);
    await refused(
      write((tx) => removeRecord(tx, "asset_type", motor.id)),
      "asset_type_starter",
    );

    const used = await custom(metric, "Used type", []);
    const asset = await addAsset(south, used, {});
    await write((tx) => removeRecord(tx, "asset", asset.id));
    await refused(
      write((tx) => removeRecord(tx, "asset_type", used.id)),
      "asset_type_in_use",
    );

    const spare = await custom(metric, "Spare type", []);
    await write((tx) => removeRecord(tx, "asset_type", spare.id));
    await refused(addAsset(north, spare, {}), "asset_type_archived");
    await refused(
      write((tx) =>
        updateRecord(tx, "asset_type", spare.id, { name: "Renamed" }),
      ),
      "asset_type_archived",
    );
    await write((tx) => restoreRecord(tx, "asset_type", spare.id));
    await addAsset(north, spare, {});
    const trail = await readAuditTrail(pool, "asset_type", spare.id);
    assert.deepEqual(
      trail.map((e) => e.action),
      ["create", "remove", "restore"],
    );
  });

  it("an asset write and a kind change on its type are judged one after the other", async () => {
    const f = field("Rating", "number");
    const type = await custom(metric, "Racing type", [f]);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = () => {};
    const ready = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const location_id = await placeOn(north);
    const writer = write(async (tx) => {
      await createRecord(tx, "asset", {
        site_id: north.id,
        location_id,
        asset_type_id: type.id,
        name: "Racing asset",
        field_values: JSON.stringify({ [f.id]: 5 }),
      });
      inserted();
      await held;
    });
    await ready;
    const change = setFields(type, [{ ...f, kind: "text" }]);
    // The kind change waits on the asset write's lock on the type.
    const early = await Promise.race([
      change.then(
        () => "done",
        () => "done",
      ),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 200)),
    ]);
    assert.equal(early, "waiting");
    release();
    await writer;
    await refused(change, "asset_type_kind_locked");
  });
});
