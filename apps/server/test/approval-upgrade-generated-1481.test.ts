import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
} from "@hum/db";
import { type ApprovalRule, approvalRuleMatches } from "@hum/session";
import {
  asReadAll,
  createApprovalRulesService,
  rulesNow,
} from "../src/approval-rules.ts";
import {
  APPROVAL_UPGRADE_ACTOR,
  holdWorkFromBefore,
} from "../src/approval-upgrade.ts";
import { ruledWorkOf } from "../src/work-order-approvals.ts";
import { applyWorkOrderUpdate, insertWorkOrder } from "../src/work-orders.ts";
import { h, id, input, writeAs } from "./approval-harness.ts";

// The same made-up history at two sites: one whose Hum asked all along, and
// one whose Hum asked nobody until the upgrade (#1481). Both must end up
// holding the same work, but for the kinds of difference counted below.
// HUM_HISTORIES and HUM_SEED run more of them.

const HISTORIES = Number(process.env.HUM_HISTORIES ?? 60);
const SEED = Number(process.env.HUM_SEED ?? 1481);
const STEPS = 14;

/** Mulberry32: the same seed gives the same histories. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface Mill {
  site: string;
  asksAllAlong: boolean;
  locations: string[];
  assets: string[];
  rules: string[];
  orders: string[];
}

const COSTS = [null, 2000, 4000, 5200, 7000];
const TYPES = ["corrective", "inspection", "safety"];
type Work = {
  estimated_cost: number | null;
  work_type: string;
  asset: number;
};
const service = () => createApprovalRulesService({ pool: h.appPool });

async function mill(name: string, asksAllAlong: boolean): Promise<Mill> {
  const { id: site } = await h.createSite(name, []);
  return writeAs(h.admin, async (tx) => {
    for (const who of ["Manager", "Supervisor", "Planner"] as const)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles: [who],
      });
    const place = async (table: string, fields: object) =>
      (
        await createRecord<RecordFields>(tx, table, {
          site_id: site,
          ...fields,
        })
      ).id;
    const locations: string[] = [];
    for (const name of ["Hall", "Line", "Store"])
      locations.push(await place("location", { name }));
    const assets: string[] = [];
    for (const [i, name] of ["Press", "Pump", "Motor"].entries())
      assets.push(
        await place("asset", { name, location_id: locations[i % 2] }),
      );
    return { site, asksAllAlong, locations, assets, rules: [], orders: [] };
  });
}

const fieldsOf = (
  at: Mill,
  work: Partial<Work>,
  places: (string | null)[],
) => ({
  ...("estimated_cost" in work && { estimated_cost: work.estimated_cost }),
  ...("work_type" in work && { work_type: work.work_type }),
  ...(work.asset !== undefined && {
    asset_id: at.assets[work.asset],
    location_id: places[work.asset],
  }),
});

async function assetPlaces(tx: ActorTx, at: Mill) {
  const { rows } = await tx.client.query<{ id: string; location_id: string }>(
    "SELECT id, location_id FROM asset WHERE id = ANY ($1::uuid[])",
    [at.assets],
  );
  return at.assets.map(
    (asset) => rows.find((row) => row.id === asset)?.location_id ?? null,
  );
}

const made = (at: Mill, work: Work, imported: boolean) =>
  writeAs(id("Planner"), async (tx) => {
    if (imported) await setAuditContext(tx, { source: "import" });
    const places = await assetPlaces(tx, at);
    const { estimated_cost, ...rest } = fieldsOf(at, work, places);
    const { id: order } = at.asksAllAlong
      ? await insertWorkOrder(tx, id("Planner"), at.site, {
          ...input(rest),
        } as Parameters<typeof insertWorkOrder>[3])
      : await createRecord<RecordFields>(tx, "work_order", {
          site_id: at.site,
          title: "Replace press seal",
          urgency: "normal",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(),
          ...rest,
        });
    at.orders.push(order);
    if (estimated_cost != null) await write(tx, at, order, { estimated_cost });
  });

/** An edit as each Hum makes it: the older one writes the same row and asks nobody. */
async function write(
  tx: ActorTx,
  at: Mill,
  order: string,
  changes: Record<string, unknown>,
) {
  if (!at.asksAllAlong) await updateRecord(tx, "work_order", order, changes);
  else {
    const saved = await applyWorkOrderUpdate(
      tx,
      id("Planner"),
      order,
      changes as Parameters<typeof applyWorkOrderUpdate>[3],
    );
    assert.ok("row" in saved, JSON.stringify(saved));
  }
}

const view = async (sent: Promise<unknown>) => {
  const answer = await sent;
  assert.ok(
    typeof answer === "object" && answer !== null && "rules" in answer,
    JSON.stringify(answer),
  );
  return answer as { rules: ApprovalRule[] };
};

