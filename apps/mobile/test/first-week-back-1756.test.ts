import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { FirstWeek } from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import ts from "typescript";
import type { FirstWeekStore } from "../src/first-week/store.ts";
import { onJobLayer, sameLayer } from "../src/work-orders/job-layer.ts";
import { platforms } from "./draw-part.ts";
import { hum, open, SERVER, week } from "./first-week-samples-1517.ts";
import { openForm } from "./form-exits-1363.ts";
import { list } from "./phone-people-sites-1361-samples.ts";
import type { opened } from "./phone-settings-1361-draw.ts";
import type { Drawn } from "./render-bar.ts";

// Back from a screen that a first-week step opened names where it goes
// (#1756). The shell, both screens and SignedIn's lines between them are the
// shipped ones.

const nothing = () => null;
const within = ({ children }: { children?: unknown }) => children ?? null;
const site = {
  id: "s-1",
  code: "D02",
  name: "Riverside Plant",
  time_zone: "UTC",
};
const WEEK = "Your first week";
const PEOPLE = "Invite your people";
const PMS = "Review and switch on your PMs";
type Screen = ReturnType<typeof opened>;

const pms = {
  siteId: site.id,
  siteName: site.name,
  timeZone: "UTC",
  today: "2026-12-30",
  held: true,
  online: true,
  failed: false,
  facts: {
    nodes: [],
    outcomes: [],
    orders: [],
    assets: [],
    siteShare: 0.1,
    meters: new Map(),
    today: "2026-12-30",
  },
  routes: [],
  may: { build: true, skip: true, apply: true, editTolerance: false },
  crews: [],
  subTypes: [],
  api: {},
  drafts: {},
  partsApi: {},
  me: "Priya Nair",
  reads: { get: nothing, put: nothing },
  audit: null,
  refresh: nothing,
  meters: { of: () => [] },
};

