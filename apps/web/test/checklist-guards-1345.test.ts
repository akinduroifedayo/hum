/**
 * What the checklist asks before it is left, and who may change it
 * (#1345). Renders the real section. A server render runs no effects, so the
 * draft hold is taken while rendering, and `use` fires a control's own
 * handler the first time the control is drawn.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import type { ChecklistResult, ChecklistStep } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { type UnsavedDraft, unsavedDraft } from "../src/unsaved-draft.ts";
import { order as workOrder } from "./week-fixtures.ts";

type Props = Record<string, unknown>;
type Use = {
  when: (type: unknown, props: Props) => boolean;
  fire: (props: Props) => void;
};
const seam = globalThis as unknown as {
  humDrawn: (type: unknown, props: Props) => void;
};
seam.humDrawn = () => {};

const src = new URL("../src/", import.meta.url);
const runtime = new URL("jsx/jsx-runtime.ts", src).href;
const drafts = new URL("unsaved-draft.ts", src).href;
const module = (source: string) => ({
  format: "module" as const,
  source,
  shortCircuit: true,
});
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return { url: "hum-test:jsx", shortCircuit: true };
    if (
      specifier.endsWith("/unsaved-draft.ts") &&
      context.parentURL?.endsWith("/ChecklistSection.tsx")
    )
      return { url: "hum-test:drafts", shortCircuit: true };
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === "hum-test:jsx")
      return module(`
        import * as real from ${JSON.stringify(runtime)};
        const seen = (make) => (type, props, key) => {
          globalThis.humDrawn(type, props);
          return make(type, props, key);
        };
        export const Fragment = real.Fragment;
        export const jsx = seen(real.jsx);
        export const jsxs = seen(real.jsxs);`);
    if (url === "hum-test:drafts")
      return module(`
        import { holdDraft } from ${JSON.stringify(drafts)};
        let release;
        export const useUnsavedDraft = (draft, dirty) => {
          release?.();
          release = dirty ? holdDraft(draft) : undefined;
        };`);
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return module("export default '';");
    if (!url.endsWith(".tsx")) return next(url, context);
    return module(
      ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      }).outputText,
    );
  },
});

const { ChecklistSection, StepEditor } = await import(
  "../src/work-orders/ChecklistSection.tsx"
);

const order = workOrder({ status: "in_progress" });
const step: ChecklistStep = {
  id: "bearing",
  site_id: order.site_id,
  work_order_id: order.id,
  position: 1,
  from_template_id: null,
  version: 1,
  section: "",
  kind: "note",
  title: "Check the belt",
  required: false,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
};
const result: ChecklistResult = {
  id: "result",
  site_id: order.site_id,
  work_order_id: order.id,
  step_id: step.id,
  value: { kind: "note", note: "Fine" },
  recorded_at: "2026-12-22T09:00:00.000Z",
  recorded_by: "p-1",
  recorded_by_name: "Sam Okafor",
  made_offline: false,
  sync_seq: 1,
};

const nothing = () => {};
/** Draws an element, firing each of `uses` once, in order. */
function draw(
  element: Parameters<typeof renderToStaticMarkup>[0],
  uses: Use[],
) {
  const left = [...uses];
  const items: string[] = [];
  seam.humDrawn = (type, props) => {
    if (typeof props.onAction === "function")
      items.push(String(props.children));
    const next = left[0];
    if (!next?.when(type, props)) return;
    left.shift();
    next.fire(props);
  };
  const html = renderToStaticMarkup(element);
  assert.equal(left.length, 0, "every control was there to use");
  return { html, items };
}
const field =
  (type: string, id: RegExp): Use["when"] =>
  (drawn, props) =>
    drawn === type && id.test(String(props.id ?? ""));
const type = (when: Use["when"], value: string): Use => ({
  when,
  fire: (props) =>
    (props.onChange as (event: unknown) => void)({ target: { value } }),
});
const choose = (name: string): Use => ({
  when: (_, props) =>
    typeof props.onAction === "function" && props.children === name,
  fire: (props) => (props.onAction as () => void)(),
});

