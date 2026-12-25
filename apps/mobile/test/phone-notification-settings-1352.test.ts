import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import * as layout from "../src/shell/layout.ts";
import * as states from "../src/shell/states-model.ts";
import { noConnection } from "../src/sites/copy.ts";
import {
  followKeyboardTop,
  formSheetKeyboardInset,
} from "../src/work-orders/close-out-draft-model.ts";
import { type Look, platforms, schemes, stage } from "./draw-part.ts";
import { phone } from "./inbox-1352.ts";
import {
  all,
  button,
  fieldNamed,
  inside,
  isTarget,
  looks,
  pressable,
  readable,
  screen,
  tap,
  texts,
  words,
  write,
} from "./inbox-screen.ts";
import { h } from "./render-bar.ts";
import { flat, frame, type Style } from "./yoga-style.ts";

// Settings › Notifications of #1352, drawn from its shipped source: each
// setting is a row with the phone's own switch.

const copy = session.notificationSettingsCopy;
// The page asks again now and then; no test waits for that.
mock.timers.enable({ apis: ["setInterval"] });

const settings = (over: object = {}) =>
  ({
    version: 1,
    site_id: "s1",
    mail: true,
    push_mode: "sealed",
    events: [
      { kind: "work_assigned", site_push: true, site_email: false },
      { kind: "work_due", site_push: true, site_email: true },
    ].map((event) => ({
      ...event,
      inbox: true,
      push: event.site_push,
      email: event.site_email,
    })),
    quiet: null,
    any_hour_urgent: true,
    crews: [
      {
        id: "k1",
        name: "Day crew",
        shift: { name: "Days", start_time: "06:00", end_time: "14:00" },
      },
      { id: "k2", name: "Spare crew", shift: null },
    ],
    now: { quiet: null, until: null, held: 0 },
    ...over,
  }) as unknown as session.MyNotificationSettings;

type Answer = { kind: string; [key: string]: unknown };

function open(
  {
    view = settings(),
    answer = () => ({ kind: "ok", value: view }),
    keyboardAt = null,
    ...props
  }: {
    /** Where an iPhone's keyboard starts, from the top of an 800 window. */
    keyboardAt?: number | null;
    view?: session.MyNotificationSettings;
    answer?: (init: { method: string; body?: unknown }) => Answer | null;
    [key: string]: unknown;
  } = {},
  look: Look = {},
) {
  const sent: unknown[] = [];
  const asked: unknown[][] = [];
  const staged = stage(
    "inbox/NotificationSettingsScreen.tsx",
    "NotificationSettingsScreen",
    {
      ...look,
      extra: {
        ...phone,
        ...layout,
        ...states,
        noConnection,
        words: copy,
        spokenText: (said: unknown) => said,
        refreshMs: 30_000,
        useBack: () => {},
        followKeyboardTop,
        formSheetKeyboardInset,
        Keyboard: {
          metrics: () => keyboardAt && { screenY: keyboardAt },
          addListener: () => ({ remove: () => {} }),
        },
        KeyboardAvoidingView: (p: { style: object; children: unknown }) =>
          h("View", { style: p.style, children: p.children }),
        // The page fills the screen.
        StyleSheet: { absoluteFill: { width: 390 }, hairlineWidth: 0.5 },
        // An answer is there at once; null is one still on its way.
        apiCaller:
          () => (_: string, init: { method: string; body?: unknown }) => ({
            // biome-ignore lint/suspicious/noThenProperty: a promise already kept
            then: (done: (answer: unknown) => void) => {
              if (init.method === "PUT") sent.push(init.body);
              const got = answer(init);
              if (got) done(got);
            },
          }),
        Alert: { alert: (...given: unknown[]) => void asked.push(given) },
        ScreenBar: (p: { title: string; back: object }) =>
          h("View", {
            children: h("Press", {
              ...p.back,
              style: { width: 48, height: 48 },
            }),
          }),
        PinnedBarScope: (p: {
          bar: unknown;
          children: (clearance: null) => unknown;
        }) => h("View", { children: [p.children(null), p.bar] }),
        PinnedActionBar: (p: { children: unknown }) =>
          h("View", { children: p.children }),
      },
      more: [
        "auth/ui.tsx",
        "asset-types/ui.tsx",
        "shell/states.tsx",
        "sites/ui.tsx",
        "shell/keyboard-room.tsx",
      ],
    },
  );
  const given = {
    server: "",
    token: "",
    siteId: "s1",
    timeZone: "UTC",
    online: true,
    returnLabel: "Settings",
    onClose: () => {},
    onLost: () => {},
    ...props,
  };
  return {
    sent,
    asked,
    show: (over: object = {}) => {
      staged({ ...given, ...over });
      return staged({ ...given, ...over });
    },
  };
}
const flip = (
  drawn: ReturnType<ReturnType<typeof open>["show"]>,
  name: string,
  on: boolean,
) => {
  const found = all(drawn, "Switch").find(
    (p) => p.props.accessibilityLabel === name,
  );
  assert.ok(found, `no switch ${name}`);
  (found.props.onValueChange as (on: boolean) => void)(on);
};
/** The answer to a save is in. */
const answered = () => new Promise((done) => setImmediate(done));
const from = (lines: string[], first: string) =>
  lines.slice(lines.indexOf(first));

