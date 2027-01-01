import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import ts from "typescript";
// Before React DOM and React Aria.
import { browser, Heard, page, type SmallElement, view } from "./small-dom.ts";

// A key held on a Jobs kind while an answer lands (#1786). The kinds are React
// Aria's own, drawn for real: it acts as a key comes up, and ends its own press.

// React Aria asks which platform it is on again each time, only under test.
process.env.NODE_ENV = "test";
registerHooks({
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    return { format: "module", shortCircuit: true, source: outputText };
  },
});
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SegmentedControl, SegmentedControlItem } = await import(
  "../src/ui/segmented-control.tsx"
);
const { onChoice } = await import("../src/segments.ts");
const { PageChanges, Changing, watchPresses } = await import(
  "../src/reports/whole-press.ts"
);

const KINDS = ["all", "new", "finished"];
const WEEK = "1 Dec 2026 to 7 Dec 2026";
const NEXT = "8 Dec 2026 to 14 Dec 2026";
const KEYS = { Enter: "Enter", NumpadEnter: "Enter", Space: " " } as const;
type Code = keyof typeof KEYS;
const CODES = Object.keys(KEYS) as Code[];

const start = {
  dates: WEEK,
  kind: "all",
  locked: false,
  jobs: true,
  figure: 4,
};
let at = { ...start };
/** Every choice made, and the dates it was for. */
let chosen: string[] = [];
/** Clicks that plain buttons heard. */
let clicked: string[] = [];
let leave = async () => {};
let root = createRoot(page.createElement("div") as unknown as Element);

const draw = (next: Partial<typeof start>) => act(async () => show(next));
const show = (next: Partial<typeof start>) => {
  at = { ...at, ...next };
  const { dates, kind, locked, jobs, figure } = at;
  const plain = (name: string) =>
    createElement(
      "button",
      {
        type: "button",
        "data-name": name,
        "data-of": dates,
        onClick: () => clicked.push(name),
      },
      name,
    );
  root.render(
    createElement(Changing, {
      of: changes,
      children: [
        createElement("p", { key: "figure" }, figure),
        jobs
          ? createElement(
              "section",
              { key: "jobs", "data-of": dates },
              createElement(
                SegmentedControl,
                {
                  "aria-label": "Kind",
                  selectedKeys: [kind],
                  isDisabled: locked,
                  onSelectionChange: onChoice((to: string) => {
                    chosen.push(`${to}, ${at.dates}`);
                    show({ kind: to });
                  }),
                },
                KINDS.map((id) =>
                  createElement(SegmentedControlItem, { key: id, id }, id),
                ),
              ),
            )
          : null,
        createElement("div", { key: "plain" }, plain("more"), plain("other")),
      ],
    }),
  );
};
let changes = new PageChanges(() => null);

beforeEach(async () => {
  at = { ...start };
  chosen = [];
  clicked = [];
  browser.platform = "Linux";
  const host = page.createElement("main");
  page.body.appendChild(host);
  root = createRoot(host as unknown as Element);
  // What was painted when is for the tests of that.
  changes = new PageChanges(() => null);
  const stop = watchPresses(view as unknown as EventTarget, changes);
  let here = true;
  leave = async () => {
    if (!here) return;
    here = false;
    stop();
    await act(async () => root.unmount());
    page.body.removeChild(host);
  };
  await draw({});
});
afterEach(() => leave());

const tab = (id: string): SmallElement => {
  const all = page.querySelector("section")?.querySelectorAll("button") ?? [];
  const found = all[KINDS.indexOf(id)];
  assert.ok(found, `no ${id}`);
  return found;
};
const plain = (name: string): SmallElement => {
  const found = page.querySelector(`[data-name="${name}"]`);
  assert.ok(found);
  return found;
};
const focus = (on: SmallElement) => act(async () => on.focus());
const pressed = () => page.querySelectorAll("[data-pressed]").length;

