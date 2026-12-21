import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { tabLabels } from "../src/shell/copy.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { backLabelOf } from "../src/work-orders/record-page.ts";

const read = (path: string) =>
  readFile(new URL(`../src/${path}`, import.meta.url), "utf8");

// I6: a work order page names the place its Back returns to. Opened from an
// Inbox row it closes onto Inbox, so it says Inbox; iOS writes the word and
// Android's arrow speaks it.
test("Back on a work order opened from Inbox names Inbox", () => {
  assert.equal(backLabelOf({ fromInbox: true }), tabLabels.inbox);
  assert.equal(backLabelOf({ fromInbox: true }), "Inbox");
});

test("Back names Home from today's list and Work orders from the rest", () => {
  assert.equal(backLabelOf({ fromToday: true }), tabLabels.home);
  assert.equal(backLabelOf({}), workOrderCopy.back);
});

test("Back names the PM a work order was opened from (#518)", () => {
  assert.equal(backLabelOf({ fromPm: "PM-0142" }), "PM-0142");
});

test("Back names the report slice when opening its linked order", () => {
  assert.equal(backLabelOf({ returnLabel: "Due cycles" }), "Due cycles");
});
test("A work order keeps the identity of the equipment behind it", () => {
  assert.equal(backLabelOf({ returnLabel: "AST-0015" }), "AST-0015");
});

test("an Inbox record opens its work order as from Inbox", async () => {
  const shell = await read("shell/PhoneShell.tsx");
  const open = shell.slice(
    shell.indexOf("const openInboxRecord ="),
    shell.indexOf('if (record.table === "asset")'),
  );
  assert.match(
    open,
    /setWorkOrderOpen\(\{ kind: "page", id: record\.id, fromInbox: true \}\)/,
  );
  const screen = await read("work-orders/WorkOrdersScreen.tsx");
  assert.match(
    screen,
    /label: backLabelOf\(\{\s*fromToday,\s*fromInbox,\s*fromPm,\s*returnLabel,?\s*\}\)/,
  );
});
