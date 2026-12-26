import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { removeRecord } from "@hum/db";
import {
  AUTOMATIC_READ_HEADER,
  approvalPaths,
  intervalDay,
  intervalTime,
  parseApprovalChanges,
} from "@hum/session";
import { errorIn, fieldIn, read } from "./approval-answers.ts";
import {
  approve,
  ask,
  begin,
  type Caller,
  fromRequestBy,
  good,
  item,
  latest,
  peopleTold,
  reassign,
  reject,
  someone,
} from "./approval-calls.ts";
import {
  bought,
  briefFor,
  briefIn,
  direct,
  evidenceFor,
  evidenceIn,
  getEvidence,
  movedIn,
  NOT_WAITING,
  openLabour,
  partNamed,
  past,
  postBrief,
  provider,
  received,
  setAi,
  setRate,
  stock,
  time,
  twin,
  waiting,
  zone,
} from "./approval-evidence-harness.ts";
import {
  byKey,
  edit,
  endAccess,
  guestOn,
  h,
  id,
  rule,
  rules,
  schedule,
  setRoles,
  type Who,
  writeAs,
} from "./approval-harness.ts";

const costsFor = async (who: Caller, approval: string) =>
  (await evidenceFor(who, approval)).similar.map(({ cost }) => cost);

