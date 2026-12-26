import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { describe, it } from "node:test";
import { humMarkTiles } from "@hum/session";
import { nativeType } from "@hum/tokens";
import ts from "typescript";
import { labelCopy } from "../src/labels/copy.ts";
import {
  barMaxScale,
  barShowsTitle,
  barText,
  chevronOnly,
  chip,
  headerGap,
  headerLayout,
  iconBarLayout,
  scanBarLayout,
  screenBarPillLayout,
  screenMargin,
  syncPillWidth,
  touchTarget,
} from "../src/shell/layout.ts";
import { type SyncState, syncPill } from "../src/shell/sync.ts";

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** React Native's iOS font scales: Large, XXXL, AX1 and AX5. */
const ios = { large: 1, xxxl: 1.353, ax1: 1.786, ax5: 3.571 };

const uploading = syncPill({ kind: "uploading", done: 0, total: 2 }).label;

describe("the sync pill at every text size (#263)", () => {
  it("drops only the suffix, keeping the state word, and never shortens Saved on device", () => {
    const cases: [SyncState, string][] = [
      [{ kind: "uploading", done: 0, total: 2 }, "Uploading"],
      [{ kind: "synced", ago: "just-now" }, "Synced"],
      [{ kind: "synced", ago: { seconds: 54 } }, "Synced"],
      [{ kind: "queued", count: 2 }, "Queued"],
      [{ kind: "needs-review", count: 1 }, "Needs review"],
      [{ kind: "needs-review", count: 3 }, "Needs review"],
      [{ kind: "saved-on-device" }, "Saved on device"],
    ];
    assert.deepEqual(
      cases.map(([state]) => syncPill(state).word),
      cases.map(([, word]) => word),
    );
    const saved = syncPill({ kind: "saved-on-device" });
    assert.equal(saved.word, saved.label);
  });

  it("takes the dark theme's colours on the scan bar, which is always dark", () => {
    assert.match(
      source("../src/labels/ScanScreen.tsx"),
      /<BarPill fit=\{bar\.pill\} pill=\{sync\} onDark \/>/,
    );
    assert.match(
      source("../src/shell/parts.tsx"),
      /toneLook\(onDark \? humTheme\.dark : colors, p\.tone\)/,
    );
  });

  it("always reads the full label to VoiceOver and TalkBack", () => {
    assert.equal(
      syncPill({ kind: "uploading", done: 0, total: 2 }).spokenLabel,
      "Sync: Uploading, 0 of 2 changes sent",
    );
    const parts = source("../src/shell/parts.tsx");
    assert.match(parts, /accessibilityLabel=\{spokenText\(p\.spokenLabel\)\}/);
  });

  it("grows its label to 15pt on iOS and 1.3× on Android, then holds", () => {
    assert.equal(barMaxScale("ios", "pill"), 15 / nativeType.ios.meta.size);
    assert.equal(barMaxScale("android", "pill"), 1.3);
    const bar = (fontScale: number, windowWidth: number) =>
      iconBarLayout({
        platform: "ios",
        fontScale,
        windowWidth,
        actions: true,
        pillLabel: uploading,
      }).pill;
    assert.equal(bar(ios.ax1, 375), "full");
    assert.equal(bar(ios.ax5, 375), "full", "the label holds at 15pt");
    const parts = source("../src/shell/parts.tsx");
    assert.match(parts, /<BarText label="pill"/);
  });

  it("drops the suffix only where the full label doesn't fit", () => {
    const record = {
      platform: "ios",
      fontScale: ios.ax5,
      actions: true,
      pillLabel: uploading,
    } as const;
    assert.equal(iconBarLayout({ ...record, windowWidth: 375 }).pill, "full");
    assert.equal(iconBarLayout({ ...record, windowWidth: 320 }).pill, "word");
    assert.equal(
      iconBarLayout({ ...record, windowWidth: 320, actions: false }).pill,
      "full",
    );

    const shell = (
      fontScale: number,
      pillLabel = uploading,
      windowWidth = 375,
    ) =>
      headerLayout({
        platform: "ios",
        fontScale,
        windowWidth,
        siteCode: "D02",
        pillLabel,
      }).pill;
    // The root bar leads with the 28pt Hum mark tile (#296), so the longest
    // label keeps its suffix from a 430pt phone.
    assert.equal(shell(ios.large, uploading, 430), "full");
    assert.equal(shell(ios.large), "word");
    assert.equal(shell(ios.ax5), "word");
    assert.equal(shell(ios.ax1, "Queued · 2"), "full");
    assert.equal(
      shell(ios.ax5, uploading, 430),
      "full",
      "the site chip holds at its cap, leaving the pill room",
    );

    // Offline on the Work list the bar holds Ask Hum and + as well: the site
    // chip's arrow gives way before the pill covers it, then its initials.
    const work = (pillLabel: string | null, more = {}) => {
      const { chevron, initials } = headerLayout({
        platform: "ios",
        fontScale: ios.large,
        windowWidth: 402,
        siteCode: "D02",
        pillLabel,
        pillWord: pillLabel ?? undefined,
        ask: true,
        add: true,
        scan: false,
        ...more,
      });
      return [chevron, initials];
    };
    const whole = [true, true];
    assert.deepEqual(work(null), whole);
    assert.deepEqual(work("Queued"), whole);
    assert.deepEqual(work("No connection"), whole);
    assert.deepEqual(work("Saved on device"), [false, true]);
    assert.deepEqual(work("No connection", { scan: true }), [false, false]);
    assert.deepEqual(work("Saved on device", { add: false }), whole);

    // With both gone the longest pill clears the code, at any text size.
    for (const [platform, windowWidth] of [
      ["ios", 402],
      ["android", 412],
    ] as const)
      for (const fontScale of [1, 2, ios.ax5]) {
        const end = touchTarget[platform].size + headerGap;
        const code =
          chip.padEnd * 2 +
          3 *
            nativeType[platform].telemetry.size *
            0.6 *
            Math.min(fontScale, barMaxScale(platform, "siteChip"));
        const used =
          screenMargin * 2 +
          humMarkTiles.rootBar.tile +
          headerGap * 2 +
          code +
          syncPillWidth(platform, fontScale, "Saved on device") +
          chip.height +
          headerGap +
          end;
        assert.ok(used <= windowWidth, `${platform} ${fontScale}: ${used}`);
      }

    const screen = {
      platform: "android",
      fontScale: 2,
      windowWidth: 411,
      action: "",
      trailing: true,
      pillLabel: uploading,
    } as const;
    assert.equal(screenBarPillLayout(screen).pill, "full");
    assert.equal(
      screenBarPillLayout({ ...screen, windowWidth: 280 }).pill,
      "word",
    );
  });

  it("keeps the scanner title visible before fitting the sync suffix", () => {
    const fresh = syncPill({ kind: "synced", ago: "just-now" });
    const stale = syncPill({ kind: "synced", ago: { seconds: 8 } });
    const scanner = {
      platform: "android",
      windowWidth: 411,
      title: labelCopy.scan,
      pillLabel: fresh.label,
    } as const;
    for (const fontScale of [1.3, 2]) {
      assert.equal(scanBarLayout({ ...scanner, fontScale }).pill, "word");
      assert.equal(
        scanBarLayout({ ...scanner, fontScale, windowWidth: 415 }).pill,
        "word",
        "the scanner's wider gaps also need room",
      );
      assert.equal(
        scanBarLayout({ ...scanner, fontScale, pillLabel: stale.label }).pill,
        "full",
      );
      assert.equal(
        scanBarLayout({ ...scanner, fontScale, windowWidth: 460 }).pill,
        "full",
      );
    }
    assert.equal(scanBarLayout({ ...scanner, fontScale: 1 }).pill, "full");
    assert.equal(
      scanBarLayout({
        ...scanner,
        platform: "ios",
        fontScale: ios.ax5,
        windowWidth: 375,
        pillLabel: stale.label,
      }).pill,
      "full",
    );
  });

  it("shows the iOS back chevron alone from AX1, read as Back to the parent", () => {
    assert.equal(chevronOnly("ios", ios.xxxl), false);
    assert.equal(chevronOnly("ios", ios.ax1), true);
    assert.equal(chevronOnly("android", 3), false);

    const tab = source("../src/locations/AssetsTab.tsx");
    assert.match(tab, /<BackControl label=\{back\}/);
    const sites = source("../src/sites/ui.tsx");
    assert.match(sites, /label=\{back \? bar\.backTo\(label\) : label\}/);
    const control = sites.slice(sites.indexOf("export function BackControl("));
    assert.match(control, /label=\{bar\.backTo\(label\)\}/);
    assert.match(control, /chevronOnly\(platform, fontScale\)/);
  });

  it("hides a bar's title from AX1 on iOS and from 1.5× on Android", () => {
    assert.equal(barShowsTitle("ios", ios.xxxl), true);
    assert.equal(barShowsTitle("ios", ios.ax1), false);
    assert.equal(barShowsTitle("android", 1.3), true);
    assert.equal(barShowsTitle("android", 1.5), false);
    const at = (fontScale: number) =>
      screenBarPillLayout({
        platform: "android",
        fontScale,
        windowWidth: 411,
        action: "Export",
        trailing: false,
        pillLabel: uploading,
      }).title;
    assert.equal(at(1.3), true);
    assert.equal(at(1.5), false);
  });
});