/** What the browser tells of, and what it then does of its own. */
const tell = (type: string, more: object) => {
  const on = page.activeElement;
  const event = Object.assign(new Heard(type, more), { isTrusted: true });
  on.dispatchEvent(event);
  return event.defaultPrevented;
};
const nativeClick = () => tell("click", { detail: 0, button: 0 });
/** The plain button that Space went down on, which it can press. */
let armed: SmallElement | null = null;
const down = (code: Code, more: object = {}) =>
  act(async () => {
    const stopped = tell("keydown", { key: KEYS[code], code, ...more });
    if (code === "Space") armed = stopped ? null : page.activeElement;
    else if (!stopped && page.activeElement.tagName === "BUTTON") nativeClick();
  });
const up = (code: Code) =>
  act(async () => {
    const stopped = tell("keyup", { key: KEYS[code], code });
    if (code !== "Space") return;
    if (!stopped && armed === page.activeElement) nativeClick();
    armed = null;
  });
const press = async (code: Code) => {
  await down(code);
  await up(code);
};
const click = (on: SmallElement) =>
  act(async () => {
    const more = { detail: 1, button: 0, isTrusted: true, pointerId: 1 };
    const tells = (type: string) =>
      on.dispatchEvent(
        Object.assign(new Heard(type, more), more, {
          isPrimary: true,
          pointerType: "mouse",
          ...{ clientX: 9, clientY: 9, width: 1, height: 1 },
        }),
      );
    for (const type of ["pointerdown", "mousedown"]) tells(type);
    on.focus();
    for (const type of ["pointerup", "mouseup", "click"]) tells(type);
  });

