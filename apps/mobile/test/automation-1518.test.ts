import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AutomationRule,
  parseAutomationRules,
  roles,
  type Session,
  sampleSession,
} from "@hum/session";
import * as model from "../src/automation/model.ts";
import { previewAs } from "../src/shell/session.ts";
import {
  mayManageAutomation,
  screenLost,
  sheetGroups,
} from "../src/shell/sheet.ts";
import { drawAutomation } from "./automation-1518-draw.ts";
import { platforms, styleOf } from "./draw-part.ts";
import { said, texts } from "./inbox-screen.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import { frame } from "./yoga-style.ts";

type Platform = (typeof platforms)[number];
const when = "2026-12-22T15:22:00Z";
const on: AutomationRule = {
  id: "line",
  name: "Mill breakdowns",
  version: 8,
  author: { id: "builder", name: "Dara Elm" },
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [], roles: ["Planner"], crews: [] }],
  refs: [],
  needs_preview: true,
  state: { kind: "on", by: "Dara Elm", at: when },
  runs: { week: 6, last: "2026-12-22T08:05:00Z" },
};
const paused: AutomationRule = {
  ...on,
  version: 9,
  needs_preview: false,
  state: { kind: "paused", by: "Kit Reed", at: when },
};
const hum: AutomationRule = {
  ...on,
  state: { kind: "paused_by_hum", reason: "author_gone", at: null },
};
const path = "https://mill.example/api/sites/press/automation-rules";

function statusOf(error: string) {
  if (error === "too_many_requests") return 429;
  if (error === "session_ended" || error === "signed_out") return 401;
  if (error === "admin_only" || error === "role_refused") return 403;
  if (error === "not_found") return 404;
  return 409;
}

function phone(
  look: Platform | { platform: Platform; fontScale: number },
  ...answers: unknown[]
) {
  const sent: {
    url: string;
    method?: string | undefined;
    body: unknown;
    token: string | null;
  }[] = [];
  const { props, lost, closed, show } = drawAutomation(
    async (url, init) => {
      sent.push({
        url,
        method: init.method,
        body: init.body ? JSON.parse(String(init.body)) : null,
        token: new Headers(init.headers).get("authorization"),
      });
      const answer = await answers.shift();
      if (!answer) throw new Error("offline");
      return Response.json(answer, {
        status:
          typeof answer === "object" && "error" in answer
            ? statusOf(String(answer.error))
            : 200,
      });
    },
    {
      server: "https://mill.example",
      token: "test",
      site: { id: "press", name: "River Mill", time_zone: "UTC" },
      admin: false,
      online: true,
    },
    typeof look === "string" ? { platform: look } : look,
  );
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      show();
      await new Promise((done) => setImmediate(done));
    }
    return show();
  };
  return { settle, props, sent, lost, closed };
}

for (const platform of platforms) {
  test(`${platform}: large text reads each rule in order with the full reason and stacked facts`, async () => {
    const app = phone(platform, {
      rules: [
        on,
        { ...paused, id: "second", name: "Second" },
        { ...hum, id: "third", name: "Third" },
        {
          ...hum,
          id: "fourth",
          name: "Fourth",
          state: { kind: "paused_by_hum", reason: "too_many_runs", at: when },
        },
      ],
    });
    const list = await app.settle();
    assert.deepEqual(
      heard(list).filter((s) => s.startsWith("[") && !s.includes("Manage")),
      [
        "[Mill breakdowns, On]",
        "[Second, Paused by Kit Reed, 22 Dec]",
        "[Third, Paused by Hum. Dara Elm can’t build rules here any more.]",
        "[Fourth, Paused by Hum on 22 Dec. It ran more than 100 times in an hour.]",
      ],
    );
    tap(list, "Mill breakdowns, On");
    const page = await app.settle();
    assert.doesNotMatch(heard(page).join(" "), /Unavailable/);
    const visible = texts(page).filter((part) => styleOf(part).opacity !== 0);
    const words = visible.map(said);
    assert.ok(words.includes("Mill") && words.includes("breakdowns"));
    assert.ok(
      words.includes(
        "When a work order is created, if the work type is Breakdown, tell Planner.",
      ),
    );
    for (const part of visible) {
      const { x, width } = frame(part.node);
      assert.ok(x >= -0.5 && x + width <= 390.5, said(part));
      if (said(part).includes(" "))
        assert.equal(part.props.lines, undefined, said(part));
    }
    const author = page.parts.find(
      (p) => p.props.accessibilityLabel === "Author, Dara Elm",
    );
    assert.equal(styleOf(author).flexDirection, "column");
  });
}

test("pause and resume once each with the current site, bearer and version", async () => {
  const app = phone(
    "ios",
    { rules: [on] },
    { rules: [paused] },
    { rules: [on] },
  );
  tap(await app.settle(), "Mill breakdowns, On");
  const page = await app.settle();
  tap(page, "Pause");
  tap(page, "Pause");
  const changed = await app.settle();
  assert.match(heard(changed).join(" "), /Paused by Kit Reed/);
  tap(page, "Pause");
  tap(changed, "Resume");
  assert.match(heard(await app.settle()).join(" "), /is on from now/);
  assert.deepEqual(app.sent, [
    { url: path, method: "GET", body: null, token: "Bearer test" },
    {
      url: `${path}/line/pause`,
      method: "POST",
      body: { version: 8 },
      token: "Bearer test",
    },
    {
      url: `${path}/line/switch-on`,
      method: "POST",
      body: { version: 9 },
      token: "Bearer test",
    },
  ]);
});

