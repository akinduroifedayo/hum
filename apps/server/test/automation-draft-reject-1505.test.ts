import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { type AutomationRule, parseAgentWithKey } from "@hum/session";
import {
  afterReject,
  confirmBody,
  type Drafted,
  draftedFrom,
} from "../../web/src/automation-rule-draft-model.ts";
import { createAutomationRulesApi } from "../../web/src/automation-rules-api.ts";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import {
  createRuleDraftProofs,
  createRuleDrafts,
  ruleDraftProofKey,
} from "../src/automation-draft.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { automationPlant } from "./automation-plant.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/**
 * Why `Reject` may clear a draft (#1505): for each way a Reject can end, what
 * Hum answers, what the list then says, and what the page does with the two.
 * The page's own calls go to the routes, and its `afterReject` reads the
 * answers. It records what happens today.
 */

const DAY = 24 * 60 * 60 * 1000;
const EMPTIED = "emptied";
const ENDED = "ended";
const RETRY = "Try again";
const UNCERTAIN =
  "Hum couldn’t confirm whether the draft was rejected. Press Reject again.";
const UNREAD = "Couldn’t load the automation rules";

const AI = {
  config: parseAiConfig(
    {
      install: "cloud",
      managed: {
        id: "sample",
        label: "Sample provider",
        base_url: "https://ai.example.test",
        check_path: "/check",
        request_path: "/run",
        no_training: true,
      },
    },
    { HUM_AI_MANAGED_KEY: "sample-key" },
  ),
  fetch: async () =>
    Response.json({
      outcome: "draft",
      name: "Line 3 breakdowns",
      event: { value: "work_order_created", said: "is created" },
      conditions: [
        { kind: "work_type", value: "breakdown", said: "breakdown" },
        { kind: "location", said: "Line 3" },
      ],
      actions: [
        {
          kind: "notify",
          said: "tell",
          recipients: [{ kind: "crew", said: "Crew B" }],
        },
      ],
    }),
};
const WORDS = "When a breakdown is created on Line 3, tell Crew B";

// The server's types have no browser, whose `fetch` the page's calls use.
declare global {
  interface RequestInit {
    cache?: "no-store";
  }
}

let h: SyncHarness;
/**
 * Drafts from another process of Hum on this database, which signs them with a
 * key of its own: one from before a restart, or one beside this one, without
 * HUM_AI_SECRET_KEY.
 */
let another: ReturnType<typeof createRuleDrafts>;
let offset = 0;
const now = () => Date.now() + offset;

before(async () => {
  h = await startSyncHarness({ now, ai: AI });
  another = createRuleDrafts({
    gateway: createAiGateway({ pool: h.appPool, ...AI }),
    rules: createAutomationRulesService({ pool: h.appPool, now }),
    proofs: createRuleDraftProofs(ruleDraftProofKey(null), now),
  });
});
after(() => h?.close());
beforeEach(() => {
  offset = 0;
});

