import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, before, describe, it } from "node:test";
import {
  defaultCloseOutSetting,
  defaultHoldReasons,
  sampleSession,
} from "@hum/session";
import { type FootState, footView } from "../src/settings-foot.ts";
import {
  compareWeight,
  cssRules,
  spelledOut,
  subject,
  weight,
} from "./css-rules.ts";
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

// The settings pages on web (#1361): one page edge, one foot, the same rows,
// and nothing lost while a page is sent.

const { HoldReasonsPage } = await import(
  "../src/hold-reasons/HoldReasonsPage.tsx"
);
const { CloseOutSettingsPage } = await import(
  "../src/close-out/CloseOutSettingsPage.tsx"
);
const { NotificationSettingsPage } = await import(
  "../src/notifications/NotificationSettingsPage.tsx"
);
const { MailServicePage } = await import(
  "../src/mail-service/MailServicePage.tsx"
);
const { ExportDialog } = await import("../src/audit/ExportDialog.tsx");

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const settings = cssRules(read("settings.css"));
type Rules = typeof settings;

/** What a sheet says about exactly this selector, the last word winning. */
const looks = (rules: Rules, selector: string, within = "") =>
  Object.fromEntries(
    rules
      .filter(
        (rule) =>
          rule.within.join(" ").includes(within) &&
          (within !== "" || rule.within.length === 0) &&
          rule.selectors.flatMap(spelledOut).includes(selector),
      )
      .flatMap((rule) => rule.declarations),
  );
/** The start and end of a `padding` or `padding-inline`. */
const sides = (value = "") => {
  const [first = "", second = first] = value.match(/var\([^)]*\)|\S+/g) ?? [];
  return second || first;
};

const withFoot = {
  "Close-out": "close-out/CloseOutSettingsPage.tsx",
  "Hold reasons": "hold-reasons/HoldReasonsPage.tsx",
  "Mail service": "mail-service/MailServicePage.tsx",
  Notifications: "notifications/NotificationSettingsPage.tsx",
  Priority: "priority/PrioritySettingsPage.tsx",
  Purchasing: "PurchaseApprovalSettingsPage.tsx",
  "Request links": "requests/RequestLinksPage.tsx",
};

describe("settings pages line up", () => {
  const sites = cssRules(read("sites.css"));
  it("starts the title, the panels and the foot at one edge", () => {
    const wide = "var(--space-2xl)";
    assert.equal(
      sides(looks(settings, ".settings-page").padding?.replace(/^0 /, "")),
      wide,
    );
    assert.equal(
      looks(settings, ".settings-foot-row").padding,
      `var(--space-sm) ${wide}`,
    );
    assert.equal(
      looks(sites, ".sites-sheet .sites-title")["padding-inline"],
      wide,
    );
    for (const place of [".settings-page", ".settings-foot-row"])
      assert.equal(
        looks(settings, `.shell.is-narrow ${place}`)["padding-inline"],
        "var(--space-lg)",
        `${place} on a narrow window`,
      );
    assert.equal(
      looks(sites, ".shell.is-narrow .sites-sheet .sites-title")[
        "padding-inline"
      ],
      "var(--space-lg)",
    );
  });

  it("adds no second side space around the Notifications panels", () => {
    const columns = ".settings-page.notif-settings-columns";
    const inner = `.shell .notif-settings ${columns}`;
    const { padding } = looks(cssRules(read("notifications.css")), inner);
    assert.equal(padding, "0");
    assert.ok(
      compareWeight(weight(inner), weight(".shell.is-narrow .settings-page")) >
        0,
    );
  });

  it("shows a week of Crews & shifts below 768px, and two from there", () => {
    const within = cssRules(read("schedule.css"))
      .filter(({ selectors }) =>
        [".sch-preview", ".sch-week"].some((each) => selectors.includes(each)),
      )
      .map((rule) => rule.within.join());
    assert.deepEqual([...new Set(within)].sort(), [
      "",
      "@media (max-width: 767px)",
    ]);
  });

  it("holds the panels and the foot to the same 720px", () => {
    const page = looks(settings, ".settings-page")["max-width"];
    assert.match(page ?? "", /720px/);
    assert.equal(looks(settings, ".settings-foot-row")["max-width"], page);
    for (const wide of [".settings-page.is-wide", ".settings-foot-row.is-wide"])
      assert.equal(looks(settings, wide)["max-width"], "none");
  });

  // Help text and controls lay over each other in short windows (#1347).
  it("gives the foot its own room under the part that scrolls", () => {
    const foot = looks(settings, ".settings-foot");
    assert.equal(foot.flex, "none");
    assert.equal(foot.position, undefined);
    for (const [name, file] of Object.entries(withFoot))
      assert.match(
        read(file),
        /<\/div>\s*(\{[\w| ]+ \? null : \(\s*)?<SettingsFoot[\s\S]*?(<\/SettingsFoot>|\s\/>)\s*(\)\}\s*)?<\/main>/,
        `${name}: the foot is the last thing in the page, after what scrolls`,
      );
  });

  it("ends every AI view with the same foot", () => {
    const ai = read("ai/AiSettingsPage.tsx");
    assert.equal(ai.match(/<\/div>\s*<SettingsFoot/g)?.length, 3);
    assert.equal(ai.match(/<SettingsFoot/g)?.length, 3);
  });
});