test("Hum pause shows the reason, author change and preview before resuming", async () => {
  const preview = {
    key: "checked",
    days: 12,
    from: when,
    unknown: 1,
    matches: [
      {
        event_id: "first",
        record_id: "job",
        record_table: "work_order",
        at: when,
        code: "WO-53",
        title: "New belt",
        planning: [],
      },
    ],
  };
  const app = phone("android", { rules: [hum] }, preview, { rules: [on] });
  tap(
    await app.settle(),
    "Mill breakdowns, Paused by Hum. Dara Elm can’t build rules here any more.",
  );
  tap(await app.settle(), "Resume");
  const dialog = await app.settle();
  assert.match(heard(dialog).join(" "), /You become its author.*12.*WO-53/s);
  assert.equal(app.sent.length, 2);
  assert.deepEqual(app.sent[1]?.body, {
    id: on.id,
    event: on.event,
    conditions: on.conditions,
    actions: on.actions,
  });
  assert.equal(app.sent[1]?.url, `${path}/preview`);
  tap(dialog, "Resume");
  await app.settle();
  assert.deepEqual(app.sent[2]?.body, { version: 8, preview_key: "checked" });
});

test("offline reads are dated, never queued and dropped when the session changes", async () => {
  const app = phone("ios", { rules: [on] }, { rules: [] });
  tap(await app.settle(), "Mill breakdowns, On");
  const before = await app.settle();
  app.props.online = false;
  const offline = await app.settle();
  assert.match(
    heard(offline).join(" "),
    /As it was at .*Needs a connection.*\[Pause\] dimmed/,
  );
  tap(before, "Pause");
  app.props.token = "next";
  assert.doesNotMatch(
    heard(await app.settle()).join(" "),
    /Mill breakdowns|Dara Elm/,
  );
  app.props.online = true;
  assert.ok(
    heard(await app.settle()).includes("No automation rules at this site."),
  );
  assert.deepEqual(
    app.sent.map((s) => s.method),
    ["GET", "GET"],
  );
});

test("off and restored rules stay on the computer, including for Admins", async () => {
  for (const kind of ["new", "restored"])
    for (const admin of [true, false]) {
      const app = phone("android", {
        rules: [{ ...on, state: { kind, at: null }, needs_preview: false }],
      });
      app.props.admin = admin;
      tap(
        await app.settle(),
        kind === "new"
          ? "Mill breakdowns, Off"
          : "Mill breakdowns, Off since the restore",
      );
      const page = heard(await app.settle()).join(" ");
      assert.match(
        page,
        kind === "restored" && !admin
          ? /An Admin can switch it on/
          : /Switch it on from a computer/,
      );
      assert.doesNotMatch(page, /\[Pause\]|\[Resume\]/);
    }
});

test("refusal removes sensitive details and old callbacks cannot write", async () => {
  for (const error of ["role_refused", "signed_out", "session_ended"]) {
    const app = phone("ios", { rules: [on] }, { error });
    tap(await app.settle(), "Mill breakdowns, On");
    const before = await app.settle();
    tap(before, "Pause");
    const denied = heard(await app.settle()).join(" ");
    assert.doesNotMatch(denied, /Dara Elm|Mill breakdowns|\[Pause\]/);
    assert.match(denied, /can’t open/);
    tap(before, "Pause");
    assert.equal(app.sent.length, 2);
    assert.deepEqual(app.lost, error === "role_refused" ? [] : [error]);
  }
});

test("a conflict reloads without replaying a write", async () => {
  for (const error of [
    "automation_rule_changed",
    "automation_order_changed",
    "preview_needed",
  ]) {
    const app = phone(
      "android",
      { rules: [on] },
      { error },
      { rules: [paused] },
    );
    tap(await app.settle(), "Mill breakdowns, On");
    tap(await app.settle(), "Pause");
    assert.match(heard(await app.settle()).join(" "), /Paused by Kit Reed/);
    assert.deepEqual(
      app.sent.map((s) => s.method),
      ["GET", "POST", "GET"],
    );
  }
});

test("failed read retries, failed pause leaves the rule on", async () => {
  const app = phone("ios", null, { rules: [on] }, null);
  tap(await app.settle(), "Try again");
  tap(await app.settle(), "Mill breakdowns, On");
  tap(await app.settle(), "Pause");
  assert.match(
    heard(await app.settle()).join(" "),
    /Not paused. Try again.*\[Pause\]/,
  );
});

test("a late write response from a previous site cannot replace this site's rules", async () => {
  let reply!: (value: unknown) => void;
  const pending = new Promise((resolve) => {
    reply = resolve;
  });
  const app = phone("android", { rules: [on] }, pending, { rules: [] });
  tap(await app.settle(), "Mill breakdowns, On");
  const first = await app.settle();
  tap(first, "Pause");
  await app.settle();
  app.props.site = { ...app.props.site, id: "north", name: "North Mill" };
  await app.settle();
  reply({ rules: [paused] });
  const list = heard(await app.settle()).join(" ");
  assert.match(list, /North Mill.*No automation rules/);
  assert.doesNotMatch(list, /Mill breakdowns|Kit Reed/);
  tap(first, "Pause");
  assert.deepEqual(
    app.sent.map((s) => s.url),
    [path, `${path}/line/pause`, path.replace("/press/", "/north/")],
  );
});

test("a cancelled Hum confirmation cannot be reused", async () => {
  const app = phone("ios", { rules: [{ ...hum, needs_preview: false }] });
  tap(
    await app.settle(),
    "Mill breakdowns, Paused by Hum. Dara Elm can’t build rules here any more.",
  );
  tap(await app.settle(), "Resume");
  const dialog = await app.settle();
  tap(dialog, "Cancel");
  await app.settle();
  tap(dialog, "Resume");
  assert.equal(app.sent.length, 1);
});

test("a rule switched off by a restore while pausing is never reported as paused", async () => {
  const app = phone(
    "ios",
    { rules: [on] },
    { rules: [{ ...on, state: { kind: "restored", at: null } }] },
  );
  tap(await app.settle(), "Mill breakdowns, On");
  tap(await app.settle(), "Pause");
  const page = heard(await app.settle()).join(" ");
  assert.match(page, /Off since the restore/);
  assert.doesNotMatch(page, /is paused|\[Resume\]/);
});

