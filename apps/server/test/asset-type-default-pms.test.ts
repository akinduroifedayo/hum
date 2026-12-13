import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, withActor } from "@hum/db";
import {
  type AssetType,
  type AssetTypeCommand,
  type AssetTypeDetail,
  type DefaultPmInput,
  parseAssetTypeDetail,
  parseAssetTypesView,
} from "@hum/session";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { createLocationsService } from "../src/locations.ts";
import { createPeopleService } from "../src/people.ts";
import { createSitesService } from "../src/sites.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Credentials = Record<string, string>;

const sorterCheck: DefaultPmInput = {
  title: "Sorter inspection",
  interval_days: 30,
  lead_days: 3,
  steps: ["Check the belt", "Check the guards"],
};

describe("default PMs on asset types (#527): the API", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let ada: Credentials;
  let mia: Credentials;
  let pia: Credentials;
  let sam: Credentials;
  let home: Site;
  let away: Site;

  before(async () => {
    h = await startSyncHarness();
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        auth: h.auth,
        sync: h.sync,
        sites: createSitesService({ pool: h.appPool }),
        locations: createLocationsService({ pool: h.appPool }),
        people: createPeopleService({ pool: h.appPool, auth: h.auth }),
        assetTypes: createAssetTypesService({ pool: h.appPool }),
      },
    });
    const MIA = await h.person("Mia Manager", "Manager");
    const PIA = await h.person("Pia Planner", "Planner");
    const SAM = await h.person("Sam Site Manager");
    home = (await h.pool.query<Site>("SELECT * FROM site WHERE code = 'HOME'"))
      .rows[0] as Site;
    away = await h.createSite("Away Plant", [h.admin, MIA, PIA]);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: home.id,
        person_id: SAM,
        roles: ["Manager", "Admin"],
      }),
    );
    ada = h.bearer((await h.signIn(h.admin)).token);
    mia = h.bearer((await h.signIn(MIA)).token);
    pia = h.bearer((await h.signIn(PIA)).token);
    sam = h.bearer((await h.signIn(SAM)).token);
  });
  after(() => h.close());

  const base = (site: Site = home) => `/api/sites/${site.id}/asset-types`;
  const call = (
    method: string,
    path: string,
    credentials: Credentials,
    body?: unknown,
  ) =>
    app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function answer(res: Response, status: number): Promise<unknown> {
    assert.equal(res.status, status, await res.clone().text());
    return res.json();
  }
  const list = async (who = ada) =>
    parseAssetTypesView(await answer(await call("GET", base(), who), 200));
  const create = async (name: string, extra: object = {}) =>
    parseAssetTypeDetail(
      await answer(
        await call("POST", base(), mia, { name, drawing: null, ...extra }),
        201,
      ),
    );
  const patch = (
    type: Pick<AssetType, "id" | "version">,
    command: AssetTypeCommand | Record<string, unknown>,
    who = mia,
    site = home,
  ) =>
    call("PATCH", `${base(site)}/${type.id}`, who, {
      version: type.version,
      command,
    });
  const change = async (
    type: Pick<AssetType, "id" | "version">,
    command: AssetTypeCommand,
    who = mia,
  ): Promise<AssetTypeDetail> =>
    parseAssetTypeDetail(await answer(await patch(type, command, who), 200));

  it("starter types carry their default PMs, and five carry the frequent-check note", async () => {
    const types = (await list(pia)).types;
    const named = (name: string) =>
      types.find((t) => t.name === name) as AssetType;
    assert.deepEqual(
      named("Pump").defaultPms.map((p) => [
        p.title,
        p.interval_days,
        p.lead_days,
      ]),
      [
        ["Pump inspection", 30, 3],
        ["Pump yearly service", 365, 7],
      ],
    );
    assert.deepEqual(
      types
        .filter((t) => t.frequentCheck)
        .map((t) => t.name)
        .sort(),
      ["Boiler", "Compressor", "Crane or hoist", "Forklift", "Press"],
    );
    assert.equal(types.flatMap((t) => t.defaultPms).length, 58);
  });

  it("a company-level Manager or Admin adds, edits, moves and removes default PMs; site-level Manager and Admin and Planners are refused", async () => {
    let type = (await create("Parcel sorter")).type;
    assert.deepEqual(type.defaultPms, []);
    for (const [who, site] of [
      [sam, home],
      [pia, away],
    ] as const)
      assert.deepEqual(
        await answer(
          await patch(
            type,
            { kind: "add-default-pm", pm: sorterCheck },
            who,
            site,
          ),
          403,
        ),
        { error: "role_refused" },
      );

    let detail = await change(type, {
      kind: "add-default-pm",
      pm: {
        ...sorterCheck,
        title: "  Sorter inspection ",
        steps: [" Check the belt ", "", "Check the guards"],
      },
    });
    type = detail.type;
    const [added] = type.defaultPms;
    assert.ok(added);
    assert.deepEqual(
      { ...added, id: undefined },
      { ...sorterCheck, id: undefined },
    );
    assert.equal(detail.defaultPmsChanged?.by, "Mia Manager");

    detail = await change(
      type,
      {
        kind: "add-default-pm",
        pm: {
          title: "Sorter yearly service",
          interval_days: 365,
          lead_days: 7,
          steps: [],
        },
      },
      ada,
    );
    type = detail.type;
    const yearly = type.defaultPms[1];
    assert.ok(yearly);
    assert.notEqual(detail.defaultPmsChanged?.by, "Mia Manager");

    detail = await change(type, {
      kind: "edit-default-pm",
      defaultPmId: added.id,
      pm: { ...sorterCheck, interval_days: 28 },
    });
    type = detail.type;
    assert.equal(type.defaultPms[0]?.interval_days, 28);
    assert.equal(type.defaultPms[0]?.id, added.id);

    detail = await change(type, {
      kind: "move-default-pm",
      defaultPmId: added.id,
      direction: "down",
    });
    type = detail.type;
    assert.deepEqual(
      type.defaultPms.map((p) => p.id),
      [yearly.id, added.id],
    );
    // Moving the last one further down changes nothing.
    const still = await change(type, {
      kind: "move-default-pm",
      defaultPmId: added.id,
      direction: "down",
    });
    assert.equal(still.type.version, type.version);

    detail = await change(type, {
      kind: "remove-default-pm",
      defaultPmId: yearly.id,
    });
    type = detail.type;
    assert.deepEqual(
      type.defaultPms.map((p) => p.id),
      [added.id],
    );

    const activity = detail.activity.slice(0, 5);
    assert.deepEqual(
      activity.map((a) => a.action),
      [
        "remove-default-pm",
        "move-default-pm",
        "edit-default-pm",
        "add-default-pm",
        "add-default-pm",
      ],
    );
    assert.deepEqual(activity[1]?.before, {
      id: yearly.id,
      title: "Sorter yearly service",
      position: 2,
    });
    assert.deepEqual(activity[1]?.after, {
      id: yearly.id,
      title: "Sorter yearly service",
      position: 1,
    });
    const pick = (value: unknown, key: string) =>
      (value as Record<string, unknown> | null)?.[key];
    assert.equal(pick(activity[2]?.before, "interval_days"), 30);
    assert.equal(pick(activity[2]?.after, "interval_days"), 28);
    assert.equal(pick(activity[0]?.before, "title"), "Sorter yearly service");
    assert.equal(activity[0]?.after, null);
    assert.equal(activity[4]?.before, null);
    assert.equal(detail.defaultPmsChanged?.by, "Mia Manager");

    // Another change to the type leaves the list's last change as it was.
    const renamed = await change(
      type,
      { kind: "edit-type", name: "Parcel sorter 2", drawing: null },
      ada,
    );
    assert.deepEqual(renamed.defaultPmsChanged, detail.defaultPmsChanged);
  });

  it("answers each default PM problem on its field, in form order", async () => {
    let type = (await create("Validated sorter")).type;
    type = (await change(type, { kind: "add-default-pm", pm: sorterCheck }))
      .type;
    const problem = async (pm: Partial<DefaultPmInput>) =>
      answer(
        await patch(type, {
          kind: "add-default-pm",
          pm: { ...sorterCheck, ...pm },
        }),
        400,
      );
    const cases: Array<[Partial<DefaultPmInput>, string, string]> = [
      [{ title: "  " }, "pm.title", "pm_title_blank"],
      [{ title: "x".repeat(201) }, "pm.title", "pm_title_too_long"],
      [{ title: "SORTER INSPECTION" }, "pm.title", "pm_title_taken"],
      [
        { title: "Other", interval_days: 0, lead_days: 0 },
        "pm.interval_days",
        "interval_not_whole",
      ],
      [
        { title: "Other", interval_days: 1.5 },
        "pm.interval_days",
        "interval_not_whole",
      ],
      [
        { title: "Other", interval_days: 36_501 },
        "pm.interval_days",
        "interval_too_long",
      ],
      [{ title: "Other", lead_days: -1 }, "pm.lead_days", "lead_not_whole"],
      [{ title: "Other", lead_days: 30 }, "pm.lead_days", "lead_not_shorter"],
      [
        { title: "Other", steps: Array(201).fill("Check") },
        "pm.steps",
        "too_many_steps",
      ],
      [
        { title: "Other", steps: ["x".repeat(201)] },
        "pm.steps",
        "step_too_long",
      ],
    ];
    for (const [pm, field, code] of cases)
      assert.deepEqual(await problem(pm), {
        error: "invalid",
        field,
        problem: code,
      });
    // Title and lead both wrong: the title comes first.
    assert.deepEqual(await problem({ title: "", lead_days: 99 }), {
      error: "invalid",
      field: "pm.title",
      problem: "pm_title_blank",
    });
    // Its own title is not taken when it is edited.
    const [own] = type.defaultPms;
    type = (
      await change(type, {
        kind: "edit-default-pm",
        defaultPmId: own?.id as string,
        pm: { ...sorterCheck, title: "sorter INSPECTION" },
      })
    ).type;

    for (const command of [
      { kind: "add-default-pm", pm: { ...sorterCheck, crew: null } },
      { kind: "add-default-pm", pm: { ...sorterCheck, interval_days: "30" } },
      { kind: "add-default-pm", pm: { ...sorterCheck, steps: [1] } },
      { kind: "add-default-pm", pm: sorterCheck, extra: true },
      { kind: "move-default-pm", defaultPmId: randomUUID(), direction: "left" },
    ])
      assert.deepEqual(await answer(await patch(type, command), 400), {
        error: "bad_request",
      });
    for (const command of [
      { kind: "remove-default-pm", defaultPmId: randomUUID() },
      { kind: "remove-default-pm", defaultPmId: "d-1" },
      { kind: "edit-default-pm", defaultPmId: randomUUID(), pm: sorterCheck },
      { kind: "move-default-pm", defaultPmId: randomUUID(), direction: "up" },
    ])
      assert.deepEqual(await answer(await patch(type, command), 409), {
        error: "default_pm_not_found",
      });
  });

  it("refuses a change against an older version, and any change to an archived type's list", async () => {
    const type = (await create("Contested sorter")).type;
    await change(type, { kind: "add-default-pm", pm: sorterCheck }, ada);
    const conflict = (await answer(
      await patch(type, {
        kind: "add-default-pm",
        pm: { ...sorterCheck, title: "Other" },
      }),
      409,
    )) as { error: string; current: unknown };
    assert.equal(conflict.error, "version_conflict");
    const current = parseAssetTypeDetail(conflict.current);
    assert.deepEqual(
      current.type.defaultPms.map((p) => p.title),
      ["Sorter inspection"],
    );

    const archived = (await change(current.type, { kind: "archive" })).type;
    assert.deepEqual(
      await answer(
        await patch(archived, {
          kind: "remove-default-pm",
          defaultPmId: archived.defaultPms[0]?.id as string,
        }),
        409,
      ),
      { error: "archived" },
    );
  });

  it("a type copied from a starter type starts with no default PMs", async () => {
    const pump = (await list()).types.find(
      (t) => t.name === "Pump",
    ) as AssetType;
    assert.equal(pump.defaultPms.length, 2);
    const copy = await create("Dosing pump", { copyFromId: pump.id });
    assert.deepEqual(copy.type.defaultPms, []);
    assert.equal(copy.type.frequentCheck, false);
    assert.equal(copy.defaultPmsChanged, null);
  });
});