describe("similar past work beside an approval (#1492)", () => {
  it("answers what it took and cost, under the item's own facts version", async () => {
    await rule("Big jobs");
    const seal = await partNamed("Shaft seal");
    const newer = await past({ day: 5, remedy: "Seal replaced" });
    await time(newer.id, 90);
    await stock(newer.id, seal, 25, { quantity: 2 });
    const older = await past({ asset: twin, day: 2 });
    await time(older.id, 30, 60);
    const { order, approval } = await waiting();
    const seen = await evidenceFor("Manager", approval);
    assert.deepEqual(
      [seen.approval_id, seen.facts_version, seen.ai_on],
      [approval, (await item(order, "Manager")).facts_version, true],
    );
    const [first, second] = seen.similar;
    assert.deepEqual(first, {
      id: newer.id,
      code: newer.code,
      problem: "Press leaks",
      cause: null,
      remedy: "Seal replaced",
      parts: [{ name: "Shaft seal", quantity: 2 }],
      completed_at: "2026-08-05T10:00:00.000Z",
      other_asset: null,
      worked_ms: 90 * 60_000,
      cost: {
        currency: "EUR",
        total: "140.00",
        excludes_labour: false,
        labour: "90.00",
        parts: "50.00",
        services: null,
        other: null,
        unpriced: [],
      },
      source: { kind: "work_order", ...newer },
    });
    assert.deepEqual(
      [second?.id, second?.other_asset?.name, second?.cost.total],
      [older.id, "Example Press 2", "30.00"],
    );
    assert.deepEqual(received, [], "the AI is never asked");
  });

  it("keeps the cost recorded when the work was done, whatever the rate is now", async () => {
    await rule("Big jobs");
    await time((await past()).id, 60);
    const { approval } = await waiting();
    await setRate("200");
    assert.equal((await costsFor("Manager", approval))[0]?.labour, "60.00");
  });

  it("gives labour cost to an Admin and a Manager, and to others only while the site opens it", async () => {
    await rule("Big jobs");
    const done = await past({ day: 2 });
    await time(done.id, 60);
    await stock(done.id, await partNamed("Shaft seal"), 25);
    await time((await past({ day: 1 })).id, 60, 100);
    const { approval } = await waiting();
    const whole = [
      ["85.00", "60.00", false, []],
      ["60.00", "60.00", false, []],
    ];
    const partial = [
      ["25.00", undefined, true, []],
      [null, undefined, true, []],
    ];
    const as = async (who: Who) =>
      (await costsFor(who, approval)).map((cost) => {
        assert.equal("labour" in cost, !cost.excludes_labour, who);
        return [cost.total, cost.labour, cost.excludes_labour, cost.unpriced];
      });
    for (const open of [false, true, false]) {
      await openLabour(open);
      assert.deepEqual(await as("Admin"), whole);
      assert.deepEqual(await as("Manager"), whole);
      assert.deepEqual(await as("Supervisor"), open ? whole : partial);
    }
    const [seen] = (await evidenceFor("Supervisor", approval)).similar;
    assert.equal(seen?.worked_ms, 60 * 60_000);
  });

  it("gives a technician a rule names no labour cost", async () => {
    await rule("Big jobs", { approver_person_id: id("Technician") });
    await time((await past()).id, 60);
    const { approval } = await waiting();
    const [cost] = await costsFor("Technician", approval);
    assert.deepEqual(
      [cost?.excludes_labour, cost && "labour" in cost],
      [true, false],
    );
  });

  it("never gives 0 for time or money that isn't on record", async () => {
    await rule("Big jobs");
    await past();
    const { approval } = await waiting();
    const [empty] = (await evidenceFor("Manager", approval)).similar;
    assert.equal(empty?.worked_ms, null);
    assert.deepEqual(empty?.cost, {
      currency: "EUR",
      total: null,
      excludes_labour: false,
      labour: null,
      parts: null,
      services: null,
      other: null,
      unpriced: [],
    });
  });

  it("says which kinds have no price, and gives the rest", async () => {
    await rule("Big jobs");
    const belt = await partNamed("Belt");
    const named = await past({ day: 3 });
    await setRate(null);
    await time(named.id, 60);
    await stock(named.id, belt, 0, { noCost: true });
    const mixed = await past({ day: 2 });
    await setRate("60");
    await time(mixed.id, 60, 100);
    await stock(mixed.id, belt, 0, { noCost: true });
    const { approval } = await waiting();
    assert.deepEqual(
      (await costsFor("Manager", approval)).map((c) => [
        c.total,
        c.labour,
        c.parts,
        c.unpriced,
      ]),
      [
        [null, null, null, ["labour", "parts"]],
        ["60.00", "60.00", null, ["parts"]],
      ],
    );
    assert.deepEqual((await costsFor("Supervisor", approval))[0]?.unpriced, [
      "parts",
    ]);
  });

  it("counts a part that costs 0 as priced, and only one with no cost as unpriced", async () => {
    await rule("Big jobs");
    const seal = await partNamed("Shaft seal");
    const mixed = await past({ day: 3 });
    await stock(mixed.id, seal, 0);
    await stock(mixed.id, seal, 0, { noCost: true });
    await stock((await past({ day: 2 })).id, seal, 0.001);
    await stock((await past({ day: 1 })).id, seal, 0);
    const { approval } = await waiting();
    for (const who of ["Manager", "Supervisor"] as const)
      assert.deepEqual(
        (await costsFor(who, approval)).map((cost) => [
          cost.total,
          cost.parts,
          cost.unpriced,
        ]),
        [
          ["0.00", "0.00", ["parts"]],
          ["0.00", "0.00", []],
          ["0.00", "0.00", []],
        ],
        who,
      );
  });

  it("tells a rate of 0 from no rate only to an Admin", async () => {
    await rule("Big jobs");
    const unrated = await past({ day: 2 });
    await setRate(null);
    await time(unrated.id, 60);
    const free = await past({ day: 1 });
    await setRate("0");
    await time(free.id, 60, 100);
    await openLabour(true);
    const { approval } = await waiting();
    const labour = async (who: Who) =>
      (await costsFor(who, approval)).map((c) => [c.labour, c.unpriced]);
    assert.deepEqual(await labour("Admin"), [
      [null, ["labour"]],
      ["0.00", []],
    ]);
    for (const who of ["Manager", "Supervisor"] as const)
      assert.deepEqual(
        await labour(who),
        [
          [null, ["labour"]],
          [null, ["labour"]],
        ],
        who,
      );
  });

  it("counts time that a rate above 0 rounds to nothing as priced for who may see the rate", async () => {
    await rule("Big jobs");
    await setRate("0.01");
    await time((await past()).id, 5);
    await openLabour(true);
    const { approval } = await waiting();
    const labour = async (who: Who) => {
      const [cost] = await costsFor(who, approval);
      return [cost?.labour, cost?.unpriced];
    };
    for (const who of ["Admin", "Manager"] as const)
      assert.deepEqual(await labour(who), ["0.00", []], who);
    assert.deepEqual(await labour("Supervisor"), [null, ["labour"]]);
  });

  it("answers an empty list when nothing similar is finished", async () => {
    await rule("Big jobs");
    const { approval } = await waiting();
    assert.deepEqual((await evidenceFor("Manager", approval)).similar, []);
  });

  it("says whether the brief's AI is on, from the site and the feature alone", async () => {
    await rule("Big jobs");
    const { order, approval } = await waiting();
    const on = async () => (await evidenceFor("Manager", approval)).ai_on;
    assert.equal(await on(), true);
    await setAi("local", ["approval_brief"]);
    assert.equal(await on(), false);
    await setAi("off");
    assert.equal(await on(), false);
    await setAi("local");
    await good(approve("Manager", order));
    assert.equal(await on(), true, "on for a decided one too");
  });
});