const events = [
  "Inbox is always on",
  "Work assigned to me or my crew",
  "Push",
  "[Push for Work assigned to me or my crew, on]",
  "Email",
  "[Email for Work assigned to me or my crew]",
  "My work is due today or overdue",
  "Push",
  "[Push for My work is due today or overdue, on]",
  "Email",
  "[Email for My work is due today or overdue, on]",
];
const top = ["[Settings]", "[Events, on]", "[Quiet hours]", "<Find an event>"];

describe("the notification settings on a phone", () => {
  it("ends the page and its Save at an iPhone keyboard's top (#1363)", () => {
    const room = (keyboardAt: number | null) => {
      const { show } = open({ keyboardAt }, { platform: "ios" });
      flip(show(), "Push for My work is due today or overdue", false);
      const drawn = show();
      const save = button(drawn, copy.save);
      return drawn.parts
        .filter((p) => save.path.startsWith(p.path))
        .map(
          (p) =>
            flat(...([p.props.style].flat(9) as object[] as Style[]))
              .paddingBottom,
        )
        .find((under) => under !== undefined);
    };
    assert.equal(room(464), 336);
    assert.equal(room(null), 0);
  });

  it("lists each event with a named switch for push and email", () => {
    for (const platform of platforms)
      assert.deepEqual(screen(open({}, { platform }).show()), [
        ...top,
        ...events,
        ...(platform === "android" ? [copy.androidForceStop] : []),
      ]);
  });

  it("leaves out the channels this server doesn't send", () => {
    const noMail = screen(open({ view: settings({ mail: false }) }).show());
    assert.ok(noMail.includes(copy.noMail));
    assert.ok(!noMail.some((line) => /Email for/.test(line)));
    // With neither, each event still says where it goes.
    const only = screen(
      open({ view: settings({ mail: false, push_mode: "off" }) }).show(),
    );
    assert.deepEqual(from(only, "Inbox is always on"), [
      "Inbox is always on",
      "Work assigned to me or my crew",
      "My work is due today or overdue",
      copy.noMail,
    ]);
    assert.ok(only.includes(copy.pushOff));
  });

  it("finds an event by its name and says when there is none", () => {
    const { show } = open();
    write(fieldNamed(show(), copy.find), "overdue");
    assert.ok(!screen(show()).includes("Work assigned to me or my crew"));
    assert.ok(
      screen(show()).includes("[Push for My work is due today or overdue, on]"),
    );
    write(fieldNamed(show(), copy.find), "xyz");
    assert.deepEqual(from(screen(show()), "Inbox is always on"), [
      "Inbox is always on",
      copy.empty,
    ]);
  });

  it("offers the way back to the site's choice under a changed switch, then saves", async () => {
    const { sent, show } = open();
    assert.ok(!screen(show()).includes(`[${copy.save}]`));
    flip(show(), "Push for My work is due today or overdue", false);
    assert.deepEqual(from(screen(show()), "My work is due today or overdue"), [
      "My work is due today or overdue",
      "Push",
      "[Push for My work is due today or overdue]",
      "[Use site Push · On for My work is due today or overdue]",
      "Email",
      "[Email for My work is due today or overdue, on]",
      "[Reset to site defaults]",
      "[Save changes]",
    ]);
    tap(button(show(), "Save changes"));
    await answered();
    assert.deepEqual(sent, [
      {
        version: 1,
        choices: { work_due: { push: false } },
        quiet: null,
        any_hour_urgent: true,
      },
    ]);
    assert.ok(screen(show()).includes(copy.saved));

    flip(show(), "Email for My work is due today or overdue", false);
    tap(
      button(show(), "Use site Email · On for My work is due today or overdue"),
    );
    assert.ok(!screen(show()).includes("[Save changes]"));
    flip(show(), "Push for Work assigned to me or my crew", false);
    tap(button(show(), "Reset to site defaults"));
    assert.ok(
      screen(show()).includes("[Push for Work assigned to me or my crew, on]"),
    );
  });

  it("sets quiet hours in rows, with the hours below their own switch", () => {
    const { show } = open();
    tap(button(show(), "Quiet hours"));
    const off = [
      "Off shift: no pushes",
      "Day crew · Days · 06:00–14:00",
      "Spare crew · No shift set",
      "My own quiet hours",
      "[My own quiet hours]",
      copy.urgent,
      `[${copy.urgent}, on]`,
      session.notificationQuietLine(settings(), "UTC"),
    ];
    assert.deepEqual(from(screen(show()), "Off shift: no pushes"), off);
    flip(show(), "My own quiet hours", true);
    const lines = screen(show());
    assert.ok(lines.includes("<From: 22:00>") && lines.includes("<To: 06:00>"));
    assert.ok(lines.some((line) => line.startsWith("Time zone: ")));
    assert.ok(!lines.includes(copy.invalidHours));
    // Two times that don't make sense are said in words with a sign, and
    // can't be saved.
    write(fieldNamed(show(), "To"), "6");
    const wrong = show();
    const said = from(screen(wrong), "<To: 6>");
    assert.ok(said.includes(copy.invalidHours), said.join("\n"));
    assert.ok(said.includes("[Save changes, off]"));
    assert.ok(all(wrong, "Icon").some((p) => p.props.name === "alert"));
    const none = open({ view: settings({ crews: [] }) });
    tap(button(none.show(), "Quiet hours"));
    assert.ok(screen(none.show()).includes(copy.noCrew));
  });

  it("locks every setting without a signal, while it saves and with no access", async () => {
    const locked = (show: ReturnType<typeof open>["show"], over = {}) => {
      const drawn = show(over);
      const switches = all(drawn, "Switch");
      assert.ok(switches.length > 0);
      for (const part of switches)
        assert.equal(part.props.disabled, true, screen(drawn).join("\n"));
      return screen(drawn);
    };
    const first = open();
    first.show();
    assert.ok(
      locked(first.show, { online: false }).join("\n").includes(copy.offline),
    );
    let refused: Answer | null = null;
    const second = open({
      answer: ({ method }) =>
        method === "GET" ? { kind: "ok", value: settings() } : refused,
    });
    flip(second.show(), "Push for My work is due today or overdue", false);
    tap(button(second.show(), "Save changes"));
    await answered();
    locked(second.show);
    for (const [error, sentence] of [
      ["notification_settings_changed", copy.changed],
      ["not_found", copy.noAccess],
    ]) {
      refused = { kind: "refused", error: { error } };
      const third = open({
        answer: ({ method }) =>
          method === "GET" ? { kind: "ok", value: settings() } : refused,
      });
      flip(third.show(), "Push for My work is due today or overdue", false);
      tap(button(third.show(), "Save changes"));
      await answered();
      assert.ok(
        locked(third.show)
          .join("\n")
          .includes(sentence as string),
      );
    }
  });

  it("keeps what was chosen when a save fails, and asks before it is left", async () => {
    const { asked, show } = open({
      answer: ({ method }) =>
        method === "GET"
          ? { kind: "ok", value: settings() }
          : { kind: "unreachable" },
    });
    flip(show(), "Push for My work is due today or overdue", false);
    tap(button(show(), "Save changes"));
    await answered();
    const lines = screen(show());
    assert.ok(lines.join("\n").includes(copy.saveFailed));
    assert.ok(lines.includes("[Push for My work is due today or overdue]"));
    tap(button(show(), "Settings"));
    assert.equal(asked[0]?.[0], copy.leave);
  });

  it("says that it is loading, and that it couldn't", () => {
    const waiting = open({ answer: () => null }).show();
    assert.ok(
      waiting.parts.some((p) => p.props.accessibilityLabel === copy.loading),
    );
    assert.equal(all(waiting, "Switch").length, 0);
    const failed = screen(
      open({ answer: () => ({ kind: "unreachable" }) }).show(),
    );
    assert.ok(failed.join("\n").includes(copy.loadFailed));
    assert.ok(failed.includes(`[${copy.retry}]`));
  });

  it("gives every row its full height and every word its room and contrast", () => {
    for (const look of looks)
      for (const panel of ["Events", "Quiet hours"]) {
        const { show } = open({}, look);
        tap(button(show(), panel));
        if (panel === "Events")
          flip(show(), "Push for My work is due today or overdue", false);
        else flip(show(), "My own quiet hours", true);
        const drawn = show();
        const least = look.platform === "ios" ? 44 : 48;
        for (const part of all(drawn, "Switch")) {
          const row = drawn.parts
            .filter((p) => p.path !== part.path && part.path.startsWith(p.path))
            .sort((a, b) => b.path.length - a.path.length)[0];
          assert.ok(row && frame(row.node).height >= least - 0.01);
        }
        for (const part of pressable(drawn))
          if (!["Events", "Quiet hours"].includes(String(part.props.label)))
            isTarget(part, look.platform);
        inside(drawn);
        const colors = humTheme[look.scheme];
        for (const part of texts(drawn))
          if (part.props.color !== colors.ctaPrimaryFg)
            readable(part.props.color, [colors.surface, colors.canvas]);
      }
  });

  it("opens from Settings as a row with its icon", () => {
    for (const platform of platforms)
      for (const scheme of schemes) {
        const opened: string[] = [];
        const menu = (props: object) =>
          stage(
            "inbox/NotificationSettingsScreen.tsx",
            "NotificationSettingsMenu",
            {
              platform,
              scheme,
              extra: {
                ...phone,
                ...layout,
                words: copy,
                useBack: () => {},
                StyleSheet: {
                  absoluteFill: { width: 390 },
                  hairlineWidth: 0.5,
                },
                ScreenBar: () => null,
              },
              more: ["asset-types/ui.tsx"],
            },
          )({
            onOpen: () => opened.push("notifications"),
            onClose: () => {},
            ...props,
          });
        assert.deepEqual(screen(menu({})), ["[Notifications]"]);
        const drawn = menu({ onPurchasing: () => opened.push("purchasing") });
        const rows = ["Purchasing", "Notifications"];
        assert.deepEqual(
          screen(drawn),
          rows.map((row) => `[${row}]`),
        );
        for (const row of rows) {
          isTarget(button(drawn, row), platform);
          tap(button(drawn, row));
        }
        assert.deepEqual(opened, ["purchasing", "notifications"]);
        assert.ok(words(drawn, "Notifications"));
      }
  });
});
