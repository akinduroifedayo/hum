import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme, phoneSizes, phoneType, primitives } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { siteChoices } from "../src/auth/choose-site.ts";
import * as authCopy from "../src/auth/copy.ts";
import * as firstRunForm from "../src/auth/first-run.ts";
import * as authLook from "../src/auth/look.ts";
import { firstName, type Profile } from "../src/auth/profile.ts";
import * as server from "../src/auth/server.ts";
import { labelCopy } from "../src/labels/copy.ts";
import { openedLine } from "../src/labels/lookup.ts";
import { mayHandOff, printOrder } from "../src/labels/print.ts";
import { header } from "../src/shell/copy.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { pinnedBar } from "../src/shell/pinned-bar-surface.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  stage,
  styleOf,
} from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Sign-in, the first run, choosing a site, scanning and labels of #1363,
// drawn from their shipped source: DESIGN.md "Signed-out, report and
// contractor pages" and "Command menu, labels, scanning, documents and the
// audit trail", Phones.

const press = () => {};
const never = () => new Promise<never>(press);

const said = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : el && typeof el === "object" && "props" in el
          ? read((el as { props: { children?: unknown } }).props.children)
          : "";
  return read(part.props.children);
};
const has = (outer: Part, inner: Part) =>
  inner.path !== outer.path && inner.path.startsWith(outer.path);
const typeName = (part: Part) =>
  typeof part.type === "function" ? part.type.name : String(part.type);
const named = (drawn: Drawn, name: string) => {
  const found = drawn.parts.find((p) => typeName(p) === name);
  assert.ok(found, `no ${name}`);
  return found;
};
const pressable = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press");
const button = (drawn: Drawn, label: string) => {
  const found = pressable(drawn).find((p) => p.props.label === label);
  assert.ok(
    found,
    `no button ${label} in ${pressable(drawn)
      .map((p) => p.props.label)
      .join(" | ")}`,
  );
  return found;
};
const tap = (part: Part) => (part.props.onPress as () => unknown)();

const texts = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "HumText");
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => said(p) === text);
  assert.ok(found, `no words ${text} in ${texts(drawn).map(said).join(" | ")}`);
  return found;
};
const icons = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Icon");
/** The closest part round another that a test picks out. */
const around = (drawn: Drawn, inner: Part, is: (part: Part) => boolean) => {
  const found = drawn.parts
    .filter((p) => has(p, inner) && is(p))
    .sort((a, b) => b.path.length - a.path.length)[0];
  assert.ok(found, `nothing round ${said(inner)}`);
  return found;
};
const filled = (part: Part) => styleOf(part).backgroundColor !== undefined;
const right = (box: { x: number; width: number }) => box.x + box.width;
const isTarget = (part: Part, platform: string) => {
  const { width, height } = frame(part.node);
  const least = (platform === "ios" ? 44 : 48) - 0.01;
  assert.ok(
    height >= least && width >= least,
    `${part.props.label} is ${width} by ${height}`,
  );
};
const inside = (drawn: Drawn) => {
  for (const part of texts(drawn)) {
    // Words set out only to be measured aren't on the screen.
    if (part.path.includes("/WordWidths>")) continue;
    const box = frame(part.node);
    assert.ok(
      box.x >= -0.5 && right(box) <= 390.5,
      `${said(part)} is cut: ${box.x} to ${right(box)}`,
    );
  }
};
const readable = (ink: unknown, grounds: unknown[], ratio = 4.5) => {
  for (const ground of grounds) {
    const got = contrastRatio(ink as string, ground as string);
    assert.ok(got >= ratio, `${ink} on ${ground} is ${got.toFixed(2)}`);
  }
};
/** Words set at a size and weight. */
const set = (part: Part, size: string, weight?: string) => {
  const text = part.props.text as Record<string, unknown>;
  assert.equal(`${text.fontSize}/${text.lineHeight}`, size, said(part));
  if (weight) assert.equal(text.fontWeight, weight, said(part));
};
const looks: Required<Pick<Look, "platform" | "scheme" | "fontScale">>[] =
  platforms.flatMap((platform) =>
    schemes.flatMap((scheme) =>
      [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
    ),
  );

/**
 * What a person meets on the screen, top to bottom: words, `[a button]` and
 * `<a field>`, with `on` for the one chosen and `off` for one that does
 * nothing now. What a screen reader is kept from is left out.
 */
function screen(drawn: Drawn): string[] {
  const hidden = drawn.parts.filter(
    (p) =>
      p.props.accessibilityElementsHidden === true ||
      p.props.importantForAccessibility === "no-hide-descendants",
  );
  const shown = drawn.parts.filter(
    (p) => !hidden.some((outer) => outer === p || has(outer, p)),
  );
  const presses = shown.filter((p) => p.type === "Press");
  return shown.flatMap((p) => {
    if (p.type === "Press") {
      const state = (p.props.state ?? {}) as Record<string, unknown>;
      const on = state.selected || state.checked ? ", on" : "";
      const off = state.disabled || !p.props.onPress ? ", off" : "";
      return `[${p.props.label}${on}${off}]`;
    }
    if (typeName(p) === "Switch")
      return `[${p.props.accessibilityLabel}${p.props.value ? ", on" : ""}]`;
    if (typeName(p) === "TextInput") {
      const value = p.props.value ?? p.props.defaultValue;
      return `<${p.props.accessibilityLabel}${value ? `: ${value}` : ""}>`;
    }
    if (p.type !== "HumText" || presses.some((outer) => has(outer, p)))
      return [];
    return said(p);
  });
}

const slot =
  (style: object = {}) =>
  (props: Record<string, unknown>) =>
    h("View", {
      ...props,
      style: [style, props.style],
      children: props.children,
    });
const through = { Provider: (p: { children: unknown }) => p.children };

/** What the screens import that this file has no phone for. */
const phone = {
  ...session,
  ...authCopy,
  ...authLook,
  ...firstRunForm,
  ...server,
  serverCopy: authCopy.server,
  shellCopy: header,
  firstName,
  siteChoices,
  authApi: () => ({ setupState: never, signIn: never, setup: never }),
  t,
  filterOptions,
  pinnedBar,
  markTop: 68,
  FormBusy: through,
  RevealField: through,
  TextScaleOverride: "scale",
  useContext: () => undefined,
  useFormLook: () => authLook.formLook(false),
  useKeyboardShown: () => false,
  useBottomInset: () => 34,
  useBack: press,
  AccessibilityInfo: {
    announceForAccessibility: press,
    setAccessibilityFocus: press,
  },
  Keyboard: { dismiss: press },
  Linking: { openSettings: press },
  HumMarkTile: (p: { size: number }) =>
    h("View", { style: { width: p.size, height: p.size } }),
  Modal: slot({ width: 390, height: 800 }),
  FullScreenTask: slot({ width: 390, height: 800 }),
  Screen: slot(),
  KeyboardAvoidingView: slot(),
  ScrollView: (p: Record<string, unknown>) =>
    h("View", {
      style: p.style,
      children: h("View", {
        style: p.contentContainerStyle,
        children: p.children,
      }),
    }),
  PinnedActionBar: slot({ paddingHorizontal: 16, gap: 12 }),
  PinnedBarScope: (p: {
    bar: unknown;
    children: (clearance: number | null) => unknown;
  }) => h("View", { children: [p.children(null), p.bar] }),
  TextInput: (p: Record<string, unknown>) =>
    h("View", {
      style: p.style,
      children: h("View", { style: { height: 22 } }),
    }),
  Switch: function Switch() {
    return h("View", { style: { width: 51, height: 31 } });
  },
};
Object.defineProperty(phone.TextInput, "name", { value: "TextInput" });

const more = [
  "auth/ui.tsx",
  "asset-types/ui.tsx",
  "shell/LocalList.tsx",
  "shell/SiteSheet.tsx",
];
const at = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
) => stage(file, name, { ...look, more, extra: { ...phone, ...extra } });