describe("a part the close-out names that nothing priced", () => {
  const seal = { name: "Shaft seal", quantity: 1 };
  const belt = { name: "Drive belt", quantity: 1 };
  for (const [name, typed, onRecord, total, unpriced] of [
    ["only a typed part", [belt], async () => {}, null, ["parts"]],
    [
      "a typed part beside a priced one from stock",
      [seal, belt],
      async (order: string, part: string) => {
        await stock(order, part, 25);
      },
      "25.00",
      ["parts"],
    ],
    [
      "a typed part beside a free one",
      [belt],
      async (order: string, part: string) => {
        await stock(order, part, 0);
      },
      "0.00",
      ["parts"],
    ],
    [
      "the same part in both, however its name is typed",
      [{ name: "shaft SEAL", quantity: 1 }],
      async (order: string, part: string) => {
        await stock(order, part, 25);
      },
      "25.00",
      [],
    ],
    [
      "more of a part than was issued",
      [{ ...seal, quantity: 3 }],
      async (order: string, part: string) => {
        await stock(order, part, 25);
      },
      "25.00",
      ["parts"],
    ],
    [
      "a part that went back in full",
      [seal],
      async (order: string, part: string) => {
        const issue = await stock(order, part, 25);
        await stock(order, part, 25, { issue });
      },
      "0.00",
      ["parts"],
    ],
    [
      "a part that went back in part",
      [seal],
      async (order: string, part: string) => {
        const issue = await stock(order, part, 25, { quantity: 2 });
        await stock(order, part, 25, { issue });
      },
      "25.00",
      [],
    ],
    [
      "a part bought for the work",
      [seal],
      (order: string, part: string) => bought(order, part, 40),
      "40.00",
      [],
    ],
    [
      "a part from stock and bought",
      [{ ...seal, quantity: 2 }],
      async (order: string, part: string) => {
        await stock(order, part, 25);
        await bought(order, part, 40);
      },
      "65.00",
      [],
    ],
    [
      "a name two parts share",
      [seal],
      async (order: string, part: string) => {
        await stock(order, part, 25);
        await stock(order, await partNamed("Shaft seal"), 30);
      },
      "55.00",
      ["parts"],
    ],
    [
      "no part, beside priced stock",
      [],
      async (order: string, part: string) => {
        await stock(order, part, 25);
      },
      "25.00",
      [],
    ],
  ] as const)
    it(`${unpriced.length ? "is said" : "isn't said"} for ${name}`, async () => {
      await rule("Big jobs");
      const done = await past({ parts: [...typed] });
      await onRecord(done.id, await partNamed("Shaft seal"));
      const { approval } = await waiting();
      for (const who of ["Admin", "Manager", "Supervisor"] as const) {
        const [cost] = await costsFor(who, approval);
        assert.deepEqual([cost?.total, cost?.unpriced], [total, unpriced], who);
      }
    });
});

/** Everyone who might open an approval, some with their access changed since it was asked. */
async function readers(order: string): Promise<Record<string, Caller>> {
  const left = await someone("Left Sample", "Manager");
  const ended = await someone("Ended Sample", "Manager");
  await setRoles(left.person);
  await endAccess(ended.person);
  const never = await h.person("Never Sample");
  const viewer = await someone("Vic Sample", "Viewer");
  const requester = await someone("Rita Sample", "Requester");
  const guest = await guestOn(order);
  return {
    approver: "Manager",
    backup: "Supervisor",
    admin: "Admin",
    planner: "Planner",
    technician: "Technician",
    viewer: viewer.by,
    requester: requester.by,
    left: left.by,
    ended: ended.by,
    never: h.bearer((await h.signIn(never)).token),
    guest: guest.by,
    key: byKey(),
    "signed out": {},
  };
}
const refusalOf = async (sent: ReturnType<typeof ask>) => {
  const { what, status, body } = await sent;
  return [status, status < 300 ? null : errorIn(what, body)] as const;
};

