import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, type RecordFields, withActor } from "@hum/db";
import {
  approvalPaths,
  type ImportField,
  type ImportKind,
  parseImportPreview,
  parseImportReport,
  type Role,
} from "@hum/session";
import { createApprovalRulesService } from "../../src/approval-rules.ts";
import { sumUpUpgrade } from "../../src/approval-summary.ts";
import { holdWorkFromBefore } from "../../src/approval-upgrade.ts";
import { takingSuggestions } from "../import-answers.ts";
import type { SyncHarness } from "../sync-harness.ts";
import { Answer, installOf } from "./answer.ts";

// What Hum gained since the first restore proof (#1507): imported parts with
// opening stock (#1482, #1688), people (#1483, #1684) and attachments (#1485,
// #1685), saved matches (#1480), and work order approvals (#1481, #1488). All
// of it goes through the app, at an invented bell foundry of its own.

export const FOUNDRY = "SN Bell Foundry";

const jpeg = (text: string) =>
  Buffer.concat([Buffer.from([255, 216, 255]), Buffer.from(text)]);
const pdf = (text: string) => Buffer.from(`%PDF-1.7 ${text}`);

/** The files sent beside the import, by the path each had. */
export const ATTACHED: Readonly<Record<string, Buffer>> = {
  "foundry/crane.jpg": jpeg("invented crane"),
  "foundry/crane-guide.pdf": pdf("invented crane guide"),
};
/** Sent with the refresh, for the same crane bay. */
export const ATTACHED_LATER: Readonly<Record<string, Buffer>> = {
  "foundry/crane-check.pdf": pdf("invented crane check"),
};

const STAFF = {
  planner: ["SN Petra Vance", "Planner"],
  manager: ["SN Milo Trent", "Manager"],
  supervisor: ["SN Una Kerr", "Supervisor"],
  fitter: ["SN Tab Rowe", "Technician"],
  other: ["SN Wes Lunt", "Technician"],
} as const satisfies Record<string, readonly [string, Role]>;
type Who = keyof typeof STAFF | "admin";

function done<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