// Invented people, sites and records.
const site = (code: string, name: string, role: string) => ({
  id: `site-${code}`,
  code,
  name,
  time_zone: "America/Chicago",
  currency: "USD",
  currency_locked: false,
  roles: [role],
  role,
});
const profile = (sites = 2, siteCode: string | null = null): Profile =>
  ({
    server: "https://hum.example",
    view: {
      person: { id: "p1", name: "Marta Reyes", email: "marta@example.com" },
      organisation: { id: "o1", name: "North River", units: "us" },
      sites: [
        site("NORTH", "North River Packaging", "Technician"),
        site("SOUTH", "South Bay Plant", "Planner"),
        ...Array.from({ length: Math.max(0, sites - 2) }, (_, i) =>
          site(`S${i + 3}`, `Store ${i + 3}`, "Technician"),
        ),
      ],
    },
    siteCode,
    ended: null,
    syncedAt: null,
  }) as unknown as Profile;

type Marked = { kind: string; id: string; name: string; code: string | null };
const pump: Marked = {
  kind: "asset",
  id: "a1",
  name: "Main pump",
  code: "AST-0304",
};
const fan: Marked = {
  kind: "asset",
  id: "a2",
  name: "Roof fan",
  code: "AST-0311",
};
const made: Marked = { kind: "asset", id: "a3", name: "New motor", code: null };

const signInAt = (
  props: Record<string, unknown> = {},
  look: Look = {},
  extra: Record<string, unknown> = {},
) => {
  const show = at("auth/SignInScreen.tsx", "SignInScreen", look, {
    PAUSE_MS: 1,
    ...extra,
  });
  const all = {
    state: {
      kind: "sign-in",
      server: { address: "https://cloud.example", custom: false },
      profile: null,
      email: "",
      notice: null,
    },
    humCloud: "https://cloud.example",
    queued: 0,
    deviceId: async () => "d1",
    dispatch: press,
    onSignedIn: never,
    ...props,
  };
  return () => show(all);
};
const ended = (over: Record<string, unknown> = {}) => ({
  state: { kind: "session-ended", profile: profile(), ...over },
});

const firstRunAt = (step: 0 | 1 | 2, look: Look = {}, connected = true) => {
  const show = at("auth/FirstRunScreen.tsx", "FirstRunScreen", look, {
    useNetworkState: () => ({ isConnected: connected }),
    Picker: () => null,
  });
  return () =>
    show({
      state: {
        kind: "first-run",
        step,
        server: { address: "https://cloud.example", custom: false },
      },
      deviceId: async () => "d1",
      dispatch: press,
      onSignedIn: never,
    });
};

const chooseAt = (who: Profile, look: Look = {}) => {
  const show = at("auth/ChooseSiteScreen.tsx", "ChooseSiteScreen", look);
  return () => show({ profile: who, onChoose: press, onSignOut: press });
};