/** One step, the same at every mill. */
async function step(mills: readonly Mill[], next: () => number) {
  const pick = <T>(from: readonly T[]) =>
    from[Math.floor(next() * from.length)] as T;
  const roll = next();
  const [first] = mills;
  if (!first) return "";
  if (roll < 0.14 && first.orders.length < 3) {
    const work = {
      estimated_cost: pick(COSTS),
      work_type: pick(TYPES),
      asset: pick([0, 1, 2]),
    };
    const imported = next() < 0.3;
    for (const at of mills) await made(at, work, imported);
    return `make ${JSON.stringify(work)}${imported ? " imported" : ""}`;
  }
  if (roll < 0.5 && first.orders.length > 0) {
    const which = Math.floor(next() * first.orders.length);
    const changes: Partial<Work> = pick([
      { estimated_cost: pick(COSTS) },
      { estimated_cost: pick(COSTS) },
      { work_type: pick(TYPES) },
    ]);
    const imported = next() < 0.1;
    for (const at of mills)
      await writeAs(id("Planner"), async (tx) => {
        if (imported) await setAuditContext(tx, { source: "import" });
        await write(
          tx,
          at,
          at.orders[which] ?? "",
          fieldsOf(at, changes, await assetPlaces(tx, at)),
        );
      });
    return `edit ${which} ${JSON.stringify(changes)}${imported ? " imported" : ""}`;
  }
  if (roll < 0.58) {
    const [under, moved] = [pick([0, 1, 2, null]), pick([0, 1, 2])];
    if (under === moved) return "";
    const table = pick(["asset", "location"] as const);
    let done = "";
    for (const at of mills) {
      const places = table === "asset" ? at.assets : at.locations;
      done = await writeAs(h.admin, (tx) =>
        updateRecord(tx, table, places[moved] ?? "", {
          parent_id: under === null ? null : places[under],
        }),
      ).then(
        () => `${table} ${moved} under ${under}`,
        (err: Error) => `${table} not moved: ${err.message}`,
      );
    }
    return done;
  }
  const conditions = {
    work_type: pick([null, null, ...TYPES]),
    cost_over: pick([null, 2500, 2500, 5000]),
    place: pick([
      null,
      null,
      ["asset", 0],
      ["location", 0],
      ["location", 1],
    ] as const),
  };
  const bodyAt = (at: Mill, name: string, approver: "Manager" | "Planner") => ({
    name,
    work_type: conditions.work_type,
    cost_over: conditions.cost_over,
    asset_id:
      conditions.place?.[0] === "asset" ? at.assets[conditions.place[1]] : null,
    location_id:
      conditions.place?.[0] === "location"
        ? at.locations[conditions.place[1]]
        : null,
    approver_person_id: id(approver),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
  });
  if (roll < 0.72 && first.rules.length < 3) {
    const above = next() < 0.5;
    for (const at of mills) {
      const { rules } = await view(
        service().add(h.admin, at.site, {
          ...bodyAt(at, "Rule", "Manager"),
          above: above
            ? ((await rulesNow(h.pool, at.site))[0]?.id ?? null)
            : null,
        }),
      );
      const known = new Set(at.rules);
      at.rules.push(rules.find((rule) => !known.has(rule.id))?.id ?? "");
    }
    return `rule ${first.rules.length - 1} ${JSON.stringify(conditions)} ${above ? "first" : "last"}`;
  }
  if (roll < 0.76) {
    const off = next() < 0.5;
    for (const at of mills) {
      if (off) await view(service().setOn(h.admin, at.site, { on: false }));
      await view(service().setOn(h.admin, at.site, { on: true }));
    }
    return off ? "site off and on" : "site on again";
  }
  if (first.rules.length === 0) return "";
  const which = Math.floor(next() * first.rules.length);
  const kind = pick([
    "toggle",
    "toggle",
    "off",
    "limit",
    "limit",
    "words",
    "move",
    "remove",
  ]);
  for (const at of mills) {
    const rule = at.rules[which] ?? "";
    const now = (await rulesNow(h.pool, at.site)).find((r) => r.id === rule);
    if (!now) continue;
    if (kind === "toggle" || kind === "off")
      await view(
        service().setEnabled(h.admin, at.site, rule, { enabled: false }),
      );
    if (kind === "toggle")
      await view(
        service().setEnabled(h.admin, at.site, rule, { enabled: true }),
      );
    if (kind === "limit")
      await view(
        service().save(h.admin, at.site, rule, {
          ...bodyAt(at, now.name, "Manager"),
          version: now.version,
        }),
      );
    if (kind === "words")
      await view(
        service().save(h.admin, at.site, rule, {
          ...bodyAt(at, `${now.name}.`, "Planner"),
          work_type: now.work_type,
          cost_over: now.cost_over,
          asset_id: now.place?.kind === "asset" ? now.place.id : null,
          location_id: now.place?.kind === "location" ? now.place.id : null,
          version: now.version,
        }),
      );
    if (kind === "move") {
      const from = (await rulesNow(h.pool, at.site)).map((r) => r.id);
      await view(
        service().reorder(h.admin, at.site, { from, to: from.toReversed() }),
      );
    }
    if (kind === "remove") await view(service().remove(h.admin, at.site, rule));
  }
  return `rule ${which} ${kind} ${kind === "limit" ? JSON.stringify(conditions) : ""}`;
}

