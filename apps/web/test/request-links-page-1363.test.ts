import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import {
  currentSite,
  DEFAULT_SITE_REQUESTS,
  sampleSession,
} from "@hum/session";
import { type FootState, footView } from "../src/settings-foot.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// Settings › Request links in the look of the other settings pages (#1363):
// the shared foot saves it, and each wrong limit says so in its own row.

const { RequestLinksPage } = await import(
  "../src/requests/RequestLinksPage.tsx"
);

const site = currentSite(sampleSession);
const land = () => new Promise((done) => setImmediate(done));
const PER_CODE = "request_limit_per_code";
const PER_DEVICE = "request_limit_per_device";
const code = (n: number) => ({
  kind: "asset",
  id: `code-${n}`,
  name: `Drive Motor M-${n}`,
  code: `AST-000${n}`,
  paused: false,
});

describe("Request links", () => {
  /** What was sent to the site's settings. */
  let sent: Props[];
  /** What the server says to the next saves, in turn, before it takes one. */
  let answers: Props[];
  let requests: typeof DEFAULT_SITE_REQUESTS;
  const { window } = globalThis;
  before(() => {
    Object.assign(globalThis, { window: new EventTarget() });
  });
  afterEach(unmountAll);
  after(() => {
    Object.assign(globalThis, { window });
  });

  const open = async (over: Props = {}) => {
    sent = [];
    answers = [];
    requests = { ...DEFAULT_SITE_REQUESTS, ...over.requests };
    const props: Props = {
      session: sampleSession,
      organisation: "Northfield Foods",
      sitesApi: {
        list: async () => ({
          ok: true,
          value: { sites: [{ id: site.id, requests, requesters: 2 }] },
        }),
        edit: async (_: string, body: Props) => {
          sent.push(body);
          const refused = answers.shift();
          if (refused) return { ok: false, error: refused };
          const { confirm_requester_shutdown: _asked, ...changes } = body;
          requests = { ...requests, ...changes };
          return { ok: true, value: { requests, requesters: 0 } };
        },
      },
      api: {
        codes: async () => ({ ok: true, value: [code(1), code(2)] }),
        setPaused: async () => ({
          ok: false,
          error: { error: "server_error", status: 500 },
        }),
      },
      online: true,
      layout: "wide",
      notify: () => {},
      leaveGuard: { current: null },
      nav: {},
      onSignedOut: () => {},
      onRefused: () => {},
      ...over,
    };
    const { tree, update } = mount(RequestLinksPage as Drawn["type"], props);
    tree();
    await land();
    return { tree, update: (next: Props) => update({ ...props, ...next }) };
  };
  const limit = (tree: unknown, field: string) => {
    const input = elements(tree).find(
      ({ props }) => props.id === `id-${field}`,
    );
    assert.ok(input, field);
    return input.props;
  };
  const type = (tree: unknown, field: string, value: string) =>
    limit(tree, field).onChange({ target: { value } });
  /** Focus goes on to another field. */
  const leave = (tree: unknown, field: string) => {
    const { value, onBlur } = limit(tree, field);
    const relatedTarget = { tagName: "INPUT", getAttribute: () => null };
    onBlur({ target: { value }, relatedTarget });
  };
  /** What a reader hears is wrong with this field. */
  const wrong = (tree: unknown, field: string) => {
    const input = limit(tree, field);
    const [first] = String(input["aria-describedby"]).split(" ");
    const said = elements(tree).find(({ props }) => props.id === first);
    assert.equal(
      said?.props.className === "hum-field-error",
      input["aria-invalid"] === true,
    );
    return input["aria-invalid"] ? said?.props.children : null;
  };
  const feet = (tree: unknown) =>
    elements(tree).filter((element) => nameOf(element) === "SettingsFoot");
  const foot = (tree: unknown) => one(tree, "SettingsFoot").props;
  const footSays = (tree: unknown) => footView(foot(tree) as FootState);
  const save = async (tree: () => unknown) => {
    const form = one(tree(), "form");
    assert.equal(foot(tree()).form, form.props.id, "Save sends the form");
    form.props.onSubmit({ preventDefault: () => {} });
    tree();
    await land();
  };
  const signIn = (tree: unknown, on: boolean) =>
    one(tree, "Switch").props.onChange(on);

  it("shows the foot with the first change and sends only what changed", async () => {
    const { tree } = await open();
    assert.equal(footSays(tree()), null);
    await save(tree);
    assert.deepEqual(sent, [], "Enter before any change sends nothing");

    type(tree(), PER_CODE, "25");
    assert.equal(footSays(tree())?.note?.text, "Unsaved changes");
    await save(tree);
    assert.deepEqual(sent, [{ [PER_CODE]: 25 }]);
    assert.equal(footSays(tree()), null);
  });

  it("puts back what was saved when the change is dropped", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "25");
    foot(tree()).onDiscard();
    assert.equal(limit(tree(), PER_CODE).value, "10");
    assert.equal(footSays(tree()), null);
  });

  it("says a limit is wrong in its own row once it is left", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "5000");
    assert.equal(wrong(tree(), PER_CODE), null, "still typing");
    leave(tree(), PER_CODE);
    assert.equal(wrong(tree(), PER_CODE), "Enter a number from 1 to 1000.");
    assert.equal(wrong(tree(), PER_DEVICE), null);
    type(tree(), PER_CODE, "500");
    assert.equal(wrong(tree(), PER_CODE), null, "put right");
  });

  it("sends nothing while a limit is wrong, and counts them in the foot", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "5000");
    type(tree(), PER_DEVICE, "five");
    await save(tree);
    assert.deepEqual(sent, []);
    assert.equal(wrong(tree(), PER_DEVICE), "Enter a whole number.");
    assert.equal(
      footSays(tree())?.note?.text,
      "Check the 2 fields marked above.",
    );
  });

  it("says beside its field which limit the server refused", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "25");
    answers = [{ error: "invalid_setting", field: PER_CODE }];
    await save(tree);
    assert.equal(wrong(tree(), PER_CODE), "Enter a number from 1 to 1000.");
    type(tree(), PER_CODE, "20");
    assert.equal(wrong(tree(), PER_CODE), null);
  });

  it("keeps the change when a save fails, and sends it again", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "25");
    answers = [{ error: "server_error", status: 500 }];
    await save(tree);
    const after = footSays(tree());
    assert.equal(after?.note?.text, "Hum couldn’t save that. Try again.");
    assert.equal(after?.primary, "retry");
    assert.equal(limit(tree(), PER_CODE).value, "25");
    await save(tree);
    assert.equal(sent.length, 2);
    assert.equal(footSays(tree()), null);
  });

  it("sends nothing with Enter while there is no connection", async () => {
    const { tree, update } = await open();
    type(tree(), PER_CODE, "25");
    update({ online: false });
    assert.equal(footSays(tree())?.canSave, false);
    await save(tree);
    assert.deepEqual(sent, []);
  });

  it("asks before it ends the requesters' sign-in", async () => {
    const { tree } = await open({
      requests: { request_sign_in_required: true },
    });
    signIn(tree(), false);
    await save(tree);
    assert.deepEqual(sent, []);
    one(tree(), "Confirm").props.onCancel();
    assert.equal(one(tree(), "Switch").props.isSelected, true);
    assert.equal(footSays(tree()), null, "nothing is left to save");

    signIn(tree(), false);
    await save(tree);
    one(tree(), "Confirm").props.onConfirm();
    tree();
    await land();
    assert.deepEqual(sent, [
      { request_sign_in_required: false, confirm_requester_shutdown: true },
    ]);
    assert.equal(footSays(tree()), null);
  });

  it("closes the settings to a person whose role is gone", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "25");
    answers = [{ error: "not_allowed" }];
    await save(tree);
    assert.equal(feet(tree()).length, 0);
    assert.equal(
      elements(tree()).some(({ type }) => type === "form"),
      false,
    );
  });

  it("says in its own row that a QR code wasn't paused", async () => {
    const { tree } = await open();
    type(tree(), PER_CODE, "25");
    elements(tree())
      .find(({ props }) => /ai-section-link/.test(props.className ?? ""))
      ?.props.onClick();
    // Each pause is sent at once: the limits wait on their own page.
    assert.equal(feet(tree()).length, 0);
    const list = one(tree(), "CodeList");
    const codes = mount(list.type as Drawn["type"], list.props).tree;
    button(codes(), "Pause").props.onClick();
    one(codes(), "Confirm").props.onConfirm();
    codes();
    await land();
    const said = elements(codes())
      .filter(({ type }) => type === "li")
      .map((row) =>
        elements(row)
          .filter(({ props }) => props.role === "alert")
          .map(({ props }) => props.children),
      );
    assert.deepEqual(said, [["Hum couldn’t save that. Try again."], []]);
  });
});
