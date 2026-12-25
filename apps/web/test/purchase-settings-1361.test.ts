import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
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

// Settings › Purchasing (#1361) as a person fills it in: Enter sends it, an
// amount that is missing or wrong says so under its own field, and a change
// made elsewhere stays on screen until the page is read again.

const { PurchaseApprovalSettingsPage } = await import(
  "../src/PurchaseApprovalSettingsPage.tsx"
);

const settings = (version = 3, limits = 500) => ({
  currency: "USD",
  version,
  escalation_person_id: null,
  limits: { m1: { request: `${limits}00`, order: "120000" } },
  managers: [
    { id: "m1", name: "Priya Sharma" },
    { id: "m2", name: "Dana Reyes" },
  ],
});
type Kind = "request" | "order";

const had = { document: globalThis.document, fetch: globalThis.fetch };
const land = () => new Promise((done) => setImmediate(done));

/** The element with this id and all that hold it, the innermost first. */
const around = (tree: unknown, id: string): Drawn[] => {
  if (Array.isArray(tree)) {
    for (const each of tree) {
      const found = around(each, id);
      if (found.length) return found;
    }
    return [];
  }
  if (!tree || typeof tree !== "object" || !("props" in tree)) return [];
  const element = tree as Drawn;
  if (element.props.id === id) return [element];
  const found = around(Object.values(element.props), id);
  return found.length ? [...found, element] : [];
};