/** A scanner kept open: what the camera reads, and what comes of it. */
const scanAt = (
  {
    granted = true,
    canAskAgain = true,
    outcome = { outcome: "unknown" },
    matches = [],
    ...props
  }: Record<string, unknown> & { matches?: Marked[] } = {},
  look: Look = {},
) => {
  const show = at("labels/ScanScreen.tsx", "ScanScreen", look, {
    words: labelCopy,
    useCameraPermissions: () => [{ granted, canAskAgain }, press],
    CameraView: function CameraView() {
      return h("View", {});
    },
    StatusBar: () => null,
    Svg: slot(),
    Path: function Path() {
      return h("View", {});
    },
    impactAsync: async () => {},
    ImpactFeedbackStyle: { Light: "light" },
  });
  const all = {
    siteName: "North River Packaging",
    resolve: async () => outcome,
    matches: () => matches.map((record) => ({ site_id: "s1", record })),
    decide: () => ({ outcome: "unknown" }),
    nameOfSite: () => "South Bay Plant",
    opening: null,
    onClearOpening: press,
    onOpen: press,
    onSwitch: press,
    onClose: press,
    ...props,
  };
  return {
    show: () => show(all),
    /** The camera reads a code. */
    read: async () => {
      const camera = named(show(all), "CameraView");
      await (camera.props.onBarcodeScanned as (e: object) => Promise<void>)({
        data: "SKU 4471-22",
      });
      return show(all);
    },
    /** A button is tapped. */
    tap: (label: string) => {
      tap(button(show(all), label));
      return show(all);
    },
    /** `Type code`, then words in its field. */
    type: (text: string) => {
      tap(button(show(all), "Type code"));
      const field = named(show(all), "TextInput");
      (field.props.onChangeText as (text: string) => void)(text);
      return show(all);
    },
  };
};

const printAt = (
  records: Marked[],
  initial: Marked[],
  look: Look = {},
  onPrint: (print?: unknown) => Promise<void> = never,
) => {
  const show = at("labels/PrintScreen.tsx", "PrintScreen", look, {
    words: labelCopy,
    mayHandOff,
    printOrder,
    PhoneLabel: function PhoneLabel(p: { width: number }) {
      return h("View", { style: { width: p.width, height: 90 } });
    },
  });
  const all = {
    records,
    initial,
    units: "us",
    server: "https://hum.example",
    onPrint,
    onClose: press,
  };
  return {
    show: () => show(all),
    tap: (label: string) => {
      tap(button(show(all), label));
      return show(all);
    },
    cutGuides: (on: boolean) => {
      const guides = named(show(all), "Switch");
      (guides.props.onValueChange as (on: boolean) => void)(on);
      return show(all);
    },
  };
};

const actionsAt = (
  props: Record<string, unknown> = {},
  look: Look = {},
  labels: Record<string, unknown> = {},
) =>
  at("labels/LabelActions.tsx", "LabelActions", look, { words: labelCopy })({
    labels: { scan: press, editCode: press, print: press, ...labels },
    records: [pump],
    ...props,
  });

const openedAt = (via: "scan" | "code", offline = false, look: Look = {}) =>
  at("labels/LabelActions.tsx", "OpenedLabel", look, {
    words: labelCopy,
    openedLine,
  })({
    labels: {
      scan: press,
      dismissOpened: press,
      opened: { record: pump, offline, via },
    },
    kind: "asset",
    id: "a1",
  });

const editAt = (look: Look = {}, onSave: () => string | null = () => null) => {
  const show = at("labels/EditCode.tsx", "EditCode", look, {
    words: labelCopy,
  });
  const all = { record: pump, onClose: press, onSave };
  return {
    show: () => show(all),
    tap: (label: string) => {
      tap(button(show(all), label));
      return show(all);
    },
  };
};

/** Sign-in on another server, after the server says no or can't be reached. */
const refusedAt = async (error: { error: string } | null) => {
  const show = signInAt(
    {
      state: {
        kind: "sign-in",
        server: { address: "https://hum.example", custom: true },
        profile: null,
        email: "marta@example.com",
        notice: null,
      },
    },
    {},
    {
      authApi: () => ({
        setupState: async () =>
          error ? { kind: "ok", value: "ready" } : { kind: "unreachable" },
        signIn: async () => ({ kind: "refused", error }),
      }),
    },
  );
  await tap(button(show(), "Sign in"));
  return show();
};

const scenes: Record<string, () => Drawn | Promise<Drawn>> = {
  "sign in": () => signInAt()(),
  "sign in, android": () => signInAt({}, { platform: "android" })(),
  "sign in, another server": () => {
    const show = signInAt();
    tap(button(show(), "Server: Hum Cloud. Change"));
    return show();
  },
  "sign in, no connection": () =>
    signInAt({
      state: {
        kind: "sign-in",
        server: { address: "https://cloud.example", custom: false },
        profile: null,
        email: "marta@example.com",
        notice: "no-connection",
      },
    })(),
  "session ended": () => signInAt({ ...ended(), queued: 3 })(),
  "guest ended": () =>
    signInAt({ ...ended({ guest: "expired" }), queued: 3 })(),
  "sign in, wrong details": () => refusedAt({ error: "bad-credentials" }),
  "sign in, paused": () => refusedAt({ error: "paused" }),
  "sign in, server not found": () => refusedAt(null),
  "forgot password": () => {
    const show = signInAt();
    tap(button(show(), "Forgot password?"));
    return show();
  },
  "first run 1": () => firstRunAt(0)(),
  "first run 2": () => firstRunAt(1)(),
  "first run 3": () => firstRunAt(2)(),
  "first run 3, no connection": () => firstRunAt(2, {}, false)(),
  "choose a site": () => chooseAt(profile(2, "SOUTH"))(),
  "choose a site of many": () => chooseAt(profile(8))(),
  "scan, not allowed yet": () => scanAt({ granted: false }).show(),
  scan: () => scanAt().show(),
  "scan, torch on": () => scanAt().tap("Torch"),
  "scan, checking": () => scanAt({ opening: "loading" }).show(),
  "scan, not a Hum label": () =>
    scanAt({ outcome: { outcome: "not_hum", text: "SKU 4471-22" } }).read(),
  "scan, unknown": () => scanAt().read(),
  "scan, needs review": () =>
    scanAt({ outcome: { outcome: "needs_review" } }).read(),
  "scan, no access": () => scanAt({ outcome: { outcome: "no_access" } }).read(),
  "scan, no signal": () => scanAt({ opening: "offline" }).show(),
  "scan, another site": () =>
    scanAt({
      outcome: { outcome: "switch", site_id: "s2", record: pump },
    }).read(),
  "scan, typing": () => scanAt({ matches: [pump, made] }).tap("Type code"),
  "scan, typing finds nothing": () => {
    const at = scanAt();
    at.type("pump");
    return at.show();
  },
  "scan, camera off": () =>
    scanAt({ granted: false, canAskAgain: false }).show(),
  "scan, camera off, typing": () =>
    scanAt({ granted: false, canAskAgain: false }).tap("Type code instead"),
  print: () => printAt([pump, fan, made], [pump, made]).show(),
  "print, office sheet": () => {
    const at = printAt([pump, fan], [pump]);
    at.tap("Office sheet");
    return at.cutGuides(true);
  },
  "print, choosing": () => printAt([pump, fan], [pump]).tap("Add more"),
  "print, none": () => printAt([pump], []).show(),
  "print, sending": () => printAt([pump], [pump]).tap("Print 1 label"),
  "print, failed": async () => {
    const at = printAt([pump], [pump], {}, async () => {
      throw new Error("no room");
    });
    await tap(button(at.show(), "Print 1 label"));
    return at.show();
  },
  "label actions": () => actionsAt(),
  "label actions, many": () =>
    actionsAt({ records: [pump, fan], mayEditCode: false }),
  "label actions, no code": () => actionsAt({ records: [made], scan: false }),
  "opened from a scan": () => openedAt("scan"),
  "opened with no signal": () => openedAt("scan", true),
  "edit code": () => editAt().show(),
  "edit code, refused": () =>
    editAt({}, () => "That code is used.").tap("Save code"),
};