const ID = "00000000-0000-4000-8000-00000000000";
const refs = [
  { kind: "lead", id: `${ID}1`, code: null, name: "Moss Lark" },
  { kind: "crew", id: `${ID}2`, code: null, name: "Crew B" },
  { kind: "sub_type", id: `${ID}3`, code: null, name: "Leak" },
  { kind: "checklist_template", id: `${ID}4`, code: null, name: "Seal check" },
  { kind: "part", id: `${ID}5`, code: "PRT-0007", name: "Shaft seal" },
  { kind: "meter", id: `${ID}6`, code: "AST-0304", name: "Bearing heat" },
  { kind: "webhook", id: `${ID}7`, code: null, name: "Line board" },
  { kind: "webhook", id: `${ID}8`, code: null, name: "Stores board" },
].map((ref) => ({ ...ref, gone: false })) as AutomationRule["refs"];
const does = {
  lead: { kind: "fill_lead", value: `${ID}1` },
  crew: { kind: "fill_crew", value: `${ID}2` },
  subType: { kind: "fill_sub_type", value: `${ID}3` },
  check: { kind: "apply_readiness", checks: ["parts_kitted"] },
  checks: {
    kind: "apply_readiness",
    checks: ["parts_kitted", "machine_available", "permit_or_lockout"],
  },
  checklist: { kind: "apply_checklist", value: `${ID}4` },
  raise: {
    kind: "raise_work_order",
    title: "Change the seal",
    work_type: "corrective",
    urgency: "high",
  },
  purchase: { kind: "suggest_purchase", part: `${ID}5`, quantity: 1200 },
  tell: { kind: "notify", people: [], roles: ["Planner"], crews: [`${ID}2`] },
  call: { kind: "webhook", webhook: `${ID}7` },
  callStores: { kind: "webhook", webhook: `${ID}8` },
} satisfies Record<string, AutomationRule["actions"][number]>;
const RAISES =
  "raise the work order “Change the seal” with work type Corrective and urgency High";
const SUGGESTS = "suggest a purchase request for 1200 × PRT-0007 · Shaft seal";

for (const platform of platforms)
  test(`${platform}: a rule's page says each thing it does, whole at large text`, async () => {
    for (const [actions, words] of [
      [[does.lead], "fill in Moss Lark as lead"],
      [[does.crew], "fill in Crew B"],
      [[does.subType], "fill in sub-type Leak"],
      [
        [does.subType, does.crew, does.lead],
        "fill in Moss Lark as lead, Crew B and sub-type Leak",
      ],
      [[does.check], "choose the readiness check Parts kitted"],
      [
        [does.checks],
        "choose the readiness checks Parts kitted, Machine available and Permit or lockout",
      ],
      [[does.checklist], "use the checklist Seal check"],
      [[does.raise], RAISES],
      [[does.purchase], SUGGESTS],
      [[does.tell, does.crew], "fill in Crew B and tell Planner, Crew B"],
      [[does.call], "call Line board"],
      [
        [does.call, does.tell, does.callStores, does.crew],
        "fill in Crew B, tell Planner, Crew B and call Line board and Stores board",
      ],
      [
        [does.tell, does.purchase, does.raise],
        `${RAISES}, ${SUGGESTS} and tell Planner, Crew B`,
      ],
      [
        [
          does.lead,
          does.check,
          does.checklist,
          does.raise,
          does.purchase,
          does.tell,
        ],
        `fill in Moss Lark as lead, choose the readiness check Parts kitted, use the checklist Seal check, ${RAISES}, ${SUGGESTS} and tell Planner, Crew B`,
      ],
    ] as const) {
      // Through the parser, as the phone reads it.
      const app = phone(platform, { rules: [{ ...on, refs, actions }] });
      tap(await app.settle(), "Mill breakdowns, On");
      const page = await app.settle();
      const part = texts(page).find((p) => said(p).startsWith("When "));
      assert.ok(part, words);
      assert.equal(
        said(part),
        `When a work order is created, if the work type is Breakdown, ${words}.`,
      );
      assert.equal(part.props.lines, undefined, words);
      const { x, width } = frame(part.node);
      assert.ok(x >= -0.5 && x + width <= 390.5, words);
      assert.ok(heard(page).includes("[Pause]"), words);
    }
  });

test("what an action names says when it is gone, and never disappears", () => {
  const rule = { ...on, conditions: [], actions: [does.crew, does.purchase] };
  assert.equal(
    model.ruleSentence({
      ...rule,
      refs: refs.map((ref) => ({ ...ref, gone: true })),
    }),
    "When a work order is created, fill in Crew B (no longer available) and suggest a purchase request for 1200 × PRT-0007 · Shaft seal (no longer available).",
  );
  assert.equal(
    model.ruleSentence({ ...rule, refs: [] }),
    "When a work order is created, fill in Unavailable and suggest a purchase request for 1200 × Unavailable.",
  );
});

test("a reading condition names its meter or kind, and the limit with its unit", () => {
  const past = { is: "over", limit: 1250.5, unit: "°C" } as const;
  for (const [value, words] of [
    [{ meter_id: `${ID}6`, ...past }, "Bearing heat on AST-0304 is over"],
    [
      { meter_id: `${ID}6`, ...past, is: "under" },
      "Bearing heat on AST-0304 is under",
    ],
    [{ meter_kind: "hours", ...past }, "any hours meter is over"],
    [{ meter_kind: "counter", ...past }, "any counter is over"],
  ] as const)
    assert.equal(
      model.ruleSentence({
        ...on,
        event: "meter_reading_confirmed",
        conditions: [{ kind: "reading", value }],
        actions: [does.raise],
        refs,
      }),
      `When a meter reading is confirmed, if ${words} 1,250.5 °C, ${RAISES}.`,
    );
});