describe("settings rows and fields", () => {
  it("scales wrapped labels and details with the browser’s minimum font size (#1492)", () => {
    // Keep 20px lines at 14px and 18px lines at 12px, without fixing either height.
    assert.equal(
      looks(settings, ".settings-page .ai-row-label")["line-height"],
      "calc(20 / 14)",
    );
    for (const selector of [
      ".settings-page .ai-row-detail",
      ".settings-page .form-panel > p.ai-row-detail",
    ]) {
      assert.equal(looks(settings, selector)["line-height"], "1.5", selector);
    }
  });

  it("lets a row grow with its words, from 48px", () => {
    const row = looks(settings, ".settings-page .ai-row");
    assert.equal(row["min-height"], "48px");
    assert.equal(row.height, undefined);
    assert.equal(row["align-items"], "flex-start");
  });

  it("keeps a page's fields readable while it is sent", () => {
    const rule = settings.find((each) =>
      each.selectors.some((selector) =>
        selector.includes('.settings-foot [aria-busy="true"]'),
      ),
    );
    assert.deepEqual(Object.fromEntries(rule?.declarations ?? []), {
      opacity: "1",
      cursor: "progress",
    });
    const [selector = ""] = rule?.selectors ?? [];
    for (const part of [".shell-sheet", ".notif-settings-page", ":disabled"])
      assert.ok(selector.includes(part), `${part} in ${selector}`);
    // Discard is off meanwhile, and looks it.
    assert.match(selector, /:not\(\.hum-btn\)$/);
  });

  it("fills a 36px password field with its 34px show button", () => {
    const eye = looks(settings, ".settings-page .auth-eye");
    assert.equal(eye.width, "34px");
    assert.equal(eye.height, "34px");
  });

  it("gives a finger 44px on each small control", () => {
    for (const control of [
      ".reason-icon-tile",
      ".reason-move",
      ".reason-actions .ai-text-button",
      "button.reason-name",
      ".cos-types > button",
      ".cos-check",
    ]) {
      const touch = looks(settings, control, "(pointer: coarse)");
      assert.equal(touch["min-height"] ?? touch.height, "44px", control);
    }
    // The AI feature links are that tall already; nothing takes it away.
    assert.equal(
      looks(cssRules(read("ai.css")), ".ai-row-link")["min-height"],
      "var(--action-tile)",
    );
    for (const { selectors, declarations } of settings)
      if (selectors.some((selector) => selector.includes(".ai-row-link")))
        assert.ok(!declarations.some(([name]) => name === "min-height"));
  });

  it("draws a line between the push choices, not a box around the picked one", () => {
    const rules = cssRules(read("notifications.css"));
    assert.equal(
      looks(rules, ".notif-push-cards > * + * .notif-push-card")[
        "border-block-start"
      ],
      "1px solid var(--border-hairline)",
    );
    assert.ok(
      !rules.some(({ selectors }) =>
        selectors.some((selector) => /push-card.*is-chosen/.test(selector)),
      ),
    );
  });

  it("writes levels and missing rates as words, with no fill and no capitals", () => {
    for (const { selectors, declarations } of settings) {
      const said = Object.fromEntries(declarations);
      const where = selectors.join(", ");
      assert.equal(said["text-transform"], undefined, where);
      assert.doesNotMatch(
        `${said["font-family"]} ${said.font}`,
        /--font-mono/,
        where,
      );
      if (/\.pri-/.test(where))
        assert.match(
          said.background ?? "var(--bg-elevated)",
          /^var\(--bg-elevated\)$/,
          where,
        );
    }
    assert.doesNotMatch(
      read("labour/LabourSettingsPage.tsx") +
        read("labour/labour-settings.css"),
      /cost-no-rate/,
    );
  });

  // 27 switches by Tab scrolled the whole app out of view.
  it("keeps each switch's hidden input inside its own row", () => {
    const row = /\brow: \[\s*"([^"]+)"/.exec(read("ui/switch.tsx"))?.[1];
    assert.ok(row?.split(" ").includes("relative"), row);
  });
});

