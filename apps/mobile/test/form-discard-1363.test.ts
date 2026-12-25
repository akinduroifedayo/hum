import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Look, platforms } from "./draw-part.ts";
import { forms } from "./form-cases-1363.ts";
import { type FormCase, openForm } from "./form-exits-1363.ts";
import { answer, asked } from "./phone-settings-1361-draw.ts";

// Every way out of a form asks before it drops what was typed (#1363).

/** Opens the form, once for each way out it has. */
const each = async (
  form: FormCase,
  look: Look,
  way: (
    opened: Awaited<ReturnType<typeof openForm>>,
    leave: () => void,
    exit: string,
  ) => Promise<void>,
) => {
  const { exits, closed } = await openForm(form, look);
  const ways = Object.keys(exits());
  assert.ok(ways.length > 0 && !closed());
  for (const exit of ways) {
    const opened = await openForm(form, look);
    await way(opened, () => opened.exits()[exit]?.(), exit);
  }
};

describe("Leaving a form asks before it drops what was typed (#1363)", () => {
  for (const platform of platforms)
    for (const [name, form] of Object.entries(forms)) {
      it(`${name}, ${platform}, changed`, () =>
        each(form, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          leave();
          assert.ok(!closed(), `${exit} closed it`);
          assert.deepEqual(
            asked.map(({ title, body }) => [title, body]),
            [["Discard your changes?", form.body]],
            exit,
          );
          answer("Keep editing");
          assert.ok(!closed());
          answer("Discard");
          assert.ok(closed(), `${exit} left it open`);
        }));
      it(`${name}, ${platform}, untouched`, () =>
        each(form, { platform }, async ({ closed }, leave, exit) => {
          leave();
          assert.deepEqual(asked, [], exit);
          assert.ok(closed(), `${exit} left it open`);
        }));
      const { send } = form;
      if (send)
        it(`${name}, ${platform}, being saved`, () =>
          each(form, { platform }, async ({ screen }, leave, exit) => {
            await form.change(screen);
            await send(screen);
            leave();
            assert.deepEqual(asked, [], exit);
          }));
    }
});