/**
 * Every screen as it was before #1363, and as it still reads. Only `Label size`
 * and `Paper stock` are new: the labels a row of equal buttons carries.
 */
const reads: Record<string, string[]> = {
  "sign in": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "[Server: Hum Cloud. Change]",
    "<Email>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "New to Hum? Ask your admin for an invite link.",
  ],
  "sign in, android": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "[Server: Hum Cloud. Change]",
    "<Email>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "New to Hum? Ask your admin for an invite link.",
  ],
  "sign in, another server": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "<Server>",
    "For a company that runs Hum on its own server. Your admin has the address. You type it once on this phone.",
    "[Use Hum Cloud]",
    "<Email>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "Have an invite link? Open it on this phone and the server fills in for you.",
  ],
  "sign in, no connection": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "No connection",
    "Signing in needs signal or Wi-Fi the first time on this phone. After that, Hum opens without signal.",
    "[Server: Hum Cloud. Change]",
    "<Email: marta@example.com>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "New to Hum? Ask your admin for an invite link.",
  ],
  "session ended": [
    "Your session ended",
    "This phone hasn’t connected to Hum for 30 days. Sign in to North River again to carry on.",
    "Queued · 3",
    "3 changes are safe on this phone. They upload as soon as you sign in.",
    "<Email: marta@example.com>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "[Not Marta? Sign in with a different email.]",
  ],
  "guest ended": [
    "Your guest access ended",
    "<Email: marta@example.com>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "[Not Marta? Sign in with a different email.]",
  ],
  "sign in, wrong details": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "<Server: hum.example>",
    "For a company that runs Hum on its own server. Your admin has the address. You type it once on this phone.",
    "[Use Hum Cloud]",
    "<Email: marta@example.com>",
    "<Password>",
    "[Show password]",
    "That email and password don’t match. Check both and try again.",
    "[Forgot password?]",
    "[Sign in]",
    "Have an invite link? Open it on this phone and the server fills in for you.",
  ],
  "sign in, paused": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "Sign-in is paused",
    "Too many wrong tries. Wait 15 minutes, or try again after your admin unlocks sign-in.",
    "[Try again]",
    "<Server: hum.example>",
    "For a company that runs Hum on its own server. Your admin has the address. You type it once on this phone.",
    "[Use Hum Cloud]",
    "<Email: marta@example.com>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in, off]",
    "Have an invite link? Open it on this phone and the server fills in for you.",
  ],
  "sign in, server not found": [
    "Sign in to Hum",
    "Use the email your admin added you with.",
    "<Server: hum.example>",
    "Hum can’t find a server at hum.example. Check the address with your admin.",
    "[Use Hum Cloud]",
    "<Email: marta@example.com>",
    "<Password>",
    "[Show password]",
    "[Forgot password?]",
    "[Sign in]",
    "Have an invite link? Open it on this phone and the server fills in for you.",
  ],
  "forgot password": [
    "Forgot your password?",
    "Ask your admin for a reset link. They copy it from People & roles and send it to you. The link works once, for 24 hours.",
    "When your site has email set up, Hum sends reset links for you.",
    "[Back to sign in]",
  ],
  "first run 1": [
    "Step 1 of 3",
    "Set up Hum",
    "This server is new. Create your organisation, your admin login and your first site.",
    "<Organisation name>",
    "The company using Hum. Every site and person sits inside it.",
    "Units",
    "[US, on]",
    "[Metric]",
    "Sets starter asset type units (in, psi, °F or mm, bar, °C). You can change any field’s unit later.",
    "[Continue]",
    "[Back]",
    "Joining a company that already uses Hum? Ask your admin for an invite link.",
  ],
  "first run 2": [
    "Step 2 of 3",
    "Create your admin login",
    "You’ll be the first Admin of . You can invite everyone else later.",
    "<Name>",
    "<Email>",
    "<Password>",
    "[Show password]",
    "At least 12 characters. Hum checks it against lists of leaked passwords.",
    "[Continue]",
    "[Back]",
  ],
  "first run 3": [
    "Step 3 of 3",
    "Add your first site",
    "A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.",
    "<Site name>",
    "<Short code>",
    "Shown on the site chip at the top of the app. 2 to 4 characters.",
    "[Time zone, Central Time (Chicago)]",
    "[Currency, US dollar (USD)]",
    "Filled in from this phone. Change them if the site is somewhere else.",
    "[Create organisation and site]",
    "[Back]",
  ],
  "first run 3, no connection": [
    "Step 3 of 3",
    "Add your first site",
    "A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.",
    "No connection",
    "Setting up Hum needs a connection. Check Wi-Fi or the network, then try again.",
    "<Site name>",
    "<Short code>",
    "Shown on the site chip at the top of the app. 2 to 4 characters.",
    "[Time zone, Central Time (Chicago)]",
    "[Currency, US dollar (USD)]",
    "Filled in from this phone. Change them if the site is somewhere else.",
    "[Create organisation and site, off]",
    "[Back]",
  ],
  "choose a site": [
    "Choose a site",
    "You belong to 2 sites at North River. You can switch later by tapping the site code at the top.",
    "[North River Packaging, NORTH, Technician]",
    "[South Bay Plant, SOUTH, Planner · Last opened]",
    "Signed in as marta@example.com",
    "[Sign out]",
  ],
  "choose a site of many": [
    "Choose a site",
    "You belong to 8 sites at North River. You can switch later by tapping the site code at the top.",
    "<Search, Choose a site>",
    "[North River Packaging, NORTH, Technician]",
    "[South Bay Plant, SOUTH, Planner]",
    "[Store 3, S3, Technician]",
    "[Store 4, S4, Technician]",
    "[Store 5, S5, Technician]",
    "[Store 6, S6, Technician]",
    "[Store 7, S7, Technician]",
    "[Store 8, S8, Technician]",
    "Signed in as marta@example.com",
    "[Sign out]",
  ],
  "scan, not allowed yet": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Scan QR label]",
    "[Type code]",
  ],
  scan: [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
  ],
  "scan, torch on": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch, on]",
  ],
  "scan, checking": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Opening label…",
    "[Type code]",
    "[Torch]",
  ],
  "scan, not a Hum label": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
    "Code not recognised",
    "This QR code isn’t a Hum label for this server.",
    "SKU 4471-22",
    "[Scan again]",
    "[Type code instead]",
  ],
  "scan, unknown": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
    "Hum doesn’t know this label yet",
    "If it was printed recently on a device with no signal, it opens once that device syncs.",
    "[Scan again]",
    "[Close]",
  ],
  "scan, needs review": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
    "Needs review",
    "A QR label may have been printed for it. That label opens nothing. Take it off the machine.",
    "[Scan again]",
    "[Close]",
  ],
  "scan, no access": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
    "You don’t have access to this site",
    "This label belongs to a site you’re not part of.",
    "[Scan again]",
    "[Close]",
  ],
  "scan, no signal": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
    "Can’t look up this code offline",
    "This phone has no connection and no saved record for this label yet.",
    "[Search saved records]",
    "[Scan again]",
  ],
  "scan, another site": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Point at a Hum QR label",
    "[Type code]",
    "[Torch]",
    "Asset is at South Bay Plant",
    "Anything queued at this site stays saved on the phone.",
    "Main pump",
    "AST-0304",
    "[Switch to South Bay Plant & open]",
    "[Scan again]",
  ],
  "scan, typing": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Type code",
    "Find a saved asset or location by code or name.",
    "<Type code>",
    "[AST-0304 Main pump]",
    "[ New motor]",
    "[Scan again]",
  ],
  "scan, typing finds nothing": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Type code",
    "Find a saved asset or location by code or name.",
    "<Type code: pump>",
    "No saved record here has “pump”.",
    "[Scan again]",
  ],
  "scan, camera off": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Camera access is turned off",
    "Turn on camera access for Hum in Settings to scan QR labels.",
    "[Open Settings]",
    "[Type code instead]",
    "[Close]",
  ],
  "scan, camera off, typing": [
    "[Close scanner]",
    "Scan QR label",
    "North River Packaging",
    "Camera access is turned off",
    "Turn on camera access for Hum in Settings to scan QR labels.",
    "[Open Settings]",
    "[Type code instead]",
    "[Close]",
    "Type code",
    "Find a saved asset or location by code or name.",
    "<Type code>",
    "[Scan again]",
  ],
  print: [
    "[Back]",
    "Print QR labels",
    "Label size",
    "[Small]",
    "[Standard, on]",
    "[Office sheet]",
    "New motor hasn’t uploaded yet, so its label prints with the QR code and name, no code. It opens the record once it reaches Hum; no need to reprint.",
    "[Add more]",
    "New motor",
    "No code yet · Queued",
    "[Remove New motor]",
    "1×",
    "[One more copy]",
    "Main pump",
    "AST-0304",
    "[Remove Main pump]",
    "1×",
    "[One more copy]",
    "[Share PDF]",
    "[Print 2 labels]",
  ],
  "print, office sheet": [
    "[Back]",
    "Print QR labels",
    "Label size",
    "[Small]",
    "[Standard]",
    "[Office sheet, on]",
    "Paper stock",
    "[5163 · Letter, on]",
    "[L7173 · A4]",
    "[Print cut guides (plain paper), on]",
    "[Add more]",
    "Main pump",
    "AST-0304",
    "[Remove Main pump]",
    "1×",
    "[One more copy]",
    "[Share PDF]",
    "[Print 1 label]",
  ],
  "print, choosing": [
    "[Back]",
    "Print QR labels",
    "Label size",
    "[Small]",
    "[Standard, on]",
    "[Office sheet]",
    "[Done choosing labels]",
    "<Find a label by code or name>",
    "Showing 2 of 2 matches",
    "Main pump",
    "AST-0304",
    "[Remove Main pump]",
    "1×",
    "[One more copy]",
    "Roof fan",
    "AST-0311",
    "[Remove Roof fan, off]",
    "0×",
    "[One more copy]",
    "[Share PDF]",
    "[Print 1 label]",
  ],
  "print, none": [
    "[Back]",
    "Print QR labels",
    "Label size",
    "[Small]",
    "[Standard, on]",
    "[Office sheet]",
    "No labels selected",
    "[Add more]",
    "[Share PDF, off]",
    "[Print 0 labels, off]",
  ],
  "print, sending": [
    "[Back]",
    "Print QR labels",
    "Label size",
    "[Small]",
    "[Standard, on]",
    "[Office sheet]",
    "[Add more]",
    "Main pump",
    "AST-0304",
    "[Remove Main pump]",
    "1×",
    "[One more copy]",
    "[Share PDF, off]",
    "[Preparing PDF…, off]",
  ],
  "print, failed": [
    "[Back]",
    "Print QR labels",
    "Label size",
    "[Small]",
    "[Standard, on]",
    "[Office sheet]",
    "[Add more]",
    "Main pump",
    "AST-0304",
    "[Remove Main pump]",
    "1×",
    "[One more copy]",
    "[Share PDF]",
    "[Print 1 label]",
    "Couldn’t prepare PDF for print.",
    "[Try again]",
  ],
  "label actions": ["[Scan QR label]", "[Edit code]", "[Print QR label]"],
  "label actions, many": ["[Scan QR label]", "[Print QR labels]"],
  "label actions, no code": ["[Print QR label]"],
  "opened from a scan": [
    "Opened from QR scan · AST-0304",
    "[Scan next]",
    "[Dismiss scan message]",
  ],
  "opened with no signal": [
    "No connection · Opened from saved record",
    "[Scan next]",
    "[Dismiss scan message]",
  ],
  "edit code": [
    "[Back]",
    "Edit code",
    "Main pump",
    "<Code: AST-0304>",
    "[Save code]",
  ],
  "edit code, refused": [
    "[Back]",
    "Edit code",
    "Main pump",
    "<Code: AST-0304>",
    "That code is used.",
    "[Save code]",
  ],
};

