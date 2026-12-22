import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import { newReportChart } from "@hum/session";
import ts from "typescript";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { SiteWork } = await import("../src/home/HomeDuties.tsx");
const { PinCard } = await import("../src/home/HomePins.tsx");

const context = {
  siteId: "site-1",
  timeZone: "America/Chicago",
  online: true,
  now: new Date("2026-12-21T15:00:00.000Z"),
  openOrder: undefined,
};
const slot = {
  value: null,
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
};

function tickBox(html: string) {
  const boxes = [
    ...html.matchAll(/<label\b[^>]*>(?:(?!<\/label>)[\s\S])*<\/label>/g),
  ]
    .map(([label]) => label)
    .filter((label) => label.includes("Follow Home filters"));
  assert.equal(boxes.length, 1, "one labelled Follow Home filters box");
  const [input = ""] = /<input\b[^>]*>/.exec(boxes[0] ?? "") ?? [];
  assert.match(input, /type="checkbox"/);
  return {
    checked: /\schecked=""/.test(input),
    disabled: /\sdisabled=""/.test(input),
  };
}

describe("Follow Home filters on site work", () => {
  const props = (follows: boolean, follow: (...args: unknown[]) => void) =>
    ({
      monitor: { follow, retry: async () => {} },
      state: {
        following: { assigned_work: { follows } },
        widgets: { assigned_work: slot },
      },
      context,
    }) as unknown as Parameters<typeof SiteWork>[0];

  it("shows whether the widget follows Home", () => {
    for (const follows of [true, false])
      assert.deepEqual(
        tickBox(
          renderToStaticMarkup(
            createElement(
              SiteWork,
              props(follows, () => {}),
            ),
          ),
        ),
        { checked: follows, disabled: false },
      );
  });

  it("passes the new choice to the monitor", () => {
    const calls: unknown[][] = [];
    const card = SiteWork(props(true, (...args) => calls.push(args)));
    const { onChange } = card.props.actions.props;
    onChange(false);
    onChange(true);
    assert.deepEqual(calls, [
      ["assigned_work", false],
      ["assigned_work", true],
    ]);
  });
});

describe("Follow Home filters on a pinned chart", () => {
  const id = "30000000-0000-4000-8000-000000000001";
  const draw = (follows: boolean, online: boolean) =>
    renderToStaticMarkup(
      createElement(PinCard, {
        widget: {
          pin: {
            id,
            slot: {
              ...slot,
              value: {
                site_id: "site-1",
                as_of: "2026-12-21T15:00:00.000Z",
                filters: {},
                data: {
                  widget: {
                    id,
                    revision: 1,
                    chart: {
                      ...newReportChart(id, "cost_total"),
                      title: "Line 3 cost",
                    },
                    home: follows ? ["location"] : [],
                  },
                  home: {},
                  result: null,
                },
              },
            },
          },
          size: "medium",
          title: null,
          color: "iris",
        },
        monitor: { retry: async () => {}, retryPin: async () => {} },
        context: { ...context, online },
      }),
    );

  it("shows the pin's choice and locks it while offline", () => {
    for (const follows of [true, false])
      for (const online of [true, false])
        assert.deepEqual(tickBox(draw(follows, online)), {
          checked: follows,
          disabled: !online,
        });
  });
});

describe("headings focused from code", () => {
  it("draw Hum's focus ring for keyboard users", () => {
    for (const [file, heading] of [
      ["home/home.css", ".home-head h1:focus-visible"],
      [
        "reports/builder/report-builder.css",
        ".rb-inspector-head h2:focus-visible",
      ],
    ] as const) {
      const css = readFileSync(new URL(file, src), "utf8");
      const at = css.indexOf(heading);
      assert.ok(at >= 0, `${file} styles ${heading}`);
      assert.match(
        css.slice(at, css.indexOf("}", at)),
        /outline: var\(--focus-width\) solid var\(--focus-ring\);/,
      );
    }
  });
});