/** What stands between the page and Hum for one call. */
type Way = (send: () => Promise<Response>) => Promise<Response>;
const straight: Way = (send) => send();
const unsent: Way = () => Promise.reject(new TypeError("no network"));
const unanswered: Way = async (send) => {
  await send();
  throw new TypeError("the answer was lost");
};
const unreadable: Way = async (send) => {
  await send();
  return new Response("<html>", { status: 200 });
};
const mismatched: Way = async (send) => {
  await send();
  return Response.json({
    decision: "accepted",
    rule_id: randomUUID(),
    edited: [],
    rules: [],
  });
};
const busy: Way = async () => new Response("<html>", { status: 503 });

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Mill ${++plants}`);
  await at.make("site_crew", { site_id: at.site, name: "Crew B" });
  const tokens = new Map<string, string>();
  const headersOf = async (who: string) => {
    const token = tokens.get(who) ?? (await h.signIn(who)).token;
    tokens.set(who, token);
    return h.bearer(token);
  };
  /** The page's own calls as `who`, each its own `way` to `server`. */
  const calls = (
    who: string | Record<string, string> = at.planner,
    ways: readonly Way[] = [],
  ) => {
    const left = [...ways];
    return createAutomationRulesApi(async (path, init) => {
      const headers = typeof who === "string" ? await headersOf(who) : who;
      return (left.shift() ?? straight)(async () =>
        h.app.request(`http://hum.test${path}`, {
          method: init?.method ?? "GET",
          headers: callHeaders(headers),
          ...(init?.body ? { body: init.body } : {}),
        }),
      );
    });
  };
  const api = calls();
  /** A draft on the page, with the body its `Confirm draft` sends. */
  const draft = async (from?: typeof another) => {
    const list = await api.list(at.site);
    assert.ok(list.ok && list.value.choices);
    const sent = from
      ? { ok: true, value: await from.draft(at.planner, at.site, WORDS) }
      : await api.draft(at.site, WORDS);
    assert.ok(sent.ok && "value" in sent && "kind" in sent.value);
    const reply = sent.value;
    assert.ok(reply.kind === "draft" && reply.preview);
    const one = draftedFrom(reply, list.value.choices, randomUUID());
    return { one, confirm: confirmBody(one, one.filled, reply.preview.key) };
  };
  /** Presses `Reject` as the page does (`reject` in RuleEditor.tsx). */
  const reject = async (
    one: Drafted,
    ...by: Parameters<typeof calls>
  ): Promise<{ hum: unknown; list: unknown; page: string }> => {
    const page = calls(...by);
    const site = at.site;
    const answer = await page.decide(site, { proof: one.proof, rule: null });
    if (answer.ok)
      return { hum: answer.value.decision, list: null, page: EMPTIED };
    const { error } = answer;
    const why = error.error === "server_error" ? error.status : error.error;
    const settled = why === "draft_decided" || why === "draft_expired";
    const read = settled ? await page.list(site) : null;
    const rules = read?.ok ? read.value.rules : null;
    const then = afterReject(error, one, rules);
    const found = rules?.find((rule) => rule.id === one.id);
    return {
      hum: why,
      list: settled ? (rules ? (found?.state.kind ?? "no rule") : "?") : null,
      page:
        then.kind === "made"
          ? `goes on from ${then.rule.name}`
          : then.kind === "kept"
            ? then.why
            : then.kind,
    };
  };
  const kept = async () =>
    (
      await h.pool.query<{ decision: string }>(
        `SELECT decision FROM automation_rule_draft_decision
         WHERE site_id = $1 ORDER BY sync_seq`,
        [at.site],
      )
    ).rows.map((row) => row.decision);
  /** What the audit trail says was decided here. */
  const trail = async () =>
    (
      await h.pool.query<{ decision: string }>(
        `SELECT after_value ->> 'decision' AS decision FROM audit_entry
         WHERE site_id = $1 AND table_name = 'automation_rule_draft_decision' ORDER BY id`,
        [at.site],
      )
    ).rows.map((row) => row.decision);
  const listed = async (id: string): Promise<AutomationRule | undefined> =>
    (await at.rules(at.planner, at.site)).find((rule) => rule.id === id);
  return { ...at, calls, api, draft, reject, kept, trail, listed };
}
type Plant = Awaited<ReturnType<typeof plant>>;

/** Waits until `count` of this database's connections are held up by a lock. */
async function held(count: number) {
  for (const end = Date.now() + 10_000; Date.now() < end; ) {
    const { rows } = await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.n ?? 0) >= count) return;
  }
  assert.fail(`${count} calls should be waiting on a lock`);
}

describe("Reject on a draft nobody decided", () => {
  it("is recorded once, also when its answer was lost and it is sent again", async () => {
    const at = await plant();
    const { one } = await at.draft();
    assert.deepEqual(await at.reject(one, at.planner, [unanswered]), {
      hum: "no_connection",
      list: null,
      page: UNCERTAIN,
    });
    assert.deepEqual(await at.kept(), ["rejected"], "recorded all the same");
    assert.deepEqual(await at.reject(one), {
      hum: "rejected",
      list: null,
      page: EMPTIED,
    });
    assert.deepEqual(await at.kept(), ["rejected"]);
    assert.deepEqual(await at.trail(), ["rejected"]);
  });
});