test("the sentence names each event and only says if for conditions", () => {
  assert.equal(
    model.ruleSentence(on),
    "When a work order is created, if the work type is Breakdown, tell Planner.",
  );
  const events = {
    work_order_created: "a work order is created",
    work_order_status_moved: "a work order changes status",
    asset_created: "an asset is created",
    asset_changed: "an asset changes",
    location_created: "a location is created",
    location_changed: "a location changes",
    pm_created: "a PM is created",
    pm_changed: "a PM changes",
    approval_waiting: "a work order waits for approval",
    approval_approved: "a work order is approved",
    approval_rejected: "a work order is rejected",
    approval_reassigned: "a work order’s approval is reassigned",
    work_on_hold: "a work order is put on hold",
    work_moved_back: "a work order is moved back",
    work_cancelled: "a work order is cancelled",
    work_reopened: "a work order is reopened",
    breakdown_on_the_spot: "a Breakdown is raised on the spot",
    safety_on_the_spot: "Safety work is raised on the spot",
    priority_one_created: "a Priority 1 work order is created",
    work_commented: "someone comments on a work order",
    pm_work_order_created: "a PM work order is created",
    pm_cycle_outcome_recorded: "a PM cycle outcome is recorded",
    work_assigned: "a work order is assigned to someone or to a crew",
    work_rescheduled: "a work order’s day or shift changes",
    work_due: "a work order is due today or overdue",
    work_parts_moved: "reserved parts are moved to another work order",
    work_parts_short: "there are not enough parts for a work order",
    work_parts_issued: "parts are issued to a work order",
    work_parts_returned: "parts from a work order are returned to stock",
    work_parts_picked: "parts for a work order are picked",
    work_parts_kit_ready: "a work order’s parts are ready to collect",
    meter_reading_confirmed: "a meter reading is confirmed",
  } satisfies Record<AutomationRule["event"], string>;
  for (const event of Object.keys(events) as AutomationRule["event"][])
    assert.equal(
      model.ruleSentence({ ...on, event, conditions: [] }),
      `When ${events[event]}, tell Planner.`,
    );
});

for (const platform of platforms)
  test(`${platform}: each of the nine work events reads whole at large text, with every condition it can have`, async () => {
    const refs = (
      ["sub_type", "asset", "asset_type", "location", "crew", "shift"] as const
    ).map((kind) => ({ kind, id: kind, code: null, name: kind, gone: false }));
    const conditions: AutomationRule["conditions"] = [
      { kind: "work_type", value: "breakdown" },
      { kind: "priority", value: 1 },
      ...refs.map(({ kind, id }) => ({ kind, value: id })),
    ];
    for (const [event, words] of Object.entries({
      work_assigned: "a work order is assigned to someone or to a crew",
      work_rescheduled: "a work order’s day or shift changes",
      work_due: "a work order is due today or overdue",
      work_parts_moved: "reserved parts are moved to another work order",
      work_parts_short: "there are not enough parts for a work order",
      work_parts_issued: "parts are issued to a work order",
      work_parts_returned: "parts from a work order are returned to stock",
      work_parts_picked: "parts for a work order are picked",
      work_parts_kit_ready: "a work order’s parts are ready to collect",
    })) {
      // Not through the parser, which takes only real ids.
      const drawn = model.ruleSentence({
        ...on,
        event: event as AutomationRule["event"],
        conditions,
        refs,
      });
      const sentence = `When ${words}, if the work type is Breakdown, the priority is P1, the sub-type is sub_type, the asset is asset, the asset type is asset_type, the location is at or under location, the crew is crew, the shift is shift, tell Planner.`;
      assert.equal(drawn, sentence);
      const app = phone(platform, {
        rules: [{ ...on, event, conditions: conditions.slice(0, 2) }],
      });
      tap(await app.settle(), "Mill breakdowns, On");
      const page = await app.settle();
      const part = texts(page).find((p) => said(p).startsWith("When "));
      assert.ok(part, event);
      assert.equal(
        said(part),
        `When ${words}, if the work type is Breakdown, the priority is P1, tell Planner.`,
      );
      assert.equal(part.props.lines, undefined, event);
      const { x, width } = frame(part.node);
      assert.ok(x >= -0.5 && x + width <= 390.5, event);
      assert.ok(heard(page).includes("[Pause]"), event);
    }
  });

for (const error of ["not_found", "admin_only"]) {
  test(`${error} during a change returns to the refreshed list`, async () => {
    const restored = { ...on, state: { kind: "restored", at: null } };
    const app = phone(
      "ios",
      { rules: [on] },
      { error },
      { rules: error === "not_found" ? [] : [restored] },
    );
    tap(await app.settle(), "Mill breakdowns, On");
    tap(await app.settle(), "Pause");
    const page = heard(await app.settle()).join(" ");
    assert.match(page, /The rules changed/);
    assert.match(
      page,
      error === "not_found"
        ? /No automation rules at this site/
        : /\[Mill breakdowns, Off since the restore\]/,
    );
    assert.doesNotMatch(page, /Author|can’t open/);
    assert.deepEqual(
      app.sent.map((s) => s.method),
      ["GET", "POST", "GET"],
    );
  });
}

test("not_found on preview reloads and a missing site on GET denies access", async () => {
  const app = phone(
    "android",
    { rules: [{ ...paused, needs_preview: true }] },
    { error: "not_found" },
    { error: "not_found" },
  );
  tap(await app.settle(), "Mill breakdowns, Paused by Kit Reed, 22 Dec");
  tap(await app.settle(), "Resume");
  assert.match(heard(await app.settle()).join(" "), /can’t open/);
  assert.deepEqual(
    app.sent.map((s) => s.url),
    [path, `${path}/preview`, path],
  );
});