describe("the app frame", () => {
  // Words only a screen reader gets are placed off the page's flow. A page that
  // doesn't hold them hands them to the app's frame, and a jump to a section
  // then pushes the whole app out of view.
  for (const [page, file] of Object.entries({
    ".settings-page": "settings.css",
    ".audit-body": "audit.css",
    ".dlog-page": "delivery-log.css",
    ".labour-body": "labour/labour-settings.css",
    ".notif-settings-scroll": "notifications.css",
  }))
    it(`stays put while ${page} scrolls`, () => {
      assert.equal(looks(cssRules(read(file)), page).position, "relative");
    });
});

describe("audit rows", () => {
  const rules = cssRules(read("audit.css"));
  it("shows what a value was and what it is, each cut on its own", () => {
    const line = looks(
      rules,
      ".audit-row .audit-inline-line:has(> .audit-inline-next)",
    );
    assert.equal(line.display, "grid");
    assert.equal(
      line["grid-template-columns"],
      "repeat(2, minmax(0, max-content))",
    );
  });

  it("answers a held mouse darker than a resting one", () => {
    const held = ".audit-row:not(.is-skeleton):active";
    assert.equal(
      looks(rules, `${held} td`)["background-image"],
      "linear-gradient(var(--nav-press-bg) 0 0)",
    );
    assert.equal(looks(rules, held)["--text-secondary"], "var(--text-primary)");
  });
});

describe("Export audit trail", () => {
  afterEach(unmountAll);
  const props = (over: Props = {}): Props => ({
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    filters: "All entries",
    count: 128,
    admin: true,
    run: { kind: "idle" },
    onExport: () => {},
    onClose: () => {},
    ...over,
  });

  it("sends once and can't be closed while it is on its way", () => {
    let sent = 0;
    const onExport = () => sent++;
    const dialog = mount(
      ExportDialog as Drawn["type"],
      props({ onExport }),
      () => ({ offsetWidth: 142 }),
    );
    one(dialog.tree(), "Modal").props.onSubmit();
    assert.equal(sent, 1);

    dialog.update(props({ onExport, run: { kind: "sending" } }));
    const modal = one(dialog.tree(), "Modal");
    assert.equal(modal.props.busy, true);
    modal.props.onSubmit();
    assert.equal(sent, 1, "Enter again sends nothing");
    const primary = elements(modal.props.actions).find(
      ({ props: { type } }) => type === "submit",
    );
    assert.equal(primary?.props["aria-busy"], true);
    assert.equal(primary?.props.disabled, undefined);
    assert.deepEqual(primary?.props.style, { minWidth: 142 });
  });

  it("says in its foot why an export didn't start", () => {
    const text = "Hum couldn't export these entries.";
    const dialog = mount(
      ExportDialog as Drawn["type"],
      props({ run: { kind: "problem", text } }),
    );
    assert.equal(one(dialog.tree(), "Modal").props.note, text);
  });
});

