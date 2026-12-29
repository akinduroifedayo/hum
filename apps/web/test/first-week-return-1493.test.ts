import assert from "node:assert/strict";
import { it } from "node:test";
import { restoreFocus } from "../src/focus-return.ts";
import { restoreLabelRow } from "../src/home/first-week-return.ts";

function page() {
  const body = { isConnected: true };
  const doc = { body, activeElement: body };
  const target = () => ({
    isConnected: true,
    focus() {
      doc.activeElement = this;
    },
  });
  const row = target();
  const heading = target();
  const close = () => restoreFocus(null, doc, () => heading);
  return { body, doc, row, heading, close };
}

it("Back with the studio open gives the row focus before dialog cleanup", () => {
  const { doc, row, close } = page();
  restoreLabelRow("home", "home", row, doc);
  close();
  assert.equal(doc.activeElement, row);
});

it("Back after Escape still focuses the labels row", () => {
  const { doc, row } = page();
  restoreLabelRow("home", "home", row, doc);
  assert.equal(doc.activeElement, row);
});

it("another entry, a missing row or a hidden row leaves the heading fallback", () => {
  const { doc, row, close, heading } = page();
  restoreLabelRow("home", "other", row, doc);
  restoreLabelRow(null, null, row, doc);
  restoreLabelRow("home", "home", null, doc);
  restoreLabelRow(
    "home",
    "home",
    { ...row, getClientRects: () => ({ length: 0 }) },
    doc,
  );
  close();
  assert.equal(doc.activeElement, heading);
});

it("a control that already took focus keeps it", () => {
  const { doc, row } = page();
  const control = { isConnected: true };
  doc.activeElement = control;
  restoreLabelRow("home", "home", row, doc);
  assert.equal(doc.activeElement, control);
});
