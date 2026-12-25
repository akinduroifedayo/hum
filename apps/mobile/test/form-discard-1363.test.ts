import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it, mock } from "node:test";
import { type Look, platforms } from "./draw-part.ts";
import { forms } from "./form-cases-1363.ts";
import { workForms } from "./form-cases-1363-work.ts";
import { type FormCase, openForm } from "./form-exits-1363.ts";
import { answer, asked } from "./phone-settings-1361-draw.ts";

// A page that Hum didn't answer keeps asking it on a timer.
// The samples stop the clock at their own times.
mock.timers.reset();
mock.timers.enable({
  apis: ["Date", "setInterval"],
  now: new Date("2026-12-15T15:00:00Z"),
});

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
  if (look.platform === "android")
    assert.ok(
      ways.some((exit) => exit.includes("Back")),
      "Android Back does nothing",
    );
  for (const exit of ways) {
    const opened = await openForm(form, look);
    await way(opened, () => opened.exits()[exit]?.(), exit);
  }
};

const asks = (body: string, closed: () => boolean, exit: string) => {
  assert.ok(!closed(), `${exit} closed it`);
  assert.deepEqual(
    asked.map(({ title, body }) => [title, body]),
    [["Discard your changes?", body]],
    exit,
  );
  answer("Keep editing");
  assert.ok(!closed());
  answer("Discard");
  assert.ok(closed(), `${exit} left it open`);
};
const closesAtOnce = (closed: () => boolean, exit: string) => {
  assert.deepEqual(asked, [], exit);
  assert.ok(closed(), `${exit} left it open`);
};

describe("Leaving a form asks before it drops what was typed (#1363)", () => {
  for (const platform of platforms)
    for (const [name, form] of Object.entries({ ...forms, ...workForms })) {
      const { send, elsewhere, unanswered } = form;
      it(`${name}, ${platform}, changed`, () =>
        each(form, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          await screen.redraw();
          leave();
          asks(form.body, closed, exit);
        }));
      it(`${name}, ${platform}, untouched`, () =>
        each(form, { platform }, async ({ screen, closed }, leave, exit) => {
          await screen.redraw();
          leave();
          closesAtOnce(closed, exit);
        }));
      if (elsewhere)
        it(`${name}, ${platform}, untouched while someone else changed it`, () =>
          each(form, { platform }, async ({ screen, closed }, leave, exit) => {
            await screen.with(elsewhere);
            leave();
            closesAtOnce(closed, exit);
          }));
      if (send)
        it(`${name}, ${platform}, being saved`, () =>
          each(form, { platform }, async ({ screen }, leave, exit) => {
            await form.change(screen);
            await send(screen);
            leave();
            assert.deepEqual(asked, [], exit);
          }));
      if (!unanswered) continue;
      const unknown = { ...form, given: unanswered.props };
      // What was sent may be saved: only a change since is surely lost.
      it(`${name}, ${platform}, sent with no answer`, () =>
        each(unknown, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          await unanswered.send(screen);
          await screen.redraw();
          leave();
          closesAtOnce(closed, exit);
        }));
      const { again, body = form.body } = unanswered;
      if (!again) continue;
      it(`${name}, ${platform}, changed after no answer`, () =>
        each(unknown, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          await unanswered.send(screen);
          await again(screen);
          leave();
          asks(body, closed, exit);
        }));
    }
});

it("the Inbox's Back and the tab bar ask too, as its test page does", async () => {
  const shell = await readFile(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  const frame = shell.slice(shell.indexOf("\nfunction Frame("));
  assert.match(frame, /onChanged=\{setInboxChanged\}\s+leave=\{leaveInbox\}/);
  assert.match(frame, /const inboxPop = \(\) =>\s+leaveInbox\(/);
  assert.match(
    frame,
    /onSettle=\{\(itemId\) =>\s+leaveInbox\(\(\) => \{\s+setWorkOrderOpen\(null\);/,
  );
  assert.match(frame, /useBack\(inboxPop, inboxPushed\);/);
  assert.match(frame, /else leaveInbox\(\(\) => selectTab\(id\)\);/);
  assert.deepEqual(
    [...new Set(frame.match(/onSelect=\{\w+\}/g))],
    ["onSelect={pressTab}"],
  );
});

it("a form that was sent leaves nothing for its page to ask about", async () => {
  const form = workForms["Cancel a work order"];
  assert.ok(form);
  const { screen, exits } = await openForm(form, { platform: "android" });
  await form.change(screen);
  await screen.tap("Cancel work order");
  exits()["Android Back"]?.();
  assert.deepEqual(asked, []);
});
