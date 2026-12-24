import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// #1359: while the week saves, the pressed button was only switched off, so it
// turned grey and nothing said it was working. It now says it is busy, takes
// no second press, and comes back with a way to try again.
const { LockWeekDialog, UnlockWeekDialog } = await import(
  "../src/planner/WeekLockDialogs.tsx"
);
const { MoveBackDialog } = await import("../src/planner/PmGroupSheet.tsx");

afterEach(unmountAll);
const settle = () => new Promise((done) => setImmediate(done));

const preview = {
  weekNumber: 53,
  span: { start: "2026-12-28", end: "2027-01-03" },
  baselineCount: 12,
  crewCount: 2,
  hours: 40,
  backlogCount: 3,
};

/** A save the test answers when it wants to, and how often it was sent. */
function save<T>() {
  let answer: (value: T) => void = () => {};
  const send = () => {
    send.sent += 1;
    return new Promise<T>((done) => {
      answer = done;
    });
  };
  send.sent = 0;
  return { send, answer: (value: T) => answer(value) };
}

const buttons = (tree: unknown): Drawn[] =>
  elements(tree).filter((e) => nameOf(e) === "button");
const filled = (tree: unknown) => {
  const [found, more] = buttons(tree).filter(
    (b) => b.props.className === "hum-btn",
  );
  assert.ok(found && !more, "one filled button");
  return found;
};
const type = (tree: unknown, value: string) =>
  one(tree, "textarea").props.onChange({ target: { value } });
const submit = (tree: unknown) =>
  one(tree, "form").props.onSubmit({ preventDefault() {} });

const lock = save<boolean>();
const unlock = save<boolean>();
const back = save<string | null>();
const cases: {
  name: string;
  dialog: Drawn["type"];
  props: Props;
  press: (tree: unknown) => void;
  refuse: () => void;
  sent: () => number;
}[] = [
  {
    name: "Lock week",
    dialog: LockWeekDialog as Drawn["type"],
    props: { preview, siteName: "Plant", zoneName: "", onLock: lock.send },
    press: (tree) => filled(tree).props.onClick(),
    refuse: () => lock.answer(false),
    sent: () => lock.send.sent,
  },
  {
    name: "Unlock week",
    dialog: UnlockWeekDialog as Drawn["type"],
    props: { weekNumber: 52, lockedAt: "Wed 23 Dec", onUnlock: unlock.send },
    press: submit,
    refuse: () => unlock.answer(false),
    sent: () => unlock.send.sent,
  },
  {
    name: "Move back",
    dialog: MoveBackDialog as Drawn["type"],
    props: { title: "Move back", body: "Two work orders", onMove: back.send },
    press: submit,
    refuse: () => back.answer("Nothing moved."),
    sent: () => back.send.sent,
  },
];

describe("saving from the week's dialogs (#1359)", () => {
  for (const { name, dialog, props, press, refuse, sent } of cases)
    it(`${name}: busy while it sends, then ready to try again`, async () => {
      let closed = 0;
      const page = mount(dialog, { ...props, onClose: () => closed++ });
      if (elements(page.tree()).some((e) => nameOf(e) === "textarea"))
        type(page.tree(), "Crew change");
      assert.equal(filled(page.tree()).props["aria-busy"], undefined);

      press(page.tree());
      const held = page.tree();
      assert.equal(filled(held).props["aria-busy"], true, "says it is busy");
      assert.ok(
        buttons(held).every((b) => b.props.disabled),
        "and nothing can be pressed again",
      );
      assert.equal(one(held, "WeekDialog").props.busy, true);

      refuse();
      await settle();
      const after = page.tree();
      assert.equal(sent(), 1);
      assert.equal(filled(after).props["aria-busy"], undefined);
      assert.ok(buttons(after).every((b) => !b.props.disabled));
      assert.ok(
        elements(after).some((e) => e.props.role === "alert"),
        "says what went wrong",
      );
      assert.equal(closed, 0, "and stays open");
    });
});

describe("the day strip on a phone (#1359)", () => {
  const css = readFileSync(
    new URL("../src/planner-week.css", import.meta.url),
    "utf8",
  );
  const edgeToEdge = Number(
    /@media \(max-width: (\d+)px\) \{\s*\.pw-day-strip \{\s*margin-inline: calc\(-1 \* var\(--pw-side\)\);\s*border-inline: 0;/.exec(
      css,
    )?.[1],
  );

  it("gives each of the seven days its 44px at every width", () => {
    const side = 16;
    for (let screen = 320; screen < 768; screen++) {
      const strip = screen <= edgeToEdge ? screen : screen - 2 * side - 2;
      assert.ok(strip / 7 >= 44, `${screen}px: ${(strip / 7).toFixed(1)}px`);
    }
  });
});
