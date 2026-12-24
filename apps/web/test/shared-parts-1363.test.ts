import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { contrastRatio, contrastThreshold, resolvedColors } from "@hum/tokens";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { ToastMessage } from "../src/shell/Toast.tsx";
import { cssRules } from "./css-rules.ts";

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return next(
        new URL("../src/jsx/jsx-runtime.ts", import.meta.url).href,
        context,
      );
    return next(specifier, context);
  },
  load(url, context, next) {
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

const { clockFor, Toast } = await import("../src/shell/Toast.tsx");
const { CheckboxGlyph } = await import("../src/ui/checkbox-glyph.tsx");
const { RadioDot } = await import("../src/ui/radio.tsx");
const { SwitchTrack } = await import("../src/ui/switch.tsx");

describe("ticks, radios and switches", () => {
  const tick = (isSelected: boolean, isIndeterminate = false) =>
    createElement(CheckboxGlyph, { state: { isSelected, isIndeterminate } });
  const radio = (selected: boolean) => createElement(RadioDot, { selected });
  const track = (isSelected: boolean) =>
    createElement(SwitchTrack, { state: { isSelected } });

  it("are blue when on, and only then", () => {
    for (const on of [tick(true), tick(false, true), radio(true), track(true)])
      assert.match(renderToStaticMarkup(on), /\bbg-link\b/);
    for (const off of [tick(false), radio(false), track(false)])
      assert.doesNotMatch(renderToStaticMarkup(off), /\bbg-link\b/);
  });

  it("read at 3:1 on the sheet, on and off", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colour = resolvedColors(scheme);
      const sheet = colour["bg-sheet"];
      for (const fill of ["link-fg", "border-control"] as const)
        assert.ok(
          contrastRatio(colour[fill], sheet, sheet) >=
            contrastThreshold["AA-UI"],
          `${fill} ${scheme}`,
        );
    }
  });
});

describe("a button while it is held", () => {
  const rules = cssRules(
    readFileSync(new URL("primitives.css", src), "utf8"),
  ).filter(({ selectors }) => selectors.some((s) => s.startsWith(".hum-btn")));
  const setBy = (part: RegExp, property: string) =>
    rules.flatMap(({ selectors, declarations }) =>
      selectors.some((selector) => part.test(selector))
        ? declarations.flatMap(([name, value]) =>
            name === property ? [value] : [],
          )
        : [],
    );

  it("is one step past its hover, and its label still reads", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colour = resolvedColors(scheme);
      const fill = colour["btn-primary-bg"];
      const from = (overlay: string) => contrastRatio(fill, overlay, fill);
      const press = colour["btn-primary-press-overlay"];
      assert.ok(
        from(press) > from(colour["btn-primary-hover-overlay"]),
        scheme,
      );
      assert.ok(
        contrastRatio(colour["btn-primary-fg"], press, fill) >=
          contrastThreshold.AA,
        scheme,
      );
    }
  });

  it("shades its own fill, with the keyboard's ring as well", () => {
    assert.deepEqual(setBy(/^\.hum-btn:active/, "--btn-shade"), [
      "var(--btn-press-overlay)",
    ]);
    assert.deepEqual(setBy(/^\.hum-btn:active/, "box-shadow"), []);
    const [ring] = setBy(/focus-visible/, "box-shadow");
    assert.match(ring ?? "", /var\(--btn-shade\).*var\(--focus-ring-gap\)/);
  });

  it("is shaded by the shared rule alone", () => {
    for (const file of globSync("**/*.css", { cwd: src }))
      if (file !== "primitives.css")
        assert.doesNotMatch(
          readFileSync(new URL(file, src), "utf8"),
          /--btn-(hover|press)-overlay:/,
          file,
        );
  });
});

describe("toasts", () => {
  const draw = (message: ToastMessage | null) =>
    renderToStaticMarkup(createElement(Toast, { message, onDone: () => {} }));

  it("speak from a region that is there before the message", () => {
    const empty = draw(null);
    assert.match(empty, /role="status"/);
    assert.match(empty, /aria-live="polite"/);
    assert.doesNotMatch(empty, /shell-toast"/);
  });

  it("sit in the browser's top layer, and in reach of a React Aria dialog", () => {
    const toast = draw({ id: 1, text: "Saved" });
    assert.match(toast, /popover="manual"/);
    assert.match(toast, /data-react-aria-top-layer="true"/);
  });

  it("give the next message its full time, also when its id comes back", () => {
    const first: ToastMessage = { id: 1, text: "Saved" };
    const clock = clockFor(null, first);
    assert.equal(clock.ms, 4000);
    clock.ms = 0;
    assert.equal(clockFor(clock, first), clock);
    assert.equal(clockFor(clock, { ...first }).ms, 4000);
    const action = { label: "Undo", run: () => {} };
    assert.equal(clockFor(clock, { ...first, action }).ms, 10000);
  });

  it("all use that one region", () => {
    for (const file of globSync("**/*.tsx", { cwd: src })) {
      const text = readFileSync(new URL(file, src), "utf8");
      if (file !== "shell/ToastRegion.tsx")
        assert.doesNotMatch(text, /["`]shell-toast-region/, file);
      if (/className="shell-toast"/.test(text))
        assert.match(text, /<ToastRegion\b/, file);
    }
  });
});
