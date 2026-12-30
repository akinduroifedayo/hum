import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { it } from "node:test";
import { iconSize } from "@hum/tokens";
import type { NotificationView } from "../src/notifications-api.ts";
import { recordTarget } from "../src/notifications-model.ts";
// Before any .tsx, so the list below loads from its source.
import "./drive-component.ts";

const require = createRequire(import.meta.url);
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NotificationList } = await import(
  "../src/notifications/NotificationList.tsx"
);
const { Icon } = await import("../src/shell/Icon.tsx");

const AT = new Date().toISOString();
const row = (over: Partial<NotificationView>): NotificationView => ({
  id: "n1",
  site_id: "s1",
  kind: "automation_rule_notice",
  record_table: "location",
  record_id: "l1",
  code: "LOC-0001",
  title: "Line 3",
  first_at: AT,
  at: AT,
  unread: false,
  update_count: 1,
  items: [],
  what: {
    kind: "automation_rule_notice",
    key: "session.notifications.what.byAutomationRule",
    params: { rule: "Line 3 changes", started_by: "location_changed" },
  },
  actor: null,
  comment_id: null,
  ...over,
});

it("a rule's notices (#1494) and an agent's mention (#1473) stand in one list, each in its own words", () => {
  const rows = [
    row({}),
    row({
      id: "n2",
      kind: "mentioned",
      record_table: "work_order",
      record_id: "wo1",
      code: "WO-1042",
      title: "Hose is cracked",
      what: { kind: "mentioned", key: "mentioned", params: {} },
      actor: {
        name: "Agent Plant Copilot",
        role: null,
        program: { name: "Plant Copilot", kind: "agent" },
      },
    }),
    row({
      id: "n3",
      record_table: "pm",
      record_id: "p1",
      code: "PM-0001",
      title: "Grease the bearings",
      what: {
        kind: "automation_rule_notice",
        key: "session.notifications.what.byAutomationRule",
        params: { rule: "PM changes", started_by: "pm_changed" },
      },
    }),
  ];
  const nothing = () => {};
  const markup: string = renderToStaticMarkup(
    createElement(NotificationList, {
      notifications: {
        inbox: true,
        unread: { count: 0, more: false },
        waiting: null,
        feed: { filter: "all", load: "ready", more: "idle", rows, next: null },
        skeleton: false,
        online: true,
        setFilter: nothing,
        retry: nothing,
        loadMore: nothing,
        markRead: nothing,
        markAllRead: nothing,
        reloadCounts: nothing,
      },
      timeZone: "America/Chicago",
      onOpenRow: nothing,
      onOpenWaiting: nothing,
    }),
  );
  const ruleIcon: string = renderToStaticMarkup(
    createElement(Icon, { id: "source-automation", size: iconSize.small }),
  );
  const [line = "", mention = "", pm = ""] = markup
    .split('<li class="notif-row')
    .slice(1);
  for (const [drawn, words] of [
    [line, "Location changed · rule “Line 3 changes”"],
    [pm, "PM changed · rule “PM changes”"],
  ] as const) {
    assert.ok(drawn.includes(words), drawn);
    assert.match(drawn, /<span class="notif-meta"><span>Hum<\/span>/);
    assert.ok(drawn.includes(ruleIcon), drawn);
    assert.doesNotMatch(drawn, /mentioned you/);
  }
  assert.match(
    mention.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]*>/g, ""),
    /Agent ?Plant Copilot mentioned you on WO-1042/,
  );
  assert.match(
    mention,
    /<span class="notif-meta"><span class="notif-clock">/,
    "the time alone, with nobody named before it",
  );
  assert.ok(!mention.includes(ruleIcon), mention);
  assert.deepEqual(rows.map(recordTarget), [
    { kind: "location", id: "l1" },
    { kind: "work_order", id: "wo1" },
    { kind: "pm", id: "p1" },
  ]);
});