describe("Purchasing", () => {
  let sent: Props[];
  /** What the server says to each save, in turn. */
  let answers: { status: number; body: unknown }[];
  /** What it says to the next reads, in turn, before `saved`. */
  let reads: number[];
  let saved: ReturnType<typeof settings>;
  let connect: (online: boolean) => void;
  afterEach(() => {
    unmountAll();
    Object.assign(globalThis, had);
  });

  const open = async () => {
    sent = [];
    answers = [];
    reads = [];
    saved = settings();
    const reply = (status: number, body: unknown) => ({
      ok: status === 200,
      status,
      json: async () => body,
    });
    Object.assign(globalThis, {
      document: { addEventListener() {}, removeEventListener() {} },
      fetch: async (_: string, init: { method: string; body: string }) => {
        if (init.method === "GET") return reply(reads.shift() ?? 200, saved);
        sent.push(JSON.parse(init.body));
        const { status, body } = answers.shift() ?? {
          status: 200,
          body: settings(4),
        };
        return reply(status, body);
      },
    });
    const props = {
      siteId: "s1",
      online: true,
      compact: false,
      tray: { siteName: "Dallas Plant 02" },
      onDirty: () => {},
      notify: () => {},
    };
    const { tree, update } = mount(
      PurchaseApprovalSettingsPage as Drawn["type"],
      props,
    );
    connect = (online) => update({ ...props, online });
    tree();
    await land();
    return tree;
  };
  const amount = (tree: unknown, manager: string, kind: Kind) => {
    const [field] = around(tree, `id-${manager}-${kind}`);
    assert.ok(field, `${manager}'s ${kind} limit`);
    return field;
  };
  const type = (tree: unknown, manager: string, kind: Kind, value: string) =>
    amount(tree, manager, kind).props.onChange({ target: { value } });
  /** Focus goes on: every element around the field hears of it in turn. */
  const leave = (
    tree: unknown,
    manager: string,
    kind: Kind,
    to: { id?: string; tagName: string; role?: string } | null,
  ) => {
    const { id, value } = amount(tree, manager, kind).props;
    const relatedTarget = to && {
      ...to,
      getAttribute: () => to.role ?? null,
    };
    for (const element of around(tree, id))
      element.props.onBlur?.({
        target: { value },
        relatedTarget,
        currentTarget: {
          contains: (node: { id?: string } | null) =>
            !!node?.id && around(element, node.id).length > 0,
        },
      });
  };
  const input = (manager: string, kind: Kind) => ({
    id: `id-${manager}-${kind}`,
    tagName: "INPUT",
  });
  /** The message a reader hears for this field, which stands in its place. */
  const said = (tree: unknown, manager: string, kind: Kind) => {
    const { id, ...field } = amount(tree, manager, kind).props;
    if (!field["aria-invalid"]) {
      assert.equal(field["aria-describedby"], undefined);
      return null;
    }
    const [, place] = around(tree, id);
    const message = elements(place).find(
      ({ props }) => props.id === field["aria-describedby"],
    );
    assert.ok(message, "it stands under its own field");
    assert.equal(message.props.className, "hum-field-error");
    return message.props.children as string;
  };
  const foot = (tree: unknown) => one(tree, "SettingsFoot").props;
  const footSays = (tree: unknown) => footView(foot(tree) as FootState);
  const enter = (tree: unknown) =>
    one(tree, "form").props.onSubmit({ preventDefault: () => {} });

  it("sends its form, so Enter in an amount saves it", async () => {
    const tree = await open();
    type(tree(), "m1", "request", "750");
    const form = one(tree(), "form");
    assert.equal(
      around(form, "id-m1-request").length > 0,
      true,
      "the amounts are in the form",
    );
    assert.equal(foot(tree()).form, form.props.id, "Save sends that form");
    enter(tree());
    assert.deepEqual(
      sent.map(({ limits }) => limits),
      [{ m1: { request: "75000", order: "120000" } }],
    );
    enter(tree());
    assert.equal(sent.length, 1, "Enter again while it saves sends nothing");
    await land();
    assert.equal(footSays(tree()), null);
  });

  it("sends nothing with Enter before anything changed", async () => {
    const tree = await open();
    enter(tree());
    assert.deepEqual(sent, []);
  });

  it("says under the empty amount what is missing once the two are left", async () => {
    const tree = await open();
    type(tree(), "m2", "request", "500");
    leave(tree(), "m2", "request", input("m2", "order"));
    assert.equal(said(tree(), "m2", "order"), null, "it may still be typed");
    leave(tree(), "m2", "order", input("m1", "request"));
    assert.match(said(tree(), "m2", "order") ?? "", /order limit/);
    assert.equal(said(tree(), "m2", "request"), null);
    assert.equal(said(tree(), "m1", "order"), null);

    type(tree(), "m2", "order", "900");
    assert.equal(said(tree(), "m2", "order"), null, "put right, it is quiet");
  });

  it("says it too when the amounts are left from the one that is filled", async () => {
    const tree = await open();
    type(tree(), "m2", "order", "900");
    leave(tree(), "m2", "order", null);
    assert.match(said(tree(), "m2", "request") ?? "", /request limit/);
    assert.equal(said(tree(), "m2", "order"), null);
  });

  it("says a wrong amount under that amount", async () => {
    const tree = await open();
    type(tree(), "m1", "request", "5oo");
    leave(tree(), "m1", "request", input("m1", "order"));
    assert.match(said(tree(), "m1", "request") ?? "", /valid amount/);
    assert.equal(said(tree(), "m1", "order"), null);
  });

  it("says both when one amount is wrong and the other missing", async () => {
    const tree = await open();
    type(tree(), "m2", "request", "5oo");
    leave(tree(), "m2", "request", null);
    assert.match(said(tree(), "m2", "request") ?? "", /valid amount/);
    assert.match(said(tree(), "m2", "order") ?? "", /order limit/);
  });

  it("takes two blanks, and a press on a button isn't leaving", async () => {
    const tree = await open();
    leave(tree(), "m2", "request", null);
    assert.equal(said(tree(), "m2", "request"), null);
    assert.equal(said(tree(), "m2", "order"), null);
    // A message now would move Discard from under the pointer.
    type(tree(), "m2", "request", "500");
    leave(tree(), "m2", "request", { tagName: "BUTTON" });
    assert.equal(said(tree(), "m2", "order"), null);
  });

  it("says what changed elsewhere before an amount that is wrong", async () => {
    const tree = await open();
    type(tree(), "m1", "request", "750");
    answers = [{ status: 409, body: { error: "changed" } }];
    foot(tree()).onSave();
    await land();
    // Only reloading goes on from here, whatever is typed.
    type(tree(), "m1", "request", "5oo");
    const { note } = footSays(tree()) ?? {};
    assert.match(note?.text ?? "", /settings changed/);
    assert.equal(note?.tone, "error");
  });

  it("keeps the way to reload when a change is dropped after a clash", async () => {
    const tree = await open();
    type(tree(), "m1", "request", "750");
    answers = [{ status: 409, body: { error: "changed" } }];
    foot(tree()).onSave();
    await land();
    assert.match(footSays(tree())?.note?.text ?? "", /settings changed/);

    foot(tree()).onDiscard();
    assert.equal(amount(tree(), "m1", "request").props.value, "500.00");
    const after = footSays(tree());
    assert.match(after?.note?.text ?? "", /settings changed/);
    assert.equal(after?.canSave, false);
    assert.equal(after?.canDiscard, false, "nothing is left to drop");

    saved = settings(5, 640);
    button(foot(tree()).children, "Discard and reload").props.onClick();
    tree();
    await land();
    assert.equal(amount(tree(), "m1", "request").props.value, "640.00");
    assert.equal(footSays(tree()), null);
  });

  /** An amount typed on settings that someone else changed. */
  const clash = async () => {
    const tree = await open();
    type(tree(), "m1", "request", "750");
    answers = [{ status: 409, body: { error: "changed" } }];
    foot(tree()).onSave();
    await land();
    saved = settings(5, 640);
    return tree;
  };
  const reload = async (tree: () => unknown) => {
    button(foot(tree()).children, "Discard and reload").props.onClick();
    tree();
    await land();
  };

  it("still says what changed when the reload after a clash fails", async () => {
    const tree = await clash();
    reads = [500];
    await reload(tree);
    assert.equal(amount(tree(), "m1", "request").props.value, "750");
    const after = footSays(tree());
    assert.match(after?.note?.title ?? "", /settings changed/);
    assert.match(after?.note?.text ?? "", /couldn’t reload/);
    assert.equal(after?.canSave, false, "it would be refused again");

    // The sign goes while it is read again, so a second failure is news too.
    reads = [500];
    button(foot(tree()).children, "Discard and reload").props.onClick();
    assert.match(footSays(tree())?.note?.text ?? "", /settings changed/);
    await land();
    assert.match(footSays(tree())?.note?.text ?? "", /couldn’t reload/);

    await reload(tree);
    assert.equal(amount(tree(), "m1", "request").props.value, "640.00");
    assert.equal(footSays(tree()), null);
  });

  it("still says it when the change was dropped before that reload", async () => {
    const tree = await clash();
    foot(tree()).onDiscard();
    reads = [500];
    await reload(tree);
    assert.equal(amount(tree(), "m1", "request").props.value, "500.00");
    assert.match(footSays(tree())?.note?.title ?? "", /settings changed/);

    await reload(tree);
    assert.equal(amount(tree(), "m1", "request").props.value, "640.00");
    assert.equal(footSays(tree()), null);
  });

  it("still says it when the connection comes back and that read fails too", async () => {
    const tree = await clash();
    reads = [500];
    await reload(tree);
    connect(false);
    tree();
    reads = [500];
    connect(true);
    tree();
    await land();
    assert.match(footSays(tree())?.note?.title ?? "", /settings changed/);
    assert.match(footSays(tree())?.note?.text ?? "", /couldn’t reload/);
    button(foot(tree()).children, "Discard and reload");
  });

  for (const status of [400, 500])
    it(`doesn't blame the connection for a save refused with ${status}`, async () => {
      const tree = await open();
      type(tree(), "m1", "request", "750");
      answers = [{ status, body: { error: "refused" } }];
      foot(tree()).onSave();
      await land();
      const after = footSays(tree());
      assert.equal(after?.note?.text, "Hum couldn’t save that. Try again.");
      assert.equal(after?.primary, "retry");
      foot(tree()).onDiscard();
      assert.equal(footSays(tree()), null);
    });

  it("says when a save didn't reach the server", async () => {
    const tree = await open();
    type(tree(), "m1", "request", "750");
    Object.assign(globalThis, {
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    foot(tree()).onSave();
    await land();
    assert.match(footSays(tree())?.note?.text ?? "", /couldn’t reach/);
  });

  for (const status of [401, 403, 404])
    it(`closes the settings when that reload is refused with ${status}`, async () => {
      const tree = await clash();
      reads = [status];
      await reload(tree);
      assert.equal(around(tree(), "id-m1-request").length, 0);
      assert.equal(footSays(tree()), null);
    });

  it("sends nothing with Enter while there is no connection", async () => {
    const tree = await open();
    type(tree(), "m1", "request", "750");
    connect(false);
    enter(tree());
    assert.deepEqual(sent, []);
    connect(true);
    enter(tree());
    assert.equal(sent.length, 1, "the same press sends it once it is back");
  });
});
