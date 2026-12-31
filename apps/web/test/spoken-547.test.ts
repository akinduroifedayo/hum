import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { stopLine } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Fragment, jsx, jsxs } from "../src/jsx/jsx-runtime.ts";
import { spokenChildren, withSpoken } from "../src/jsx/spoken.ts";

// DESIGN.md Plan block › Screen-reader text for Day and shift: the same rule
// covers every ·-joined line on phones and web (#547).

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("web screen-reader text for ·-joined lines (#547)", () => {
  it("hides the visible line from screen readers and reads it with commas", () => {
    const html = renderToStaticMarkup(
      jsx("p", { children: "Tue 8 Dec · Day shift · 06:00–14:00" }),
    );
    assert.equal(
      html,
      '<p><span aria-hidden="true">Tue 8 Dec · Day shift · 06:00–14:00</span>' +
        '<span class="sr-only sr-spoken"> Tue 8 Dec, Day shift, 06:00 to 14:00 </span></p>',
    );
  });

  it("joins adjacent text runs and leaves elements between them alone", () => {
    const html = renderToStaticMarkup(
      jsxs("p", {
        children: [
          "Crew A",
          " · ",
          3,
          " jobs ·",
          jsx("strong", { children: "Late" }),
        ],
      }),
    );
    assert.match(html, /<span aria-hidden="true">Crew A · 3 jobs ·<\/span>/);
    assert.match(
      html,
      /<span class="sr-only sr-spoken"> Crew A, 3 jobs, <\/span>/,
    );
    assert.match(html, /<strong>Late<\/strong><\/p>$/);
  });

  it("covers Fragments and nested arrays (independent check on #562)", () => {
    const fragment = renderToStaticMarkup(
      jsxs("p", {
        children: [
          jsx("span", { children: "AST-1" }),
          jsxs(Fragment, { children: [" · ", "Pump"] }),
        ],
      }),
    );
    assert.match(fragment, /<span class="sr-only sr-spoken"> , Pump <\/span>/);
    assert.match(fragment, /<span aria-hidden="true"> · Pump<\/span>/);
    const nested = renderToStaticMarkup(
      jsxs("span", { children: [jsx("i", {}), ["Crew A", " · ", "Day"]] }),
    );
    assert.match(
      nested,
      /<span class="sr-only sr-spoken"> Crew A, Day <\/span>/,
    );
  });

  it("gives an option with a · its spoken words as aria-label", () => {
    const option = withSpoken("option", {
      value: "1",
      children: "P-101 · Pump",
    });
    assert.equal(option["aria-label"], "P-101, Pump");
    assert.equal(option.children, "P-101 · Pump");
  });

  it("reads aria-label, aria-valuetext and alt through spokenText, never a visible title", () => {
    const props = withSpoken("button", {
      "aria-label": "Mon–Fri · Crew A",
      "aria-valuetext": "3 · 5",
      title: "Wk 50 · Dec 7–13",
    });
    assert.equal(props["aria-label"], "Mon to Fri, Crew A");
    assert.equal(props["aria-valuetext"], "3, 5");
    assert.equal(props.title, "Wk 50 · Dec 7–13");
    assert.equal(withSpoken("img", { alt: "Pump · P-101" }).alt, "Pump, P-101");
  });

  it("uses each screen's own words where DESIGN.md gives them (Ink on #562)", () => {
    const downtime = read("../src/work-orders/AssetDowntime.tsx");
    assert.match(downtime, /spokenText\(line\.spoken\)/);
    const line = stopLine(
      {
        stopped_at: "2026-12-03T08:05:00Z",
        restarted_at: null,
        start_uncertain: false,
      },
      "UTC",
    );
    assert.match(line.shown, /Restarted –$/);
    assert.match(line.spoken, /Restarted not yet$/);
    const audit = read("../src/audit/AuditTrailPage.tsx");
    assert.match(audit, /words\.columns\.beforeAfterSpoken/);
  });

  it("changes nothing without marks, for components, or where no span fits", () => {
    const plain = { children: "Withdrawn by Dana Reyes", "aria-label": "Open" };
    assert.equal(withSpoken("p", plain), plain);
    const component = { children: "a · b" };
    assert.equal(
      withSpoken(() => null, component),
      component,
    );
    const textarea = { children: "Crew A · Day" };
    assert.equal(withSpoken("textarea", textarea), textarea);
    const children = ["a", createElement("b")];
    assert.equal(spokenChildren(children), children);
  });

  it("is wired in as the JSX runtime for the web app", () => {
    assert.match(read("../vite.config.ts"), /jsxImportSource: "@hum\/web-jsx"/);
    assert.match(read("../vite.config.ts"), /"@hum\/web-jsx": fileURLToPath/);
    const tsconfig = read("../tsconfig.json");
    assert.match(tsconfig, /"jsxImportSource": "@hum\/web-jsx"/);
    assert.match(tsconfig, /"@hum\/web-jsx\/\*": \["\.\/src\/jsx\/\*"\]/);
    assert.match(
      read("../src/shell.css"),
      /\.sr-spoken\s*\{\s*user-select: none;/,
    );
  });
});
