/**
 * Who may change the checklist (#1345). Renders the real section: each of
 * `uses` fires a control's own handler the first time the control is drawn.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import type {
  ChecklistFinding,
  ChecklistResult,
  ChecklistStep,
} from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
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
const module = (source: string) => ({
  format: "module" as const,
  source,
  shortCircuit: true,
});
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return { url: "hum-test:jsx", shortCircuit: true };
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

const { ChecklistSection } = await import(
  "../src/work-orders/ChecklistSection.tsx"
);

const { FindingDialog } = await import("../src/work-orders/FindingDialog.tsx");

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
    /** What finding the step has (#1701). */
    finding?: ChecklistFinding["kind"];
    online?: boolean;
    mayRaise?: boolean;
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
      online: options.online ?? true,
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
            findings: options.finding
              ? [
                  {
                    id: result.id,
                    inspection_id: order.id,
                    step_id: step.id,
                    checkpoint_id: null,
                    kind: options.finding,
                    recorded_at: result.recorded_at,
                    outside: null,
                    status: "needs_action",
                    open: true,
                    work_order_id: null,
                    responsible_id: null,
                    decision: null,
                    answer_id: null,
                    rechecks: [],
                    settled_by: null,
                  } satisfies ChecklistFinding,
                ]
              : [],
            may: { build: true, record: false, sign: false, ...options.may },
          },
        },
        reload: nothing,
        settle: nothing,
      } as never,
      orders: [],
      siteOrders: [],
      missingShown: false,
      readOnly: options.readOnly ?? false,
      onOpenOrder: nothing,
      onFollowUp: nothing,
      nameOf: () => null,
      assetCode: null,
      mayRaise: options.mayRaise ?? false,
      maySaveTemplate: options.maySaveTemplate ?? false,
      onRefused: nothing,
      notify: nothing,
    }),
    uses,
  );
}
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

describe("answering a finding (#1701)", () => {
  const link = />Link existing work order<\/button>/;
  const noAction = />No action needed<\/button>/;

  it("offers a link and a reason on a failed step, named with the step", () => {
    const { html } = section({ finding: "failed_step", mayRaise: true });
    assert.match(html, link);
    assert.match(html, noAction);
    assert.match(html, /aria-describedby="([^"]+)-name"[^>]*>No action needed/);
  });

  it("never offers no action on a reading", () => {
    const { html } = section({ finding: "reading", mayRaise: true });
    assert.match(html, link);
    assert.doesNotMatch(html, noAction);
  });

  it("offers neither without the right, without a connection, or with no finding", () => {
    for (const options of [
      { finding: "failed_step" as const },
      { finding: "failed_step" as const, mayRaise: true, online: false },
      { mayRaise: true },
    ]) {
      const { html } = section(options);
      assert.doesNotMatch(html, link);
      assert.doesNotMatch(html, noAction);
    }
  });

  const open = { decision: null, work_order_id: null, answer_id: null };
  const dialog = (
    over: Partial<Parameters<typeof FindingDialog>[0]> = {},
    uses: Use[] = [],
  ) =>
    draw(
      createElement(FindingDialog, {
        kind: "no_action",
        number: 4,
        work: [],
        online: true,
        mayAnswer: true,
        now: open,
        answered: false,
        onSend: async () => null,
        onSaved: nothing,
        onClose: nothing,
        ...over,
      }),
      uses,
    ).html;
  const save = /<button type="submit"[^>]*?( disabled="")?>Save reason/;

  it("asks for the reason, and waits for a connection", () => {
    assert.match(dialog(), /No action needed on step 4/);
    assert.match(dialog(), /<textarea[^>]*required=""/);
    assert.equal(save.exec(dialog())?.[1], undefined);
    assert.ok(save.exec(dialog({ online: false }))?.[1]);
  });

  it("says who got there first, and takes no second answer", () => {
    const html = dialog({
      answered: true,
      now: {
        ...open,
        decision: { id: "theirs" } as never,
        answer_id: "theirs",
      },
    });
    assert.match(html, /Someone already gave the reason/);
    assert.ok(save.exec(html)?.[1]);
  });

  it("says so when there is no work to link, with nothing to submit", () => {
    const html = dialog({ kind: "link" });
    assert.match(html, /no open work order to link/);
    assert.doesNotMatch(html, /type="submit"/);
  });

  it("keeps a chosen job that can't be linked any more, and says so", () => {
    const seal = { id: "seal", code: "WO-0050", title: "Refit seal" };
    const work = [{ ...seal, title_by: null }] as never[];
    const pick: Use = {
      when: (_, props) => props.placeholder !== undefined && !!props.options,
      fire: (props) => {
        (props.onChange as (id: string) => void)("seal");
        // Someone closes it while the dialog is open.
        work.length = 0;
      },
    };
    const picked: Record<string, unknown>[] = [];
    const seen: Use = {
      when: (_, props) => {
        if (props.placeholder === undefined || !props.options) return false;
        picked.push(props);
        return props.value === "seal";
      },
      fire: nothing,
    };
    const html = dialog({ kind: "link", work }, [pick, seen]);
    assert.match(html, /WO-0050 can’t be linked now/);
    assert.match(html, /type="submit"/);
    const field = picked.at(-1);
    assert.ok(field);
    assert.equal(field.value, "seal");
    assert.deepEqual(
      (field.options as { id: string }[]).map((o) => o.id),
      ["seal"],
    );
  });

  it("tells someone taken off the work who may answer", () => {
    const html = dialog({ mayAnswer: false });
    assert.match(html, /Only a Planner, or someone who may record/);
    assert.doesNotMatch(html, /start and complete/);
    assert.ok(save.exec(html)?.[1]);
  });
});
