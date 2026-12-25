import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type FootState, footView } from "../src/settings-foot.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// The Save and Discard foot of every settings page (#1361): what it says for
// each state, and that focus and a second press are safe while it sends.

const { SettingsFoot } = await import("../src/settings/SettingsFoot.tsx");

const still: FootState = { dirty: false, saving: false };

describe("what the foot says", () => {
  it("shows nothing until something changed, is sent or is open", () => {
    assert.equal(footView(still), null);
    assert.equal(footView({ ...still, blocked: "No connection" }), null);
    assert.equal(footView({ ...still, failed: "Hum didn't answer." }), null);
    assert.deepEqual(footView({ ...still, open: true }), {
      note: null,
      primary: "save",
      canSave: true,
      canDiscard: true,
    });
  });

  it("says beside a clash that reading the page again failed", () => {
    const clash = { ...still, stale: "These settings changed." };
    assert.deepEqual(footView({ ...clash, reloadFailed: true })?.note, {
      tone: "error",
      title: "These settings changed.",
      text: "Hum couldn’t reload the saved settings. Try again.",
    });
    assert.equal(
      footView({ ...clash, reloadFailed: true, blocked: "No connection" })?.note
        ?.text,
      "No connection",
    );
  });

  it("offers Save and Discard with the first change", () => {
    assert.deepEqual(footView({ ...still, dirty: true }), {
      note: { tone: "quiet", text: "Unsaved changes" },
      primary: "save",
      canSave: true,
      canDiscard: true,
    });
  });

  it("takes neither while it saves, whatever else is known", () => {
    const view = footView({
      dirty: true,
      saving: true,
      blocked: "No connection",
      wrong: "Enter a name.",
      failed: "Hum didn't answer.",
    });
    assert.deepEqual(view, {
      note: { tone: "quiet", text: "Unsaved changes" },
      primary: "saving",
      canSave: false,
      canDiscard: false,
    });
  });

  it("gives the reason beside a Save that can't be pressed", () => {
    assert.deepEqual(
      footView({
        ...still,
        dirty: true,
        blocked: "No connection",
        failed: "Hum didn't answer.",
      }),
      {
        note: {
          tone: "quiet",
          title: "Unsaved changes",
          text: "No connection",
        },
        primary: "save",
        canSave: false,
        canDiscard: true,
      },
    );
    // Nothing is unsaved yet in a form that is only open.
    assert.deepEqual(
      footView({ ...still, open: true, blocked: "No connection" })?.note,
      { tone: "quiet", text: "No connection" },
    );
  });

  it("holds Discard too while something else is sent", () => {
    const view = footView({
      ...still,
      dirty: true,
      waiting: "Sending the test email…",
      blocked: "No connection",
    });
    assert.equal(view?.note?.text, "Sending the test email…");
    assert.equal(view?.canSave, false);
    assert.equal(view?.canDiscard, false);
  });

  it("keeps saying what changed elsewhere, with or without a change of ours", () => {
    const stale = "These settings changed.";
    assert.deepEqual(footView({ ...still, stale }), {
      note: { tone: "error", text: stale },
      primary: "save",
      canSave: false,
      canDiscard: false,
    });
    const ours = { ...still, dirty: true, stale };
    assert.deepEqual(footView({ ...ours, wrong: "Enter a name." }), {
      note: { tone: "error", text: stale },
      primary: "save",
      canSave: false,
      canDiscard: true,
    });
    assert.equal(footView({ ...ours, saving: true })?.primary, "saving");
    // It can't be read again with no connection.
    const offline = { ...still, stale, blocked: "No connection" };
    assert.deepEqual(footView(offline), {
      note: { tone: "quiet", text: "No connection" },
      primary: "save",
      canSave: false,
      canDiscard: false,
    });
    assert.equal(footView({ ...offline, dirty: true })?.canDiscard, true);
  });

  it("names what to put right first, then why the last save failed", () => {
    assert.deepEqual(
      footView({
        ...still,
        dirty: true,
        wrong: "Enter a name.",
        failed: "Hum didn't answer.",
      }),
      {
        note: { tone: "error", text: "Enter a name." },
        primary: "save",
        canSave: true,
        canDiscard: true,
      },
    );
    const failed = footView({
      ...still,
      dirty: true,
      failed: "Hum didn't answer.",
    });
    assert.equal(failed?.primary, "retry");
    assert.equal(failed?.canSave, true);
    assert.equal(failed?.note?.tone, "error");
    assert.match(failed?.note?.title ?? "", /weren’t saved/);
    assert.equal(failed?.note?.text, "Hum didn't answer.");
  });
});

/** Just enough of an element for the foot to follow focus with. */
class Box extends EventTarget {
  isConnected = true;
  disabled = false;
  scrolled = 0;
  within: Box[] = [];
  contains(other: unknown): boolean {
    return other === this || this.within.some((box) => box === other);
  }
  matches(selector: string) {
    return selector === ":disabled" && this.disabled;
  }
  focus() {
    page.activeElement = this;
  }
  scrollIntoView() {
    this.scrolled++;
  }
}
const body = new Box();
const page = { body, activeElement: body };
const had = {
  document: globalThis.document,
  HTMLElement: globalThis.HTMLElement,
};