describe("every screen keeps its words, order, buttons and states", () => {
  for (const [name, scene] of Object.entries(scenes))
    it(name, async () => {
      assert.deepEqual(screen(await scene()), reads[name]);
    });
});

describe("every button still does what it did", () => {
  const typing = reads["scan, typing finds nothing"]?.slice(3, 5);
  const says = (drawn: Drawn, words: string[] = []) =>
    assert.deepEqual(
      screen(drawn).filter((line) => words.includes(line)),
      words,
    );

  it("a scan's result: scan again, type the code, close, or switch site", async () => {
    for (const outcome of [
      { outcome: "not_hum", text: "SKU 4471-22" },
      { outcome: "unknown" },
      { outcome: "needs_review" },
      { outcome: "no_access" },
      { outcome: "switch", site_id: "s2", record: pump },
    ]) {
      const at = scanAt({ outcome });
      await at.read();
      assert.deepEqual(screen(at.tap("Scan again")), reads.scan);
    }
    const strange = scanAt({ outcome: { outcome: "not_hum", text: "SKU" } });
    await strange.read();
    says(strange.tap("Type code instead"), typing);
    const lost = scanAt({ outcome: { outcome: "offline_miss" } });
    await lost.read();
    says(lost.tap("Search saved records"), typing);

    const went: unknown[] = [];
    const away = scanAt({
      outcome: { outcome: "switch", site_id: "s2", record: pump },
      onSwitch: (...to: unknown[]) => went.push(to),
    });
    await away.read();
    away.tap("Switch to South Bay Plant & open");
    assert.deepEqual(went, [["s2", pump, "scan"]]);

    let closed = 0;
    const shut = scanAt({ onClose: () => closed++ });
    await shut.read();
    shut.tap("Close");
    shut.tap("Close scanner");
    assert.equal(closed, 2);
  });

  it("a typed code opens the record picked", () => {
    const opened: unknown[] = [];
    const at = scanAt({
      matches: [pump, made],
      decide: (found: { record: Marked }) => ({
        outcome: "open",
        record: found.record,
      }),
      onOpen: (...to: unknown[]) => opened.push(to),
    });
    at.type("pump");
    at.tap("AST-0304 Main pump");
    assert.deepEqual(opened, [[pump, "code"]]);
  });

  it("the camera reads one code at a time, and stops while a result shows", async () => {
    const at = scanAt();
    const camera = () => named(at.show(), "CameraView").props;
    assert.ok(camera().onBarcodeScanned);
    assert.equal(camera().enableTorch, false);
    at.tap("Torch");
    assert.equal(camera().enableTorch, true);
    await at.read();
    assert.equal(camera().onBarcodeScanned, undefined);
  });

  it("a site is opened by its code", () => {
    const chosen: string[] = [];
    let out = 0;
    const show = at("auth/ChooseSiteScreen.tsx", "ChooseSiteScreen");
    const drawn = show({
      profile: profile(2),
      onChoose: (code: string) => chosen.push(code),
      onSignOut: () => out++,
    });
    tap(button(drawn, "South Bay Plant, SOUTH, Planner"));
    tap(button(drawn, "Sign out"));
    assert.deepEqual([chosen, out], [["SOUTH"], 1]);
  });

  it("labels are counted, chosen and handed over with the options shown", async () => {
    const sent: unknown[] = [];
    const at = printAt([pump, fan], [pump], {}, async (print?: unknown) => {
      sent.push(print);
    });
    at.tap("One more copy");
    says(at.show(), ["2×", "[Print 2 labels]"]);
    at.tap("One fewer copy");
    says(at.show(), ["1×", "[Print 1 label]"]);
    at.tap("Office sheet");
    at.tap("L7173 · A4");
    at.cutGuides(true);
    at.cutGuides(false);
    await tap(button(at.show(), "Share PDF"));
    at.tap("Standard");
    await tap(button(at.show(), "Print 1 label"));
    const records = [{ ...pump, copies: 1 }];
    assert.deepEqual(sent, [
      {
        records,
        options: { size: "sheet", stock: "avery_l7173", cut_guides: false },
        handoff: "share",
      },
      {
        records,
        options: { size: "standard", stock: "avery_l7173", cut_guides: false },
        handoff: "print",
      },
    ]);
    says(at.tap("Remove Main pump"), ["No labels selected"]);
  });
});

