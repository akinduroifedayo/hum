import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { readAuditTrail, type Site } from "@hum/db";
import {
  buildTree,
  type LocationRow,
  parseLocationRow,
  parseLocationsView,
} from "@hum/session";
import { count, type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Credentials = Record<string, string>;

describe("locations API (Assets rule 1, Foundation rules 10 and 13)", () => {
  let h: SyncHarness;
  let PIA: string;
  let pia: Credentials;
  let tom: Credentials;
  let olu: Credentials;
  let site: Site;
  let other: Site;

  before(async () => {
    h = await startSyncHarness();
    PIA = await h.person("Pia Planner", "Planner");
    const TOM = await h.person("Tom Technician", "Technician");
    const OLU = await h.person("Olu Outsider");
    site = await h.createSite("Tree Plant", [PIA, TOM]);
    other = await h.createSite("Other Plant", [PIA, OLU]);
    pia = h.bearer((await h.signIn(PIA)).token);
    tom = h.bearer((await h.signIn(TOM)).token);
    olu = h.bearer((await h.signIn(OLU)).token);
  });
  after(() => h.close());

  function call(
    method: string,
    path: string,
    credentials: Credentials,
    body?: unknown,
  ) {
    return h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function answer(res: Response, status: number): Promise<unknown> {
    assert.equal(res.status, status, await res.clone().text());
    return res.json();
  }

  async function add(
    name: string,
    parent: string | null = null,
    on: Site = site,
  ): Promise<LocationRow> {
    const res = await call("POST", `/api/sites/${on.id}/locations`, pia, {
      name,
      parent_id: parent,
    });
    const body = (await answer(res, 201)) as { location: unknown };
    return parseLocationRow(body.location);
  }

  const patch = (id: string, body: unknown, who: Credentials = pia) =>
    call("PATCH", `/api/locations/${id}`, who, body);

  async function list(who: Credentials = pia) {
    const res = await call("GET", `/api/sites/${site.id}/locations`, who);
    return parseLocationsView(await answer(res, 200));
  }

  const locationCount = () =>
    count(h.pool, "SELECT count(*) AS n FROM location");

  it("creates a location under the site and one under another location", async () => {
    const hall = await add(" Packing Hall ");
    assert.equal(hall.name, "Packing Hall");
    assert.equal(hall.parent_id, null);
    assert.equal(hall.site_id, site.id);
    assert.equal(hall.version, 1);
    const line = await add("Line 1", hall.id);
    assert.equal(line.parent_id, hall.id);
    const view = await list();
    assert.equal(view.may_edit, true);
    assert.deepEqual(buildTree(view.locations).path(line.id), [hall]);
  });

  it("builds ten levels deep and reads them back with their paths", async () => {
    const chain: LocationRow[] = [];
    for (let level = 1; level <= 10; level++)
      chain.push(await add(`Deep ${level}`, chain.at(-1)?.id ?? null));
    const tree = buildTree((await list()).locations);
    const deepest = chain[9] as LocationRow;
    assert.deepEqual(
      tree.path(deepest.id).map((l) => l.name),
      Array.from({ length: 9 }, (_, i) => `Deep ${i + 1}`),
    );
    assert.equal(tree.depth(deepest.id), 9);
    assert.equal(tree.countBelow((chain[0] as LocationRow).id), 9);
  });

  it("renames and moves, and the audit trail keeps before and after of each", async () => {
    const area = await add("Area 1");
    const store = await add("Store");
    const renamed = parseLocationRow(
      (
        (await answer(
          await patch(store.id, { name: " Spares store " }),
          200,
        )) as {
          location: unknown;
        }
      ).location,
    );
    assert.equal(renamed.name, "Spares store");
    assert.equal(renamed.version, 2);
    const moved = parseLocationRow(
      (
        (await answer(await patch(store.id, { parent_id: area.id }), 200)) as {
          location: unknown;
        }
      ).location,
    );
    assert.equal(moved.parent_id, area.id);
    assert.equal(moved.name, "Spares store");
    assert.equal(moved.code, store.code);

    const trail = await readAuditTrail(h.pool, "location", store.id);
    assert.deepEqual(
      trail.map((e) => [
        e.action,
        e.created_by,
        e.after_value.code,
        e.before_value?.name ?? null,
        e.after_value.name,
        e.before_value?.parent_id ?? null,
        e.after_value.parent_id,
      ]),
      [
        ["create", PIA, store.code, null, "Store", null, null],
        ["update", PIA, store.code, "Store", "Spares store", null, null],
        [
          "update",
          PIA,
          store.code,
          "Spares store",
          "Spares store",
          null,
          area.id,
        ],
      ],
    );

    const back = await patch(store.id, {
      parent_id: null,
      name: "Spares store",
    });
    assert.equal(
      ((await answer(back, 200)) as { location: LocationRow }).location
        .parent_id,
      null,
    );
    const same = await patch(store.id, { name: "Spares store" });
    assert.equal(
      ((await answer(same, 200)) as { location: LocationRow }).location.version,
      4,
    );
    assert.equal(
      (await readAuditTrail(h.pool, "location", store.id)).length,
      4,
    );
  });

  it("refuses moving a location under itself or its own descendant, and nothing changes", async () => {
    const top = await add("Top");
    const mid = await add("Mid", top.id);
    const leaf = await add("Leaf", mid.id);
    for (const parent of [top.id, mid.id, leaf.id]) {
      const res = await patch(top.id, { parent_id: parent, name: "Renamed" });
      assert.deepEqual(await answer(res, 409), { error: "location_cycle" });
    }
    const after = (await list()).locations.find((l) => l.id === top.id);
    assert.deepEqual(after, top);
  });

  it("refuses a parent from another site or one that does not exist", async () => {
    const elsewhere = await add("Elsewhere", null, other);
    const res = await call("POST", `/api/sites/${site.id}/locations`, pia, {
      name: "Stray",
      parent_id: elsewhere.id,
    });
    assert.deepEqual(await answer(res, 409), {
      error: "location_parent_other_site",
    });
    const missing = await call("POST", `/api/sites/${site.id}/locations`, pia, {
      name: "Stray",
      parent_id: randomUUID(),
    });
    assert.deepEqual(await answer(missing, 409), {
      error: "location_parent_missing",
    });
  });

  it("lets a Technician list but not create, rename or move", async () => {
    const hall = await add("Tech Hall");
    const before = await locationCount();
    const view = await list(tom);
    assert.equal(view.may_edit, false);
    assert.ok(view.locations.some((l) => l.id === hall.id));
    const refused = [
      await call("POST", `/api/sites/${site.id}/locations`, tom, {
        name: "Tom's",
        parent_id: null,
      }),
      await patch(hall.id, { name: "Tom's hall" }, tom),
      await patch(hall.id, { parent_id: null }, tom),
    ];
    for (const res of refused)
      assert.deepEqual(await answer(res, 403), { error: "role_refused" });
    assert.equal(await locationCount(), before);
    assert.equal((await readAuditTrail(h.pool, "location", hall.id)).length, 1);
  });

  it("tells a person outside the site nothing", async () => {
    const hall = await add("Private Hall");
    for (const res of [
      await call("GET", `/api/sites/${site.id}/locations`, olu),
      await call("POST", `/api/sites/${site.id}/locations`, olu, {
        name: "Mine",
        parent_id: null,
      }),
      await patch(hall.id, { name: "Mine" }, olu),
      await patch(randomUUID(), { name: "Mine" }),
      await call("GET", "/api/sites/not-a-site/locations", pia),
    ])
      assert.deepEqual(await answer(res, 404), { error: "not_found" });
  });

  it("refuses a bad name with the field and problem, and a malformed body", async () => {
    const path = `/api/sites/${site.id}/locations`;
    for (const [name, problem] of [
      ["   ", "blank"],
      ["x".repeat(201), "too_long"],
    ] as const) {
      const res = await call("POST", path, pia, { name, parent_id: null });
      assert.deepEqual(await answer(res, 400), {
        error: "invalid",
        field: "name",
        problem,
      });
    }
    const hall = await add("Name Hall");
    assert.deepEqual(await answer(await patch(hall.id, { name: "" }), 400), {
      error: "invalid",
      field: "name",
      problem: "blank",
    });
    for (const body of [
      [],
      { name: 7, parent_id: null },
      { name: "A", parent_id: "hall" },
      { name: "A\u0000" },
      { name: "A", id: "not-a-uuid" },
    ])
      assert.deepEqual(await answer(await call("POST", path, pia, body), 400), {
        error: "bad_request",
      });
    assert.deepEqual(
      await answer(await patch(hall.id, { id: randomUUID() }), 400),
      {
        error: "bad_request",
      },
    );
  });

  it("refuses a code in a create: only the server gives one; an edit may change it (#73)", async () => {
    const hall = await add("Coded Hall");
    const before = await locationCount();
    const res = await call("POST", `/api/sites/${site.id}/locations`, pia, {
      name: "Mine",
      parent_id: null,
      code: "LOC-0500",
    });
    assert.deepEqual(await answer(res, 400), {
      error: "invalid",
      field: "code",
      problem: "server_assigned",
    });
    assert.equal(await locationCount(), before);
    await patch(hall.id, { name: "Renamed", code: hall.code });
    const recoded = await patch(hall.id, { code: "hall-1" });
    assert.equal(recoded.status, 200);
    assert.equal(
      (await list()).locations.find((l) => l.id === hall.id)?.code,
      "HALL-1",
    );
  });

  it("numbers each site's codes from LOC-0001, one site apart from another", async () => {
    const east = await h.createSite("East Plant", [PIA]);
    const west = await h.createSite("West Plant", [PIA]);
    const codes: string[] = [];
    for (const on of [east, east, west, east, west])
      codes.push((await add("Room", null, on)).code);
    assert.deepEqual(codes, [
      "LOC-0001",
      "LOC-0002",
      "LOC-0001",
      "LOC-0003",
      "LOC-0002",
    ]);
  });

  it("gives 20 creates at once 20 different codes, one after another", async () => {
    const busy = await h.createSite("Busy Plant", [PIA]);
    const made = await Promise.all(
      Array.from({ length: 20 }, (_, i) => add(`Bay ${i}`, null, busy)),
    );
    assert.deepEqual(
      made.map((l) => l.code).sort(),
      Array.from(
        { length: 20 },
        (_, i) => `LOC-${String(i + 1).padStart(4, "0")}`,
      ),
    );
  });

  it("answers a retried create with the same location, never a second one", async () => {
    const id = randomUUID();
    const path = `/api/sites/${site.id}/locations`;
    const body = { id, name: "Retry Hall", parent_id: null };
    const first = (await answer(await call("POST", path, pia, body), 201)) as {
      location: LocationRow;
    };
    const again = (await answer(await call("POST", path, pia, body), 200)) as {
      location: LocationRow;
    };
    assert.equal(first.location.id, id);
    assert.deepEqual(again, first);
    assert.equal(
      await count(h.pool, "SELECT count(*) AS n FROM location WHERE id = $1", [
        id,
      ]),
      1,
    );
    assert.deepEqual(
      await answer(
        await call("POST", path, pia, { ...body, name: "Other" }),
        409,
      ),
      { error: "id_taken" },
    );
    const admin = h.bearer((await h.signIn(h.admin)).token);
    assert.deepEqual(await answer(await call("POST", path, admin, body), 409), {
      error: "id_taken",
    });
  });

  it("answers 401 without a session", async () => {
    for (const [method, path] of [
      ["GET", `/api/sites/${site.id}/locations`],
      ["POST", `/api/sites/${site.id}/locations`],
      ["PATCH", `/api/locations/${randomUUID()}`],
    ] as const) {
      const res = await call(
        method,
        path,
        {},
        method === "GET" ? undefined : { name: "A" },
      );
      assert.deepEqual(await answer(res, 401), { error: "signed_out" });
    }
  });
});
