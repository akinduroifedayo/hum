import assert from "node:assert/strict";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  type Props,
} from "./drive-component.ts";

// Fills in, leaves and sends a form that drive-component.ts mounted.

/** The rows a form draws, by their label. */
const rows = (tree: unknown) =>
  elements(tree).filter((element) => nameOf(element) === "Row");

function row(tree: unknown, label: string): Drawn {
  const found = rows(tree).find((element) => element.props.label === label);
  assert.ok(found, `no "${label}" in ${rows(tree).map((r) => r.props.label)}`);
  return found;
}

/** The control under this label. */
export function field(tree: unknown, label: string): Drawn {
  const found = elements(row(tree, label)).find(
    (element) => element.props.id === "row" && "onChange" in element.props,
  );
  assert.ok(found, `nothing to fill in under "${label}"`);
  return found;
}

/** What the form says is wrong with this field, if it says anything. */
export const problem = (tree: unknown, label: string) =>
  row(tree, label).props.error ?? undefined;

export function type(page: Mounted, label: string, value: string) {
  const target = { value };
  field(page.tree(), label).props.onChange({ target, currentTarget: target });
}

/** Focus goes on by keyboard, or to a plain button that was pressed. */
export function leave(page: Mounted, label: string, by: "keyboard" | "press") {
  field(page.tree(), label).props.onBlur({
    relatedTarget:
      by === "press" ? { tagName: "BUTTON", getAttribute: () => null } : null,
  });
}

/** Presses the form's send button. */
export function send(page: Mounted) {
  const form = elements(page.tree()).find((e) => "onSubmit" in e.props);
  assert.ok(form, "no form");
  form.props.onSubmit({ preventDefault() {}, currentTarget: null });
}

/** Everything a person can still change in the form. */
export const open = (tree: unknown) =>
  elements(tree).filter(
    (element) =>
      ["input", "textarea", "Select", "Checkbox", "RadioGroup"].includes(
        nameOf(element),
      ) &&
      !element.props.disabled &&
      !element.props.isDisabled &&
      !element.props.readOnly,
  );

/** Escape, the × or Cancel: a dialog has one way out for all three. */
export function dismiss(page: Mounted) {
  const dialog = elements(page.tree()).find((element) =>
    ["Modal", "dialog"].includes(nameOf(element)),
  );
  assert.ok(dialog, "no dialog");
  if (dialog.type === "dialog") dialog.props.onCancel({ preventDefault() {} });
  else dialog.props.onClose();
}

/** The question before what was typed is lost, when it is asked. */
export const question = (page: Mounted) =>
  elements(page.tree()).find((element) => nameOf(element) === "LeaveDialog");

/**
 * Mounts, by itself, the part of this name that a screen draws. `redraw` is for
 * a part whose values live in a model outside it: it draws them every time.
 */
export function mountPart(
  screen: Mounted,
  name: string,
  { props = {}, redraw = false }: { props?: Props; redraw?: boolean } = {},
): Mounted {
  const part = one(screen.tree(), name);
  const now = { ...part.props, ...props };
  const page = mount(part.type, now);
  if (!redraw) return page;
  return {
    ...page,
    tree() {
      page.update(now);
      return page.tree();
    },
  };
}

export const settle = () => new Promise((done) => setImmediate(done));
