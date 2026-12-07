import assert from "node:assert/strict";
import { test } from "node:test";
import { findText, isWords, lowerBaseline } from "./i18n-text.mjs";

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
    "{} was {}",
    "(you)",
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
    "{}-error",
    "is-{}",
    "{}px",
    "{}/exports",
    "bytes=0-0",
    "image/jpeg,image/png",
    "[tabindex]:not([disabled])",
    "var image=document.querySelector('img');true;",
  ])
    assert.equal(isWords(code), false, code);
});

test("anything with letters counts where text is shown", () => {
  assert.deepEqual(
    texts(
      `const a = <><button aria-label="SEARCH">{"filters"}</button><Toast label={done ? "OK" : "Undo"} /></>;`,
    ),
    ["SEARCH", "filters", "OK", "Undo"],
  );
  assert.deepEqual(
    texts(`const columns = [{ id: "id", title: "ID" }];`, "a.ts"),
    ["ID"],
  );
  assert.deepEqual(
    texts(
      `export const mediaCopy = { photo: "photo", joiner: " and ", state: "in_progress", tooMany: (n: number) => \`\${n} photos\` };`,
      "apps/web/src/media-copy.ts",
    ),
    ["photo", "and", "{} photos"],
  );
});

test("--update only lowers the baseline", () => {
  const found = new Map([
    ["a.ts", [1, 2]],
    ["b.ts", [1]],
  ]);
  assert.deepEqual(lowerBaseline({ "a.ts": 3, "b.ts": 1 }, found), {
    counts: { "a.ts": 2, "b.ts": 1 },
    raised: [],
  });
  assert.equal(lowerBaseline({ "a.ts": 1, "b.ts": 1 }, found).raised.length, 1);
  assert.equal(lowerBaseline({ "a.ts": 2 }, found).raised.length, 1);
  assert.deepEqual(lowerBaseline(undefined, found).raised, []);
});

test("text props, button values, copy fields and joiners count", () => {
  assert.deepEqual(
    texts(
      `const a = <><DocumentProblem text="Could not load document" /><input type="submit" value="Send maintenance request" /><input value="pump-3" /></>;`,
    ),
    ["Could not load document", "Send maintenance request"],
  );
  assert.deepEqual(
    texts(
      `export const assetsCopy = { type: "Asset type", columns: { id: "ID" }, list: (parts: string[]) => parts.join(" and ") };`,
      "apps/web/src/assets-copy.ts",
    ),
    ["Asset type", "ID", "and"],
  );
});

test("in a shown place only links and code-shaped tokens are not words", () => {
  assert.deepEqual(
    texts(
      `const a = <><input type={"submit"} value="Send request" /><button aria-label="X">X</button><p title="100% complete">SELECT A SITE</p><a title="https://hum.example">x</a></>;`,
    ),
    ["Send request", "X", "X", "100% complete", "SELECT A SITE", "x"],
  );
  assert.deepEqual(texts(`const list = parts.join(" and ");`, "a.ts"), ["and"]);
  assert.deepEqual(
    texts(
      `export const c = { label: "A", state: "in_progress", key: "scanTitle" };`,
      "apps/web/src/c-copy.ts",
    ),
    ["A"],
  );
});

test("type wrappers, computed keys, capital joiners and any script keep their place", () => {
  assert.deepEqual(
    texts(
      `const a = <><button aria-label={"OK" as const}>{"Go" as const}</button><input type={"submit" as const} value="Send maintenance request" /><b aria-label="Sí">是</b></>;`,
    ),
    ["OK", "Go", "Send maintenance request", "Sí", "是"],
  );
  assert.deepEqual(
    texts(
      `const x = { title: "ready" as const }; const y = { ["label"]: "ready" }; const z = { label: "next" satisfies string }; const d = days.join(" OR " as const);`,
      "a.ts",
    ),
    ["ready", "ready", "next", "OR"],
  );
  assert.deepEqual(
    texts(`if (kind === ("On hold" as const)) go();`, "a.ts"),
    [],
  );
});