describe("sign-in", () => {
  it("is a title, a sentence and a box for each field with its label above", () => {
    for (const look of looks) {
      const drawn = signInAt({}, look)();
      const title = words(drawn, "Sign in to Hum");
      set(title, look.platform === "ios" ? "28/33" : "26/33", "700");
      for (const label of ["Email", "Password"]) {
        const field = drawn.parts.find(
          (p) =>
            typeName(p) === "TextInput" && p.props.accessibilityLabel === label,
        );
        assert.ok(field);
        const above = frame(words(drawn, label).node);
        const box = frame(field.node);
        assert.ok(above.y + above.height <= box.y + 0.5, `${label} is above`);
      }
      const go = button(drawn, "Sign in");
      assert.ok(frame(go.node).height >= phoneSizes.barButton.height);
      for (const press of pressable(drawn)) isTarget(press, look.platform);
      inside(drawn);
    }
  });

  it("asks which site in one grouped card, a row of at least 64 for each", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = chooseAt(profile(2, "SOUTH"), look)();
      const rows = [
        "North River Packaging, NORTH, Technician",
        "South Bay Plant, SOUTH, Planner · Last opened",
      ].map((label) => button(drawn, label));
      const cards = rows.map((row) =>
        around(
          drawn,
          row,
          (p) => styleOf(p).borderRadius === phoneSizes.card.radius,
        ),
      );
      assert.equal(cards[0], cards[1]);
      assert.equal(styleOf(cards[0]).backgroundColor, colors.surface);
      assert.equal(styleOf(cards[0]).borderColor, colors.hairline);
      for (const row of rows) assert.ok(frame(row.node).height >= 64 - 0.01);
      set(words(drawn, "North River Packaging"), "16/22", "600");
      inside(drawn);
    }
  });
});

