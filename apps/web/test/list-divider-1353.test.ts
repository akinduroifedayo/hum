import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import ts from "typescript";

// Where the list beside a record starts (#1353), and where Enter and a double
// click put it back: 340px today, the stylesheet's own width in the new look.
registerHooks({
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
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ListDivider } = await import("../src/shell/ListDivider.tsx");
const css = readFileSync(
  new URL("../src/look-registers.css", import.meta.url),
  "utf8",
);

const world = globalThis as Record<string, unknown>;
const look = (next: boolean) => {
  world.document = {
    documentElement: { dataset: next ? { look: "next" } : {} },
  };
};
afterEach(() => {
  delete world.document;
  delete world.getComputedStyle;
});

/** The divider beside a list whose stylesheet starts it at `start`. */
const divider = (start: number) => {
  let props: Record<string, (event: unknown) => void> = {};
  renderToStaticMarkup(
    createElement(() => {
      const hr = ListDivider();
      props = hr.props;
      return hr;
    }),
  );
  let width: string | null = null;
  const parentElement = {
    style: {
      setProperty: (_: string, value: string) => {
        width = value;
      },
      removeProperty: () => {
        width = null;
      },
    },
  };
  world.getComputedStyle = () => ({
    gridTemplateColumns: `${width ?? `${start}px`} 0px 700px`,
  });
  const currentTarget = { parentElement };
  return {
    press: (key: string, shiftKey = false) =>
      props.onKeyDown?.({ key, shiftKey, preventDefault() {}, currentTarget }),
    doubleClick: () => props.onDoubleClick?.({ currentTarget }),
    drag: (from: number, to: number) => {
      const event = { button: 0, isPrimary: true, pointerId: 1 };
      const target = { ...currentTarget, setPointerCapture() {} };
      props.onPointerDown?.({ ...event, clientX: from, currentTarget: target });
      props.onPointerMove?.({ ...event, clientX: to, currentTarget: target });
    },
    set: () => width,
    drawn: () => Number.parseFloat(width ?? `${start}px`),
  };
};

describe("list divider start width (#1353)", () => {
  it("goes back to 340px with the switch off, whatever the window", () => {
    look(false);
    for (const start of [376, 340, 300]) {
      const list = divider(start);
      for (const back of [() => list.press("Enter"), list.doubleClick]) {
        list.press("End");
        assert.equal(list.set(), "480px");
        back();
        assert.equal(list.set(), "340px");
      }
    }
  });

  it("goes back to the drawn 376, 340 or 300px with the switch on", () => {
    look(true);
    for (const start of [376, 340, 300]) {
      const list = divider(start);
      assert.equal(list.set(), null, "nothing is set until the person drags");
      for (const back of [() => list.press("Enter"), list.doubleClick]) {
        list.press("End");
        assert.equal(list.drawn(), 480);
        back();
        assert.equal(list.set(), null);
        assert.equal(list.drawn(), start);
      }
    }
  });

  it("keeps dragging, the arrows, Home and End in both states", () => {
    for (const next of [false, true]) {
      look(next);
      const list = divider(340);
      const after = (key: string, shift = false) => {
        list.press(key, shift);
        return list.set();
      };
      assert.equal(after("ArrowRight"), "350px");
      assert.equal(after("ArrowLeft", true), "300px");
      assert.equal(after("Home"), "280px");
      assert.equal(after("End"), "480px");
      list.drag(500, 460);
      assert.equal(list.set(), "300px");
    }
  });

  it("draws the width table, and 300px beside a purchase's activity", () => {
    const starts = [
      ...css.matchAll(
        /@media \(min-width: (\d+)px\) \{\s*\[data-look="next"\]\s*\.shell\s*:is\(\.parts-page[^{]+\{\s*grid-template-columns: (?:var\(--list-width, )?(\d+)px/g,
      ),
    ].map(([, at, width]) => [Number(at), Number(width)]);
    assert.deepEqual(starts, [
      [1024, 300],
      [1200, 300],
      [1280, 340],
      [1440, 376],
    ]);
    assert.match(
      css,
      /clamp\(300px, \(100vw - var\(--dock-width\) - 1219px\) \* 999, 340px\)/,
    );
  });
});