test("joiners behind a condition, hints, text fields in call options and JSX arrays count", () => {
  assert.deepEqual(
    texts(
      `const a = days.join(useOr ? " OR " : " and "); const b = days.join(sep ?? " and "); notices.set("status", { label: "ready", type: "info" });`,
      "a.ts",
    ),
    ["OR", "and", "and", "ready"],
  );
  assert.deepEqual(
    texts(
      `const a = <><Press hint="Please retry later" /><span>{["ready", "OK"]}</span></>;`,
    ),
    ["Please retry later", "ready", "OK"],
  );
  assert.deepEqual(
    texts(
      `export const c = { x: () => notices.set("k", { foo: "ready" }), list: new Intl.ListFormat("en", { type: "conjunction" }) };`,
      "apps/web/src/c-copy.ts",
    ),
    ["ready"],
  );
});

test("arrays behind a condition, prose with a percentage and class text fields count", () => {
  assert.deepEqual(
    texts(
      `const a = <><span>{ready ? ["retry", "OK"] : []}</span><span>{words ?? ["later"]}</span><span>{[["again"]]}</span><button type="submit" value="form-value" /></>;`,
    ),
    ["retry", "OK", "later", "again"],
  );
  assert.deepEqual(
    texts(
      `toast("100% complete"); const w = "50%"; class Card { label = "ready"; }`,
      "a.ts",
    ),
    ["100% complete", "ready"],
  );
});

test("body props, spreads, concatenation and any-case input types count; SQL and role lists are code", () => {
  assert.deepEqual(
    texts(
      `const a = <><Note body="Please retry later" /><span>{[...["retry", "OK"]]}</span><input type="SUBMIT" value="Try again" /><b>{"retry" + " now"}</b></>;`,
    ),
    ["Please retry later", "retry", "OK", "Try again", "retry", "now"],
  );
  const code = `
    const cols = \`w.id, w.site_id, w.code\`;
    const lock = "FOR UPDATE OF d";
    const cast = "(e.sort_at AT TIME ZONE {})::date >= {}::date";
    const near = "site_id = $1::uuid AND ip_hash = $2";
    const kinds = "CASE e.table_name WHEN 'asset' THEN 'Assets' ELSE 'People and roles' END";
    const tables = "('document', 'document_version', 'document_note')";
    const rule = { kind: "public", why: "health check, no data", allowed: ["Manager", "Admin"] };
    const shown = ["Close-out", "Sign-in"];
  `;
  assert.deepEqual(texts(code, "a.ts"), ["Close-out", "Sign-in"]);
});

test("an ignore comment above a statement covers the whole table", () => {
  const code = `
    // i18n-ignore: role codes stored in records; roleName() shows them
    export const roles = [
      "Requester",
      "Team lead",
    ] as const;
    export const labels = {
      // i18n-ignore: spec cross-reference
      rule: [
        "WO rule 4",
      ],
      title: "Still counted",
    };
  `;
  assert.deepEqual(texts(code, "a.ts"), ["Still counted"]);
});

test("dynamic input types and spreads follow JSX prop order", () => {
  const code = `
    const a = <input type={\`sub\${ending}\`} value="Try again" />;
    const b = <input type="text" {...props} value="Send request" />;
    const c = <input {...props} type="text" value="typed value" />;
    const d = <input type={\`reset\`} value="Start over" />;
    const e = <input type="submit" {...{ value: "send" }} />;
    const f = <input {...{ type: "submit", value: "go" }} />;
    const g = <input {...{ value: "typed value" }} type="text" />;
    const h = <input type="s&#117;bmit" value="Send form" />;
  `;
  assert.deepEqual(texts(code), [
    "Try again",
    "Send request",
    "Start over",
    "send",
    "go",
    "Send form",
  ]);
  assert.deepEqual(texts('class Card { #label = "ready"; }'), ["ready"]);
});

