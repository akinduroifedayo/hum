import assert from "node:assert/strict";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AutomationRuleInput,
  auditSources,
  type Role,
} from "@hum/session";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import { callHeaders, type SyncHarness } from "./sync-harness.ts";

type Values = Record<string, unknown>;

/** Each harness's people by name: one person may join several of its plants. */
const people = new WeakMap<SyncHarness, Map<string, string>>();

/** One invented plant, with a Planner whose rules tell a Technician, and the calls a page makes about them (#1494). */
export async function automationPlant(h: SyncHarness, name = "Example Mill") {
  const steps = await automationSteps(h.appPool, h.pool);
  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(h.appPool, actor, fn);
  const { id: site } = await h.createSite(name, []);
  const make = (table: string, values: Values, actor = h.admin) =>
    as(actor, async (tx) => (await createRecord(tx, table, values)).id);
  const member = async (who: string, ...roles: Role[]) => {
    const known = people.get(h) ?? new Map<string, string>();
    people.set(h, known);
    const person = known.get(who) ?? (await h.person(who));
    known.set(who, person);
    const membership = await make("site_member", {
      site_id: site,
      person_id: person,
      roles,
    });
    return { person, membership };
  };
  const planner = await member("Priya Sample", "Planner");
  const tech = await member("Terry Sample", "Technician");
  const line = await make("location", {
    site_id: site,
    code: "L3",
    name: "Line 3",
  });
  const pump = await make("asset", {
    site_id: site,
    name: "Feed pump",
    location_id: line,
  });

  const signedIn = new Map<string, Record<string, string>>();
  /** One call to the API, as `person` signed in or with a key's own headers. */
  const call = async (
    who: string | Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    let headers = typeof who === "string" ? signedIn.get(who) : who;
    if (typeof who === "string" && !headers) {
      headers = {
        ...h.bearer((await h.signIn(who)).token),
        "X-Hum-Audit-Sources": auditSources.join(","),
      };
      signedIn.set(who, headers);
    }
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(headers ?? {}),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, text, json: () => JSON.parse(text) };
  };
  const read = async (who: string, path: string) => {
    const answer = await call(who, "GET", path);
    assert.equal(answer.status, 200, `${path} ${answer.text}`);
    return answer.json();
  };

  return {
    ...steps,
    site,
    line,
    pump,
    planner: planner.person,
    plannerRole: planner.membership,
    tech: tech.person,
    as,
    make,
    member,
    call,
    read,
    edit: (table: string, id: string, values: Values, actor = h.admin) =>
      as(actor, (tx) => updateRecord(tx, table, id, values)),
    change: steps.edit,
    remove: (table: string, id: string, actor = h.admin) =>
      as(actor, (tx) => removeRecord(tx, table, id)),
    rule: (over: Partial<AutomationRuleInput> = {}): AutomationRuleInput => ({
      name: "Line 3 breakdowns",
      event: "work_order_created",
      conditions: [{ kind: "work_type", value: "breakdown" }],
      actions: [
        { kind: "notify", people: [tech.person], roles: [], crews: [] },
      ],
      ...over,
    }),
    raise: (title = "Seal leaks", actor = planner.person) =>
      as(
        actor,
        async (tx) =>
          (
            await insertWorkOrder(tx, actor, site, {
              asset_id: pump,
              location_id: line,
              title,
              work_type: "breakdown",
              sub_type_id: null,
              description: null,
              estimated_hours: null,
              urgency: "normal",
            })
          ).id,
      ),
    /** Hands the engine the latest event of `kind` about each record. */
    async run(records: readonly string[], kind = "work_order_created") {
      const ids: string[] = [];
      for (const record of records) {
        const { rows } = await h.pool.query<{ id: string }>(
          `SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2
           ORDER BY created_at DESC LIMIT 1`,
          [record, kind],
        );
        ids.push(rows[0]?.id ?? assert.fail(`no ${kind}`));
      }
      return steps.deliver(ids);
    },
  };
}