describe("who may read it", () => {
  /** The item route's answer for each reader, which both routes must repeat. */
  async function sameAsItem(
    order: string,
    all: Record<string, Caller>,
  ): Promise<Record<string, readonly [number, string | null]>> {
    const { id: approval, state } = await latest(order);
    const { facts_version } = await item(order);
    const answers: Record<string, readonly [number, string | null]> = {};
    for (const [name, who] of Object.entries(all)) {
      const own = await refusalOf(
        ask(who, "GET", approvalPaths.item(approval)),
      );
      answers[name] = own;
      const beside = await getEvidence(who, approval);
      assert.deepEqual(
        [name, await refusalOf(Promise.resolve(beside))],
        [name, own],
        `${state}: evidence`,
      );
      const brief = await postBrief(who, order, { facts_version });
      assert.deepEqual(
        [name, await refusalOf(Promise.resolve(brief))],
        [name, own],
        `${state}: brief`,
      );
      if (own[0] === 200) {
        assert.equal(evidenceIn(beside).approval_id, approval);
        assert.equal(briefIn(brief).ready, state === "waiting", state);
      }
    }
    return answers;
  }
  const OPEN = [200, null] as const;
  const REFUSED = [403, "role_refused"] as const;
  const MISSING = [404, "not_found"] as const;

  it("is whoever may open the item, in every state, with the same refusal", async () => {
    const big = await rule("Big jobs");
    const orders: Record<string, string> = {};
    for (const state of ["waiting", "approved", "rejected", "ended"])
      orders[state] = (await waiting()).order;
    await good(approve("Manager", orders.approved ?? ""));
    await good(reject("Manager", orders.rejected ?? ""));
    const all = await readers(orders.waiting ?? "");
    for (const state of ["waiting", "approved", "rejected"])
      assert.deepEqual(
        await sameAsItem(orders[state] ?? "", all),
        {
          approver: OPEN,
          backup: OPEN,
          admin: OPEN,
          planner: REFUSED,
          technician: REFUSED,
          viewer: REFUSED,
          requester: MISSING,
          left: MISSING,
          ended: [401, "signed_out"],
          never: MISSING,
          guest: MISSING,
          key: [403, "person_only"],
          "signed out": [401, "signed_out"],
        },
        state,
      );
    await rules("DELETE", `/${big}`);
    assert.equal((await latest(orders.ended ?? "")).state, "ended");
    const ended = await sameAsItem(orders.ended ?? "", all);
    assert.deepEqual(
      [ended.approver, ended.backup, ended.admin, ended.technician],
      [OPEN, OPEN, OPEN, REFUSED],
    );
  });

  it("follows a role, a barred own request and a reassignment as the item does", async () => {
    const lee = await someone("Lee Sample", "Supervisor");
    const all: Record<string, Caller> = {
      manager: "Manager",
      supervisor: "Supervisor",
      planner: "Planner",
      technician: "Technician",
      lee: lee.by,
    };
    const byRole = await rule("By role", {
      approver_person_id: null,
      approver_role: "Supervisor",
      backup_person_id: id("Manager"),
    });
    const held = (await waiting()).order;
    assert.deepEqual(await sameAsItem(held, all), {
      manager: OPEN,
      supervisor: OPEN,
      planner: REFUSED,
      technician: REFUSED,
      lee: OPEN,
    });
    await setRoles(lee.person, "Technician");
    assert.deepEqual((await sameAsItem(held, all)).lee, REFUSED);
    await rules("DELETE", `/${byRole}`);

    const barring = await rule("Own requests", {
      approver_person_id: id("Planner"),
      forbid_own_request: true,
    });
    const own = (await waiting()).order;
    assert.equal((await item(own, "Planner")).you.barred_own_request, true);
    assert.deepEqual((await sameAsItem(own, all)).planner, OPEN);
    await rules("DELETE", `/${barring}`);

    await rule("Big jobs");
    const { order, approval } = await waiting();
    assert.deepEqual((await sameAsItem(order, all)).technician, REFUSED);
    await good(
      ask("Admin", "POST", approvalPaths.reassign(approval), {
        version: (await latest(order)).version,
        approver_person_id: id("Technician"),
      }),
    );
    const moved = await sameAsItem(order, all);
    assert.deepEqual([moved.technician, moved.manager], [OPEN, REFUSED]);
  });

  /** The item says who is asked, and Hum's own lines are true of it. */
  async function briefTo(who: Caller, order: string, urgency: string) {
    const at = await item(order);
    provider.answers({ show: ["urgency", "rule_asked"] });
    const { brief } = await briefFor(who, order);
    const when = [
      intervalDay(at.asked_at, { timeZone: zone }),
      intervalTime(at.asked_at, zone),
    ];
    assert.deepEqual(
      brief?.lines.map(({ text, sources }) => [text, sources[0]?.id]),
      [
        [`The urgency is ${urgency}.`, order],
        [
          `An approval rule asked for approval on ${when.join(", ")}.`,
          at.approval_id,
        ],
      ],
    );
    return at;
  }

  for (const kind of ["person", "role"] as const)
    it(`follows who can decide now, down to nobody, when a ${kind} is asked`, async () => {
      const asked = await someone(`Asked ${kind}`, "Storekeeper");
      const backup = await someone(`Backup ${kind}`, "Team lead");
      await rule("Big jobs", {
        ...(kind === "role"
          ? { approver_person_id: null, approver_role: "Storekeeper" }
          : { approver_person_id: asked.person }),
        backup_person_id: backup.person,
      });
      const { order } = await waiting();
      const all = {
        asked: asked.by,
        backup: backup.by,
        admin: "Admin",
      } as const;
      const can = async () => {
        const at = await briefTo("Admin", order, "High");
        return [
          at.asked.approver.kind,
          at.asked.approver.can_decide,
          at.asked.backup.can_decide,
          at.backup?.id ?? null,
        ];
      };
      assert.deepEqual(await can(), [kind, true, true, backup.person]);
      assert.deepEqual(await sameAsItem(order, all), {
        asked: OPEN,
        backup: OPEN,
        admin: OPEN,
      });

      await setRoles(backup.person, "Viewer");
      assert.deepEqual(await can(), [kind, true, false, null]);
      assert.equal((await item(order)).asked.backup.id, backup.person);
      assert.deepEqual(await sameAsItem(order, all), {
        asked: OPEN,
        backup: REFUSED,
        admin: OPEN,
      });

      await setRoles(asked.person);
      assert.deepEqual(await can(), [kind, false, false, null]);
      assert.deepEqual((await item(order)).waits_for, { kind: "nobody" });
      assert.deepEqual(await sameAsItem(order, all), {
        asked: MISSING,
        backup: REFUSED,
        admin: OPEN,
      });
    });

  it("lets someone barred for sending the request read it as the item does, and decide nothing", async () => {
    const sender = await someone("Barred sender", "Storekeeper");
    await rule("Own requests", {
      approver_person_id: sender.person,
      forbid_own_request: true,
    });
    const order = await fromRequestBy(sender.person);
    const { asked, you } = await item(order, sender.by);
    assert.deepEqual(
      [asked.approver.can_decide, you.may_decide, you.barred_own_request],
      [false, false, true],
    );
    assert.deepEqual(
      await sameAsItem(order, { sender: sender.by, backup: "Supervisor" }),
      { sender: OPEN, backup: OPEN },
    );
  });

  it("asks for a brief on emergency work while it waits, started or not", async () => {
    await rule("Everything");
    const { order } = await waiting({ urgency: "emergency" });
    await schedule(order);
    const all = { approver: "Manager", technician: "Technician" } as const;
    for (const started of [null, "emergency"]) {
      const at = await briefTo("Manager", order, "Emergency");
      assert.deepEqual([at.emergency, at.started], [true, started]);
      assert.deepEqual(await sameAsItem(order, all), {
        approver: OPEN,
        technician: REFUSED,
      });
      if (!started) await good(begin("Technician", order));
    }
    await good(reject("Manager", order));
    assert.equal((await item(order)).started, "emergency");
    assert.deepEqual((await sameAsItem(order, all)).approver, OPEN);
    assert.deepEqual(await briefFor("Manager", order), NOT_WAITING);
  });

  it("goes to the new approver, whatever the rule says now", async () => {
    const big = await rule("Big jobs");
    const { order } = await waiting();
    const all = {
      was: "Manager",
      now: "Technician",
      backup: "Supervisor",
      admin: "Admin",
    } as const;
    await good(reassign("Admin", order, id("Technician")));
    for (const kept of [big, null]) {
      if (!kept)
        await writeAs(h.admin, (tx) => removeRecord(tx, "approval_rule", big));
      for (const who of ["Technician", "Admin"] as const) {
        const at = await briefTo(who, order, "High");
        assert.ok(at.reassign, "it still waits");
        assert.equal(at.reassign.rule?.id ?? null, kept);
      }
      assert.deepEqual(await sameAsItem(order, all), {
        was: REFUSED,
        now: OPEN,
        backup: OPEN,
        admin: OPEN,
      });
    }
    await good(approve("Technician", order));
    assert.deepEqual(await briefFor("Technician", order), NOT_WAITING);
  });

  it("is nobody for an approval that isn't there", async () => {
    for (const wrong of ["nonsense", randomUUID()])
      for (const [method, path] of [
        ["GET", approvalPaths.item(wrong)],
        ["GET", approvalPaths.evidence(wrong)],
        ["POST", approvalPaths.brief(wrong)],
      ] as const)
        assert.deepEqual(
          await refusalOf(
            ask("Admin", method, path, method === "POST" ? {} : undefined),
          ),
          MISSING,
          path,
        );
  });

  it("keeps who was told of a rejection exactly as the item route does", async () => {
    await rule("Big jobs");
    const calls = {
      item: (who: Caller, approval: string) =>
        ask(who, "GET", approvalPaths.item(approval)),
      evidence: getEvidence,
      brief: (who: Caller, approval: string) =>
        ask(who, "POST", approvalPaths.brief(approval), {
          facts_version: "any",
        }),
    };
    const rows: Record<string, string[][]> = {};
    for (const [name, open] of Object.entries(calls)) {
      const { order, approval } = await waiting();
      await open("Supervisor", approval);
      const seen = [await peopleTold(approval)];
      await good(reject("Manager", order));
      seen.push(await peopleTold(approval));
      for (const who of ["Technician", "Supervisor", "Supervisor", "Admin"]) {
        await open(
          who === "Admin"
            ? "Admin"
            : who === "Technician"
              ? "Technician"
              : "Supervisor",
          approval,
        );
        seen.push(await peopleTold(approval));
      }
      rows[name] = seen;
    }
    const [manager, supervisor, admin] = [
      id("Manager"),
      id("Supervisor"),
      id("Admin"),
    ];
    assert.deepEqual(rows.item, [
      [],
      [manager],
      [manager],
      [manager, supervisor],
      [manager, supervisor],
      [manager, supervisor, admin],
    ]);
    assert.deepEqual(rows.evidence, rows.item);
    assert.deepEqual(rows.brief, rows.item);
  });

  it("answers neither route from a cache", async () => {
    await rule("Big jobs");
    const { order, approval } = await waiting();
    const { facts_version } = await item(order);
    const { token } = await h.signIn(id("Manager"));
    for (const [method, path, body] of [
      ["GET", approvalPaths.evidence(approval), undefined],
      ["POST", approvalPaths.brief(approval), { facts_version }],
    ] as const) {
      const res = await h.app.request(path, {
        method,
        headers: { ...h.bearer(token), "content-type": "application/json" },
        ...(body && { body: JSON.stringify(body) }),
      });
      assert.deepEqual(
        [res.status, res.headers.get("cache-control")],
        [200, "no-store"],
      );
    }
  });
});