describe("the foot on a page", () => {
  let foot: Box;
  let sent: string[];
  const first: Props = {
    ...still,
    words: { save: "Save", saving: "Saving…", discard: "Discard" },
    onSave: () => sent.push("save"),
    onDiscard: () => sent.push("discard"),
  };
  const show = (props: Props = {}) => {
    foot = new Box();
    sent = [];
    page.activeElement = body;
    Object.assign(globalThis, { document: page, HTMLElement: Box });
    const node = mount(
      SettingsFoot as Drawn["type"],
      { ...first, ...props },
      () => foot,
    );
    node.tree();
    return {
      tree: node.tree,
      set: (next: Props) => {
        node.update({ ...first, ...props, ...next });
        return node.tree();
      },
    };
  };
  const press = (tree: unknown, text: string, offsetWidth = 71) => {
    let refused = false;
    button(tree, text).props.onClick({
      currentTarget: { offsetWidth },
      preventDefault: () => {
        refused = true;
      },
    });
    return refused;
  };
  /** Focus goes from this field to a button in the foot. */
  const arriveFrom = (field: Box) => {
    const inFoot = new Box();
    foot.within.push(inFoot);
    inFoot.focus();
    foot.dispatchEvent(
      Object.assign(new Event("focusin"), { relatedTarget: field }),
    );
    return inFoot;
  };
  afterEach(() => {
    unmountAll();
    Object.assign(globalThis, had);
  });

  it("keeps its place on the page, empty, while there is nothing to save", () => {
    const { tree } = show();
    assert.deepEqual(
      elements(tree()).map((element) => element.props.className),
      ["settings-foot"],
    );
  });

  it("sends once: a second press while saving does nothing", () => {
    const { tree, set } = show({ dirty: true });
    assert.equal(press(tree(), "Save"), false);
    assert.deepEqual(sent, ["save"]);

    const saving = button(set({ dirty: true, saving: true }), "Saving…");
    assert.equal(saving.props["aria-busy"], true);
    assert.equal(saving.props["aria-disabled"], true);
    // Not `disabled`: it would lose the focus the person left on it.
    assert.equal(saving.props.disabled, false);
    assert.deepEqual(saving.props.style, { minWidth: 71 });
    assert.equal(press(tree(), "Saving…"), true);
    assert.deepEqual(sent, ["save"]);
    assert.equal(button(tree(), "Discard").props.disabled, true);
  });

  it("sends its form, so Enter in a field does the same as Save", () => {
    const { tree, set } = show({ dirty: true, form: "mail" });
    const save = button(tree(), "Save");
    assert.equal(save.props.type, "submit");
    assert.equal(save.props.form, "mail");
    assert.equal(press(tree(), "Save"), false);
    // The form's own submit sends it, not the press as well.
    assert.deepEqual(sent, []);
    set({ dirty: true, saving: true });
    assert.equal(press(tree(), "Saving…"), true);
  });

  it("can't be pressed with no connection, and says so", () => {
    const { tree } = show({ dirty: true, blocked: "No connection" });
    assert.equal(button(tree(), "Save").props.disabled, true);
    assert.equal(button(tree(), "Discard").props.disabled, false);
    const note = elements(tree()).find(
      (element) => element.props.role === "status",
    );
    assert.ok(note, "a reader hears why");
  });

  it("reads a failed save out loud and offers Try again", () => {
    const { tree } = show({ dirty: true, failed: "Hum didn't answer." });
    assert.ok(elements(tree()).some(({ props }) => props.role === "alert"));
    assert.equal(press(tree(), "Try again"), false);
    assert.deepEqual(sent, ["save"]);
  });

  it("goes back to the field the person came from once the change is gone", () => {
    const { set } = show({ dirty: true });
    const field = new Box();
    arriveFrom(field);
    // The buttons go away, and the browser drops focus to the page.
    page.activeElement = body;
    set({ dirty: false });
    assert.equal(page.activeElement, field);
  });

  it("goes back to the field when Discard is off after it is pressed", () => {
    // Someone else changed the page: the foot stays, with nothing to drop.
    for (const [now, focused] of [
      ["the button still has focus", true],
      ["the page has it", false],
    ] as const) {
      const { set } = show({ dirty: true, stale: "Reload before saving." });
      const field = new Box();
      const discard = arriveFrom(field);
      discard.disabled = true;
      if (!focused) page.activeElement = body;
      set({ dirty: false });
      assert.equal(page.activeElement, field, now);
    }
  });

  it("leaves focus on a button of the foot that can still be pressed", () => {
    const { set } = show({ dirty: true, stale: "Reload before saving." });
    const reload = arriveFrom(new Box());
    set({ dirty: false });
    assert.equal(page.activeElement, reload);
  });

  it("goes back to a field that was locked while it was sent with Enter", () => {
    const { set } = show({ dirty: true });
    const field = new Box();
    field.focus();
    set({ dirty: true, saving: true });
    page.activeElement = body;
    set({ dirty: true, failed: "Hum didn't answer." });
    assert.equal(page.activeElement, field);
  });

  it("leaves focus alone where the person has moved on", () => {
    const { set } = show({ dirty: true });
    arriveFrom(new Box());
    const elsewhere = new Box();
    elsewhere.focus();
    set({ dirty: false });
    assert.equal(page.activeElement, elsewhere);
  });

  it("keeps the field being typed in clear of the foot when it comes", () => {
    const { set } = show();
    const field = new Box();
    field.focus();
    set({ dirty: true });
    assert.equal(field.scrolled, 1);
  });
});
