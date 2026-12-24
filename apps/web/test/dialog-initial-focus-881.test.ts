import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { firstField, focusFirstField, openModal } from "../src/modal-dialog.ts";

// #881 QA F3: Manage › Sites › New site opened on the ×, not Name. React runs
// `autoFocus` while committing, before effects; the dialog was opened in an
// effect, so the field was hidden when React focused it and `showModal()`
// then picked the first control. The shared Modal now opens from its header's
// ref, in the same commit and before any `autoFocus` control below it.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

function fakeDialog(inside: unknown[] = []) {
  const calls: string[] = [];
  return {
    calls,
    open: false,
    contains: (node: unknown) => inside.includes(node),
    showModal() {
      calls.push("showModal");
      this.open = true;
    },
  };
}

const button = (name: string) =>
  ({ name, focus() {} }) as unknown as HTMLElement;

describe("dialog initial focus (#881 F3)", () => {
  it("opens the dialog and remembers the control that opened it", () => {
    const newSite = button("New site");
    const dialog = fakeDialog();
    const opener = { current: null as HTMLElement | null };
    openModal(dialog, opener, { activeElement: newSite, body: {} });
    assert.deepEqual(dialog.calls, ["showModal"]);
    assert.equal(opener.current, newSite);
  });

  it("opens once: a second call keeps the first opener (StrictMode)", () => {
    const newSite = button("New site");
    const name = button("Name");
    const dialog = fakeDialog([name]);
    const opener = { current: null as HTMLElement | null };
    openModal(dialog, opener, { activeElement: newSite, body: {} });
    openModal(dialog, opener, { activeElement: name, body: {} });
    assert.deepEqual(dialog.calls, ["showModal"]);
    assert.equal(opener.current, newSite);
  });

  it("records no opener when focus is on the page body or already inside", () => {
    const body = {};
    const opener = { current: null as HTMLElement | null };
    openModal(fakeDialog(), opener, { activeElement: body, body });
    assert.equal(opener.current, null);
    const name = button("Name");
    openModal(fakeDialog([name]), opener, { activeElement: name, body });
    assert.equal(opener.current, null);
  });

  it("does nothing without a dialog", () => {
    const opener = { current: null as HTMLElement | null };
    openModal(null, opener, { activeElement: button("x"), body: {} });
    assert.equal(opener.current, null);
  });

  it("the shared Modal opens from its header, before body and actions", () => {
    const source = read("asset-types/TypeDialogs.tsx");
    const modal = source.slice(
      source.indexOf("export function Modal("),
      source.indexOf("\n}\n", source.indexOf("export function Modal(")),
    );
    assert.match(modal, /const openFirst = useModalDialog\(ref\)/);
    const header = modal.indexOf(
      '<header className="at-dialog-head" ref={openFirst}>',
    );
    assert.ok(header > 0, "the header carries the opening ref");
    assert.ok(header < modal.indexOf("{body}"), "header before the body");
    assert.ok(header < modal.indexOf("{actions}"), "header before the actions");
    const headerEnd = modal.indexOf("</header>", header);
    assert.doesNotMatch(
      modal.slice(header, headerEnd),
      /autoFocus/,
      "nothing in the header autofocuses ahead of the ref",
    );
  });

  it("the hook opens from that ref, and from its effect as before", () => {
    const hook = read("modal-dialog.ts");
    assert.match(
      hook,
      /useEffect\(\(\) => \{\s*openModal\(ref\.current, opener\)/,
    );
    assert.match(
      hook,
      /if \(node\) openModal\(node\.closest\("dialog"\), opener\)/,
    );
  });
});

// #881 follow-up B: Add meter, Move asset, Change state and Score criticality
// opened on the × because none names a target. DESIGN.md › Dialogs (web) ›
// Focus: the named target first, else the first field, else the first
// control (the ×, where `showModal()` already puts it).

type FakeField = {
  name: string;
  type: string;
  checked?: boolean;
  readOnly?: boolean;
  role?: string;
  disabled?: boolean;
  hidden?: boolean;
  focused: number;
  scrolled: boolean;
  matches: (selector: string) => boolean;
  getClientRects: () => { length: number };
  focus: (options?: FocusOptions) => void;
};

function field(
  name: string,
  type = "text",
  more: Partial<FakeField> = {},
): FakeField {
  const f: FakeField = {
    name,
    type,
    focused: 0,
    scrolled: false,
    ...more,
    matches: (selector) =>
      selector === ":disabled"
        ? Boolean(f.disabled)
        : selector === `button[role="${f.role}"]`,
    getClientRects: () => ({ length: f.hidden ? 0 : 1 }),
    focus(options?: FocusOptions) {
      f.focused += 1;
      f.scrolled = !options?.preventScroll;
    },
  };
  return f;
}

function fakeBody(fields: FakeField[], inside: unknown[] = fields) {
  return {
    contains: (node: unknown) => inside.includes(node),
    querySelectorAll: () => fields,
  };
}

const asFields = (fields: FakeField[]) =>
  fields as unknown as Parameters<typeof firstField>[0];

describe("a dialog with no named target opens on its first field (#881 B)", () => {
  it("skips what can't take a value: hidden, disabled, read-only, buttons", () => {
    const name = field("Name");
    const fields = [
      field("token", "hidden"),
      field("Add", "button"),
      field("Locked", "text", { disabled: true }),
      field("Code", "text", { readOnly: true }),
      field("Folded", "text", { hidden: true }),
      name,
    ];
    assert.equal(firstField(asFields(fields)), name);
  });

  it("takes Hum's Select, a button, for the field it is", () => {
    const site = field("Site", "button", { role: "combobox" });
    const locked = field("Type", "button", {
      role: "combobox",
      disabled: true,
    });
    const opener = field("More", "button");
    assert.equal(
      firstField(asFields([locked, opener, site, field("Name")])),
      site,
    );
    let asked = "";
    const body = {
      contains: () => false,
      querySelectorAll: (selector: string) => {
        asked = selector;
        return [site];
      },
    };
    focusFirstField(body as unknown as HTMLElement, { activeElement: null });
    assert.match(asked, /button\[role="combobox"\]/);
    assert.equal(site.focused, 1);
  });

  it("stands a radio for its group: the chosen one, else the first", () => {
    const inService = field("asset-state", "radio");
    const inStorage = field("asset-state", "radio", { checked: true });
    assert.equal(firstField(asFields([inService, inStorage])), inStorage);
    const safety1 = field("crit-safety", "radio");
    const safety2 = field("crit-safety", "radio");
    assert.equal(firstField(asFields([safety1, safety2])), safety1);
  });

  it("finds none in a dialog without fields", () => {
    assert.equal(firstField(asFields([field("Go", "submit")])), null);
  });

  it("focuses that field when focus is still on the ×, without scrolling", () => {
    const close = button("Close");
    const name = field("Name");
    focusFirstField(fakeBody([name]) as unknown as HTMLElement, {
      activeElement: close,
    });
    assert.equal(name.focused, 1);
    // A body wider than the dialog (Move's long paths) must not shift sideways.
    assert.equal(name.scrolled, false);
  });

  it("leaves a named target that already took focus", () => {
    const find = field("Find a location or asset");
    const name = field("Name");
    focusFirstField(fakeBody([name, find]) as unknown as HTMLElement, {
      activeElement: find,
    });
    assert.equal(name.focused, 0);
    assert.equal(find.focused, 0);
  });

  it("the shared Modal runs it on its body once it has opened", () => {
    const source = read("asset-types/TypeDialogs.tsx");
    const modal = source.slice(
      source.indexOf("export function Modal("),
      source.indexOf("\n}\n", source.indexOf("export function Modal(")),
    );
    assert.match(
      modal,
      /useLayoutEffect\(\(\) => \{\s*focusFirstField\(bodyRef\.current\);\s*\}, \[\]\);/,
    );
    assert.match(modal, /<div\s+ref=\{bodyRef\}/);
  });
});