const limited = { error: "too_many_requests" };
test("a rate-limited list can retry", async () => {
  const app = phone("ios", limited, { rules: [on] });
  const failed = await app.settle();
  assert.match(heard(failed).join(" "), /Couldn’t load the automation rules/);
  tap(failed, "Try again");
  assert.ok(heard(await app.settle()).includes("[Mill breakdowns, On]"));
});
test("a rate-limited pause keeps the rule on", async () => {
  const app = phone("ios", { rules: [on] }, limited);
  tap(await app.settle(), "Mill breakdowns, On");
  tap(await app.settle(), "Pause");
  assert.match(
    heard(await app.settle()).join(" "),
    /Not paused. Try again.*\[Pause\]/,
  );
});

const personLabel = "Mill breakdowns, Paused by Kit Reed, 22 Dec";
for (const preview of [true, false]) {
  test(`a failed ${preview ? "preview" : "switch-on"} leaves the rule paused`, async () => {
    const app = phone(
      "ios",
      { rules: [{ ...paused, needs_preview: preview }] },
      limited,
    );
    tap(await app.settle(), personLabel);
    tap(await app.settle(), "Resume");
    const page = heard(await app.settle()).join(" ");
    assert.match(page, /Paused by Kit Reed/);
    assert.match(page, /Not resumed. Try again.*\[Resume\]/);
    assert.equal(
      app.sent[1]?.url,
      preview ? `${path}/preview` : `${path}/line/switch-on`,
    );
  });
}
const overLimit = {
  ...hum,
  state: { kind: "paused_by_hum", reason: "too_many_runs", at: null },
} as const;
for (const rule of [overLimit, { ...paused, needs_preview: true }]) {
  test(`${rule.state.kind} confirms the preview and resumes with its key`, async () => {
    const preview = {
      key: "current",
      days: 18,
      from: when,
      unknown: 0,
      matches: [],
    };
    const app = phone("android", { rules: [rule] }, preview, { rules: [on] });
    const reason = "It ran more than 100 times in an hour.";
    const automatic = rule.state.kind === "paused_by_hum";
    tap(
      await app.settle(),
      automatic ? `Mill breakdowns, Paused by Hum. ${reason}` : personLabel,
    );
    tap(await app.settle(), "Resume");
    const dialog = await app.settle();
    const words = heard(dialog).join(" ");
    assert.match(words, /Days covered: 18. Would have matched: 0/);
    if (automatic)
      assert.ok(words.slice(words.lastIndexOf("Resume “")).includes(reason));
    assert.equal(app.sent.length, 2);
    assert.equal(app.sent[1]?.url, `${path}/preview`);
    tap(dialog, "Resume");
    assert.ok(heard(await app.settle()).includes("[Pause]"));
    assert.equal(app.sent[2]?.url, `${path}/line/switch-on`);
    assert.deepEqual(app.sent[2]?.body, {
      version: rule.version,
      preview_key: preview.key,
    });
  });
}

/** One day in all three, though the instants they start at are 25 hours apart. */
const zones = ["Pacific/Pago_Pago", "UTC", "Pacific/Kiritimati"];
const at = (iso: string) => new Date(iso);

test("a restored rule names the site's day of the restore and has no button for any role", async () => {
  for (const time_zone of zones)
    for (const role of ["Admin", "Manager", "Planner"] as const)
      for (const day of ["2026-12-24", null]) {
        const app = phone("ios", {
          rules: [{ ...on, state: { kind: "restored", at: day } }],
        });
        app.props.site = { ...app.props.site, time_zone };
        app.props.admin = role === "Admin";
        const state = `Off since the restore${day ? " on 24 Dec" : ""}`;
        const list = await app.settle();
        assert.ok(heard(list).includes(`[Mill breakdowns, ${state}]`));
        tap(list, `Mill breakdowns, ${state}`);
        const page = heard(await app.settle());
        const why = `${role} in ${time_zone}`;
        assert.ok(page.includes(state), why);
        assert.equal(
          page.includes(
            "Switch it on from a computer, where you can see what it would have done.",
          ),
          role === "Admin",
          why,
        );
        assert.equal(
          page.includes("An Admin can switch it on, from a computer."),
          role !== "Admin",
          why,
        );
        assert.deepEqual(
          page.filter((words) => words.startsWith("[")),
          ["[Back to Automation rules]"],
          "only the way back",
        );
        assert.equal(app.sent.length, 1, why);
      }
});

for (const platform of platforms)
  for (const fontScale of [1, 2])
    test(`${platform} at ${fontScale * 100}%: the facts read as label and value, on the site's clock`, async () => {
      for (const [runs, last, week] of [
        [{ week: 1, last: when }, "23 Dec 2026, 05:22", "1 time"],
        [{ week: 6, last: when }, "23 Dec 2026, 05:22", "6 times"],
        [{ week: 0, last: when }, "23 Dec 2026, 05:22", "0 times"],
        [{ week: 0, last: null }, "Not yet", "0 times"],
      ] as const) {
        const app = phone(
          { platform, fontScale },
          { rules: [{ ...on, runs }] },
        );
        app.props.site = { ...app.props.site, time_zone: "Pacific/Kiritimati" };
        tap(await app.settle(), "Mill breakdowns, On");
        const page = await app.settle();
        const facts = [
          ["Author", "Dara Elm"],
          ["Last ran", last],
          ["Ran this week", week],
        ];
        const read = heard(page);
        const first = read.indexOf("Author, Dara Elm");
        assert.deepEqual(
          read.slice(first, first + 3),
          facts.map((fact) => fact.join(", ")),
        );
        for (const [label = "", value = ""] of facts) {
          const row = page.parts.find(
            (p) => p.props.accessibilityLabel === `${label}, ${value}`,
          );
          assert.ok(row?.props.accessible);
          assert.equal(
            styleOf(row).flexDirection,
            fontScale === 2 ? "column" : "row",
          );
          const words = texts(page).filter((p) => p.path.startsWith(row.path));
          assert.deepEqual(words.map(said), [label, value]);
          for (const part of words) {
            const { x, width } = frame(part.node);
            assert.ok(x >= -0.5 && x + width <= 390.5, said(part));
            assert.equal(part.props.lines, undefined, said(part));
          }
        }
      }
    });