export async function seedSince(h: SyncHarness): Promise<void> {
  const site = await h.createSite(FOUNDRY, []);
  const people = {
    admin: { id: h.admin, token: (await h.signIn(h.admin)).token },
  } as Record<Who, { id: string; token: string }>;
  for (const [who, [name, role]] of Object.entries(STAFF)) {
    const id = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
      }),
    );
    people[who as Who] = { id, token: (await h.signIn(id)).token };
  }

  async function ask(
    who: Who,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const raw = body instanceof Uint8Array;
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(people[who].token),
        "content-type": raw ? "application/octet-stream" : "application/json",
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: raw ? body : JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as unknown };
  }
  async function api(...sent: Parameters<typeof ask>): Promise<Answer> {
    const [who, method, path] = sent;
    const { status, body } = await ask(...sent);
    assert.ok(
      status < 300,
      `${who} ${method} ${path}: ${status} ${JSON.stringify(body)}`,
    );
    return new Answer(body, `${method} ${path}`);
  }
  const at = (path: string) => `/api/sites/${site.id}/${path}`;

  await bringIn();
  await approve();

  /** Imports of each new kind, each as its own preview says. */
  async function bringIn() {
    const answers = takingSuggestions((body) =>
      ask("admin", "POST", at("imports/preview"), body),
    );
    const load = async (body: Record<string, unknown>, more: object = {}) => {
      const seen = await answers.preview(body);
      assert.equal(seen.status, 200, JSON.stringify(seen.body));
      const { digest } = parseImportPreview(seen.body);
      const made = await api("admin", "POST", at("imports"), {
        ...answers.sent(body),
        ...more,
        id: randomUUID(),
        digest,
      });
      return parseImportReport(made.value);
    };
    const undo = async (id: string) => {
      const plan = await api("admin", "GET", at(`imports/${id}/undo`));
      assert.equal(plan.get("state").text(), "ready");
      return parseImportReport(
        (
          await api("admin", "POST", at(`imports/${id}/undo`), {
            digest: plan.get("digest").text(),
          })
        ).value,
      );
    };
    const file = (
      file_name: string,
      csv: string,
      mappings: {
        kind: ImportKind;
        columns: (ImportField | null)[];
        identify: number | null;
        rules?: object[];
      }[],
      more: object = {},
    ) => ({
      files: [
        {
          file_name,
          file: Buffer.from(csv).toString("base64"),
          sources: [{ sheet: null, header_row: 1, mappings, ...more }],
        },
      ],
    });

    // A sheet of places and parts: two rows of one name stay two parts, each
    // with its own opening stock (#1688). Its answers are saved for next time.
    const bin = await withActor(h.pool, h.admin, async (tx) => {
      const storeroom = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "SN Pattern store",
      });
      const shelf = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: storeroom.id,
        name: "S-1",
      });
      return shelf.id;
    });
    const mixed = await load(
      file(
        "sn-mixed.csv",
        "Place,Spare,Unit,Quantity,Cost\nSN Core shop,SN Clapper pin,each,8,2.5\nSN Core shop,SN Clapper pin,each,3,4\n",
        [
          {
            kind: "location",
            columns: ["name", null, null, null, null],
            identify: null,
          },
          {
            kind: "part",
            columns: [null, "name", "stock_unit", "quantity", "unit_cost"],
            identify: null,
          },
        ],
        { bins: [{ storeroom: "", bin: "", target: { id: bin } }] },
      ),
      { save: [{ sources: ["sn-mixed.csv"], name: "SN Stock sheet" }] },
    );
    assert.deepEqual(
      mixed.outcomes.map(({ kind, rows, result }) => [kind, rows, result]),
      [
        ["location", [2, 3], "new"],
        ["part", [2], "new"],
        ["part", [3], "new"],
      ],
    );

    // Parts alone, with nothing on the shelf.
    const parts = await load(
      file(
        "sn-parts.csv",
        "No,Spare,Unit\nYB-1,SN Yoke bolt,each\n",
        [{ kind: "part", columns: [null, "name", "stock_unit"], identify: 0 }],
        { continues: null },
      ),
    );
    assert.deepEqual(
      parts.outcomes.map(({ result }) => result),
      ["new"],
    );

    // People nobody has invited, one invited since, and an undone file that
    // leaves only whoever was invited.
    const crew = (csv: string) =>
      load(
        file(
          "sn-crew.csv",
          `Name,Email,Rate\n${csv}`,
          [
            {
              kind: "person",
              columns: ["name", "email", "rate"],
              identify: null,
            },
          ],
          { people: { confirmed: true, merges: [] } },
        ),
      );
    const invite = async (name: string, id: string | null, email: string) => {
      assert.ok(id, name);
      const sent = await api("admin", "POST", at("people/invite"), {
        site_id: site.id,
        roles: ["Technician"],
        people: [{ id, email }],
      });
      assert.equal(sent.get("results").get(0).get("status").text(), "invited");
    };
    const kept = await crew(
      "SN Nia Marl,sn.nia@example.test,31.50\nSN Oz Flint,,0\nSN Pim Dray,sn.pim@example.test,28\n",
    );
    await invite(
      "Pim",
      kept.outcomes[2]?.record_id ?? null,
      "sn.pim@example.test",
    );
    const dropped = await crew(
      "SN Quin Ashe,sn.quin@example.test,30\nSN Rae Holm,sn.rae@example.test,\n",
    );
    await invite(
      "Quin",
      dropped.outcomes[0]?.record_id ?? null,
      "sn.quin@example.test",
    );
    assert.deepEqual(
      (await undo(dropped.id)).kept.map(({ name, reason }) => [name, reason]),
      [["SN Quin Ashe", "invited"]],
    );

    // Places with a photo and a document, then the same places again with a
    // new name and one more file. A third file is undone with its document.
    const attach = async (files: Readonly<Record<string, Buffer>>) => {
      const id = randomUUID();
      for (const [path, bytes] of Object.entries(files))
        await api("admin", "PUT", at(`imports/attachments/${id}`), bytes, {
          "x-file-name": encodeURIComponent(path),
        });
      return { id, files: Object.keys(files).length };
    };
    const bays = async (
      rows: string,
      files: Readonly<Record<string, Buffer>>,
      from: object = {},
    ) =>
      load({
        ...file(
          "sn-bays.csv",
          `ID,Name,Files\n${rows}`,
          [
            {
              kind: "location",
              columns: [null, "name", "attachments"],
              identify: 0,
              rules: [{ column: 2, separator: ";" }],
            },
          ],
          from,
        ),
        attachments: await attach(files),
      });
    await bays(
      "C1,SN Crane bay,crane.jpg;crane-guide.pdf\nC2,SN Sand bay,lost.pdf\n",
      ATTACHED,
      { continues: null },
    );
    const again = await bays(
      "C1,SN Crane hall,crane-check.pdf\nC2,SN Sand bay,\n",
      ATTACHED_LATER,
    );
    assert.deepEqual(
      again.outcomes.map(({ result }) => result),
      ["refreshed", "no_change"],
    );
    const spare = await bays(
      "C1,SN Crane hall,\nC2,SN Sand bay,\nC3,SN Spare bay,spare.pdf\n",
      {
        "foundry/spare.pdf": pdf("invented spare"),
      },
    );
    await undo(spare.id);

    // Only the name changes. The later file omits the bush and quotes
    // different stock and cost for the pin, both already on the shelf.
    const spares = (rows: string, continues: string | null) =>
      load(
        file(
          "sn-spares.csv",
          `No,Spare,Unit,Quantity,Cost\n${rows}`,
          [
            {
              kind: "part",
              columns: [null, "name", "stock_unit", "quantity", "unit_cost"],
              identify: 0,
            },
          ],
          {
            continues,
            ...(continues && { continues_file: "sn-spares.csv" }),
            bins: [{ storeroom: "", bin: "", target: { id: bin } }],
          },
        ),
      );
    const opening = await spares(
      "S1,SN Guide pin,each,6,3\nS2,SN Guide bush,each,2,7\n",
      null,
    );
    assert.deepEqual(
      opening.outcomes.map((row) => row.result),
      ["new", "new"],
    );
    const [pin, bush] = opening.outcomes.map((row) => row.record_id);
    assert.ok(pin && bush && pin !== bush);
    const refreshed = await spares(
      "S1,SN Long guide pin,each,60,9\n",
      opening.id,
    );
    assert.deepEqual(
      refreshed.outcomes.map(({ result, record_id }) => [result, record_id]),
      [["refreshed", pin]],
    );
    assert.deepEqual(
      refreshed.missing.map(({ id }) => id),
      [bush],
    );
  }

  /** Work orders whose approval is in each state, for each reason one ends. */
  async function approve() {
    const rules = createApprovalRulesService({ pool: h.appPool });
    const on = async (value: boolean) =>
      done(await rules.setOn(h.admin, site.id, { on: value }));
    const rule = async (name: string, more: object) => {
      const id = randomUUID();
      done(
        await rules.add(h.admin, site.id, {
          id,
          name,
          work_type: null,
          cost_over: null,
          location_id: null,
          asset_id: null,
          approver_person_id: people.manager.id,
          approver_role: null,
          backup_person_id: people.supervisor.id,
          forbid_own_request: false,
          ...more,
        }),
      );
      return id;
    };
    const location = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site.id, name: "SN Pit" }),
    );
    const price = (id: string, estimated_cost: number) =>
      api("planner", "PATCH", `/api/work-orders/${id}`, { estimated_cost });
    const order = async (title: string, estimated_cost: number, more = {}) => {
      const made = await api("planner", "POST", at("work-orders"), {
        asset_id: null,
        location_id: location.id,
        title,
        work_type: "corrective",
        urgency: "normal",
        ...more,
      });
      const id = made.get("work_order").get("id").text();
      await price(id, estimated_cost);
      return id;
    };
    const latest = async (id: string) => {
      const { rows } = await h.pool.query<{ id: string; state: string }>(
        `SELECT id, state FROM work_order_approval WHERE work_order_id = $1
         ORDER BY asked_order DESC LIMIT 1`,
        [id],
      );
      assert.ok(rows[0], `no approval on ${id}`);
      return rows[0].id;
    };
    const decide = async (who: Who, id: string, decision: object) => {
      const approval = await latest(id);
      const item = await api(who, "GET", approvalPaths.item(approval));
      await api(who, "POST", approvalPaths.decision(approval), {
        facts_version: item.get("facts_version").value,
        ...decision,
      });
      return approval;
    };
    const reject = (id: string, reason: string) =>
      decide("manager", id, { decision: "rejected", reason });
    const resubmit = (id: string, approval_id: string) =>
      api("planner", "POST", approvalPaths.submitAgain(id), { approval_id });

    await on(true);
    await rule("SN Costly work", { cost_over: 500 });
    await order("SN Reline the ladle", 900);
    await on(false);
    await on(true);

    const inspections = await rule("SN Inspections", {
      work_type: "inspection",
      approver_person_id: null,
      approver_role: "Manager",
    });
    await order("SN Inspect the hoist", 10, { work_type: "inspection" });
    done(
      await rules.setEnabled(h.admin, site.id, inspections, { enabled: false }),
    );
    const safety = await rule("SN Safety work", { work_type: "safety" });
    await order("SN Guard the pit", 10, { work_type: "safety" });
    done(await rules.remove(h.admin, site.id, safety));

    // Its cost moves it from one rule to the one above it.
    await rule("SN Improvements", { work_type: "improvement" });
    const replaced = await order("SN Add a jib", 50, {
      work_type: "improvement",
    });
    await price(replaced, 800);

    const cancelled = await order("SN Repaint the bell frame", 700);
    await api("planner", "POST", `/api/work-orders/${cancelled}/cancel`, {
      from: "approved",
      reason: "Not needed",
    });

    await order("SN Recast the crown", 5000);
    const reassigned = await order("SN Rebuild the furnace door", 6000);
    const { rows: asked } = await h.pool.query<{ version: number }>(
      "SELECT version FROM work_order_approval WHERE id = $1",
      [await latest(reassigned)],
    );
    await api(
      "admin",
      "POST",
      approvalPaths.reassign(await latest(reassigned)),
      { version: asked[0]?.version, approver_person_id: people.admin.id },
    );
    await decide("manager", await order("SN Rewind the hoist", 1200), {
      decision: "approved",
    });
    await decide("supervisor", await order("SN Retube the cooler", 1300), {
      decision: "approved",
    });

    // Rejected, and the supervisor has read it, so Hum has told them.
    const refused = await order("SN Gild the lettering", 2000);
    await api(
      "supervisor",
      "GET",
      approvalPaths.item(await reject(refused, "Too dear this year")),
    );
    const cheaper = await order("SN Replace the quench tank", 2500);
    const first = await reject(cheaper, "Ask for a second price");
    await price(cheaper, 1900);
    await resubmit(cheaper, first);
    await decide("manager", cheaper, { decision: "approved" });
    const dropped = await order("SN Extend the rail", 3000);
    const second = await reject(dropped, "Do the short one");
    await price(dropped, 90);
    await resubmit(dropped, second);

    const furnace = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        location_id: location.id,
        name: "SN Furnace",
      }),
    );
    // An emergency that began with no signal before anyone answered.
    const record_id = randomUUID();
    const pushed = await api("fitter", "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          record_id,
          site_id: site.id,
          table: "work_order",
          op: "create",
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
          queued_install: await installOf(h.pool),
          fields: {
            asset_id: furnace.id,
            location_id: location.id,
            title: "SN Metal on the floor",
            work_type: "breakdown",
            urgency: "emergency",
          },
          on_the_spot: {
            person_id: people.fitter.id,
            machine_stopped: false,
            timer_snapshot: [],
          },
        },
      ],
    });
    assert.equal(
      pushed.get("receipts").get(0).get("outcome").text(),
      "applied",
      JSON.stringify(pushed.value),
    );
    // Its cost, once known, asks about work that is already under way.
    await price(record_id, 1500);

    // Work from before Hum had approvals: nobody was asked, so the first start
    // of the newer server asks, and tells its deciders in one summary.
    await withActor(h.pool, people.planner.id, (tx) =>
      createRecord<RecordFields>(tx, "work_order", {
        site_id: site.id,
        location_id: location.id,
        title: "SN Rehang the great bell",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
        work_type: "corrective",
        urgency: "normal",
        estimated_cost: 4000,
      }),
    );
    assert.equal((await holdWorkFromBefore(h.appPool)).held, 1);
    assert.equal(await sumUpUpgrade(h.appPool), 1);
  }
}

/**
 * The plant was itself restored once, and not everything was settled since. Only
 * a restore writes these rows, as the database's owner, so they are written here
 * the same way. The next restore keeps the open ones, takes the settled one
 * away, and works out for itself whose password is off.
 */
export async function seedRestoredBefore(h: SyncHarness): Promise<void> {
  const { id: site } = await h.createSite("SN Old Foundry", []);
  const invited = await h.person("SN Sol Barr");
  await h.pool.query(
    `INSERT INTO restore_off (kind, record_id, kept, settled_at) VALUES
       ('mail', $1, '{"host": "mail.example.test", "port": 587, "security": "starttls", "username": "bells", "from_name": "Bells", "from_address": "bells@example.test"}', NULL),
       ('ai', $1, '{"mode": "own_key", "provider": {"id": null, "label": null}}', NULL),
       ('invitation', $2, '{}', NULL),
       ('password', $3, '{}', NULL),
       ('agent', $3, '{}', now())`,
    [site, invited, await h.person("SN Tess Weir")],
  );
}