/** What SignedIn runs to open People & roles from the shell, and to close it. */
function signedIn() {
  const tree = ts.createSourceFile(
    "SignedIn.tsx",
    readFileSync(new URL("../src/SignedIn.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const state = { screen: null as string | null, back: undefined as unknown };
  const names = {
    setScreen: (to: string | null) => {
      state.screen = to;
    },
    setPeopleBack: (to: unknown) => {
      state.back = to;
    },
    setAuditRecord: nothing,
    setAuditAgent: nothing,
  };
  const attribute = (tag: string, name: string) => {
    const find = (node: ts.Node): ts.Expression | undefined =>
      ts.isJsxAttribute(node) &&
      node.name.getText() === name &&
      node.parent.parent.tagName.getText() === tag &&
      node.initializer &&
      ts.isJsxExpression(node.initializer)
        ? node.initializer.expression
        : ts.forEachChild(node, find);
    return find(tree)?.getText();
  };
  const run = (source: string | undefined) => {
    const js = ts
      .transpileModule(`(${source})`, {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
      })
      .outputText.replace(/^"use strict";/, "")
      .trim();
    const now = { ...names, screen: state.screen, peopleBack: state.back };
    return new Function(...Object.keys(now), `return ${js}`)(
      ...Object.values(now),
    );
  };
  return {
    state,
    open: (id: string, back?: string) =>
      run(attribute("PhoneShell", "onOpenScreen"))(id, back),
    people: () => ({
      back: run(attribute("PeopleScreen", "back")),
      onClose: () => {
        run(attribute("PeopleScreen", "onClose"))();
        // Effects run once the screen has changed.
        const find = (node: ts.Node): ts.Expression | undefined =>
          ts.isCallExpression(node) &&
          node.expression.getText() === "useEffect" &&
          node.arguments[0]?.getText().includes("setPeopleBack(")
            ? node.arguments[0]
            : ts.forEachChild(node, find);
        const effect = find(tree);
        if (effect) run(effect.getText())();
      },
    }),
  };
}

/** Widths as a phone would measure them, so an iPhone's Back shows its words. */
const measured = async (draw: () => Drawn | Promise<Drawn>) => {
  for (let turn = 0; turn < 4; turn += 1) {
    const { parts } = await draw();
    const copies = parts.filter(
      (part) => part.props.accessibilityElementsHidden,
    );
    for (const { path, type, props } of parts) {
      const layout = props.onLayout as ((event: object) => void) | undefined;
      const copy = copies.some((part) => path.startsWith(part.path));
      const width =
        type === "HumText"
          ? [props.children].flat().join("").length * 8
          : copy
            ? 44
            : 390;
      layout?.({ nativeEvent: { layout: { x: 0, y: 0, height: 44, width } } });
    }
  }
  return draw();
};
/** The way back in front: what it says aloud, and what it shows on an iPhone. */
const backOf = (drawn: Drawn) => {
  const at = drawn.parts.findLast(
    (part) =>
      typeof part.props.label === "string" &&
      part.props.label.startsWith("Back to ") &&
      typeof part.props.onPress === "function" &&
      typeof part.type === "string",
  );
  assert.ok(at, "there is a way back");
  const shown = drawn.parts
    .filter((part) => part.path.startsWith(`${at.path}`) && part !== at)
    .filter((part) => part.type === "HumText")
    .map((part) => [part.props.children].flat().join(""));
  return {
    spoken: at.props.label as string,
    shown,
    press: at.props.onPress as () => void,
  };
};
const named = (platform: NativePlatform, to: string) => ({
  spoken: `Back to ${to}`,
  // Android's is an arrow with no words.
  shown: platform === "ios" ? [to] : [],
});

async function shell(platform: NativePlatform, first: FirstWeek) {
  const app = open(hum({ ...first, site_id: site.id }));
  await app.sync();
  const store: FirstWeekStore = app.store;
  const signed = signedIn();
  const { screen } = await openForm(
    {
      file: "shell/PhoneShell.tsx",
      name: "Frame",
      change: async () => {},
      body: "",
      props: () => ({
        session: {
          sites: [site],
          currentSiteCode: site.code,
          rolesAt: { [site.code]: ["Admin"] },
          person: { id: "p-1", name: "Priya Nair" },
          guest: null,
        },
        locations: {
          nodes: [],
          assets: [],
          types: [],
          events: [],
          loading: false,
          edit: null,
          editAsset: null,
          commandAsset: null,
          nameOf: () => "",
          review: nothing,
          clashes: () => [],
          audit: null,
          mayMove: false,
          mayRetire: false,
          mayScore: false,
          personName: "Priya Nair",
          timeZone: "UTC",
          labels: { print: () => signed.open("labels") },
        },
        onAssetsVisible: nothing,
        onSignOut: nothing,
        onRetrySync: nothing,
        onSiteChange: nothing,
        onOpenScreen: signed.open,
        accessibilityHidden: false,
        firstWeek: { store, server: SERVER },
        inbox: {
          data: {
            documentNotes: [],
            items: [],
            review: [],
            sent: [],
            needsReview: 0,
            discardOnly: false,
          },
          deviceId: "d-1",
          nameOf: nothing,
          actions: {},
        },
        pms,
      }),
      names: {
        ...Object.fromEntries(
          [
            "RoleTodayScreen",
            "TodayScreen",
            "HomePanels",
            "SiteSheet",
            "AssetsTab",
            "HeaderBar",
            "AskHumPanel",
            "SvgXml",
          ].map((name) => [name, nothing]),
        ),
        __DEV__: false,
        PurchaseHarness: { current: null },
        onJobLayer,
        sameLayer,
        useJobLeft: () => false,
        PurchaseOrderLinkContext: { Provider: within },
        RecordCovered: { current: false, Provider: within },
        PushIn: within,
        BarInPlaceOfTabs: { current: nothing, Provider: within },
        RevealField: { current: nothing, Provider: within },
        useFirstWeekState: (from: FirstWeekStore | null) =>
          from?.state() ?? null,
        AppState: {
          currentState: "active",
          addEventListener: () => ({ remove: nothing }),
        },
        useContext: (context: unknown) => {
          if (context === "reveal") return nothing;
          if (context === "scale") return undefined;
          return typeof context === "object" && context && "current" in context
            ? context.current
            : {};
        },
        useShellStatus: () => ({
          sync: { kind: "synced", ago: "just-now" },
          connection: "online",
          syncError: null,
        }),
      },
    },
    { platform },
  );
  const press = async (words: string) => {
    const line = screen
      .says()
      .findLast(
        (said) =>
          said.startsWith(`[${words}`) ||
          (said.startsWith(`[Step`) && said.includes(words)),
      );
    assert.ok(line, `no ${words} in ${screen.says().join(" | ")}`);
    await screen.tap(line.replace(/^\[|\].*$/g, ""));
  };
  return {
    signed,
    screen: screen as Screen,
    press,
    sixShow: () =>
      screen.says().some((said) => said.startsWith("[Step 6 of 6")),
  };
}

type Phone = Awaited<ReturnType<typeof shell>>;

const skipped = { skipped: true } as const;
const onPeople = week({ data: skipped, labels: skipped });
const onPms = week({ data: skipped, labels: skipped, people: skipped });

for (const platform of platforms) {
  /** Opens People & roles as `from` does, reads its Back and presses it. */
  const visitPeople = async (from: Phone) => {
    assert.equal(from.signed.state.screen, "people");
    const people = list({ platform }, { props: from.signed.people() });
    const back = backOf(await measured(() => people.show()));
    people.unmount();
    back.press();
    assert.equal(from.signed.state.screen, null, "Back closes it");
    return { spoken: back.spoken, shown: back.shown };
  };
  /** The same for the PMs, which the shell draws. */
  const visitPms = async ({ screen }: Phone) => {
    assert.ok(screen.says().includes("# PMs"), "the PMs are open");
    const back = backOf(await measured(() => screen.drawn()));
    back.press();
    assert.ok(!screen.says().includes("# PMs"), "Back closes them");
    return { spoken: back.spoken, shown: back.shown };
  };

  describe(`Back from a first-week step on ${platform} (#1756)`, () => {
    for (const [what, step, visit] of [
      ["People & roles", PEOPLE, visitPeople],
      ["the PMs", PMS, visitPms],
    ] as const) {
      it(`from ${what} names the page of all six, and goes there`, async () => {
        const phone = await shell(platform, onPeople);
        await phone.press("See all six steps");
        await phone.press(step);
        assert.deepEqual(await visit(phone), named(platform, WEEK));
        assert.ok(phone.sixShow(), "the page of all six is back");
      });

      it(`from ${what} names Home when its card opened it`, async () => {
        const list = step === PEOPLE ? onPeople : onPms;
        const phone = await shell(platform, list);
        await phone.press(step === PEOPLE ? "Invite people" : "Review 12 PMs");
        assert.deepEqual(await visit(phone), named(platform, "Home"));
        assert.ok(!phone.sixShow());
        assert.ok(phone.screen.says().includes("[See all six steps]"));
      });
    }

    const fromMore = async (phone: Phone) => {
      await phone.press("More");
      await phone.press("People & roles");
      assert.deepEqual(await visitPeople(phone), named(platform, "Manage"));
      await phone.press("PMs");
      assert.deepEqual(await visitPms(phone), named(platform, "More"));
    };

    it("still says Manage and More for the same screens opened from More", async () => {
      await fromMore(await shell(platform, onPeople));
    });

    it("says each entry's own name when one follows the other", async () => {
      const phone = await shell(platform, onPeople);
      await fromMore(phone);
      await phone.press(WEEK);
      await phone.press(PEOPLE);
      assert.deepEqual(await visitPeople(phone), named(platform, WEEK));
      await phone.press(PMS);
      assert.deepEqual(await visitPms(phone), named(platform, WEEK));
      backOf(phone.screen.drawn()).press();
      await fromMore(phone);
    });

    it("forgets the step once People & roles closes", async () => {
      const phone = await shell(platform, onPeople);
      await phone.press("See all six steps");
      await phone.press(PEOPLE);
      await visitPeople(phone);
      // A person opened from the audit trail, not from the list.
      phone.signed.state.screen = "people";
      assert.deepEqual(await visitPeople(phone), named(platform, "Manage"));
    });

    it("has no Back that names a page on the other four steps", async () => {
      for (const [step, opens] of [
        ["Bring in your data", "[More] chosen"],
        ["Print QR labels", null],
        ["Close a work order from a phone", "[Work] chosen"],
        ["Look at your first report", "# Reports"],
      ] as const) {
        const phone = await shell(platform, onPeople);
        await phone.press("See all six steps");
        await phone.press(step);
        const said = phone.screen.says();
        if (opens === null) {
          // Its window has a close button, over the page of all six.
          assert.equal(phone.signed.state.screen, "labels");
          assert.ok(phone.sixShow());
          continue;
        }
        assert.ok(said.includes(opens), `${step} opens ${said.join(" | ")}`);
        assert.ok(!said.some((line) => line.startsWith("[Back")), step);
      }
    });
  });
}
