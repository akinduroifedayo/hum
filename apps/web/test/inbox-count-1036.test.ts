import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import { createElement } from "react";
import { cssRules } from "./css-rules.ts";
import { draw } from "./work-orders-page.ts";

const { Dock } = await import("../src/shell/Dock.tsx");

const nothing = () => {};
type InboxBadge = Parameters<typeof Dock>[0]["inboxBadge"];

/** The class and text of each Inbox count, and whether the Inbox is offered. */
function inboxOf(nav: "bar" | "sidebar", inboxBadge: InboxBadge, inbox = true) {
  const { drawn } = draw(
    createElement(Dock, {
      session: withRole(sampleSession, "Supervisor"),
      organisation: "North Works",
      page: "home",
      nav,
      notify: nothing,
      onPage: nothing,
      onSwitchSite: nothing,
      onSignOut: nothing,
      inbox,
      inboxBadge,
    }),
    nav === "bar" ? 390 : 1440,
  );
  return {
    offered: drawn.some(({ props }) => props.children === "Conflict Inbox"),
    counts: drawn
      .filter(({ props }) => /^notif-(count|badge)/.test(`${props.className}`))
      .map(({ props }) => [props.className, props.children]),
  };
}

describe("the Conflict Inbox count (#1036)", () => {
  for (const [nav, plain, alert] of [
    ["bar", "notif-count", "notif-count is-redline"],
    ["sidebar", "notif-badge", "notif-badge is-alert"],
  ] as const)
    it(`shows once in the ${nav}, crimson only for Needs review`, () => {
      assert.deepEqual(inboxOf(nav, { count: 1204, alert: true }), {
        offered: true,
        counts: [[alert, "1,204"]],
      });
      assert.deepEqual(inboxOf(nav, { count: 2, alert: false }), {
        offered: true,
        counts: [[plain, "2"]],
      });
      assert.deepEqual(inboxOf(nav, null), { offered: true, counts: [] });
      assert.deepEqual(inboxOf(nav, { count: 2, alert: false }, false), {
        offered: false,
        counts: [],
      });
    });
});

it("keeps a record's code whole beside a long name in the audit entry (#1036)", () => {
  const css = readFileSync(
    new URL("../src/audit.css", import.meta.url),
    "utf8",
  );
  const code = cssRules(css).find(({ selectors }) =>
    selectors.includes(".audit-rail-record > .is-mono"),
  );
  assert.deepEqual(code?.declarations, [["flex-shrink", "0"]]);
});