test("a pause says the time today and the day otherwise, by the site's clock", () => {
  const person = (now: string, zone: string) =>
    model.ruleState(paused, zone, at(now));
  const byHum = (now: string, zone: string) =>
    model.ruleState(
      { ...hum, state: { ...overLimit.state, at: when } },
      zone,
      at(now),
    );
  const reason = "It ran more than 100 times in an hour.";
  // Paused at 15:22 UTC: 04:22 in Pago Pago, and 05:22 the next day in Kiritimati.
  for (const [zone, now, time, day] of [
    ["UTC", "2026-12-22T23:59:00Z", "15:22", null],
    ["UTC", "2026-12-23T00:00:00Z", null, "22 Dec"],
    ["Pacific/Pago_Pago", "2026-12-23T10:59:00Z", "04:22", null],
    ["Pacific/Pago_Pago", "2026-12-23T11:00:00Z", null, "22 Dec"],
    ["Pacific/Kiritimati", "2026-12-23T09:59:00Z", "05:22", null],
    ["Pacific/Kiritimati", "2026-12-23T10:00:00Z", null, "23 Dec"],
  ] as const) {
    assert.equal(person(now, zone), `Paused by Kit Reed, ${time ?? day}`);
    assert.equal(
      byHum(now, zone),
      `Paused by Hum ${time ? `at ${time}` : `on ${day}`}. ${reason}`,
    );
  }
});

test("the screen judges today by the clock now, in the list, the page and the question", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at("2026-12-22T16:00:00Z") });
  const rule = {
    ...overLimit,
    needs_preview: false,
    state: { ...overLimit.state, at: when },
  };
  const app = phone("ios", { rules: [rule] });
  const state =
    "Paused by Hum at 15:22. It ran more than 100 times in an hour.";
  tap(await app.settle(), `Mill breakdowns, ${state}`);
  const page = await app.settle();
  assert.ok(heard(page).includes(state));
  tap(page, "Resume");
  assert.equal(
    heard(await app.settle()).filter((words) => words === state).length,
    2,
  );
});

const holding = (
  rolesAt: Session["rolesAt"],
  over: Partial<Session> = {},
): Session => ({ ...sampleSession, currentSiteCode: "D02", rolesAt, ...over });
const offersRules = (session: Session) =>
  sheetGroups(session).some((group) =>
    group.rows.some((row) => row.kind === "screen" && row.id === "automation"),
  );

test("Planners, Managers and Admins of the open site get the row and the screen, and nobody else", () => {
  const builders = ["Planner", "Manager", "Admin"];
  for (const role of roles)
    for (const session of [
      holding({ D02: [role], T01: [] }),
      previewAs(role),
      holding({ D02: ["Viewer", role], T01: ["Viewer"] }),
    ]) {
      const may = builders.includes(role);
      assert.equal(offersRules(session), may, role);
      assert.equal(mayManageAutomation(session), may, role);
      assert.equal(screenLost("automation", session), !may, role);
    }
  for (const role of ["Manager", "Admin"] as const) {
    const session = holding(
      { D02: [role], T01: [role] },
      { companyRole: role },
    );
    assert.ok(offersRules(session), `company ${role}`);
    assert.equal(screenLost("automation", session), false);
  }
  for (const none of [
    holding({ D02: ["Technician"], T01: ["Planner", "Manager", "Admin"] }),
    holding({ D02: [], T01: ["Admin"] }),
    holding({ D02: [], T01: [] }, { guest: { ends_on: "2027-01-31" } }),
    holding({ D02: ["Admin"], T01: [] }, { guest: { ends_on: "2027-01-31" } }),
  ]) {
    assert.equal(offersRules(none), false);
    assert.equal(mayManageAutomation(none), false);
    assert.equal(screenLost("automation", none), true);
  }
});

test("Automation rules is the last Manage row, after everything else each role may open", () => {
  const manage = (session: Session) =>
    sheetGroups(session)
      .find((group) => group.id === "manage")
      ?.rows.flatMap((row) => (row.kind === "screen" ? [row.id] : [])) ?? [];
  const here = (...held: Session["rolesAt"][string]) =>
    holding({ D02: held, T01: [] });
  const company = (role: "Manager" | "Admin") =>
    holding({ D02: [role], T01: [role] }, { companyRole: role });
  const cases: [string, Session, string[]][] = [
    ["Planner", here("Planner"), ["locations"]],
    ["Manager", here("Manager"), ["locations", "audit", "labour", "ai"]],
    [
      "Admin",
      here("Admin"),
      ["sites", "people", "agents", "audit", "labour", "ai"],
    ],
    [
      "company Manager",
      company("Manager"),
      ["locations", "asset-types", "audit", "labour", "ai"],
    ],
    [
      "company Admin",
      company("Admin"),
      ["sites", "asset-types", "people", "agents", "audit", "labour", "ai"],
    ],
    [
      "Planner and Manager",
      here("Planner", "Manager"),
      ["locations", "audit", "labour", "ai"],
    ],
  ];
  for (const [who, session, others] of cases)
    assert.deepEqual(manage(session), [...others, "automation"], who);
  assert.deepEqual(manage(here("Technician")), []);
  assert.equal(offersRules(here("Technician")), false);
});