describe("Reject on a draft Hum doesn't know", () => {
  const unknown = { hum: "draft_not_found", list: null, page: RETRY };
  /** It stays on the page, and nothing says anybody rejected it. */
  const keepsUnverified = async (
    at: Plant,
    ...by: Parameters<Plant["reject"]>
  ) => {
    assert.deepEqual(await at.reject(...by), unknown);
    assert.deepEqual(await at.kept(), []);
    assert.deepEqual(await at.trail(), []);
  };

  it("ends an expired one with no rejection in the audit trail", async () => {
    const at = await plant();
    const { one } = await at.draft();
    offset = DAY + 1000;
    assert.deepEqual(await at.reject(one), {
      hum: "draft_expired",
      list: "no rule",
      page: ENDED,
    });
    assert.deepEqual(await at.kept(), []);
    assert.deepEqual(await at.trail(), []);
  });

  it("keeps one from before a restart without HUM_AI_SECRET_KEY, or with a changed proof", async () => {
    const at = await plant();
    const { one } = await at.draft();
    const [body = "", mac = ""] = one.proof.split(".");
    const other = `${mac.startsWith("A") ? "B" : "A"}${mac.slice(1)}`;
    await keepsUnverified(at, { ...one, proof: `${body}.${other}` });
    await keepsUnverified(at, (await at.draft(another)).one);
  });

  it("keeps another person's and another site's for whoever sent it, and leaves it to its own person", async () => {
    const at = await plant();
    const elsewhere = await plant();
    const { one } = await at.draft();
    const { person: mate } = await at.member("Mate Sample", "Planner");
    await keepsUnverified(at, one, mate);
    await keepsUnverified(elsewhere, one, elsewhere.planner);
    assert.equal((await at.reject(one)).hum, "rejected");
  });
});

describe("Reject after a Confirm whose answer was lost", () => {
  const since: [
    what: string,
    change: (at: Plant, id: string) => Promise<unknown>,
    list: string,
    page: string,
  ][] = [
    ["is there", async () => {}, "new", "goes on from Line 3 breakdowns"],
    [
      "was edited",
      (at, id) => at.change(at.planner, at.site, id, { name: "Mine" }),
      "new",
      "goes on from Mine",
    ],
    [
      "was switched on",
      (at, id) => at.switchOn(at.planner, at.site, id),
      "on",
      "goes on from Line 3 breakdowns",
    ],
    [
      "was removed",
      (at, id) => at.remove("automation_rule", id),
      "no rule",
      ENDED,
    ],
  ];
  for (const [what, change, list, page] of since)
    for (const expired of [false, true])
      it(`looks for the rule, which ${what}, with the proof ${expired ? "expired" : "good"}`, async () => {
        const at = await plant();
        const { one, confirm } = await at.draft();
        const lost = at.calls(at.planner, [unanswered]);
        assert.ok(!(await lost.decide(at.site, confirm)).ok);
        await change(at, one.id);
        if (expired) offset = DAY + 1000;
        assert.deepEqual(await at.reject(one), {
          hum: "draft_decided",
          list,
          page,
        });
        assert.deepEqual(await at.kept(), ["accepted"]);
        assert.deepEqual(await at.trail(), ["accepted"]);
      });
});

/** Runs `during` while a connection holds what `lock` takes, and then lets go. */
async function holding<T>(
  lock: string,
  id: string | number,
  during: () => Promise<T>,
): Promise<T> {
  const blocker = await h.pool.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query(lock, [id]);
    return await during();
  } finally {
    await blocker.query("COMMIT");
    blocker.release();
  }
}
const LOCK_PERSON = "SELECT 1 FROM person WHERE id = $1 FOR UPDATE";
const LOCK_SITE = "SELECT 1 FROM site WHERE id = $1 FOR UPDATE";

