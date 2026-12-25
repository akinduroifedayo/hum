import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { defaultPrioritySetting, sampleSession } from "@hum/session";
import { type FootState, footView } from "../src/settings-foot.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// Settings › Priority that someone else changed (#1363): Hum reads the page
// again by itself, and says so when that fails.

const { PrioritySettingsPage } = await import(
  "../src/priority/PrioritySettingsPage.tsx"
);

const land = () => new Promise((done) => setImmediate(done));
const refusal = (error: string) => ({
  ok: false,
  error: { error, status: 500 },
});

describe("Priority that someone else changed", () => {
  const { window } = globalThis;
  let sent: Props[];
  /** What the server says to the next reads, in turn, before `saved`. */
  let reads: Props[];
  let saved: typeof defaultPrioritySetting;
  let refusals: number;
  before(() => {
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), {
        matchMedia: () => ({ matches: false }),
      }),
    });
  });
  afterEach(unmountAll);
  after(() => {
    Object.assign(globalThis, { window });
  });

  const cell = (tree: unknown, at: number): Props => {
    const page = one(tree, "TablePage");
    const cells = elements(
      mount(page.type as Drawn["type"], page.props).tree(),
    ).filter(({ props }) => props.className === "pri-select");
    const found = cells[at];
    assert.ok(found, `cell ${at}`);
    return found.props;
  };
  const pick = (tree: unknown, at: number, priority: number) =>
    cell(tree, at).onChange({ target: { value: String(priority) } });
  const foot = (tree: unknown) => one(tree, "SettingsFoot").props;
  const footSays = (tree: unknown) => footView(foot(tree) as FootState);
  const banner = (tree: unknown) =>
    elements(tree).some(({ props }) => props.className === "sites-banner");

  /** The first cell changed here, on a table whose last cell changed elsewhere. */
  const clash = async (...answers: Props[]) => {
    sent = [];
    reads = [];
    refusals = 0;
    saved = defaultPrioritySetting;
    let refuse = true;
    const { tree } = mount(PrioritySettingsPage as Drawn["type"], {
      session: sampleSession,
      organisation: "Northfield Foods",
      api: {
        prioritySetting: async () =>
          reads.shift() ?? { ok: true, value: saved },
        savePrioritySetting: async (_: string, body: Props) => {
          sent.push(body);
          if (refuse) {
            refuse = false;
            return refusal("priority_setting_changed");
          }
          return { ok: true, value: body };
        },
      },
      online: true,
      layout: "wide",
      notify: () => {},
      nav: {},
      onDirty: () => {},
      onRefused: () => {
        refusals++;
      },
    });
    tree();
    await land();
    pick(tree(), 0, 3);
    reads = answers;
    saved = {
      ...defaultPrioritySetting,
      version: 9,
      priority_table: {
        ...defaultPrioritySetting.priority_table,
        low: { ...defaultPrioritySetting.priority_table.low, D: 1 },
      },
    };
    foot(tree()).onSave();
    await land();
    return tree;
  };
  const reload = async (tree: () => unknown) => {
    button(foot(tree()).children, "Reload settings").props.onClick();
    tree();
    await land();
  };

  it("shows their values under your change once it is read again", async () => {
    const tree = await clash();
    assert.equal(banner(tree()), true);
    assert.equal(cell(tree(), 0).value, 3);
    assert.equal(cell(tree(), 15).value, 1);
    assert.equal(footSays(tree())?.canSave, true);
  });

  it("says what happened, not a failed save, when that read fails", async () => {
    const tree = await clash(refusal("server_error"), refusal("server_error"));
    assert.equal(banner(tree()), false, "their values aren't shown");
    const after = footSays(tree());
    assert.match(after?.note?.title ?? "", /settings changed/);
    assert.match(after?.note?.text ?? "", /couldn’t reload/);
    assert.equal(after?.canSave, false, "it would be refused again");
    assert.equal(cell(tree(), 0).value, 3);

    await reload(tree);
    assert.match(footSays(tree())?.note?.text ?? "", /couldn’t reload/);

    // What is picked while it is read again stays too.
    button(foot(tree()).children, "Reload settings").props.onClick();
    pick(tree(), 1, 4);
    await land();
    assert.equal(banner(tree()), true);
    assert.deepEqual(
      [0, 1, 15].map((at) => cell(tree(), at).value),
      [3, 4, 1],
    );
    foot(tree()).onSave();
    await land();
    assert.equal(sent.at(-1)?.version, 9);
    assert.equal(footSays(tree()), null);
  });

  it("keeps the way to reload when the change is dropped", async () => {
    const tree = await clash(refusal("server_error"));
    foot(tree()).onDiscard();
    const after = footSays(tree());
    assert.match(after?.note?.title ?? "", /settings changed/);
    assert.equal(after?.canDiscard, false);
    await reload(tree);
    assert.equal(cell(tree(), 15).value, 1);
    assert.equal(banner(tree()), false, "no change of yours is on top");
    assert.equal(footSays(tree()), null);
  });

  it("closes the settings when that read is refused", async () => {
    const tree = await clash(refusal("role_refused"));
    assert.equal(refusals, 1);
    assert.equal(footSays(tree()), null);
  });
});
