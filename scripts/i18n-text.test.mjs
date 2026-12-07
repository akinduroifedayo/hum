import assert from "node:assert/strict";
import { test } from "node:test";
import { findText, isWords } from "./i18n-text.mjs";

const texts = (code, file = "screen.tsx") =>
  findText(file, code).map((item) => item.text);

test("words a person reads are found", () => {
  assert.deepEqual(texts(`const a = <p>Save changes</p>;`), ["Save changes"]);
  assert.deepEqual(
    texts(
      `const a = <input placeholder="Search assets" aria-label="Search" />;`,
    ),
    ["Search assets", "Search"],
  );
  assert.deepEqual(
    texts(`const a = <Field emptyText={"Nothing here yet"} />;`),
    ["Nothing here yet"],
  );
  assert.deepEqual(
    texts(
      `export const copy = { title: "Work orders", saved: (n: string) => \`Saved \${n}.\` };`,
    ),
    ["Work orders", "Saved {}."],
  );
  assert.deepEqual(texts(`toast("Couldn’t save the note.");`, "a.ts"), [
    "Couldn’t save the note.",
  ]);
  assert.deepEqual(texts(`const x = cond ? "On hold" : "Running";`, "a.ts"), [
    "On hold",
    "Running",
  ]);
});

test("code that only looks like words is left alone", () => {
  const code = `
    import { x } from "./Work Orders";
    type Kind = "On hold" | "Running";
    const a = <div className="hum-btn hum-btn--secondary" role="dialog" kind="Primary">{t("web.a.b")}</div>;
    if (e.key === "Escape") close();
    switch (kind) { case "Tab": break; }
    const style = { fontFamily: "Geist Mono", border: "1px solid var(--border)" };
    const q = \`SELECT id FROM work_order WHERE site_id = $1\`;
    console.warn("Something went wrong here");
    throw new Error("Missing site for this request");
    const u = "/api/work-orders/" + id;
    const c = "work_order_locked";
    const d = "image/jpeg";
    const big = { [key]: 1, ["Some Key"]: 2 };
    // i18n-ignore: sample data, not shown
    const sample = "Pump room";
    const same = "Pump room"; // i18n-ignore: sample data
  `;
  assert.deepEqual(texts(code), []);
});

test("isWords tells words from codes", () => {
  for (const words of [
    "Details",
    "Save",
    "No time logged yet.",
    "logged while on hold",
    "Back to {} · timer stays stopped",
  ])
    assert.equal(isWords(words), true, words);
  for (const code of [
    "details",
    "in_progress",
    "WO",
    "hum-btn is-active",
    "12px",
    "https://x.test",
    "#fff",
    "a1b2",
    "  ",
  ])
    assert.equal(isWords(code), false, code);
});
