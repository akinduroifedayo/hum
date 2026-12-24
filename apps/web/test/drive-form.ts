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

/** Where each label stands: a form's row, or a label of its own. */
const labels = (tree: unknown): [words: string, at: Drawn][] =>
  elements(tree).flatMap((element): [string, Drawn][] => {
    const { label, children } = element.props;
    if (["Row", "Field"].includes(nameOf(element))) return [[label, element]];
    if (element.type !== "label") return [];
    // A label around its field has its words in a line of their own.
    const [first] = [children].flat();
    const words = typeof first === "string" ? first : first?.props?.children;
    return typeof words === "string" ? [[words, element]] : [];
  });

function labelled(tree: unknown, words: string): Drawn {
  const found = labels(tree).find(([label]) => label === words);
  assert.ok(found, `no "${words}" in ${labels(tree).map(([label]) => label)}`);
  return found[1];
}

/** The control under this label. */
export function field(tree: unknown, label: string): Drawn {
  const { props } = labelled(tree, label);
  const id = props.htmlFor ?? props.id;
  const found = elements(id ? tree : labelled(tree, label)).find(
    (element) =>
      "onChange" in element.props && (!id || element.props.id === id),
  );
  assert.ok(found, `nothing to fill in under "${label}"`);
  return found;
}

/** What the form says is wrong with this field, if it says anything. */
export function problem(tree: unknown, label: string): string | undefined {
  const { props } = labelled(tree, label);
  if ("error" in props) return props.error ?? undefined;
  const says = String(field(tree, label).props["aria-describedby"]).split(" ");
  return elements(tree).find(
    (element) =>
      element.props.role === "alert" && says.includes(element.props.id),
  )?.props.children;
}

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

/** The event of a pressed button, or of the form it sends. */
export const pressed = () => {
  const by = {
    ownerDocument: { activeElement: null },
    contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    isConnected: false,
  };
  return { preventDefault() {}, currentTarget: by, target: by };
};

/** Presses the form's send button. */
export function send(page: Mounted) {
  const form = elements(page.tree()).find((e) => "onSubmit" in e.props);
  assert.ok(form, "no form");
  return form.props.onSubmit(pressed());
}

const CONTROLS = [
  "Checkbox",
  "CheckboxGroup",
  "DateField",
  "DateTimeField",
  "RadioGroup",
  "RecordPicker",
  "SegmentedControl",
  "Select",
  "Switch",
  "TimeField",
  "input",
  "textarea",
];
/** Locked, these lock everything inside them. */
const GROUPS = ["CheckboxGroup", "RadioGroup", "fieldset"];

/** Everything a person can still change in the form. */
export function open(tree: unknown): Drawn[] {
  const drawn = elements(tree);
  const found: Drawn[] = [];
  for (let at = 0; at < drawn.length; at++) {
    const element = drawn[at];
    if (!element) continue;
    const { disabled, isDisabled, readOnly } = element.props;
    const locked = disabled || isDisabled || readOnly;
    if (locked && GROUPS.includes(nameOf(element)))
      // What an element holds is drawn right after it.
      at += elements(element).length - 1;
    else if (!locked && CONTROLS.includes(nameOf(element))) found.push(element);
  }
  return found;
}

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
 * a part whose values live outside it: it asks the screen for them every time.
 */
export function mountPart(
  screen: Mounted,
  name: string,
  { props = {}, redraw = false }: { props?: Props; redraw?: boolean } = {},
): Mounted {
  const now = () => ({ ...one(screen.tree(), name).props, ...props });
  const page = mount(one(screen.tree(), name).type, now());
  if (!redraw) return page;
  return {
    ...page,
    tree() {
      page.update(now());
      return page.tree();
    },
  };
}

export const settle = () => new Promise((done) => setImmediate(done));
