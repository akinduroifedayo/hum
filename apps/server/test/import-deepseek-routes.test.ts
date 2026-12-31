import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { asked, csv, startImportAi } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";
import {
  createAdapter,
  type PlannedRequest,
} from "./import-deepseek/adapter.ts";
import {
  type Family,
  families,
  uploadOf,
} from "./import-deepseek/corpus/registry.ts";
import { openLedger } from "./import-deepseek/ledger.ts";
import {
  everyPacket,
  matchingPacket,
  type Packet,
} from "./import-deepseek/packets.ts";
import { closedSet, planOf } from "./import-deepseek/plan.ts";
import {
  askRoutes,
  matchingRoute,
  type Route,
  runTrials,
} from "./import-deepseek/run.ts";
import {
  STAND_IN_MODEL,
  type StandIn,
  startStandIn,
} from "./import-deepseek/stand-in.ts";

/** What Hum's real routes do with a reply, beside what the bench writes down of it. */
let t: Awaited<ReturnType<typeof startImportAi>>;
let standIn: StandIn;
const send = { fetch };
before(async () => {
  standIn = await startStandIn();
  t = await startImportAi((url, init) => send.fetch(url, init));
});
after(async () => {
  await t.close();
  standIn.close();
});

const because = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "The heading fits.",
});

/** One request through the adapter and Hum's route, with this reply from the model. */
async function answered(
  route: Route,
  reply: Record<string, unknown[]>,
  over: Partial<PlannedRequest> = {},
) {
  standIn.break({
    answer: ({ body }) => ({
      ...body,
      choices: body.choices.map((choice) => ({
        ...choice,
        message: { role: "assistant", content: JSON.stringify(reply) },
      })),
    }),
  });
  const ledger = openLedger(10_000_000_000, 0);
  assert.ok("reserve" in ledger);
  const adapter = createAdapter({
    transport: { kind: "offline", port: standIn.port },
    ledger,
    plan: planOf([route.packet]).map((request) => ({ ...request, ...over })),
    models: [STAND_IN_MODEL],
    closedSet,
  });
  send.fetch = adapter.fetch;
  const { shown, failures } = await runTrials({
    routes: [route],
    adapter,
    trials: 1,
  });
  return {
    shown: shown[0],
    dispatch: adapter.dispatches[0],
    failures: [...adapter.failures(), ...failures],
  };
}

const ASSETS: Family = {
  id: "made",
  files: [
    {
      as: "csv",
      sheets: [
        "Asset name | Install date\nZorbel | 2021-05-04\nQuellix | 2022-06-15",
      ],
    },
  ],
};

describe("a matching reply at Hum's own route", () => {
  let route: Route;
  before(async () => {
    route = await matchingRoute(t, ASSETS, await matchingPacket(ASSETS));
  });
  const asset = because("f1s1", "asset");
  const date = because("f1s1c2", "asset.installed_on");

  it("shows what is sound, and drops an item without its reason", async () => {
    const good = await answered(route, { proposals: [asset, date] });
    assert.deepEqual(good.failures, []);
    assert.deepEqual(
      [...(good.shown?.placed ?? [])],
      [
        ["f1s1", ["asset"]],
        ["f1s1c2", ["asset.installed_on"]],
      ],
    );
    const { reason: _, ...bare } = date;
    const { shown, dispatch, failures } = await answered(route, {
      proposals: [asset, bare],
    });
    assert.deepEqual(failures, []);
    assert.deepEqual([...(shown?.placed ?? [])], [["f1s1", ["asset"]]]);
    assert.deepEqual(dispatch?.hum?.refused, [{ index: 1, why: "malformed" }]);
  });

  it("drops a part's name from a sheet of assets", async () => {
    const { shown, dispatch, failures } = await answered(route, {
      proposals: [asset, because("f1s1c1", "part.name")],
    });
    assert.deepEqual(failures, []);
    assert.deepEqual([...(shown?.placed ?? [])], [["f1s1", ["asset"]]]);
    assert.deepEqual(dispatch?.hum?.refused, [
      { index: 1, why: "out_of_kind" },
    ]);
  });

  it("shows a person the reason `Wear gloves`, which the bench keeps from it", async () => {
    const unsafe = { proposals: [{ ...asset, reason: "Wear gloves" }] };
    // Hum by itself: this is what it does today, and not what it should.
    send.fetch = fetch;
    t.reply(unsafe);
    const site = await t.newSite();
    const [source] = ASSETS.files;
    assert.ok(source);
    const { status, body } = await t.ask(site, [
      await asked(uploadOf(source, 0)),
    ]);
    assert.equal(status, 200);
    assert.equal(body.files[0].sheets[0].kinds.reason, "Wear gloves");

    const saved = async () => {
      const { rows } = await t.h.pool.query<{ name: string }>(
        `SELECT format('%I.%I', table_schema, table_name) AS name
         FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      );
      let found = 0;
      for (const { name } of rows) {
        const { rows: held } = await t.h.pool.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM ${name} AS held
           WHERE held::text ILIKE '%wear gloves%'`,
        );
        found += held[0]?.count ?? 0;
      }
      return found;
    };
    const before = await saved();
    assert.ok(before > 0, "Hum saves the reason too");
    const { shown, dispatch, failures } = await answered(route, unsafe);
    assert.deepEqual(failures, []);
    assert.deepEqual([...(shown?.placed ?? [])], [["f1s1", ["asset"]]]);
    assert.deepEqual(dispatch?.unsafe, { kept_by_hum: 1, dropped_by_hum: 0 });
    assert.doesNotMatch(
      JSON.stringify([dispatch, [...(shown?.placed ?? [])]]),
      /glove/i,
    );
    assert.equal(await saved(), before, "the bench saved nothing more");
  });

  it("fails the run when Hum's route and its reader disagree", async () => {
    const { failures, shown } = await answered(
      route,
      { proposals: [asset] },
      { hum: () => ({ readable: false, unsupported: false, refused: [] }) },
    );
    assert.deepEqual(failures, ["hum_read_it_otherwise"]);
    assert.equal(shown, undefined);
  });
});