test("losing the role closes the open screen, whatever role is being previewed", () => {
  const before = holding({ D02: ["Planner"], T01: ["Planner"] });
  assert.equal(screenLost("automation", before), false);
  const after = holding({ D02: ["Technician"], T01: ["Planner"] });
  assert.equal(screenLost("automation", after), true);
  assert.equal(
    screenLost("automation", after, previewAs("Admin", after)),
    true,
  );
  assert.equal(
    screenLost("automation", before, previewAs("Technician", before)),
    true,
  );
  assert.equal(screenLost("automation", null), true);
});

test("offline: the list and the page stay, Resume is dimmed, and coming back only reads", async () => {
  const app = phone(
    "ios",
    { rules: [on, { ...paused, id: "second" }] },
    {
      rules: [on],
    },
  );
  await app.settle();
  app.props.online = false;
  const list = await app.settle();
  assert.match(heard(list).join(" "), /As it was at \d\d:\d\d/);
  tap(list, "Mill breakdowns, Paused by Kit Reed, 22 Dec");
  const page = await app.settle();
  const read = heard(page);
  assert.match(read.join(" "), /As it was at .*Needs a connection\./);
  for (const fact of [
    "Author, Dara Elm",
    "Last ran, 22 Dec 2026, 08:05",
    "Ran this week, 6 times",
    "[Resume] dimmed",
  ])
    assert.ok(read.includes(fact), `${fact} in ${read.join(" | ")}`);
  const resume = page.parts.find((p) => p.props.label === "Resume");
  (resume?.props.onPress as (() => void) | undefined)?.();
  await app.settle();
  assert.equal(app.sent.length, 1, "nothing was sent offline");
  app.props.online = true;
  const back = heard(await app.settle()).join(" ");
  assert.doesNotMatch(back, /As it was at|Needs a connection/);
  assert.deepEqual(
    app.sent.map((s) => s.method),
    ["GET", "GET"],
  );
});

test("opened offline, the screen needs a connection and asks for nothing until there is one", async () => {
  const app = phone("android", { rules: [on] });
  app.props.online = false;
  const page = heard(await app.settle());
  assert.ok(page.includes("Needs a connection."));
  assert.doesNotMatch(page.join(" "), /As it was at|Couldn’t load|Try again/);
  assert.equal(app.sent.length, 0);
  app.props.online = true;
  assert.ok(heard(await app.settle()).includes("[Mill breakdowns, On]"));
  assert.equal(app.sent.length, 1);
});

test("going offline during a write sends it once, and its late answer changes nothing", async () => {
  for (const [rule, button] of [
    [on, "Pause"],
    [paused, "Resume"],
  ] as const) {
    let reply!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      reply = resolve;
    });
    const app = phone("ios", { rules: [rule] }, pending, { rules: [rule] });
    const label = `Mill breakdowns, ${rule === on ? "On" : "Paused by Kit Reed, 22 Dec"}`;
    tap(await app.settle(), label);
    tap(await app.settle(), button);
    await app.settle();
    app.props.online = false;
    await app.settle();
    reply({ rules: [rule === on ? paused : on] });
    const offline = heard(await app.settle());
    assert.ok(offline.includes(`[${button}] dimmed`), offline.join(" | "));
    assert.doesNotMatch(offline.join(" "), /is paused|is on from now/);
    app.props.online = true;
    await app.settle();
    assert.deepEqual(
      app.sent.map((s) => s.method),
      ["GET", "POST", "GET"],
    );
  }
});

for (const platform of platforms)
  test(`${platform}: a rule Hum can’t read keeps its place and name, says so in amber and can’t be opened`, async () => {
    const unread = { version: 3, name: "Press alarms" };
    const app = phone(platform, {
      rules: [on, { ...paused, id: "last", name: "Last" }],
      unavailable: [
        { ...unread, id: "gone", position: 2 },
        { ...unread, id: "old", name: "Old", position: 4, restored_on: null },
      ],
    });
    const list = await app.settle();
    // Only a rule that reads is a button, in brackets here.
    const read = heard(list);
    const first = read.indexOf("[Mill breakdowns, On]");
    assert.deepEqual(read.slice(first, first + 4), [
      "[Mill breakdowns, On]",
      "Press alarms, Hum can’t read this rule",
      "[Last, Paused by Kit Reed, 22 Dec]",
      "Old, Hum can’t read this rule",
    ]);
    const colorOf = (words: string) =>
      texts(list).find((part) => said(part) === words)?.props.color;
    const amber = colorOf("Hum can’t read this rule");
    const quiet = colorOf("On");
    assert.ok(amber && amber !== quiet);
  });

test("a site whose every rule is unreadable isn’t called empty", async () => {
  const app = phone("ios", {
    rules: [],
    unavailable: [{ id: "a", version: 1, name: "Press alarms", position: 1 }],
  });
  const read = heard(await app.settle()).join(" ");
  assert.match(read, /Press alarms, Hum can’t read this rule/);
  assert.doesNotMatch(read, /No automation rules/);
});

test("a rule that stops reading while it is open goes back to the list", async () => {
  const app = phone(
    "ios",
    { rules: [on] },
    { error: "not_found" },
    {
      rules: [],
      unavailable: [{ id: on.id, version: 9, name: on.name, position: 1 }],
    },
  );
  tap(await app.settle(), "Mill breakdowns, On");
  tap(await app.settle(), "Pause");
  const read = heard(await app.settle()).join(" ");
  assert.match(read, /The rules changed/);
  assert.match(read, /Mill breakdowns, Hum can’t read this rule/);
  assert.doesNotMatch(read, /\[(Pause|Resume)\]|is paused/);
});

test("a late refusal of the last session can’t end the next one or close its rules", async () => {
  for (const write of [false, true]) {
    let reply!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      reply = resolve;
    });
    const app = phone("ios", ...(write ? [{ rules: [on] }] : []), pending, {
      rules: [on],
    });
    const first = await app.settle();
    if (write) {
      tap(first, "Mill breakdowns, On");
      tap(await app.settle(), "Pause");
      await app.settle();
    }
    app.props.token = "next";
    await app.settle();
    reply({ error: "session_ended" });
    const read = heard(await app.settle());
    assert.ok(read.includes("[Mill breakdowns, On]"), read.join(" | "));
    assert.deepEqual(app.lost, []);
    assert.equal(app.sent.at(-1)?.token, "Bearer next");
  }
});