function section(
  options: {
    may?: Partial<{ build: boolean; record: boolean; sign: boolean }>;
    results?: ChecklistResult[];
    maySaveTemplate?: boolean;
    readOnly?: boolean;
  } = {},
  uses: Use[] = [],
) {
  return draw(
    createElement(ChecklistSection, {
      order,
      api: {} as never,
      siteId: order.site_id,
      siteName: "North works",
      timeZone: "Europe/London",
      online: true,
      checklist: {
        load: {
          kind: "loaded",
          record: {
            steps: [step],
            results: options.results ?? [],
            signoff: null,
            late: [],
            checkpoints: [],
            checkpointResults: [],
            may: { build: true, record: false, sign: false, ...options.may },
          },
        },
        reload: nothing,
        settle: nothing,
      } as never,
      orders: [],
      missingShown: false,
      readOnly: options.readOnly ?? false,
      onOpenOrder: nothing,
      onFollowUp: nothing,
      assetCode: null,
      mayRaise: false,
      maySaveTemplate: options.maySaveTemplate ?? false,
      notify: nothing,
    }),
    uses,
  );
}
function editor(nested: boolean, uses: Use[]) {
  return draw(
    createElement(StepEditor, {
      number: 1,
      step: null,
      section: "",
      sections: [],
      online: true,
      onCancel: nothing,
      onSave: async () => null,
      announce: nothing,
      nested,
    }),
    uses,
  );
}
const held = (): UnsavedDraft | null => unsavedDraft();
const answer = field("textarea", /./);
const title = field("input", /-title$/);

describe("leaving the checklist with something typed", () => {
  // Drawing an untouched editor lets go of the last hold.
  afterEach(() => void editor(false, []));

  it("asks once an answer has text, and not while it is empty", () => {
    const record = { may: { build: false, record: true } };
    section(record);
    assert.equal(held(), null);
    const typed = section(record, [type(answer, "Belt is worn")]);
    assert.match(typed.html, />Belt is worn<\/textarea>/);
    assert.equal(held(), "record");
    section(record, [type(answer, "Belt is worn"), type(answer, "")]);
    assert.equal(held(), null);
  });

  it("asks once a step's title is typed, and not for an untouched one", () => {
    editor(false, []);
    assert.equal(held(), null);
    const typed = editor(false, [type(title, "Check the guard")]);
    assert.match(typed.html, /value="Check the guard"/);
    assert.equal(held(), "record");
  });

  it("leaves a PM's own setup form to ask for its steps", () => {
    const typed = editor(true, [type(title, "Check the guard")]);
    assert.match(typed.html, /value="Check the guard"/);
    assert.equal(held(), null);
  });
});

describe("who may change the checklist", () => {
  const add = />Add step<\/button>/;
  const stepActions = /aria-label="Actions for step 1"/;

  it("gives Add and step actions to someone who may build it", () => {
    const { html, items } = section();
    assert.match(html, add);
    assert.match(html, stepActions);
    assert.ok(items.includes("New step"), items.join());
  });

  it("gives a viewer neither", () => {
    const { html, items } = section({ may: { build: false } });
    assert.match(html, /Check the belt/);
    assert.doesNotMatch(html, add);
    assert.doesNotMatch(html, stepActions);
    assert.deepEqual(items, []);
  });

  it("gives someone who may only save a template that one choice", () => {
    const { html, items } = section({
      may: { build: false },
      maySaveTemplate: true,
    });
    assert.doesNotMatch(html, add);
    assert.doesNotMatch(html, stepActions);
    assert.deepEqual(items, ["Save as template"]);
  });

  it("takes both away while close-out is open", () => {
    const { html } = section({ readOnly: true });
    assert.doesNotMatch(html, add);
    assert.doesNotMatch(html, stepActions);
  });

  it("drops step actions once a result freezes the checklist", () => {
    const { html } = section({ results: [result] });
    assert.match(html, add);
    assert.doesNotMatch(html, stepActions);
  });

  it("drops them while a step is being written", () => {
    const { html } = section({}, [choose("New step")]);
    assert.match(html, /class="cl-editor"/);
    assert.doesNotMatch(html, stepActions);
  });

  it("drops them while a template panel is open", () => {
    const { html } = section({ maySaveTemplate: true }, [
      choose("Save as template"),
    ]);
    assert.match(html, /Check the belt/);
    assert.doesNotMatch(html, add);
    assert.doesNotMatch(html, stepActions);
  });
});