/** Runs `during` with every decision stopped as it is written, its proof read and its rule added. */
async function stoppedAtWriting<T>(during: () => Promise<T>): Promise<T> {
  await h.pool.query(
    `CREATE FUNCTION test_wait() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN PERFORM pg_advisory_xact_lock(1505); RETURN NEW; END $$;
     CREATE TRIGGER test_wait BEFORE INSERT ON automation_rule_draft_decision
       FOR EACH ROW EXECUTE FUNCTION test_wait()`,
  );
  try {
    return await holding("SELECT pg_advisory_xact_lock($1)", 1505, during);
  } finally {
    await h.pool.query(
      `DROP TRIGGER test_wait ON automation_rule_draft_decision;
       DROP FUNCTION test_wait()`,
    );
  }
}

describe("Reject while a Confirm is still on its way", () => {
  for (const expired of [false, true])
    it(`waits for one Hum has begun, then goes on from its rule, with the proof ${expired ? "expired since" : "good"}`, async () => {
      const at = await plant();
      const { one, confirm } = await at.draft();
      const both = await stoppedAtWriting(async () => {
        const confirming = at.api.decide(at.site, confirm);
        await held(1);
        if (expired) offset = DAY + 1000;
        const rejecting = at.reject(one);
        await held(2);
        return { confirming, rejecting };
      });
      assert.ok((await both.confirming).ok);
      assert.deepEqual(await both.rejecting, {
        hum: "draft_decided",
        list: "new",
        page: "goes on from Line 3 breakdowns",
      });
      assert.deepEqual(await at.kept(), ["accepted"]);
    });

  it("wins when it comes first, and the Confirm then saves nothing", async () => {
    const at = await plant();
    const { one, confirm } = await at.draft();
    // The Reject has the site, and waits for its rules' authors.
    const both = await holding(LOCK_PERSON, at.planner, async () => {
      const rejecting = at.reject(one);
      await held(1);
      const confirming = at.api.decide(at.site, confirm);
      await held(2);
      return { rejecting, confirming };
    });
    assert.equal((await both.rejecting).page, EMPTIED);
    assert.deepEqual(await both.confirming, {
      ok: false,
      error: { error: "draft_decided", rule_id: null },
    });
    assert.equal(await at.listed(one.id), undefined);
    assert.deepEqual(await at.kept(), ["rejected"]);
  });

  it("leaves no rule from a Confirm sent in time that Hum reads after the proof expired", async () => {
    const at = await plant();
    const { one, confirm } = await at.draft();
    const both = await holding(LOCK_SITE, at.site, async () => {
      const confirming = at.api.decide(at.site, confirm);
      await held(1);
      offset = DAY + 1000;
      const rejecting = at.reject(one);
      await held(2);
      return { confirming, rejecting };
    });
    const refused = { ok: false, error: { error: "draft_expired" } };
    assert.deepEqual(await both.rejecting, {
      hum: "draft_expired",
      list: "no rule",
      page: ENDED,
    });
    assert.deepEqual(await both.confirming, refused);
    assert.deepEqual(await at.api.decide(at.site, confirm), refused);
    assert.equal(await at.listed(one.id), undefined);
    assert.deepEqual(await at.kept(), []);
  });

  it("keeps a draft another server can still confirm", async () => {
    const at = await plant();
    const { one, confirm } = await at.draft(another);
    assert.deepEqual(await at.reject(one), {
      hum: "draft_not_found",
      list: null,
      page: RETRY,
    });
    assert.ok(
      !("error" in (await another.decide(at.planner, at.site, confirm))),
    );
    assert.equal((await at.listed(one.id))?.state.kind, "new");
    assert.deepEqual(await at.kept(), ["accepted"]);
  });
});

