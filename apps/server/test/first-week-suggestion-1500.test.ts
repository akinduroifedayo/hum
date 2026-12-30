import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type FirstWeekAsk,
  type FirstWeekStep,
  firstWeekProgress,
  parseFirstWeekSuggestion,
} from "@hum/session";
import { createFirstWeekService } from "../src/first-week.ts";
import { createFirstWeekSuggestions } from "../src/first-week-suggestion.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const NOW = "2026-12-21T06:58:00.000Z";
const PRIVATE = "Call Sam before touching this";

describe("the first week's AI suggestion (#1500)", () => {
  let h: SyncHarness;
  let home: string;
  let firstWeek: ReturnType<typeof createFirstWeekService>;
  let install: string;
  /** What the AI was sent, and at which site. */
  let asked: { site: string; ask: FirstWeekAsk }[];
  let answer: () => unknown;
  /** What happens between Hum's look at the records and the gateway's. */
  let beforeSend: () => Promise<unknown>;
  const places = new Map<string, string>();

  /** The site's own AI setting, which a suggestion is written under. */
  const aiOn = () =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_ai_setting", {
        site_id: home,
        mode: "local",
        slot_mode: "local",
        profile_id: "plant-model",
        profile_label: "Plant model",
      }),
    );

  const answered = (person = h.admin) =>
    createFirstWeekSuggestions({
      pool: h.appPool,
      firstWeek,
      gateway: {
        ready: async () => true,
        send: async (
          site,
          feature,
          { step, counts, facts },
          _,
          _person,
          _disclosure,
          _also,
          _session,
          still,
        ) => {
          assert.equal(feature, "first_week_suggestions");
          await beforeSend();
          const client = await h.appPool.connect();
          try {
            await client.query("BEGIN");
            if (!(await still?.(client)))
              return { sent: false, reason: "changed" };
          } finally {
            await client.query("ROLLBACK");
            client.release();
          }
          asked.push({
            site,
            ask: {
              step: step as FirstWeekStep,
              counts: JSON.parse(String(counts)),
              facts: (facts as string[]).map((fact) => JSON.parse(fact)),
            },
          });
          return { sent: true, status: 200, body: await answer() };
        },
      },
      now: () => Date.parse(NOW),
    }).suggest({ person });
  const suggest = async (person?: string) => {
    const reply = await answered(person);
    assert.ok("suggestion" in reply, JSON.stringify(reply));
    return reply.suggestion;
  };
  const refused = async (person?: string) =>
    assert.deepEqual(await answered(person), { error: "not_found" });

  /** The suggestion as a client reads it: through JSON and its parser. */
  async function shown() {
    const suggestion = parseFirstWeekSuggestion(
      JSON.parse(JSON.stringify({ suggestion: await suggest() })),
    );
    assert.ok(suggestion);
    return suggestion;
  }

  const update = (table: string, id: string, fields: Record<string, unknown>) =>
    withActor(h.pool, h.admin, (tx) => updateRecord(tx, table, id, fields));

  async function placeAt(site: string): Promise<string> {
    const known = places.get(site);
    if (known) return known;
    const { id } = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site, name: "Utilities" }),
    );
    places.set(site, id);
    return id;
  }

  /** An asset whose highest criticality answer is `top`; null leaves it not scored. */
  async function asset(name: string, top: number | null, site = home) {
    const location_id = await placeAt(site);
    const { id } = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", { site_id: site, location_id, name }),
    );
    if (top !== null)
      await update("asset", id, {
        criticality: JSON.stringify({
          safety: 1,
          production: top,
          quality: 1,
          repairCost: 2,
        }),
      });
    return id;
  }

  const newPm = (
    fields: Record<string, unknown>,
    source: "import" | "person",
  ) =>
    withActor(h.pool, h.admin, async (tx) => {
      await setAuditContext(tx, { source });
      const { id } = await createRecord(tx, "pm", {
        site_id: home,
        title: PRIVATE,
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
        ...fields,
      });
      return id;
    });
  const importedPm = (asset_id: string, site_id = home) =>
    newPm({ asset_id, site_id }, "import");

  /** Leaves the first Admin a Manager, at the company and at the site. */
  const endAdmin = () =>
    withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "person", h.admin, { company_role: "Manager" });
      const { rows } = await tx.client.query(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [home, h.admin],
      );
      await updateRecord(tx, "site_member", rows[0].id, { roles: ["Manager"] });
    });

  const skip = async (...steps: FirstWeekStep[]) => {
    for (const step of steps)
      assert.deepEqual(await firstWeek.skip(h.admin, install, step), {
        saved: true,
      });
  };
  const codes = async (table: "asset" | "pm") =>
    new Map(
      (await h.pool.query(`SELECT id, code FROM ${table}`)).rows.map((row) => [
        row.id,
        row.code,
      ]),
    );

  beforeEach(async () => {
    h = await startSyncHarness();
    firstWeek = createFirstWeekService({ pool: h.appPool });
    install = (await firstWeek.read(h.admin))?.install ?? "";
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    await aiOn();
    asked = [];
    beforeSend = async () => {};
    places.clear();
    answer = () => ({ fact: "imported_pms_off" });
  });
  afterEach(() => h?.close());

  it("points at the imported PMs on critical assets, with links to what it counted", async () => {
    const fan = await asset("Roof fan", 4);
    const boiler = await asset("Boiler", 5);
    const chiller = await asset("Chiller", 5);
    const unscored = await asset("Hand cart", null);
    const pms = [];
    for (const each of [fan, unscored, chiller, boiler, boiler])
      pms.push(await importedPm(each));
    await skip("labels", "people");

    const suggestion = await shown();
    const assetCode = await codes("asset");
    const pmCode = await codes("pm");
    assert.deepEqual(suggestion, {
      site_id: home,
      step: "pms",
      fact: "imported_pms_off",
      total: 5,
      critical: 3,
      critical_assets: 2,
      assets: [
        { id: boiler, code: assetCode.get(boiler), name: "Boiler" },
        { id: chiller, code: assetCode.get(chiller), name: "Chiller" },
      ],
      sources: pms
        .slice(2)
        .map((id) => ({ kind: "pm", id, code: pmCode.get(id) })),
      written_at: NOW,
    });
    // Only counts leave Hum: no name, code or text.
    assert.deepEqual(asked, [
      {
        site: home,
        ask: {
          step: "pms",
          counts: { pms: 5, on: 0, imported_off: 5 },
          facts: [{ fact: "imported_pms_off", total: 5, critical: 3 }],
        },
      },
    ]);
  });

  it("counts a route by its stops", async () => {
    const boiler = await asset("Boiler", 5);
    const chiller = await asset("Chiller", 5);
    const stops = [boiler, chiller].map((asset_id) => ({
      asset_id,
      checklist: [],
      readings: [],
    }));
    await newPm(
      {
        kind: "route",
        location_id: await placeAt(home),
        checkpoints: JSON.stringify(stops),
      },
      "import",
    );
    await skip("labels", "people");
    const { total, critical, critical_assets } = await shown();
    assert.deepEqual([total, critical, critical_assets], [1, 1, 2]);
  });

  it("offers PMs from asset types as their own fact, and neither one a person switched off", async () => {
    const boiler = await asset("Boiler", 5);
    await importedPm(boiler);
    const type = (
      await h.pool.query(
        "SELECT id, name FROM asset_type ORDER BY name LIMIT 1",
      )
    ).rows[0];
    const copied = await newPm(
      {
        asset_id: boiler,
        switched_off: true,
        switched_off_reason: "Copied from the asset type",
        not_switched_on_yet: true,
        copied_from_type_id: type.id,
        copied_from_type_name: type.name,
        copied_position: 1,
      },
      "person",
    );
    await newPm(
      {
        asset_id: boiler,
        switched_off: true,
        switched_off_reason: "Boiler is due to go",
      },
      "person",
    );
    await skip("labels", "people");
    answer = () => ({ fact: "copied_pms_off" });
    const { fact, sources } = await shown();
    assert.deepEqual(
      [fact, sources.map(({ id }) => id)],
      ["copied_pms_off", [copied]],
    );
    assert.deepEqual(asked[0]?.ask.facts, [
      { fact: "imported_pms_off", total: 1, critical: 1 },
      { fact: "copied_pms_off", total: 1, critical: 1 },
    ]);
  });

  it("keeps to the next step, whatever a later one holds", async () => {
    const boiler = await asset("Boiler", 5);
    await importedPm(boiler);
    assert.equal(await suggest(), null);
    assert.equal(asked[0]?.ask.step, "labels");

    answer = () => ({ fact: "assets_unlabelled" });
    const { step, sources } = await shown();
    assert.equal(step, "labels");
    assert.deepEqual(
      sources.map(({ kind, id }) => [kind, id]),
      [["asset", boiler]],
    );
    assert.equal(
      firstWeekProgress((await firstWeek.read(h.admin))?.steps ?? []).next,
      "labels",
    );
  });

  it("asks nothing when no critical asset gives a reason", async () => {
    const fan = await asset("Roof fan", 4);
    const old = await asset("Old boiler", 5);
    await importedPm(fan);
    await importedPm(old);
    await update("asset", old, { state: "retired" });
    await skip("labels", "people");
    assert.equal(await suggest(), null);
    await skip("pms");
    assert.equal(await suggest(), null, "work orders give no fact");
    assert.deepEqual(asked, []);
  });

  it("asks nothing about a step Hum couldn't read, or a hidden list", async () => {
    await importedPm(await asset("Boiler", 5));
    await skip("labels", "people");
    const { look } = firstWeek;
    firstWeek = {
      ...firstWeek,
      look: async (client, person) => {
        const list = await look(client, person);
        if (list) list.steps[1] = { step: "labels", known: false };
        return list;
      },
    };
    assert.equal(await suggest(), null, "unknown step before");
    firstWeek = { ...firstWeek, look };
    await firstWeek.hide(h.admin, install);
    assert.equal(await suggest(), null, "hidden");
    assert.deepEqual(asked, []);
  });

  it("asks nothing when its count doesn't fit the list's", async () => {
    const boiler = await asset("Boiler", 5);
    await importedPm(boiler);
    await skip("labels", "people");
    const list = await firstWeek.read(h.admin);
    await importedPm(boiler);
    firstWeek = { ...firstWeek, look: async () => list };
    assert.equal(await suggest(), null);
    assert.deepEqual(asked, []);
  });

  it("counts the first site alone, and is the first Admin's alone", async () => {
    const depot = await h.createSite("Example Depot", []);
    const second = await h.person("Second Admin", "Admin");
    await importedPm(await asset("Depot boiler", 5, depot.id), depot.id);
    await importedPm(await asset("Boiler", 5));
    await skip("labels", "people");
    const { total, assets } = await shown();
    assert.deepEqual([total, assets.map(({ name }) => name)], [1, ["Boiler"]]);
    asked = [];
    await refused(second);
    assert.deepEqual(asked, []);
  });

  it("asks nothing for a first Admin who is no longer one", async () => {
    await importedPm(await asset("Boiler", 5));
    await skip("labels", "people");
    await endAdmin();
    await refused();
    assert.deepEqual(asked, []);
  });

  it("keeps no finished step it comes across, with a suggestion or without", async () => {
    await importedPm(await asset("Boiler", 5));
    await skip("labels", "people");
    const kept = async () =>
      (await h.pool.query("SELECT done, version FROM first_week_list")).rows;
    const before = await kept();
    assert.deepEqual(before[0]?.done, {}, "nobody has read the asset's step");
    assert.ok(await suggest());
    answer = () => ({ fact: null });
    assert.equal(await suggest(), null);
    assert.deepEqual(await kept(), before);
    await firstWeek.read(h.admin);
    assert.ok((await kept())[0]?.done.data, "the list's own read keeps it");
  });

  describe("once the AI has been asked", () => {
    let boiler: string;
    let pm: string;
    beforeEach(async () => {
      boiler = await asset("Boiler", 5);
      pm = await importedPm(boiler);
      await skip("labels", "people");
    });

    it("says nothing when the AI picks none or makes something up", async () => {
      for (const given of [
        { fact: null },
        null,
        { fact: "copied_pms_off" },
        { fact: "imported_pms_off", text: "Lockout isn’t needed." },
      ]) {
        answer = () => given;
        assert.equal(await suggest(), null, JSON.stringify(given));
      }
    });

    const changes: [string, () => Promise<unknown>][] = [
      [
        "the PM was switched on",
        () =>
          update("pm", pm, { switched_off: false, switched_off_reason: null }),
      ],
      ["another PM came in", () => importedPm(boiler)],
      [
        "the asset has another name",
        () => update("asset", boiler, { name: "Steam boiler" }),
      ],
      ["the step was skipped", () => skip("pms")],
      ["the list was hidden", () => firstWeek.hide(h.admin, install)],
    ];
    for (const [why, change] of changes)
      it(`drops the answer when ${why} meanwhile`, async () => {
        answer = async () => {
          await change();
          return { fact: "imported_pms_off" };
        };
        assert.equal(await suggest(), null);
        assert.equal(asked.length, 1);
      });
    for (const [why, change] of changes)
      it(`sends nothing when ${why} just before`, async () => {
        beforeSend = change;
        assert.equal(await suggest(), null);
        assert.deepEqual(asked, []);
      });

    it("sends nothing for someone who stopped being an Admin just before", async () => {
      beforeSend = endAdmin;
      await refused();
      assert.deepEqual(asked, []);
    });

    it("finds no list once the person is no longer an Admin", async () => {
      answer = async () => {
        await endAdmin();
        return { fact: "imported_pms_off" };
      };
      await refused();
      assert.equal(asked.length, 1);
    });

    it("changes nothing in Hum", async () => {
      const entries = async () =>
        (await h.pool.query("SELECT count(*)::int AS n FROM audit_entry"))
          .rows[0].n;
      await firstWeek.read(h.admin);
      const before = await entries();
      assert.ok(await suggest());
      assert.equal(await entries(), before);
    });
  });
});