describe("Hold reasons", () => {
  const view = { ...defaultHoldReasons, used: { parts: 4 } };
  const land = () => new Promise((done) => setImmediate(done));
  let told: boolean[];
  before(() => {
    Object.assign(globalThis, {
      document: { getElementById: () => null, activeElement: null },
    });
  });
  afterEach(unmountAll);

  const open = async (over: Props = {}) => {
    told = [];
    const saves: unknown[] = [];
    const props: Props = {
      session: sampleSession,
      organisation: "Northfield Foods",
      api: {
        holdReasons: async () => ({ ok: true, value: view }),
        saveHoldReasons: (_: string, body: unknown) => {
          saves.push(body);
          return new Promise(() => {});
        },
      },
      online: true,
      layout: "wide",
      notify: () => {},
      nav: {},
      onDirty: (dirty: boolean) => told.push(dirty),
      onRefused: () => {},
      ...over,
    };
    const page = mount(HoldReasonsPage as Drawn["type"], props);
    page.tree();
    await land();
    return { tree: page.tree, saves };
  };
  const field = (tree: unknown) => {
    const found = elements(tree).find(
      ({ type, props }) =>
        type === "input" && !String(props.className).includes("reason-name"),
    );
    assert.ok(found, "the field for a new reason");
    return found;
  };
  const type = (tree: unknown, value: string) =>
    field(tree).props.onChange({ target: { value } });
  const add = (tree: unknown) =>
    elements(tree)
      .find(({ type }) => type === "form")
      ?.props.onSubmit({ preventDefault: () => {} });
  const foot = (tree: unknown) => one(tree, "SettingsFoot").props;

  it("guards a name that is typed and not added yet", async () => {
    const { tree } = await open();
    tree();
    assert.equal(told.at(-1), false);
    type(tree(), "Waiting for the crane");
    tree();
    assert.equal(told.at(-1), true, "leaving the page asks first");
    // It is no change to the list yet, so there is nothing to save.
    assert.equal(foot(tree()).dirty, false);
    type(tree(), "  ");
    tree();
    assert.equal(told.at(-1), false);
  });

  it("takes no edit and no second send while it saves", async () => {
    const { tree, saves } = await open();
    type(tree(), "Waiting for the crane");
    add(tree());
    type(tree(), "Lift booked");
    assert.equal(foot(tree()).dirty, true);
    foot(tree()).onSave();
    assert.equal(foot(tree()).saving, true);
    foot(tree()).onSave();
    assert.equal(saves.length, 1);

    // The name typed meanwhile stays, in a field that is locked with the rest.
    assert.equal(field(tree()).props.value, "Lift booked");
    const controls = elements(tree()).filter(
      (element) =>
        (element.type === "button" || element.type === "input") &&
        !nameOf(element).includes("SettingsFoot"),
    );
    assert.ok(controls.length > 20, `${controls.length} controls`);
    for (const { props } of controls)
      assert.equal(props.disabled, true, props["aria-label"] ?? props.type);
    assert.equal(one(tree(), "RadioGroup").props.isDisabled, true);
  });

  it("asks for an open name to be finished before the list is saved", async () => {
    const { tree } = await open();
    const rename = elements(tree()).find(
      ({ props }) => props.className === "ai-text-button",
    );
    rename?.props.onClick();
    const { blocked } = foot(tree());
    assert.match(blocked, /name/);
    button(tree(), "Cancel").props.onClick();
    assert.equal(foot(tree()).blocked, undefined);
  });

  it("says a save that failed in the foot and keeps the change", async () => {
    const { tree } = await open({
      api: {
        holdReasons: async () => ({ ok: true, value: view }),
        saveHoldReasons: async () => ({
          ok: false,
          error: { error: "server_error" },
        }),
      },
    });
    type(tree(), "Waiting for the crane");
    add(tree());
    foot(tree()).onSave();
    await land();
    const after = foot(tree());
    assert.equal(after.saving, false);
    assert.equal(after.dirty, true);
    assert.ok(after.failed);
    assert.equal(after.wrong, undefined);
  });

  it("doesn't call a problem in the list a save that failed", async () => {
    const { tree } = await open({
      api: {
        holdReasons: async () => ({ ok: true, value: view }),
        saveHoldReasons: async () => ({
          ok: false,
          error: { error: "server_error" },
        }),
      },
    });
    type(tree(), "Waiting for the crane");
    add(tree());
    foot(tree()).onSave();
    await land();
    assert.equal(footView(foot(tree()) as FootState)?.primary, "retry");
    // The same name twice is put right in the list. It was never sent.
    type(tree(), "Waiting for the crane");
    add(tree());
    foot(tree()).onSave();
    const after = footView(foot(tree()) as FootState);
    assert.match(after?.note?.text ?? "", /same name/);
    assert.equal(after?.note?.title, undefined);
    assert.equal(after?.primary, "save");
  });
});