/** The rule each order waits under, by its place in the mill's own list; -1 for none. */
async function waits(at: Mill) {
  const { rows } = await h.pool.query<{
    work_order_id: string;
    rule_id: string;
  }>(
    `SELECT work_order_id, rule_id FROM work_order_approval
     WHERE state = 'waiting' AND work_order_id = ANY ($1::uuid[])`,
    [at.orders],
  );
  return at.orders.map((order) =>
    at.rules.indexOf(
      rows.find((row) => row.work_order_id === order)?.rule_id ?? "",
    ),
  );
}

/** Which of the mill's rules match each order now. */
async function matching(at: Mill) {
  const { rows } = await h.pool.query(
    "SELECT * FROM work_order WHERE id = ANY ($1::uuid[])",
    [at.orders],
  );
  const works = await asReadAll(
    h.pool,
    at.site,
    at.orders.map((order) =>
      ruledWorkOf(rows.find((row) => row.id === order) ?? {}),
    ),
  );
  const rules = (await rulesNow(h.pool, at.site)).filter((r) => r.enabled);
  return works.map((work) =>
    rules
      .filter((rule) => approvalRuleMatches(rule, work))
      .map((rule) => at.rules.indexOf(rule.id)),
  );
}

it(`holds what Hum would have held had it asked all along, over ${HISTORIES} histories`, async () => {
  const next = random(SEED);
  const count = {
    orders: 0,
    "both wait under the same rule": 0,
    "neither waits": 0,
    "it no longer matches the rule that asked": 0,
    "the rule that asked is off, and another that applied is on": 0,
    "both wait, under another rule": 0,
  };
  const mills = [
    await mill("Asked All Along", true),
    await mill("Asked Nobody", false),
  ] as const;
  for (let n = 0; n < HISTORIES; n += 1) {
    const story: string[] = [];
    for (const at of mills) {
      at.orders = [];
      at.rules = [];
      await view(service().setOn(h.admin, at.site, { on: true }));
    }
    for (let i = 0; i < STEPS; i += 1) story.push(await step(mills, next));
    const { unknown } = await holdWorkFromBefore(h.appPool);
    assert.deepEqual(unknown, []);
    assert.equal((await holdWorkFromBefore(h.appPool)).held, 0, "a second run");
    const { rows } = await h.pool.query(
      `SELECT 1 FROM work_order_approval WHERE created_by = $1 AND work_order_id = ANY ($2::uuid[])`,
      [APPROVAL_UPGRADE_ACTOR, mills[0].orders],
    );
    assert.equal(rows.length, 0, `it asked again where Hum already had: ${n}`);
    const [all, upgraded] = [await waits(mills[0]), await waits(mills[1])];
    const now = await matching(mills[1]);
    for (const [i, asked] of all.entries()) {
      const held = upgraded[i] ?? -1;
      const where = `history ${n}, order ${i}: asked all along ${asked}, upgraded ${held}, matching ${now[i]}\n${story.filter(Boolean).join("\n")}`;
      count.orders += 1;
      if (held >= 0) assert.ok(now[i]?.includes(held), where);
      if (asked === held)
        count[asked < 0 ? "neither waits" : "both wait under the same rule"] +=
          1;
      else if (held < 0) {
        assert.ok(!now[i]?.includes(asked), where);
        count["it no longer matches the rule that asked"] += 1;
      } else if (asked < 0) {
        const { rows: ended } = await h.pool.query(
          `SELECT 1 FROM work_order_approval WHERE work_order_id = $1 AND state = 'ended'
             AND end_cause IN ('rule_off', 'rule_removed', 'site_off')`,
          [mills[0].orders[i]],
        );
        assert.ok(ended.length > 0, where);
        count["the rule that asked is off, and another that applied is on"] +=
          1;
      } else count["both wait, under another rule"] += 1;
    }
    for (const at of mills)
      for (const rule of await rulesNow(h.pool, at.site))
        await view(service().remove(h.admin, at.site, rule.id));
  }
  console.log(JSON.stringify(count));
  assert.ok(count["both wait under the same rule"] > HISTORIES / 10);
});