describe("the scanner", () => {
  const dark = humTheme.dark.inverseBg;
  /** What the sheet over the camera is made of: its outermost part. */
  const sheetOf = (drawn: Drawn, title: string) =>
    around(
      drawn,
      words(drawn, title),
      (p) => styleOf(p).borderTopLeftRadius !== undefined,
    );

  it("has a solid dark bar, four thin corners and a solid strip under them", () => {
    for (const look of looks) {
      const drawn = scanAt({}, look).show();
      const bar = around(drawn, words(drawn, "Scan QR label"), filled);
      const strip = around(
        drawn,
        words(drawn, "Point at a Hum QR label"),
        filled,
      );
      for (const part of [bar, strip])
        assert.equal(styleOf(part).backgroundColor, dark);
      readable(words(drawn, "North River Packaging").props.color, [dark]);
      const help = words(drawn, "Point at a Hum QR label");
      set(help, "16/22");
      readable(help.props.color, [dark]);

      const corners = drawn.parts.filter((p) => typeName(p) === "Path");
      assert.equal(corners.length, 1);
      assert.equal(corners[0]?.props.strokeWidth, 2);
      assert.equal(corners[0]?.props.stroke, primitives.white);
      // Four corners and nothing else: no line across, no fill.
      assert.equal(String(corners[0]?.props.d).match(/M/gi)?.length, 4);
      assert.equal(corners[0]?.props.fill, "none");
    }
  });

  it("has two outlined tools under the picture, and Torch filled when on", () => {
    for (const look of looks) {
      const at = scanAt({}, look);
      const drawn = at.show();
      const tools = ["Type code", "Torch"].map((label) => button(drawn, label));
      for (const tool of tools) {
        const style = styleOf(tool);
        assert.equal(style.borderWidth, 1);
        assert.equal(style.borderColor, primitives.white);
        assert.equal(style.backgroundColor, dark);
        assert.equal(style.borderRadius, phoneSizes.barButton.radius);
        assert.ok(frame(tool.node).height >= phoneSizes.barButton.height);
      }
      const [a, b] = tools.map((tool) => frame(tool.node));
      assert.ok(a && b && Math.abs(a.width - b.width) <= 0.51);
      const lit = at.tap("Torch");
      const torch = button(lit, "Torch");
      assert.equal(styleOf(torch).backgroundColor, primitives.white);
      for (const part of lit.parts.filter((p) => has(torch, p)))
        if (part.props.color !== undefined)
          readable(part.props.color, [primitives.white]);
      inside(lit);
    }
  });

  it("puts what came of a scan in one sheet with one filled button", async () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = await scanAt(
        {
          outcome: { outcome: "switch", site_id: "s2", record: pump },
        },
        look,
      ).read();
      const sheet = sheetOf(drawn, "Asset is at South Bay Plant");
      assert.equal(styleOf(sheet).backgroundColor, colors.surface);
      assert.equal(styleOf(sheet).borderTopLeftRadius, phoneSizes.card.radius);
      set(words(drawn, "Asset is at South Bay Plant"), "20/26", "600");
      const within = drawn.parts.filter((p) => has(sheet, p));
      const buttons = within.filter((p) => p.type === "Press");
      assert.deepEqual(
        buttons.map((p) => p.props.label),
        ["Switch to South Bay Plant & open", "Scan again"],
      );
      const go = buttons[0] as Part;
      assert.equal(styleOf(go).backgroundColor, colors.ctaPrimaryBg);
      assert.ok(frame(go.node).height >= phoneSizes.barButton.height);
      assert.equal(styleOf(buttons[1]).backgroundColor, undefined);
      for (const press of buttons) isTarget(press, look.platform);
      // The record is one stop for a reader, with its code in the mono face.
      const row = within.find((p) => p.props.accessibilityLabel !== undefined);
      assert.match(String(row?.props.accessibilityLabel), /^Main pump, A/);
      assert.equal(words(drawn, "AST-0304").props.mono, true);
      inside(drawn);
    }
  });

  it("lists what a typed code finds as rows, in the shared field", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = scanAt({ matches: [pump, made] }, look).tap("Type code");
      const field = named(drawn, "TextInput");
      assert.equal(field.props.accessibilityLabel, "Type code");
      assert.equal(field.props.autoFocus, true);
      const label = frame(words(drawn, "Code").node);
      assert.ok(label.y + label.height <= frame(field.node).y + 0.5);
      const row = button(drawn, "AST-0304 Main pump");
      isTarget(row, look.platform);
      set(words(drawn, "Main pump"), "16/22", "600");
      assert.equal(words(drawn, "AST-0304").props.mono, true);
      assert.equal(
        words(drawn, "No code yet").props.color,
        colors.textSecondary,
      );
      const card = around(
        drawn,
        row,
        (p) => styleOf(p).borderRadius === phoneSizes.card.radius,
      );
      assert.ok(has(card, button(drawn, " New motor")));
      inside(drawn);
    }
  });

  it("says the camera is off in words, with one filled way on", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = scanAt({ granted: false, canAskAgain: false }, look).show();
      assert.deepEqual(
        icons(drawn).map((p) => p.props.name),
        ["close"],
      );
      const lit = pressable(drawn).filter(
        (p) => styleOf(p).backgroundColor === colors.ctaPrimaryBg,
      );
      assert.deepEqual(
        lit.map((p) => p.props.label),
        ["Open Settings"],
      );
      for (const press of pressable(drawn)) isTarget(press, look.platform);
      inside(drawn);
    }
  });
});