/**
 * Every full screen has the pill's place in its bar (#241, #263), filled
 * while sync needs attention (#821). The shell owns it: `<ScreenBar
 * kind="screen">` draws it from the shell's status, and only the shell's own
 * bars place `BarPill` themselves.
 */
describe("every full screen shows the sync pill in its bar (#241, #263)", () => {
  const FIX = `use <ScreenBar kind="screen"> from src/sites/ui.tsx, which shows the pill whenever sync needs attention`;
  /** The bars that place `BarPill` themselves, by file and component. */
  const SHELL_BARS: Record<string, string[]> = {
    "sites/ui.tsx": ["Bar"],
    "shell/PhoneShell.tsx": ["HeaderBar", "InboxBar"],
    "locations/AssetsTab.tsx": ["LevelBar"],
    "labels/ScanScreen.tsx": ["ScannerBar"],
    "work-orders/RecordBar.tsx": ["RecordBar"],
  };
  /** What SignedIn lays over the shell that isn't a screen. */
  const NOT_SCREENS: Record<string, string> = {
    ExportNotice: "a notice card over the shell",
  };

  const files = (dir = ""): string[] =>
    readdirSync(new URL(`../src/${dir}`, import.meta.url), {
      withFileTypes: true,
    }).flatMap((e) =>
      e.isDirectory()
        ? files(`${dir}${e.name}/`)
        : e.name.endsWith(".tsx")
          ? [`${dir}${e.name}`]
          : [],
    );
  const parsed = new Map<string, ts.SourceFile>();
  const parse = (file: string) => {
    let tree = parsed.get(file);
    if (!tree) {
      tree = ts.createSourceFile(
        file,
        source(`../src/${file}`),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      parsed.set(file, tree);
    }
    return tree;
  };
  type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;
  const opening = (el: Jsx) => (ts.isJsxElement(el) ? el.openingElement : el);
  const tag = (el: Jsx) => opening(el).tagName.getText();
  const attr = (el: Jsx, name: string) => {
    const found = opening(el).attributes.properties.find(
      (a) => ts.isJsxAttribute(a) && a.name.getText() === name,
    );
    return found && ts.isJsxAttribute(found) && found.initializer
      ? ts.isStringLiteral(found.initializer)
        ? found.initializer.text
        : found.initializer.getText()
      : undefined;
  };
  const isJsx = (node: ts.Node): node is Jsx =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
  const jsxIn = (node: ts.Node): Jsx[] => {
    const out: Jsx[] = [];
    const walk = (n: ts.Node) => {
      if (isJsx(n)) out.push(n);
      ts.forEachChild(n, walk);
    };
    walk(node);
    return out;
  };
  /** The outermost JSX in an expression, unwrapping providers. */
  const topJsx = (node: ts.Node): Jsx[] => {
    if (isJsx(node))
      return tag(node).endsWith("Provider") && ts.isJsxElement(node)
        ? node.children.flatMap(topJsx)
        : [node];
    const out: Jsx[] = [];
    ts.forEachChild(node, (n) => {
      out.push(...topJsx(n));
    });
    return out;
  };
  const enclosing = (node: ts.Node) => {
    for (let n = node.parent; n; n = n.parent)
      if (ts.isFunctionDeclaration(n) && n.name) return n.name.text;
    return null;
  };
  const component = (file: string, name: string) => {
    let found: ts.Node | undefined;
    ts.forEachChild(parse(file), (n) => {
      if (ts.isFunctionDeclaration(n) && n.name?.text === name) found = n;
    });
    return found;
  };
  /** The file a name in `file` is imported from, within src. */
  const importOf = (file: string, name: string) => {
    for (const statement of parse(file).statements) {
      if (!ts.isImportDeclaration(statement)) continue;
      const spec = (statement.moduleSpecifier as ts.StringLiteral).text;
      const names = statement.importClause?.namedBindings;
      if (
        !spec.startsWith(".") ||
        !names ||
        !ts.isNamedImports(names) ||
        !names.elements.some((e) => e.name.text === name)
      )
        continue;
      const base = posix.join(posix.dirname(file), spec);
      return /\.tsx?$/.test(base) ? base : `${base}.tsx`;
    }
    return null;
  };
  /** The bar owners are judged by their tags, never entered. */
  const owner = (file: string) =>
    file === "sites/ui.tsx" || file.startsWith("shell/");

  /** Whether `node` draws a bar with the pill, following the components it renders. */
  const showsPill = (
    file: string,
    node: ts.Node,
    seen = new Set<string>(),
  ): boolean =>
    jsxIn(node).some((el) => {
      const name = tag(el);
      if (name === "ScreenBar") return attr(el, "kind") === "screen";
      if (name === "BarPill") return true;
      const local = component(file, name);
      const from = local ? file : importOf(file, name);
      const key = `${from}#${name}`;
      if (!from || owner(from) || seen.has(key)) return false;
      seen.add(key);
      const body = local ?? component(from, name);
      return body !== undefined && showsPill(from, body, seen);
    });

  it("gives every screen SignedIn lays over the shell the shell's status and a bar with the pill", () => {
    const signedIn = parse("SignedIn.tsx");
    const shell = jsxIn(signedIn).find((el) => tag(el) === "PhoneShell");
    assert.ok(shell, "SignedIn renders PhoneShell");
    const above: string[] = [];
    for (let n: ts.Node = shell.parent; n; n = n.parent)
      if (isJsx(n)) above.push(tag(n));
    const root = shell.parent;
    assert.ok(ts.isJsxElement(root));
    const overlays = root.children
      .flatMap(topJsx)
      .map(tag)
      .filter((name) => name !== "PhoneShell" && !(name in NOT_SCREENS));
    assert.ok(overlays.length >= 6, `found ${overlays.join(", ")}`);
    const problems = overlays
      .filter((name) => {
        const from = importOf("SignedIn.tsx", name);
        const body = from && component(from, name);
        if (!from || !body) return true;
        const roots = topJsx(body);
        const isTask =
          roots.length > 0 && roots.every((el) => tag(el) === "FullScreenTask");
        return !isTask && !showsPill(from, body);
      })
      .map((name) => `${name} covers the shell with no sync pill: ${FIX}`);
    if (!above.includes("ShellStatusProvider"))
      problems.push(
        "SignedIn must render PhoneShell and every screen over it inside one <ShellStatusProvider status={shellStatus}> from src/shell/ui.tsx",
      );
    assert.deepEqual(problems, []);
  });

  it("puts the pill in each full-screen destination and keeps it out of tasks", () => {
    const problems: string[] = [];
    for (const file of files()) {
      for (const el of jsxIn(parse(file))) {
        if (tag(el) === "FullScreenTask" && showsPill(file, el))
          problems.push(`${file}: a task uses a destination sync pill`);
        if (
          (file === "shell/frame.tsx" && enclosing(el) === "FullScreenTask") ||
          tag(el) !== "Modal" ||
          (attr(el, "presentationStyle") !== "fullScreen" &&
            attr(el, "presentationStyle") !== "overFullScreen")
        )
          continue;
        const at = `${file}:${parse(file).getLineAndCharacterOfPosition(el.getStart()).line + 1}`;
        if (!showsPill(file, el))
          problems.push(`${at}: a full-screen Modal with no sync pill`);
      }
    }
    assert.deepEqual(problems, [], FIX);
  });

  it("lets only the shell's own bars place the pill", () => {
    const problems: string[] = [];
    for (const file of files()) {
      if (
        !file.startsWith("shell/") &&
        /\bSyncPill\b/.test(source(`../src/${file}`))
      )
        problems.push(`${file} names SyncPill`);
      for (const el of jsxIn(parse(file))) {
        if (tag(el) !== "BarPill") continue;
        const where = enclosing(el) ?? "";
        if (!SHELL_BARS[file]?.includes(where))
          problems.push(`${file} (${where}) places BarPill by hand`);
      }
    }
    assert.deepEqual(problems, [], `${FIX}; never place it by hand`);
  });

  it("scrolls Today's and Inbox's large title and site line away, and pins only the bar with the pill", () => {
    const shell = source("../src/shell/PhoneShell.tsx");
    // The element, not a `useRef<ScrollViewInstance>` above it.
    const opens = shell.search(/<SheetScrollView[\s>]/);
    const scroll = shell.slice(opens, shell.indexOf("</SheetScrollView>"));
    const pinned = shell.slice(0, opens);
    assert.match(scroll, /<HeaderTitle \{\.\.\.headerProps\} \/>/);
    assert.doesNotMatch(scroll, /<HeaderBar/);
    assert.match(pinned, /<HeaderBar \{\.\.\.headerProps\} \/>/);
    const bar = shell.slice(
      shell.indexOf("function HeaderBar("),
      shell.indexOf("function HeaderTitle("),
    );
    assert.match(bar, /<BarPill /);
    const title = shell.slice(
      shell.indexOf("function HeaderTitle("),
      shell.indexOf("function TabItems("),
    );
    assert.match(title, /<LargeTitle /);
    assert.match(title, /subtitle/);
    assert.doesNotMatch(title, /BarPill/);
  });

  it("keeps a bar's Edit whole beside the pill at every phone width and text size, iOS and Android", () => {
    const states: SyncState[] = [
      { kind: "no-connection" },
      { kind: "synced", ago: "just-now" },
      { kind: "synced", ago: { seconds: 3599 } },
      { kind: "saved-on-device" },
      { kind: "queued", count: 1234 },
      { kind: "uploading", done: 1234, total: 5678 },
      { kind: "needs-review", count: 1234 },
    ];
    const phones = {
      ios: {
        widths: [375, 390, 402, 430, 440],
        scales: Object.values(ios),
      },
      android: { widths: [360, 393, 412], scales: [1, 1.3, 1.5, 2] },
    } as const;
    for (const platform of ["ios", "android"] as const)
      for (const windowWidth of phones[platform].widths)
        for (const fontScale of phones[platform].scales)
          for (const state of states) {
            const p = syncPill(state);
            const bar = screenBarPillLayout({
              platform,
              fontScale,
              windowWidth,
              action: "Edit",
              trailing: false,
              pillLabel: p.label,
              pillWord: p.word,
            });
            const at = `${platform} ${windowWidth} at ${fontScale}× with ${p.label}`;
            assert.ok(bar.titleRoom >= 0, `Edit crowded: ${at}`);
            assert.ok(bar.action >= touchTarget[platform].size, at);
            assert.equal(bar.title, barShowsTitle(platform, fontScale), at);
          }
  });

  it("lets a bar's text button grow to 1.3× on Android and hold, like the pill", () => {
    assert.equal(barText.maxScale.android, barMaxScale("android", "pill"));
    const edit = (fontScale: number) =>
      screenBarPillLayout({
        platform: "android",
        fontScale,
        windowWidth: 393,
        action: "Save changes",
        trailing: false,
        pillLabel: "Saved on device",
      }).action;
    assert.ok(edit(1.3) > edit(1));
    assert.equal(edit(2), edit(1.3));
    const sites = source("../src/sites/ui.tsx");
    assert.match(sites, /maxScale=\{barText\.maxScale\[platform\]\}/);
    assert.match(sites, /minWidth: layout\.action/);
  });
});