describe("Reject that didn't get through", () => {
  it("keeps the draft and can be pressed again, recorded or not", async () => {
    const at = await plant();
    for (const [way, hum, page, recorded] of [
      [unsent, "no_connection", UNCERTAIN, false],
      [unanswered, "no_connection", UNCERTAIN, true],
      [busy, 503, UNCERTAIN, false],
      [unreadable, 200, UNCERTAIN, true],
      [mismatched, 200, UNCERTAIN, true],
    ] as const) {
      const { one } = await at.draft();
      const before = (await at.kept()).length;
      assert.deepEqual(await at.reject(one, at.planner, [way]), {
        hum,
        list: null,
        page,
      });
      assert.equal((await at.kept()).length, before + Number(recorded));
      assert.equal((await at.reject(one)).page, EMPTIED);
      assert.equal((await at.kept()).length, before + 1);
    }
  });

  it("keeps the draft when Hum fails writing it, and writes nothing", async () => {
    const at = await plant();
    const { one } = await at.draft();
    await h.pool.query(
      `CREATE FUNCTION test_refuse_reject() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'refused by a test'; END $$;
       CREATE TRIGGER test_refuse_reject BEFORE INSERT ON automation_rule_draft_decision
         FOR EACH ROW EXECUTE FUNCTION test_refuse_reject()`,
    );
    try {
      assert.deepEqual(await at.reject(one), {
        hum: 500,
        list: null,
        page: UNCERTAIN,
      });
    } finally {
      await h.pool.query(
        "DROP TRIGGER test_refuse_reject ON automation_rule_draft_decision",
      );
    }
    assert.deepEqual(await at.kept(), []);
    assert.equal((await at.reject(one)).page, EMPTIED);
  });

  it("keeps the draft while the list can't be read, whether or not it holds a rule", async () => {
    const at = await plant();
    const made = await at.draft();
    assert.ok((await at.api.decide(at.site, made.confirm)).ok);
    const gone = await at.draft();
    for (const way of [unsent, busy, unreadable]) {
      const ways = [straight, way];
      offset = 0;
      assert.deepEqual(await at.reject(made.one, at.planner, ways), {
        hum: "draft_decided",
        list: "?",
        page: UNREAD,
      });
      offset = DAY + 1000;
      assert.deepEqual(await at.reject(gone.one, at.planner, ways), {
        hum: "draft_expired",
        list: "?",
        page: UNREAD,
      });
    }
  });
});

describe("Reject by someone who may not", () => {
  it("refuses a lost role, a lost sign-in, a lost site and a key without recording a decision", async () => {
    const at = await plant();
    const { person, membership } = await at.member("Moved Sample", "Planner");
    const { one } = await at.draft();
    const refused = async (
      who: string | Record<string, string>,
      hum: unknown,
    ) => {
      assert.deepEqual(await at.reject(one, who), {
        hum,
        list: null,
        page: "refused",
      });
      assert.deepEqual(await at.kept(), []);
    };
    await refused({}, 401);
    await at.edit("site_member", membership, { roles: ["Technician"] });
    await refused(person, "role_refused");
    await at.remove("site_member", membership);
    await refused(person, "not_found");

    const admin = h.bearer((await h.signIn(h.admin)).token);
    const agent = await at.call(admin, "POST", "/api/agents", {
      kind: "agent",
      name: `Sample agent ${plants}`,
      acts_for_id: null,
      sites: [{ site_id: at.site, roles: ["Manager"] }],
      company_role: null,
    });
    assert.equal(agent.status, 201, agent.text);
    await refused(h.bearer(parseAgentWithKey(agent.json()).key.key), 403);

    await at.remove("site", at.site);
    await refused(at.planner, "not_found");
  });

  it("cannot establish a decision from the list after the role goes", async () => {
    const at = await plant();
    const { one } = await at.draft();
    offset = DAY + 1000;
    const losesRole: Way = async (send) => {
      await at.edit("site_member", at.plannerRole, { roles: ["Requester"] });
      return send();
    };
    assert.deepEqual(await at.reject(one, at.planner, [straight, losesRole]), {
      hum: "draft_expired",
      list: "?",
      page: UNREAD,
    });
  });
});