it("counts neither route as activity when a timer asked", async () => {
  await rule("Big jobs");
  const { order, approval } = await waiting();
  const { facts_version } = await item(order);
  const { token, device_id } = await h.signIn(id("Manager"));
  const seen = async () => {
    const { rows } = await h.pool.query<{ last_seen_at: Date }>(
      "SELECT last_seen_at FROM auth_session WHERE device_id = $1",
      [device_id],
    );
    return rows[0]?.last_seen_at.getTime();
  };
  for (const [method, path, body] of [
    ["GET", approvalPaths.evidence(approval), undefined],
    ["POST", approvalPaths.brief(approval), { facts_version }],
  ] as const)
    for (const automatic of [true, false]) {
      await direct(
        "UPDATE auth_session SET last_seen_at = now() - interval '2 hours' WHERE device_id = $1",
        [device_id],
      );
      const before = await seen();
      const res = await h.app.request(path, {
        method,
        headers: {
          ...h.bearer(token),
          "content-type": "application/json",
          ...(automatic && { [AUTOMATIC_READ_HEADER]: "1" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      assert.equal(res.status, 200, path);
      assert.equal((await seen()) === before, automatic, path);
    }
});

describe("while Hum is reading", () => {
  /** Acts once Hum has read similar work, before it reads the approval again. */
  function duringRead(act: (left: number) => Promise<unknown>, times = 1) {
    const original = h.appPool.query.bind(h.appPool);
    let left = times;
    h.appPool.query = new Proxy(h.appPool.query, {
      async apply(_target, _self, args: Parameters<typeof original>) {
        const [sql] = args;
        if (
          left > 0 &&
          typeof sql === "string" &&
          sql.startsWith("SELECT time_zone FROM site")
        ) {
          left -= 1;
          await act(left);
        }
        return original(...args);
      },
    });
    return () => {
      h.appPool.query = original;
    };
  }

  const editing = (order: string) => (left: number) =>
    edit(order, { title: `Edited ${left}` });

  it("reads once more, and refuses with what changed when it still moves", async () => {
    await rule("Big jobs");
    const { order, approval } = await waiting();
    const before = (await item(order)).facts_version;
    let restore = duringRead(editing(order));
    try {
      const { facts_version } = await evidenceFor("Manager", approval);
      assert.notEqual(facts_version, before);
      assert.equal(facts_version, (await item(order)).facts_version);
    } finally {
      restore();
    }
    restore = duringRead(editing(order), 2);
    try {
      const answer = await getEvidence("Manager", approval);
      assert.deepEqual(movedIn(answer), ["title"]);
      const [change] = read(
        answer.what,
        fieldIn(answer.what, answer.body, "changes"),
        parseApprovalChanges,
      );
      assert.equal(change?.by?.id, id("Planner"));
    } finally {
      restore();
    }
  });

  it("refuses someone who may no longer open the approval", async () => {
    await rule("Any supervisor", {
      approver_person_id: null,
      approver_role: "Supervisor",
    });
    const { order, approval } = await waiting();
    const reassign = async () =>
      good(
        ask("Admin", "POST", approvalPaths.reassign(approval), {
          version: (await latest(order)).version,
          approver_person_id: id("Technician"),
        }),
      );
    for (const [name, act, expected] of [
      ["Rhea Sample", (p: string) => setRoles(p, "Technician"), 403],
      ["Rolf Sample", (p: string) => setRoles(p), 404],
      ["Rosa Sample", (p: string) => endAccess(p), 404],
      ["Ruth Sample", reassign, 403],
    ] as const) {
      const { person, by } = await someone(name, "Supervisor");
      const restore = duringRead(() => act(person));
      try {
        const answer = await getEvidence(by, approval);
        assert.equal(answer.status, expected, name);
        assert.equal(JSON.stringify(answer.body).includes("similar"), false);
      } finally {
        restore();
      }
    }
  });

  it("answers no labour cost to someone who stops seeing it", async () => {
    const { person, by } = await someone("Lise Sample", "Manager");
    await rule("Big jobs", { approver_person_id: person });
    await time((await past()).id, 60);
    const { approval } = await waiting();
    for (const [name, who, open, act] of [
      ["their role", by, false, () => setRoles(person, "Supervisor")],
      ["the site's setting", "Supervisor", true, () => openLabour(false)],
    ] as const) {
      await openLabour(open);
      assert.equal((await costsFor(who, approval))[0]?.labour, "60.00", name);
      const restore = duringRead(act);
      try {
        const [cost] = await costsFor(who, approval);
        assert.deepEqual(
          [cost?.excludes_labour, cost && "labour" in cost, cost?.total],
          [true, false, null],
          name,
        );
      } finally {
        restore();
      }
    }
  });
});
