import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { partKitClient } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  checkKitAdapter,
  kitFixture,
  kitScope,
  pickedKit,
} from "../../../packages/session/test/part-kit-fixture.ts";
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
      /Reserve part.*Filter.*AF-220.*North · B1.*Required"[^>]*>2<.*Held"[^>]*>1<.*Picked"[^>]*>1<.*Short"[^>]*>0<.*Actions for Filter, AF-220/,
    );
    host.online = false;
    assert.doesNotMatch(render(), /Reserve part|Actions for Filter/);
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
      /None yet/,
    );
  });
});

it("Move sends the reviewed token, clears a 409 and checks a lost response without reposting", () =>
  checkReviewedMove((fetchImpl) => createPartsApi(fetchImpl).reservations));

it("kitting uses the authenticated work-order routes and reconciles a lost pick response", () =>
  checkKitAdapter((fetchImpl) => createPartsApi(fetchImpl).reservations));

it("puts kit progress and separate actions inside Parts required", () => {
  const host = reservationFixture();
  const api = partKitClient(async () => ({ error: "unreachable" }));
  host.source.viewerId = kitScope.viewerId;
  host.source.kit = { api, result: { kit: kitFixture() } };
  const render = () => renderToStaticMarkup(createElement(PartsRequired, host));
  assert.match(
    render(),
    /id="required-parts"[^>]*>Parts<.*Pick list.*WO-1.*North · B1.*Held">1<.*Picked">1<.*Short">0<.*Confirm pick.*Mark kit ready/,
  );
  host.source.kit.result = { kit: pickedKit() };
  assert.match(
    render(),
    /id="wo-pick-list".*Held">0<.*Picked">2<.*Short">0<.*Multiple staging spots.*Bay A.*bay A.*All parts picked.*Mark kit ready/,
  );
  host.may = (action) => action === "readSiteRecords";
  assert.doesNotMatch(render(), /Confirm pick|Mark kit ready/);
  host.may = () => false;
  assert.equal(render(), "");
});