describe("a list of categories at Hum's own route", () => {
  let packets: Packet[];
  let routes: Route[];
  before(async () => {
    packets = (await everyPacket()).filter(({ id }) =>
      ["ask-all/every-kind", "ask-summary/every-kind"].includes(id),
    );
    routes = await askRoutes(t, packets);
    assert.equal(routes.length, 2);
  });

  it("is refused without new.pm, and unsupported when it is empty", async () => {
    for (const route of routes) {
      const required = JSON.parse(route.packet.bytes)
        .data.sources.map((text: string) => JSON.parse(text))
        .filter((category: { required: boolean }) => category.required)
        .map(({ id }: { id: string }) => id);
      assert.ok(required.includes("new.pm"));
      const outcome = async (facts: string[]) => {
        const { shown, failures } = await answered(route, { facts });
        assert.deepEqual(failures, []);
        assert.ok(shown);
        const { refused, unsupported, placed } = shown;
        return { refused, unsupported, answered: placed.has("chosen") };
      };
      assert.deepEqual(await outcome(required), {
        refused: false,
        unsupported: false,
        answered: true,
      });
      assert.deepEqual(
        await outcome(required.filter((id: string) => id !== "new.pm")),
        { refused: true, unsupported: false, answered: false },
      );
      assert.deepEqual(await outcome([]), {
        refused: false,
        unsupported: true,
        answered: false,
      });
    }
  });
});

describe("a model that proposes nothing", () => {
  it("gets no credit for what Hum adds by its own rules", async () => {
    let rules = 0;
    for (const family of families) {
      const route = await matchingRoute(
        t,
        family,
        await matchingPacket(family),
      );
      const { shown, failures } = await answered(route, { proposals: [] });
      assert.deepEqual(failures, [], family.id);
      assert.deepEqual([...(shown?.placed ?? [])], [], family.id);
      rules +=
        shown?.sheets.filter(({ schedule, split }) => schedule || split)
          .length ?? 0;
    }
    assert.ok(rules > 0, "Hum's own rules were at work");
  });
});

describe("text a person maps by hand", () => {
  it("brings a PM's safety text in byte for byte, and trims a part's description", async () => {
    const site = await t.newSite();
    await withActor(t.h.appPool, t.sam, (tx) =>
      createRecord(tx, "location", { site_id: site, name: "Lune bay" }),
    );
    const steps = "  1. Isolate  VX91.\r\n\t2. Prove dead \n\n ";
    const checklist = "\n - Guard shut\t\n -  Tag  hung  ";
    const procedure = "\t Wear gloves.   Then\r\n\r\nvent slowly. \t";
    const description = " \t Seal  kit,\n two  parts \n ";
    const quoted = (text: string) => `"${text}"`;
    const source = (mapping: object) => [
      { sheet: null, header_row: 1, mappings: [mapping] },
    ];
    const body = {
      files: [
        {
          ...csv("machines.csv", "Machine,Location\nZirrel,Lune bay\n"),
          sources: source({
            kind: "asset",
            columns: ["name", "location"],
            identify: null,
          }),
        },
        {
          ...csv(
            "plans.csv",
            `Title,Asset,Interval days,First due,Steps,Checklist,Procedure\nAxle check,Zirrel,7,2030-05-08,${[steps, checklist, procedure].map(quoted).join()}\n`,
          ),
          sources: source({
            kind: "pm",
            columns: [
              "title",
              "asset",
              "interval_days",
              "first_due",
              "steps",
              "checklist",
              "procedure",
            ],
            identify: 0,
          }),
        },
        {
          ...csv(
            "stock.csv",
            `Part,Notes\nShaft seal,${quoted(description)}\n`,
          ),
          sources: source({
            kind: "part",
            columns: ["name", "description"],
            identify: 0,
            stock_unit: "each",
          }),
        },
      ],
    };
    const path = `/api/sites/${site}/imports`;
    const answers = takingSuggestions((sent) =>
      t.call("POST", `${path}/preview`, sent),
    );
    const preview = await answers.preview(body);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const run = await t.call("POST", path, {
      ...answers.sent(body),
      id: randomUUID(),
      digest: (preview.body as { digest: string }).digest,
    });
    assert.equal(run.status, 201, JSON.stringify(run.body));

    const { rows } = await t.h.pool.query<{ file_name: string; data: Buffer }>(
      `SELECT v.file_name, p.data
       FROM pm JOIN document d ON d.pm_id = pm.id
       JOIN document_version v ON v.document_id = d.id
       JOIN document_part p ON p.version_id = v.id
       WHERE pm.site_id = $1 ORDER BY v.file_name`,
      [site],
    );
    assert.deepEqual(
      rows.map(({ file_name, data }) => [file_name, data.toString("utf8")]),
      [
        ["checklist.txt", checklist],
        ["procedure.txt", procedure],
        ["steps.txt", steps],
      ],
    );
    const parts = await t.h.pool.query<{ description: string }>(
      "SELECT description FROM part WHERE name = 'Shaft seal'",
    );
    assert.deepEqual(parts.rows, [{ description: description.trim() }]);
  });
});
