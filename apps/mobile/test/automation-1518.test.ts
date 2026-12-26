import assert from "node:assert/strict";
import { test } from "node:test";
import type { AutomationRule } from "@hum/session";
import { apiCaller } from "../src/auth/api.ts";
import * as model from "../src/automation/model.ts";
import { sheet } from "../src/shell/copy.ts";
import { largeTextScale, screenMargin } from "../src/shell/layout.ts";
import { platforms, styleOf } from "./draw-part.ts";
import { said, texts } from "./inbox-screen.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import { at } from "./phone-settings-1361-draw.ts";
import { h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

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

function phone(platform: (typeof platforms)[number], ...answers: unknown[]) {
  const sent: {
    url: string;
    method?: string | undefined;
    body: unknown;
    token: string | null;
  }[] = [];
  const lost: string[] = [];
  const draw = at(
    "automation/AutomationScreen.tsx",
    "AutomationScreen",
    {
      platform,
      fontScale: 2,
      more: ["parts/facts.tsx", "work-orders/WeekParts.tsx"],
    },
    {
      ...model,
      sheet,
      screenMargin,
      largeTextScale,
      MessageCard: ({ message }: { message: { text: string } }) =>
        h("HumText", { type: "body", children: message.text }),
      apiCaller: (server: string, parse: (body: unknown) => string | null) =>
        apiCaller(server, parse, {
          fetch: async (url, init) => {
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
        }),
    },
  );
  const props = {
    server: "https://mill.example",
    token: "test",
    site: { id: "press", name: "River Mill", time_zone: "UTC" },
    admin: false,
    online: true,
    onClose: () => {},
    onLost: (why: string) => lost.push(why),
  };
  const show = () => draw(props);
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      show();
      await new Promise((done) => setImmediate(done));
    }
    return show();
  };
  return { settle, props, sent, lost };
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
        "[Second, Paused by Kit Reed, 22 Dec 2026, 15:22]",
        "[Third, Paused by Hum. Dara Elm can’t build rules here any more.]",
        "[Fourth, Paused by Hum, 22 Dec 2026, 15:22. It ran more than 100 times in an hour.]",
      ],
    );
    tap(list, "Mill breakdowns, On");
    const page = await app.settle();
    assert.doesNotMatch(
      heard(page).join(" "),
      /Last ran|Ran this week|Unavailable/,
    );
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
    event: on.event,
    conditions: on.conditions,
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
        rules: [{ ...on, state: { kind }, needs_preview: false }],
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
    { rules: [{ ...on, state: { kind: "restored" } }] },
  );
  tap(await app.settle(), "Mill breakdowns, On");
  tap(await app.settle(), "Pause");
  const page = heard(await app.settle()).join(" ");
  assert.match(page, /Off since the restore/);
  assert.doesNotMatch(page, /is paused|\[Resume\]/);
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
  } satisfies Record<AutomationRule["event"], string>;
  for (const event of Object.keys(events) as AutomationRule["event"][])
    assert.equal(
      model.ruleSentence({ ...on, event, conditions: [] }),
      `When ${events[event]}, tell Planner.`,
    );
});

for (const error of ["not_found", "admin_only"]) {
  test(`${error} during a change returns to the refreshed list`, async () => {
    const restored = { ...on, state: { kind: "restored" } };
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
  tap(
    await app.settle(),
    "Mill breakdowns, Paused by Kit Reed, 22 Dec 2026, 15:22",
  );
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

const personLabel = "Mill breakdowns, Paused by Kit Reed, 22 Dec 2026, 15:22";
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