describe("printing labels", () => {
  it("chooses size, paper and cut guides with the shared choices", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const at = printAt([pump, fan], [pump], look);
      const drawn = at.tap("Office sheet");
      for (const label of ["Small", "Office sheet", "L7173 · A4"])
        isTarget(button(drawn, label), look.platform);
      const guides = named(drawn, "Switch");
      const card = around(
        drawn,
        guides,
        (p) => styleOf(p).borderRadius === phoneSizes.card.radius,
      );
      assert.ok(has(card, words(drawn, "Print cut guides (plain paper)")));
      // The label itself is the printed one, with a line round the paper.
      const label = named(drawn, "PhoneLabel");
      const paper = around(
        drawn,
        label,
        (p) => styleOf(p).borderWidth !== undefined,
      );
      assert.equal(styleOf(paper).borderWidth, 1);
      assert.equal(styleOf(paper).borderColor, colors.hairline);
      assert.equal(label.props.width, 260);
      inside(drawn);
    }
  });

  it("lists the labels in one card, with a code in mono and a wait in amber", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = printAt([pump, fan, made], [pump, made], look).show();
      const cards = ["Main pump", "New motor"].map((name) => {
        set(words(drawn, name), "16/22", "600");
        return around(
          drawn,
          words(drawn, name),
          (p) => styleOf(p).borderRadius === phoneSizes.card.radius,
        );
      });
      assert.equal(cards[0], cards[1]);
      assert.equal(styleOf(cards[0]).backgroundColor, colors.surface);
      assert.equal(words(drawn, "AST-0304").props.mono, true);
      const wait = words(drawn, "No code yet · Queued");
      assert.equal(wait.props.color, colors.amberText);
      readable(wait.props.color, [colors.surface]);
      for (const label of ["Remove Main pump", "One more copy"])
        isTarget(button(drawn, label), look.platform);
      // One filled button: what the screen is for.
      const lit = pressable(drawn).filter(
        (p) => styleOf(p).backgroundColor === colors.ctaPrimaryBg,
      );
      assert.deepEqual(
        lit.map((p) => p.props.label),
        ["Print 2 labels"],
      );
      inside(drawn);
    }
  });
});

describe("labels on a record", () => {
  it("are outlined buttons that wrap, and say what they do", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = actionsAt({}, look);
      for (const press of pressable(drawn)) {
        const style = styleOf(press);
        assert.equal(style.backgroundColor, colors.surface);
        assert.equal(style.borderColor, colors.hairlineStrong);
        assert.equal(style.borderRadius, phoneSizes.check.buttonRadius);
        isTarget(press, look.platform);
      }
      inside(drawn);
    }
  });

  it("say how the record was opened on a strip with the page's margins", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = openedAt("scan", false, look);
      const line = words(drawn, "Opened from QR scan · AST-0304");
      const strip = around(drawn, line, filled);
      assert.equal(styleOf(strip).backgroundColor, colors.surfaceElevated);
      assert.equal(styleOf(strip).borderColor, colors.hairline);
      assert.equal(styleOf(strip).marginHorizontal, 16);
      readable(line.props.color, [colors.surfaceElevated]);
      for (const press of pressable(drawn)) isTarget(press, look.platform);
      inside(drawn);
    }
  });

  it("edit a code in the shared field, in mono, with what is wrong under it", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = editAt(look, () => "That code is used.").tap("Save code");
      const field = frame(named(drawn, "TextInput").node);
      const label = frame(words(drawn, "Code").node);
      const wrong = words(drawn, "That code is used.");
      assert.ok(label.y + label.height <= field.y + 0.5);
      assert.ok(frame(wrong.node).y >= field.y + field.height - 0.5);
      assert.equal(wrong.props.color, colors.redlineText);
      set(words(drawn, "Main pump"), "16/22", "600");
      assert.ok(phoneType[look.platform].rowTitle);
      inside(drawn);
    }
  });
});
