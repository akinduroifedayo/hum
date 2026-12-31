import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type {
  MachineFeedView,
  MachineSignalEdit,
  MachineSignalView,
} from "@hum/session";
import type { MachineFailure } from "../src/machine-feeds-api.ts";
import {
  elements,
  type Mounted,
  mount,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { createMachineFeedsDesk } = await import("../src/machine-feeds-desk.ts");
const { SignalSheet } = await import("../src/machine-feeds/SignalSheet.tsx");
const { FeedDialog } = await import(
  "../src/machine-feeds/MachineFeedsPage.tsx"
);

// #1735: a form on Settings › Machine feeds keeps what was typed when Hum
// refuses it, says what is there now without saying who did it, and never
// saves over it. The change since can be the Admin's own save, answer lost.

const celsius: MachineSignalView = {
  id: "s1",
  name: "m304.temp",
  asset_id: "a1",
  asset_code: "AST-0001",
  asset_name: "Drive Motor M-304",
  meaning: "condition",
  measures: "Bearing temperature",
  unit: "°C",
  words: [],
  mapping: 1,
  approved: false,
  last_good: null,
} as unknown as MachineSignalView;
const gateway = {
  id: "f1",
  name: "Line 3 gateway",
  version: 1,
  state: "testing",
  state_since: "2026-12-30T10:00:00Z",
  state_by: null,
  sender: { id: "p1", name: "Gateway key", keys: [], problem: null },
  signals: [celsius],
} as MachineFeedView;

/** Hum as its server answers, on a line that can lose an answer and the read after it. */
async function hum() {
  const line = { answers: true, reads: true };
  const held = { feed: gateway };
  const sent: unknown[] = [];
  const lost = { ok: false, error: { error: "no_connection" } } as const;
  const answer = (saved: MachineFeedView | null) => {
    if (saved) held.feed = saved;
    if (!line.answers) return lost;
    return saved
      ? ({ ok: true, value: held.feed } as const)
      : ({ ok: false, error: { error: "changed" } } as const);
  };
  const edit = async (
    _feed: string,
    _signal: string,
    { mapping, ...asked }: MachineSignalEdit,
  ) => {
    sent.push(mapping);
    const [now] = held.feed.signals;
    if (!now)
      return {
        ok: false,
        error: { error: "not_found" } as MachineFailure,
      } as const;
    if (now.unit === asked.unit) return answer(held.feed);
    return answer(
      now.mapping === mapping
        ? {
            ...held.feed,
            signals: [{ ...now, unit: asked.unit, mapping: mapping + 1 }],
          }
        : null,
    );
  };
  const rename = async (
    _feed: string,
    { version, name }: { version: number; name: string },
  ) => {
    sent.push(version);
    if (held.feed.name === name) return answer(held.feed);
    return answer(
      held.feed.version === version
        ? { ...held.feed, name, version: version + 1 }
        : null,
    );
  };
  const desk = createMachineFeedsDesk({
    api: {
      list: async () => (line.reads ? { ok: true, value: [held.feed] } : lost),
      editSignal: edit,
      rename,
    } as never,
    onRefused: () => {},
    notices: () => ({ notify() {}, notifyState() {} }),
    onGone: () => {},
    onTurned: () => {},
  });
  await desk.load();
  return { line, held, sent, desk };
}
type Hum = Awaited<ReturnType<typeof hum>>;

const settle = () => new Promise((done) => setTimeout(done, 5));
/** The form over the page, given what the page has read by now. */
function opened(
  type: unknown,
  server: Hum,
  props: Props,
  submits: (tree: unknown) => (event: object) => void,
) {
  const said: string[] = [];
  const now = () => {
    const [feed] = server.desk.get().feeds;
    return {
      ...props,
      feed,
      ...("signal" in props && { signal: feed?.signals[0] ?? null }),
      desk: server.desk,
      busy: false,
      online: true,
      onDirty: () => {},
      onClose: () => {},
      onSaved: (message: string) => said.push(message),
    };
  };
  const form: Mounted = mount(type as never, now());
  return {
    said,
    tree: form.tree,
    async save() {
      submits(form.tree())({ preventDefault() {}, stopPropagation() {} });
      await settle();
      form.update(now());
    },
  };
}
const signalSheet = (server: Hum) => {
  const sheet = opened(
    SignalSheet,
    server,
    { signal: true, machines: [] },
    (tree) => one(tree, "form").props.onSubmit,
  );
  const unit = () => one(sheet.tree(), "Select").props;
  return {
    ...sheet,
    unit: () => unit().value,
    pick: (value: string) => unit().onChange({ target: { value } }),
    note: () =>
      elements(sheet.tree())
        .filter(({ props }) => props.tone === "redline")
        .map(({ props }) => props.body)
        .join(),
  };
};
const renameDialog = (server: Hum) => {
  const dialog = opened(
    FeedDialog,
    server,
    { loadSenders: async () => ({ ok: true, value: [] }) },
    (tree) => one(tree, "Modal").props.onSubmit,
  );
  const input = () => one(dialog.tree(), "input").props;
  return {
    ...dialog,
    name: () => input().value,
    type: (value: string) => input().onChange({ target: { value } }),
    note: () => one(dialog.tree(), "Modal").props.note,
  };
};
const since = (unit: string) =>
  `This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, ${unit}. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again.`;

describe("a form Hum refuses because its record has changed", () => {
  afterEach(unmountAll);

  it("keeps a signal's draft after the Admin's own save lost its answer", async () => {
    const server = await hum();
    const sheet = signalSheet(server);
    sheet.pick("°F");
    server.line.answers = server.line.reads = false;
    await sheet.save();
    assert.match(sheet.note(), /couldn’t confirm whether this was saved/);
    server.line.answers = server.line.reads = true;
    sheet.pick("mm/s");
    await sheet.save();
    assert.equal(sheet.note(), since("°F"));
    assert.equal(sheet.unit(), "mm/s");
    // Saving again asks for the same setup, so it can't replace the later one.
    await sheet.save();
    assert.deepEqual(server.sent, [1, 1, 1]);
    assert.equal(server.held.feed.signals[0]?.unit, "°F");
    assert.equal(sheet.unit(), "mm/s");
    assert.deepEqual(sheet.said, []);
  });

  it("says it saved only once the record is what was asked for", async () => {
    const server = await hum();
    const sheet = signalSheet(server);
    sheet.pick("°F");
    server.line.answers = server.line.reads = false;
    await sheet.save();
    server.line.answers = true;
    await sheet.save();
    assert.deepEqual(sheet.said, ["m304.temp saved."]);
  });

  it("shows another Admin's setup in an untouched form, and says so", async () => {
    const server = await hum();
    const sheet = signalSheet(server);
    server.held.feed = {
      ...gateway,
      signals: [{ ...celsius, unit: "°F", mapping: 2 }],
    };
    await sheet.save();
    assert.equal(sheet.unit(), "°F");
    assert.equal(
      sheet.note(),
      "This signal’s setup has changed since you opened this form, so nothing was saved. The form now shows the current setup.",
    );
  });

  it("keeps the draft when the setup now can't be read, or the signal is gone", async () => {
    const server = await hum();
    const sheet = signalSheet(server);
    server.held.feed = {
      ...gateway,
      signals: [{ ...celsius, unit: "°F", mapping: 2 }],
    };
    server.line.reads = false;
    sheet.pick("mm/s");
    await sheet.save();
    assert.match(sheet.note(), /Hum couldn’t load how it is now/);
    server.line.reads = true;
    server.held.feed = { ...gateway, signals: [] };
    await sheet.save();
    assert.equal(
      sheet.note(),
      "This signal is no longer here. What’s in this form wasn’t saved.",
    );
    assert.equal(sheet.unit(), "mm/s");
  });

  it("keeps a feed's new name, and doesn't say someone else changed it", async () => {
    const server = await hum();
    const dialog = renameDialog(server);
    dialog.type("Line 4 gateway");
    server.line.answers = server.line.reads = false;
    await dialog.save();
    server.line.answers = server.line.reads = true;
    dialog.type("Line 5 gateway");
    await dialog.save();
    assert.equal(
      dialog.note(),
      "This feed has changed since you opened this. Its name now is Line 4 gateway. The new name wasn’t saved. To rename it, close this and open it again.",
    );
    await dialog.save();
    assert.deepEqual(server.sent, [1, 1, 1]);
    assert.equal(server.held.feed.name, "Line 4 gateway");
    assert.equal(dialog.name(), "Line 5 gateway");
  });
});
