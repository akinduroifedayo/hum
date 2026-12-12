import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #956: with keyboard focus on the × when a dialog turns busy, the × is
// disabled and the browser drops focus onto the page. React Aria's trap then
// tries to put it back on the same ×, which can't take it, so focus stays
// outside and Tab is no longer held in the dialog. Focus must stay inside,
// even when no control is left enabled, and go back to the × for a retry.

type Listener = (event: { target: unknown; relatedTarget: unknown }) => void;

class FakeDocument {
  body = new FakeElement(this);
  activeElement: FakeElement | null = this.body;
}

class FakeElement {
  disabled = false;
  isConnected = true;
  children: FakeElement[] = [];
  listeners = new Map<string, Set<Listener>>();
  ownerDocument: FakeDocument;
  constructor(ownerDocument: FakeDocument) {
    this.ownerDocument = ownerDocument;
  }
  add(child: FakeElement) {
    this.children.push(child);
    return child;
  }
  contains(other: unknown): boolean {
    return (
      other === this ||
      this.children.some((child) => child.contains(other as FakeElement))
    );
  }
  matches(selector: string) {
    return selector === ":disabled" && this.disabled;
  }
  focus() {
    if (!this.disabled) this.ownerDocument.activeElement = this;
  }
  addEventListener(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(listener);
  }
  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }
  /** What the browser does to a focused control when it is disabled. */
  disable() {
    this.disabled = true;
    this.blur();
  }
  /** Focus drops to the page: a disabled control, or a click outside. */
  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = this.ownerDocument.body;
    for (const listener of this.dialog()?.listeners.get("focusout") ?? [])
      listener({ target: this, relatedTarget: null });
  }
  dialog(): FakeElement | undefined {
    return sheet.dialog.contains(this) ? sheet.dialog : undefined;
  }
}

let sheet: { dialog: FakeElement };
function makeDialog(): {
  doc: FakeDocument;
  dialog: FakeElement;
  close: FakeElement;
  cancel: FakeElement;
  save: FakeElement;
} {
  const doc = new FakeDocument();
  const dialog = new FakeElement(doc);
  const close = dialog.add(new FakeElement(doc));
  const cancel = dialog.add(new FakeElement(doc));
  const save = dialog.add(new FakeElement(doc));
  sheet = { dialog };
  return { doc, dialog, close, cancel, save };
}

/** The hold reacts after the browser's focusout settles. */
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

const load = async () => {
  const { holdBusyFocus } = await import("../src/ui/dialog-busy.ts");
  return (dialog: FakeElement, left: FakeElement) =>
    holdBusyFocus(
      dialog as unknown as HTMLElement,
      left as unknown as HTMLElement,
    );
};

describe("focus in a busy dialog (#956)", () => {
  it("keeps focus on the dialog when the focused × is disabled", async () => {
    const hold = await load();
    const { doc, dialog, close, cancel, save } = makeDialog();
    close.focus();
    hold(dialog, close);
    close.disable();
    cancel.disable();
    save.disable();
    await settle();
    assert.equal(doc.activeElement, dialog, "no control left: the dialog");
  });

  it("moves focus back in when it was already lost before the hold", async () => {
    const hold = await load();
    const { doc, dialog, close, cancel, save } = makeDialog();
    close.focus();
    close.disable();
    cancel.disable();
    save.disable();
    const release = hold(dialog, close);
    assert.equal(doc.activeElement, dialog);
    close.disabled = false;
    release();
    assert.equal(doc.activeElement, close, "a retry starts from the ×");
  });

  it("leaves focus on a control that stays usable", async () => {
    const hold = await load();
    const { doc, dialog, close, save } = makeDialog();
    save.focus();
    hold(dialog, save);
    close.disable();
    await settle();
    assert.equal(doc.activeElement, save);
  });

  it("leaves a click outside to React Aria, which refocuses Save", async () => {
    const hold = await load();
    const { doc, dialog, save } = makeDialog();
    save.focus();
    hold(dialog, save);
    save.blur();
    await settle();
    assert.equal(doc.activeElement, doc.body, "not moved to the dialog");
  });

  it("gives focus back to the × after a failure, for a retry", async () => {
    const hold = await load();
    const { doc, dialog, close } = makeDialog();
    close.focus();
    const release = hold(dialog, close);
    close.disable();
    await settle();
    close.disabled = false;
    release();
    assert.equal(doc.activeElement, close);
  });

  it("doesn't take focus back from where the person moved it", async () => {
    const hold = await load();
    const { doc, dialog, close, save } = makeDialog();
    close.focus();
    const release = hold(dialog, close);
    close.disable();
    await settle();
    save.focus();
    close.disabled = false;
    release();
    assert.equal(doc.activeElement, save);
  });

  it("stops watching once the busy state ends", async () => {
    const hold = await load();
    const { dialog, close } = makeDialog();
    close.focus();
    const release = hold(dialog, close);
    release();
    assert.equal(dialog.listeners.get("focusout")?.size ?? 0, 0);
  });

  it("holds focus in Modal and Drawer through ModalDialog", () => {
    const modal = readFileSync(
      new URL("../src/ui/modal.tsx", import.meta.url),
      "utf8",
    );
    assert.match(modal, /<AriaDialog\s[^>]*ref=\{dialogRef\}/);
    assert.match(modal, /useBusyFocus\(dialogRef, isBusy\);/);
    const hook = readFileSync(
      new URL("../src/ui/dialog-busy.ts", import.meta.url),
      "utf8",
    );
    // The × is disabled in the same render as busy, so the control focus
    // left is remembered from focusin, not read when the hold starts.
    assert.match(hook, /addEventListener\("focusin"/);
    assert.match(hook, /return holdBusyFocus\(dialog, last\.current\);/);
  });
});
