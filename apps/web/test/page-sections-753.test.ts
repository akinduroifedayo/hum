import assert from "node:assert/strict";
import { test } from "node:test";
import {
  narrowTitleIsOwn,
  pageSection,
  type ShellPage,
} from "../src/shell-model.ts";

// Pages that belong to no section (#753, DESIGN.md › Layout, ruled in #758):
// selection follows the page's section, never the way in. A page with no
// section highlights nothing (Manage and More included) and the narrow header
// shows the page's own title, never `Manage`.

const pages = Object.keys(pageSection) as ShellPage[];

test("home, work, assets, inbox and notifications pages keep their own section", () => {
  assert.equal(pageSection.home, "home");
  assert.equal(pageSection["work-orders"], "work-orders");
  assert.equal(pageSection.assets, "assets");
  assert.equal(pageSection.conflicts, "conflicts");
  assert.equal(pageSection.notifications, "notifications");
});

test("site settings and People & roles stay under Manage", () => {
  for (const page of [
    "sites",
    "people",
    "asset-types",
    "labour",
    "audit",
    "ai",
    "priority",
    "hold-reasons",
    "close-out",
    "automation-rules",
    "request-links",
    "crews",
    "mail-service",
    "webhooks",
    "notification-defaults",
    "delivery-log",
    "import",
  ] as const) {
    assert.equal(pageSection[page], "manage", page);
  }
});

test("your own notification settings belong to no section", () => {
  assert.equal(pageSection["notification-settings"], null);
});

test("every page with no section shows its own narrow title", () => {
  const sectionless = pages.filter((p) => pageSection[p] === null);
  assert.ok(sectionless.length > 0);
  for (const page of sectionless) assert.ok(narrowTitleIsOwn(page), page);
});