// Two pages keep a list of names and check its version when it is saved.
for (const list of [
  {
    page: "Hold reasons",
    type: HoldReasonsPage,
    api: (save: () => unknown) => ({
      holdReasons: async () => ({
        ok: true,
        value: { ...defaultHoldReasons, used: {} },
      }),
      saveHoldReasons: async () => save(),
    }),
    changed: "hold_reasons_changed",
  },
  {
    page: "Close-out",
    type: CloseOutSettingsPage,
    api: (save: () => unknown) => ({
      closeOutSetting: async () => ({
        ok: true,
        value: defaultCloseOutSetting,
      }),
      saveCloseOutSetting: async () => save(),
    }),
    changed: "closeout_setting_changed",
  },
])
  describe(`${list.page} that someone else changed`, () => {
    const land = () => new Promise((done) => setImmediate(done));
    let told: boolean[];
    before(() => {
      Object.assign(globalThis, {
        document: { getElementById: () => null, activeElement: null },
      });
    });
    afterEach(unmountAll);

    const adds = (tree: unknown) => {
      const form = elements(tree).find(({ props }) =>
        /reason-add$/.test(props.className ?? ""),
      );
      const field = elements(form).find(({ type }) => type === "input");
      assert.ok(form && field, "the field for a new name");
      return {
        value: field.props.value as string,
        type: (value: string) => field.props.onChange({ target: { value } }),
        send: () => form.props.onSubmit({ preventDefault: () => {} }),
      };
    };
    const foot = (tree: unknown) => one(tree, "SettingsFoot").props;
    const says = (tree: unknown) => footView(foot(tree) as FootState);
    const rows = (tree: unknown) =>
      elements(tree).filter(({ props }) =>
        /^reason-row/.test(props.className ?? ""),
      ).length;
    /** A page whose first save was refused, with one name typed after it. */
    const clash = async (typed = "") => {
      told = [];
      let saves = 0;
      const { tree } = mount(list.type as Drawn["type"], {
        session: sampleSession,
        organisation: "Northfield Foods",
        api: list.api(() => {
          saves++;
          return { ok: false, error: { error: list.changed } };
        }),
        online: true,
        layout: "wide",
        notify: () => {},
        nav: {},
        onDirty: (dirty: boolean) => told.push(dirty),
        onRefused: () => {},
      });
      tree();
      await land();
      const before = rows(tree());
      adds(tree()).type("Waiting for the crane");
      adds(tree()).send();
      if (typed) adds(tree()).type(typed);
      foot(tree()).onSave();
      await land();
      return { tree, before, saves: () => saves };
    };
    const reload = (tree: unknown) =>
      elements(foot(tree).children).find(({ type }) => type === "button");

    it("still guards a typed name once the list is read again", async () => {
      const { tree } = await clash("Lift booked");
      reload(tree())?.props.onClick();
      tree();
      await land();
      assert.equal(adds(tree()).value, "Lift booked");
      assert.equal(says(tree()), null, "the list itself has no change");
      assert.equal(told.at(-1), true, "leaving the page still asks");
    });

    it("keeps the way to reload when the change is dropped", async () => {
      const { tree, before, saves } = await clash();
      const said = says(tree())?.note?.text;
      assert.ok(said);
      foot(tree()).onDiscard();
      assert.equal(rows(tree()), before, "the change is gone");
      const after = says(tree());
      assert.equal(after?.note?.text, said);
      assert.ok(reload(tree()));
      assert.equal(after?.canSave, false, "it would be refused again");
      assert.equal(after?.canDiscard, false, "nothing is left to drop");
      foot(tree()).onSave();
      assert.equal(saves(), 1);

      reload(tree())?.props.onClick();
      tree();
      await land();
      assert.equal(says(tree()), null);
    });

    it("keeps it through the next edit too", async () => {
      const { tree } = await clash();
      const said = says(tree())?.note?.text;
      adds(tree()).type("Lift booked");
      adds(tree()).send();
      assert.equal(says(tree())?.note?.text, said);
      assert.ok(reload(tree()));
      assert.equal(says(tree())?.canDiscard, true);
    });
  });

