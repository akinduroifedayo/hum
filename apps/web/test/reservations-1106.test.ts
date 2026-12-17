import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { checkReviewedMove } from "../../../packages/session/test/reservation-http.ts";
import { createPartsApi } from "../src/parts-api.ts";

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

const { PartsRequired } = await import("../src/work-orders/PartsRequired.tsx");
const { reservationFixture } = await import(
  "../../../packages/session/test/reservation-fixture.ts"
);
describe("Parts required", () => {
  it("renders real allocations, suppresses offline actions and clears on access loss", () => {
    const host = reservationFixture();
    const render = () =>
      renderToStaticMarkup(createElement(PartsRequired, host));
    assert.match(
      render(),
      /Filter.*Reserved 2 of 2.*North.*B1.*Move reservation/,
    );
    host.online = false;
    assert.doesNotMatch(render(), /Reserve part|Move reservation/);
    host.may = () => false;
    assert.equal(render(), "");
  });
  it("distinguishes loading from empty", () => {
    const h = reservationFixture();
    h.source.lines = null;
    assert.match(
      renderToStaticMarkup(createElement(PartsRequired, h)),
      /aria-busy/,
    );
    h.source.lines = [];
    assert.match(
      renderToStaticMarkup(createElement(PartsRequired, h)),
      /No parts required/,
    );
  });
});

it("Move sends the reviewed token, clears a 409 and checks a lost response without reposting", () =>
  checkReviewedMove((fetchImpl) => createPartsApi(fetchImpl).reservations));
