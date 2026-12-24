import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  checksOnLeaving,
  focusFirstWrong,
  shownProblems,
  stillWrong,
} from "../src/shell/field-check.ts";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return next(
        new URL("../src/jsx/jsx-runtime.ts", import.meta.url).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(
        new URL(`../src/ui/${specifier.slice(2)}`, import.meta.url).href,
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

const { UnitInput } = await import("../src/shell/UnitInput.tsx");
const { FieldValue } = await import("../src/shell/FieldValue.tsx");
const { dialogAround } = await import("../src/ui/menu.tsx");

const src = fileURLToPath(new URL("../src/", import.meta.url));
const screens = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx") && !/^ui(-proof)?\//.test(name))
  .map((name) => ({
    name: relative(src, join(src, name)),
    text: readFileSync(join(src, name), "utf8"),
  }));

describe("when a field says what is wrong with it", () => {
  const now = { name: "Enter a name", amount: "Enter an amount" };

  it("tells only the fields that were left or sent", () => {
    assert.deepEqual(shownProblems([], now), {});
    assert.deepEqual(shownProblems(["amount"], now), {
      amount: "Enter an amount",
    });
    assert.deepEqual(shownProblems(["name", "amount"], now), now);
  });

  it("lets a field go as soon as it is right, and keeps the rest", () => {
    const asked = ["name", "amount"];
    assert.equal(stillWrong(asked, now), asked, "nothing changed, no new list");
    const left = stillWrong(asked, { name: undefined, amount: "Too many" });
    assert.deepEqual(left, ["amount"]);
    // Wrong again while typing: quiet until it is left again.
    assert.deepEqual(shownProblems(left, now), { amount: "Enter an amount" });
  });

  it("leaves an empty field to the save, and waits for a pressed button", () => {
    const field = { tagName: "INPUT", role: null };
    assert.equal(checksOnLeaving("12x", null), true);
    assert.equal(checksOnLeaving("12x", field), true);
    assert.equal(checksOnLeaving("  ", field), false);
    // An error that grew the form would move Save from under the pointer.
    const save = { tagName: "BUTTON", role: null };
    assert.equal(checksOnLeaving("12x", save), false);
    // The next field may be a button too: Select's is a combobox.
    const select = { tagName: "BUTTON", role: "combobox" };
    assert.equal(checksOnLeaving("12x", select), true);
  });

  it("puts focus on the first wrong field, its label in view", () => {
    const seen: string[] = [];
    const box = { scrollIntoView: () => seen.push("box in view") };
    const field = (typed: boolean) => ({
      matches: () => typed,
      querySelector: () => ({ focus: () => seen.push("a part inside") }),
      closest: () => box,
      focus: () => seen.push("the field"),
    });
    const form = (first: unknown) =>
      ({ querySelector: () => first }) as unknown as ParentNode;
    assert.equal(focusFirstWrong(form(field(true))), true);
    assert.equal(focusFirstWrong(form(field(false))), true);
    assert.deepEqual(seen, [
      "the field",
      "box in view",
      "a part inside",
      "box in view",
    ]);
    assert.equal(focusFirstWrong(form(null)), false);
    assert.equal(focusFirstWrong(null), false);
  });
});

describe("the form pieces screens share", () => {
  it("says a number's unit with its label", () => {
    const html = renderToStaticMarkup(
      createElement(UnitInput, {
        unit: "hr",
        id: "hours",
        defaultValue: "12",
      }),
    );
    assert.match(html, /<input[^>]*id="hours"/);
    assert.match(html, /<label[^>]*for="hours"[^>]*>hr<\/label>/);
    const plain = renderToStaticMarkup(
      createElement(UnitInput, { unit: null, id: "count" }),
    );
    assert.match(plain, /^<input[^>]*class="hum-input "/);
  });

  it("writes a field that can't be changed as words, not a greyed box", () => {
    const html = renderToStaticMarkup(
      createElement(FieldValue, {
        label: "Unit",
        help: "Fixed",
        children: "hr",
      }),
    );
    assert.doesNotMatch(html, /<(input|select|textarea|button)/);
    assert.match(html, /Unit[\s\S]*hr[\s\S]*Fixed/);
  });

  it("opens a list or calendar inside the dialog or quick view it is in", () => {
    const asked: string[] = [];
    const layer = { hasChildNodes: () => true };
    const trigger = {
      closest: (selector: string) => {
        asked.push(selector);
        return { querySelector: () => layer };
      },
    } as unknown as Element;
    assert.equal(dialogAround(trigger), layer);
    // A press outside a quick view shuts it, so its panels sit inside it.
    assert.deepEqual(asked, ['dialog, [popover="auto"]']);
    assert.equal(dialogAround(null), undefined);
  });
});

describe("the forms on the shared fields", () => {
  const having = (rule: RegExp) =>
    screens.filter(({ text }) => rule.test(text)).map(({ name }) => name);

  it("leave a browser's own list only where the next pages move it", () => {
    assert.deepEqual(having(/<select\b/).filter(moved), []);
  });

  it("leave no browser's own date or time", () => {
    assert.deepEqual(
      having(/type="(date|time|datetime-local|month|week)"/).filter(moved),
      [],
    );
  });

  it("speak an error when it appears", () => {
    const silent = screens
      .filter(({ name }) => moved(name))
      .flatMap(({ name, text }) =>
        [...text.matchAll(/<(?:p|span|div)\s[^>]*?hum-field-error[^>]*>/g)]
          .map(([tag]) => tag)
          .filter((tag) => !/role="alert"|aria-live=/.test(tag))
          .map((tag) => `${name}: ${tag.replace(/\s+/g, " ")}`),
      );
    assert.deepEqual(
      silent,
      [
        // Both sit in a line that is spoken as a whole.
        'locations/DraftForm.tsx: <span className="hum-field-error">',
        'locations/MoveDialog.tsx: <span className="hum-field-error">',
        // The question's own help turns red; the summary above it speaks.
        'asset-types/TypeDialogs.tsx: <p className={tried ? "hum-field-error" : undefined}>',
      ].sort(),
    );
  });
});

/** Screens moved so far. Settings are #1361; work orders keep the browser's. */
function moved(name: string): boolean {
  return !/^(ai|audit|conflicts|labour|mail-service|notifications|parts|people|priority|reports|requests|schedule|sites|work-orders)\/|^(Live|Purchase|ServiceVendor|TokensSample)/.test(
    name,
  );
}