describe("Notifications that someone else changed", () => {
  const land = () => new Promise((done) => setImmediate(done));
  const had = { window: globalThis.window, fetch: globalThis.fetch };
  afterEach(() => {
    unmountAll();
    Object.assign(globalThis, had);
  });
  const settings = (version: number, urgent: boolean) => ({
    site_id: "s1",
    version,
    mail: false,
    push_mode: "off",
    events: [],
    quiet: null,
    any_hour_urgent: urgent,
    crews: [],
    now: { quiet: null, until: null, held: 0 },
  });
  const urgent = (tree: unknown) => {
    const found = elements(tree).find(
      (element) =>
        nameOf(element) === "AiSwitch" && /any hour/.test(element.props.label),
    );
    assert.ok(found, "the settings are on the page");
    return found.props;
  };
  const foot = (tree: unknown) => one(tree, "SettingsFoot").props;
  const says = (tree: unknown) => footView(foot(tree) as FootState);
  const reload = (tree: unknown) =>
    elements(foot(tree).children).find((e) => nameOf(e) === "TryAgain");
  /** A change that was refused, on a page that lost its connection since. */
  const clashOffline = async () => {
    let saved = settings(3, false);
    Object.assign(globalThis, {
      window: {
        addEventListener() {},
        removeEventListener() {},
        setInterval: () => 0,
        clearInterval() {},
      },
      fetch: async (_: string, { method }: { method: string }) => {
        const refused = method === "PUT";
        if (refused) saved = settings(4, true);
        return {
          ok: !refused,
          status: refused ? 409 : 200,
          json: async () =>
            refused ? { error: "notification_settings_changed" } : saved,
        };
      },
    });
    const props = {
      mode: "mine",
      siteId: "s1",
      siteName: "Dallas Plant 02",
      timeZone: "America/Chicago",
      online: true,
      onBack: () => {},
      onSessionChanged: () => {},
      onDirty: () => {},
    };
    const { tree, update } = mount(
      NotificationSettingsPage as Drawn["type"],
      props,
    );
    tree();
    await land();
    urgent(tree()).onChange(true);
    foot(tree()).onSave();
    await land();
    assert.match(says(tree())?.note?.text ?? "", /changed on another device/);
    update({ ...props, online: false });
    return { tree, connect: () => update(props) };
  };

  it("keeps the settings when the change is dropped with no connection", async () => {
    const { tree, connect } = await clashOffline();
    assert.equal(says(tree())?.canDiscard, true);
    foot(tree()).onDiscard();
    assert.equal(urgent(tree()).checked, false, "what was read last");

    connect();
    tree();
    await land();
    assert.equal(urgent(tree()).checked, false, "it isn't read unasked");
    const after = says(tree());
    assert.match(after?.note?.text ?? "", /changed on another device/);
    assert.equal(after?.canSave, false, "it would be refused again");
    reload(tree())?.props.onClick();
    tree();
    await land();
    assert.equal(urgent(tree()).checked, true);
    assert.equal(says(tree()), null);
  });
});

describe("Mail service", () => {
  const land = () => new Promise((done) => setImmediate(done));
  const had = { window: globalThis.window };
  afterEach(() => {
    unmountAll();
    Object.assign(globalThis, had);
  });

  it("sends its form, so Enter in a field saves it", async () => {
    Object.assign(globalThis, {
      window: { addEventListener() {}, removeEventListener() {} },
    });
    const saves: Props[] = [];
    const settings = {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      username: "mailer",
      from_name: "Sample Maintenance",
      from_address: "maintenance@example.test",
    };
    const { tree } = mount(MailServicePage as Drawn["type"], {
      session: sampleSession,
      organisation: "Northfield Foods",
      api: {
        read: async () => ({
          ok: true,
          value: {
            status: "on",
            recipient: "admin@example.test",
            settings,
            password_saved: true,
            lastSentAt: null,
            lastFailure: null,
          },
        }),
        save: (_: string, body: Props) => {
          saves.push(body);
          return new Promise(() => {});
        },
      },
      timeZone: "America/Chicago",
      online: true,
      layout: "wide",
      notify: () => {},
      nav: {},
      onStatus: () => {},
      onDirty: () => {},
      onSignedOut: () => {},
      onRefused: () => {},
    });
    tree();
    await land();
    const form = () => one(tree(), "form");
    const enter = () => form().props.onSubmit({ preventDefault: () => {} });
    assert.equal(one(tree(), "SettingsFoot").props.form, form().props.id);
    enter();
    assert.equal(saves.length, 0, "nothing changed yet");

    const host = elements(form())
      .filter((element) => nameOf(element) === "MailRow")
      .flatMap(({ props }) => elements(props.children({ id: "field" })))
      .find(({ props }) => props.value === settings.host);
    host?.props.onChange({ target: { value: "mail.example.test" } });
    enter();
    assert.deepEqual(
      saves.map((body) => body.host),
      ["mail.example.test"],
    );
  });
});
