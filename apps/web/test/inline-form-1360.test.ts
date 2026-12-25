import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type Drawn, mount, unmountAll } from "./drive-component.ts";

const { useInlineForm } = await import("../src/shell/useInlineForm.ts");

const body = {};
const page = globalThis as { document?: unknown };
beforeEach(() => {
  page.document = { body, activeElement: body };
});
afterEach(() => {
  unmountAll();
  delete page.document;
});

it("moves the keyboard into a form that takes its button's place, and back (#1360)", () => {
  const focused: string[] = [];
  const node = (name: string) => ({
    isConnected: true,
    focus: () => focused.push(name),
  });
  const Host = (({ open }: { open: boolean }) => {
    const { form, opener } = useInlineForm(open);
    Object.assign(opener, { current: open ? null : node("button") });
    Object.assign(form, {
      current: open ? { querySelector: () => node("field") } : null,
    });
  }) as Drawn["type"];
  const mounted = mount(Host, { open: false });
  mounted.tree();
  assert.deepEqual(focused, [], "the page's own opening moves nothing");
  for (const open of [true, false]) {
    mounted.update({ open });
    mounted.tree();
  }
  assert.deepEqual(focused, ["field", "button"]);
});
