import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { buildTree } from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// The assets register has one way into its locations: the drawer's button
// where the tree is a drawer, else the table that opens above the list (#1353).
const { WorkSheet } = await import("../src/shell/WorkSheet.tsx");

const noop = () => {};
const rows = [
  {
    id: "l1",
    site_id: "s1",
    parent_id: null,
    name: "Plant room",
    code: "PR-1",
    version: 1,
    archived_at: null,
  },
];
const props = (more: Props = {}): Props => ({
  siteName: "Demo site",
  siteCode: "DS",
  notify: noop,
  rail: null,
  meters: { selected: null, actions: {} },
  locations: {
    state: {
      load: {
        kind: "loaded",
        rows,
        tree: buildTree(rows as never),
        mayEdit: true,
      },
      selected: null,
      edit: { kind: "none" },
      notice: null,
    },
    dispatch: noop,
    editable: true,
    online: true,
    startAdd: noop,
  },
  assets: { rows: [{ id: "a1" }], editable: true, mayEdit: true, online: true },
  ...more,
});
const drawer = (onOpen = noop) => ({
  open: false,
  controls: "tree",
  triggerRef: { current: null },
  onOpen,
});

const text = (node: unknown): string =>
  Array.isArray(node)
    ? node.map(text).join("")
    : typeof node === "string" || typeof node === "number"
      ? String(node)
      : node && typeof node === "object" && "props" in node
        ? text((node as Drawn).props.children)
        : "";
const locationButtons = (tree: unknown) =>
  elements(tree).filter(
    (e) => e.type === "button" && text(e).startsWith("Locations"),
  );
const contents = (tree: unknown) =>
  elements(tree).find((e) => nameOf(e) === "Contents")?.props;

const page = globalThis as { window?: unknown };
const had = "window" in page;
before(() => {
  if (!had)
    page.window = {
      innerWidth: 768,
      addEventListener: noop,
      removeEventListener: noop,
    };
});
afterEach(unmountAll);
after(() => {
  if (!had) delete page.window;
});

describe("the register's locations control", () => {
  it("is the drawer's button alone where the tree is a drawer", () => {
    let opened = 0;
    const sheet = mount(
      WorkSheet as Drawn["type"],
      props({ drawer: drawer(() => opened++) }),
    );
    const [only, more] = locationButtons(sheet.tree());
    assert.ok(only);
    assert.equal(more, undefined);
    assert.equal(text(only), "Locations1");
    assert.equal(only.props["aria-label"], undefined);
    assert.equal(only.props["aria-controls"], "tree");
    only.props.onClick();
    assert.equal(opened, 1);
    assert.equal(contents(sheet.tree())?.expanded, false);
  });

  it("opens the table where the tree stands beside the sheet", () => {
    const sheet = mount(WorkSheet as Drawn["type"], props());
    const [only, more] = locationButtons(sheet.tree());
    assert.ok(only);
    assert.equal(more, undefined);
    assert.equal(contents(sheet.tree())?.expanded, false);
    only.props.onClick();
    assert.equal(contents(sheet.tree())?.expanded, true);
  });

  it("still shows the table while a location is being added", () => {
    const adding = props({ drawer: drawer() });
    adding.locations.state.edit = { kind: "adding", parent: null };
    const sheet = mount(WorkSheet as Drawn["type"], adding);
    assert.equal(contents(sheet.tree())?.expanded, true);
  });
});