for (const code of CODES)
  describe(`${code} held on a kind of job (#1786)`, () => {
    it("chooses it once when nothing changes", async () => {
      await focus(tab("new"));
      await down(code);
      assert.equal(pressed(), 1);
      await up(code);
      assert.deepEqual(chosen, [`new, ${WEEK}`]);
      assert.equal(pressed(), 0);
    });

    it("does nothing once the dates have changed", async () => {
      await focus(tab("new"));
      await down(code);
      await draw({ dates: NEXT });
      await up(code);
      assert.deepEqual(chosen, []);
      assert.equal(at.kind, "all");
    });

    it("chooses it once when only a figure changes", async () => {
      await focus(tab("new"));
      await down(code);
      await draw({ figure: 5 });
      await draw({ dates: `${WEEK}` });
      await up(code);
      assert.deepEqual(chosen, [`new, ${WEEK}`]);
    });

    it("leaves nothing pressed, and the next press works once", async () => {
      await focus(tab("new"));
      await down(code);
      await draw({ dates: NEXT });
      await up(code);
      assert.equal(pressed(), 0);
      // A key let go later, which went down somewhere else.
      await up(code);
      assert.deepEqual(chosen, []);
      await press(code);
      assert.deepEqual(chosen, [`new, ${NEXT}`]);
      await focus(tab("finished"));
      await press(code);
      assert.deepEqual(chosen.slice(1), [`finished, ${NEXT}`]);
    });

    for (const next of ["new", "finished"])
      it(`lets a mouse choose ${next} once after that`, async () => {
        await focus(tab("new"));
        await down(code);
        await draw({ dates: NEXT });
        await up(code);
        await click(tab(next));
        assert.deepEqual(chosen, [`${next}, ${NEXT}`]);
      });

    it("does nothing while it repeats across the change", async () => {
      await focus(tab("new"));
      await down(code);
      await down(code, { repeat: true });
      await draw({ dates: NEXT });
      await down(code, { repeat: true });
      await down(code, { repeat: true });
      await up(code);
      assert.deepEqual(chosen, []);
      assert.equal(pressed(), 0);
    });

    for (const [what, happens] of [
      ["goes", () => draw({ jobs: false })],
      ["is locked", () => draw({ locked: true })],
      ["loses focus", () => focus(plain("other"))],
      [
        "loses focus as the dates change",
        async () => {
          await draw({ dates: NEXT });
          await focus(plain("other"));
        },
      ],
    ] as const)
      it(`does nothing once it ${what}, and nothing stays pressed`, async () => {
        await focus(tab("new"));
        await down(code);
        await happens();
        await up(code);
        assert.deepEqual([chosen, clicked, pressed()], [[], [], 0]);
        await draw({ jobs: true, locked: false });
        // Back among them, React Aria puts focus where it last was.
        await focus(tab("new"));
        await focus(tab("finished"));
        await press(code);
        assert.deepEqual(chosen, [`finished, ${at.dates}`]);
      });

    it("does nothing when another window had the keys in between", async () => {
      await focus(tab("new"));
      await down(code);
      await act(async () =>
        view.dispatchEvent(
          Object.assign(new Heard("blur"), { isTrusted: true }),
        ),
      );
      assert.equal(pressed(), 0);
      await draw({ dates: NEXT });
      await up(code);
      assert.deepEqual(chosen, []);
      await press(code);
      assert.deepEqual(chosen, [`new, ${NEXT}`]);
    });

    it("does nothing with another key held too, whichever is up first", async () => {
      const other = code === "Space" ? "Enter" : "Space";
      for (const order of [
        [code, other],
        [other, code],
      ] as const) {
        await draw({ dates: WEEK });
        await focus(tab("new"));
        await down(code);
        await down(other);
        await draw({ dates: NEXT });
        for (const each of order) await up(each);
        assert.deepEqual(chosen, []);
        assert.equal(pressed(), 0);
      }
    });

    it("is not forgotten when a Windows key is let go", async () => {
      await focus(tab("new"));
      await down(code);
      await act(async () => {
        tell("keyup", { key: "Meta", code: "MetaLeft" });
      });
      await draw({ dates: NEXT });
      await up(code);
      assert.deepEqual(chosen, []);
    });

    for (const changed of [true, false])
      it(`with Cmd on a Mac ${changed ? "does nothing for other dates" : "chooses it once"}`, async () => {
        browser.platform = "MacIntel";
        await focus(tab("new"));
        const cmd = { key: "Meta", code: "MetaLeft" };
        await act(async () => {
          tell("keydown", { ...cmd, metaKey: true });
        });
        await down(code, { metaKey: true });
        if (changed) await draw({ dates: NEXT });
        // A Mac never tells that the key came up.
        await act(async () => {
          tell("keyup", cmd);
        });
        assert.deepEqual(chosen, changed ? [] : [`new, ${WEEK}`]);
        assert.equal(pressed(), 0);
        browser.platform = "Linux";
        await focus(tab("finished"));
        await press(code);
        assert.deepEqual(chosen.at(-1), `finished, ${at.dates}`);
      });

    it("does nothing on another screen, and no listener is left", async () => {
      const before = page.count("keyup");
      await focus(tab("new"));
      await down(code);
      assert.ok(page.count("keyup") > before, "React Aria listens");
      await leave();
      assert.equal(page.count("keyup"), before);
      assert.equal(view.count("keyup"), 0);
      const next = Object.assign(page.createElement("button"), {});
      let presses = 0;
      next.addEventListener("click", () => {
        presses += 1;
      });
      page.body.appendChild(next);
      next.focus();
      await up(code);
      assert.deepEqual([chosen, presses], [[], 0]);
      await press(code);
      assert.equal(presses, 1);
      page.body.removeChild(next);
    });

    it("presses a plain button as before", async () => {
      await focus(plain("more"));
      await press(code);
      assert.deepEqual(clicked, ["more"]);
      await down(code);
      await draw({ dates: NEXT });
      await up(code);
      // Enter presses as it goes down, Space as it comes up.
      const then = code === "Space" ? [] : ["more"];
      assert.deepEqual(clicked.slice(1), then);
      await press(code);
      assert.deepEqual(clicked.slice(1), [...then, "more"]);
    });
  });