test("input spread captions follow nested branches and the last effective props", () => {
  const code = `
    const a = <input {...{ type: "text", value: "typed" }} />;
    const b = <input type="t&#101;xt" value="typed" />;
    const c = <input type="button" {...{ value: "old caption" }} value={t("web.button.submit")} />;
    const d = <input {...{ type: "button", value: active ? "Try again" : "Start over" }} type="text" />;
    const e = <input type="button" {...{ ...{ value: "send" } }} />;
    const f = <input type="button" {...(active ? { value: "go" } : {})} />;
    const g = <input type="button" {...(active && { value: "retry" })} />;
    const h = <input {...{ type: "button", ...{ type: "text" }, value: "typed" }} />;
  `;
  assert.deepEqual(texts(code), ["send", "go", "retry"]);
});

test("type and value stay paired through inline spread branches", () => {
  const code = `
    const a = <input {...(ready ? { type: "button", value: t("web.button.send") } : { type: "text", value: "typed" })} />;
    const b = <input type="text" value="typed" {...(ready && { type: "button", value: "send" })} />;
    const c = <input {...{ [typeProp]: "button" }} value="go" />;
    const d = <input {...{ ["type" as const]: "button", ["value" as const]: "retry" }} />;
    const e = <input type="text" value="typed" {...(ready ? undefined : null)} />;
    const f = <input type={ready ? "text" : "email"} value="typed" />;
    const g = <input type="button" {...({ value: t("web.button.send") } ?? { value: "unreachable" })} />;
  `;
  assert.deepEqual(texts(code), ["send", "go", "retry"]);
});

test("only actual comments with a reason can suppress text", () => {
  const code = `
    // i18n-ignore-file: no file-wide suppression
    const a = <p>Visible heading</p>;
    // i18n-ignore:
    const b = <p>Visible body</p>;
    const c = <p title="Visible title // i18n-ignore: fake">Visible label</p>;
    const d = <p><b />// i18n-ignore: visible child</p>;
    const e = <p>{\`Visible template /* i18n-ignore: fake */\`}</p>;
    const f = <p>{/* i18n-ignore: protocol token */}<Label text="Internal token" /></p>;
    /* i18n-ignore: ordinary block comment */
    const g = <p>Visible after block comment</p>;
  `;
  assert.deepEqual(texts(code), [
    "Visible heading",
    "Visible body",
    "Visible title // i18n-ignore: fake",
    "Visible label",
    "// i18n-ignore: visible child",
    "Visible template /* i18n-ignore: fake */",
    "Visible after block comment",
  ]);
});

test("detail props, template slots, unreadable input types count; only an i18n-ignore: comment ignores", () => {
  const code = `
    const a = <DocumentRow detail="No documents yet" />;
    const b = <Row detail={\`\${n} \${n === 1 ? "document" : "documents"}\`} />;
    const c = <span>{[\`\${ok ? "retry" : ""}\`]}</span>;
    const d = <Note body={\`\${x ?? "later"}\`} />;
    const e = parts.join(\`\${last ? "and" : ""}\`);
    m.set("k", { label: \`\${done ? "ready" : ""}\` });
    const f = <input type={kind} value="Go on" />;
    const g = <input {...rest} value="Send it" />;
    const h = <input value="typed text" />;
    const i = sql\`\${x ? "asc" : ""}\`;
    // See i18n-ignore documentation
    const j = <p>Brand new words</p>;
    const k = (
      <p>
        {/* i18n-ignore: a style name */}
        <BarText label="pill" />
      </p>
    );
  `;
  assert.deepEqual(texts(code, "a.tsx"), [
    "No documents yet",
    "document",
    "documents",
    "retry",
    "later",
    "and",
    "ready",
    "Go on",
    "Send it",
    "Brand new words",
  ]);
});