test("a body without runs is refused, and the phone offers to try again", async () => {
  const { runs: _, ...old } = on;
  assert.throws(() => parseAutomationRules({ rules: [old] }), /runs/);
  const app = phone("ios", { rules: [old] }, { rules: [on] });
  const failed = await app.settle();
  assert.match(heard(failed).join(" "), /Couldn’t load the automation rules/);
  assert.doesNotMatch(heard(failed).join(" "), /Mill breakdowns/);
  tap(failed, "Try again");
  assert.ok(heard(await app.settle()).includes("[Mill breakdowns, On]"));
});

// A pause notice opens its rule (#1760, DESIGN.md "Told").
const long =
  "Tell the technician and the planner about every breakdown on the filler, the capper and the labeller";
const other = { ...on, id: "other", name: "Other rule" };
/** The phone with the notice's rule open, as the Inbox opens it. */
function fromNotice(
  look: Parameters<typeof phone>[0],
  ...answers: Parameters<typeof phone>[1][]
) {
  const app = phone(look, ...answers);
  app.props.openRule = on.id;
  return app;
}

for (const platform of platforms)
  for (const fontScale of [1, 2])
    for (const [reason, why] of [
      ["too_many_runs", "It ran more than 100 times in an hour."],
      ["author_gone", "Dara Elm can’t build rules here any more."],
    ])
      test(`${platform} at ${fontScale * 100}%: a ${reason} notice opens that rule, and Back returns to the Inbox`, async () => {
        const app = fromNotice(
          { platform, fontScale },
          {
            rules: [
              other,
              {
                ...hum,
                name: long,
                state: { kind: "paused_by_hum", reason, at: null },
              },
            ],
          },
        );
        const page = await app.settle();
        const read = heard(page);
        assert.ok(read.includes("Author, Dara Elm"), read.join(" | "));
        assert.ok(read.includes("[Resume]"));
        assert.doesNotMatch(read.join(" "), /Other rule/);
        const line = texts(page).find(
          (p) => said(p) === `Paused by Hum. ${why}`,
        );
        assert.ok(line, "the reason");
        assert.equal(line.props.lines, undefined);
        const { x, width } = frame(line.node);
        assert.ok(x >= -0.5 && x + width <= 390.5);
        assert.equal(app.sent.length, 1);
        tap(page, "Back to Inbox");
        assert.deepEqual(app.closed, ["closed"]);
      });

test("a notice whose rule was removed says so over the list, and Back returns to the Inbox", async () => {
  const app = fromNotice("android", { rules: [other] });
  const list = await app.settle();
  assert.match(
    heard(list).join(" "),
    /This rule isn’t here any more. This is the list now. .*\[Other rule, On\]/,
  );
  // A rule picked from that list goes back to it first.
  tap(list, "Other rule, On");
  const rule = await app.settle();
  assert.ok(heard(rule).includes("Author, Dara Elm"));
  tap(rule, "Back to Automation rules");
  assert.deepEqual(app.closed, []);
  const again = await app.settle();
  assert.doesNotMatch(heard(again).join(" "), /isn’t here any more/);
  tap(again, "Back to Inbox");
  assert.deepEqual(app.closed, ["closed"]);
});

test("a notice whose rule Hum can’t read names it over the list", async () => {
  const app = fromNotice("ios", {
    rules: [other],
    unavailable: [{ id: on.id, version: 9, name: on.name, position: 1 }],
  });
  const read = heard(await app.settle()).join(" ");
  assert.match(read, /Hum can’t read “Mill breakdowns”\./);
  assert.doesNotMatch(read, /isn’t here any more|\[(Pause|Resume)\]/);
});

test("a notice opened with no signal waits, then opens its rule", async () => {
  const app = fromNotice("android", { rules: [other, hum] });
  app.props.online = false;
  const page = await app.settle();
  assert.ok(heard(page).includes("Needs a connection."));
  assert.ok(heard(page).includes("[Back to Inbox]"));
  assert.equal(app.sent.length, 0);
  app.props.online = true;
  assert.ok(heard(await app.settle()).includes("[Resume]"));
});

test("a notice whose rule fails to load can be tried again, and opens it", async () => {
  const app = fromNotice("ios", null, { rules: [other, hum] });
  const failed = await app.settle();
  assert.match(heard(failed).join(" "), /Couldn’t load the automation rules/);
  tap(failed, "Try again");
  assert.ok(heard(await app.settle()).includes("[Resume]"));
});

test("a notice at a site where the person can’t build rules shows none", async () => {
  const app = fromNotice("android", { error: "role_refused" });
  const page = await app.settle();
  assert.match(heard(page).join(" "), /You can’t open automation rules/);
  assert.doesNotMatch(heard(page).join(" "), /Mill breakdowns|Dara Elm/);
  tap(page, "Back to Inbox");
  assert.deepEqual(app.closed, ["closed"]);
});

test("a conflict on a notice’s rule reads it again and stays there", async () => {
  const app = fromNotice(
    "ios",
    { rules: [other, { ...hum, needs_preview: false }] },
    { error: "automation_rule_changed" },
    { rules: [other, paused] },
  );
  tap(await app.settle(), "Resume");
  tap(await app.settle(), "Resume");
  const page = await app.settle();
  assert.match(
    heard(page).join(" "),
    /Paused by Kit Reed.*The rules changed. Check them again./,
  );
  assert.deepEqual(
    app.sent.map((s) => s.method),
    ["GET", "POST", "GET"],
  );
  tap(page, "Back to Inbox");
  assert.deepEqual(app.closed, ["closed"]);
});
