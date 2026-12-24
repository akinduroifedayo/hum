/**
 * Typing in a window open over a job is known to be there (#1345), so the
 * browser's Back or a reload can ask before it drops the window.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act } from "react";
import { useModalDialog } from "../src/modal-dialog.ts";
import { typedInWindow, unsavedDraft } from "../src/unsaved-draft.ts";
import { mount } from "./client-root.ts";

/** An open window, and typing in one of its fields. */
class Window extends EventTarget {
  open = false;
  form: object | null = null;
  contains = () => false;
  closest = () => this.form;
  showModal() {
    this.open = true;
  }
  type(form: object | null) {
    this.form = form;
    this.dispatchEvent(new Event("input"));
  }
}
const show = async () => {
  const dialog = new Window();
  const ref = { current: dialog as unknown as HTMLDialogElement };
  const root = await mount(() => {
    useModalDialog(ref);
    return null;
  });
  return { dialog, close: () => act(async () => root.unmount()) };
};

describe("typing in a window over a job", () => {
  it("counts once a field of its form changes, until the window closes", async () => {
    const { dialog, close } = await show();
    assert.equal(dialog.open, true);
    assert.equal(typedInWindow(), false);
    dialog.type({});
    assert.equal(typedInWindow(), true);
    await close();
    assert.equal(typedInWindow(), false);
  });

  it("does not count a search", async () => {
    const { dialog, close } = await show();
    dialog.type(null);
    assert.equal(typedInWindow(), false);
    await close();
  });

  it("does not stop what the window itself opens next", async () => {
    const { dialog, close } = await show();
    dialog.type({});
    assert.equal(unsavedDraft(), null);
    await close();
  });
});
