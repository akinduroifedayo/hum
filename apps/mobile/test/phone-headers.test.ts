import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";
import * as layout from "../src/shell/layout.ts";

// One header standard on the phone (#672, #673, #655, #660). The shared bar
// module (`sites/ui.tsx`) owns the back pill, More, the sheet dismiss and the
// sheet header; screens pass words and callbacks to it and draw none of them.

const OWNER = "sites/ui.tsx";

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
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
const screens = () =>
  files().filter((f) => f !== OWNER && f !== "shell/icons.tsx");

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;
const parse = (file: string) =>
  ts.createSourceFile(
    file,
    source(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
const opening = (el: Jsx) => (ts.isJsxElement(el) ? el.openingElement : el);
const tag = (el: Jsx) => opening(el).tagName.getText();
const attr = (el: Jsx, name: string) => {
  const found = opening(el).attributes.properties.find(
    (a) => ts.isJsxAttribute(a) && a.name.getText() === name,
  );
  if (!found || !ts.isJsxAttribute(found)) return undefined;
  const value = found.initializer;
  if (!value) return "";
  return ts.isStringLiteral(value) ? value.text : value.getText();
};
/** The expression an attribute holds, to run. */
const attrNode = (el: Jsx, name: string): ts.Expression => {
  const found = opening(el).attributes.properties.find(
    (a) => ts.isJsxAttribute(a) && a.name.getText() === name,
  );
  const value =
    found && ts.isJsxAttribute(found) ? found.initializer : undefined;
  assert.ok(value && ts.isJsxExpression(value) && value.expression, name);
  return value.expression;
};
const isJsx = (n: ts.Node): n is Jsx =>
  ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);
const jsxIn = (node: ts.Node): Jsx[] => {
  const out: Jsx[] = [];
  const walk = (n: ts.Node) => {
    if (isJsx(n)) out.push(n);
    ts.forEachChild(n, walk);
  };
  walk(node);
  return out;
};
const line = (file: string, tree: ts.SourceFile, el: ts.Node) =>
  `${file}:${tree.getLineAndCharacterOfPosition(el.getStart()).line + 1}`;

/** A name's function, declared in a block enclosing `from`. */
const declaredAbove = (from: ts.Node, name: string) => {
  for (let at: ts.Node | undefined = from; at; at = at.parent) {
    if (!ts.isBlock(at)) continue;
    for (const statement of at.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
        return statement;
      if (ts.isVariableStatement(statement))
        for (const d of statement.declarationList.declarations)
          if (d.name.getText() === name && d.initializer) return d.initializer;
    }
  }
  return undefined;
};

const element = Symbol("element");
interface Element {
  [element]: true;
  type: unknown;
  props: Record<string, unknown>;
}

/**
 * Runs `node` (an expression, JSX included) as the screen wrote it. A free
 * name comes from `fakes`, else from a function declared above `node`, run
 * the same way, else an inert stand-in. JSX builds plain `{ type, props }`.
 */
const run = (node: ts.Node, fakes: Record<string, unknown>): unknown => {
  const cache = new Map<string, unknown>();
  const names: Record<string, unknown> = new Proxy(fakes, {
    has: (_, key) => typeof key === "string" && !(key in globalThis),
    // No `Symbol.unscopables`: `with` would hide every name behind it.
    get: (target, key) => {
      if (typeof key !== "string") return undefined;
      if (key === "React")
        return {
          createElement: (
            type: unknown,
            props: object,
            ...children: unknown[]
          ) =>
            ({
              [element]: true,
              type,
              props: { ...props, children },
            }) as Element,
        };
      if (key in target) return target[key];
      if (!cache.has(key)) {
        const declared = declaredAbove(node, key);
        cache.set(
          key,
          declared &&
            (ts.isArrowFunction(declared) ||
              ts.isFunctionExpression(declared) ||
              ts.isFunctionDeclaration(declared))
            ? compile(declared)
            : { inert: key },
        );
      }
      return cache.get(key);
    },
  });
  const compile = (code: ts.Node) => {
    const js = ts
      .transpileModule(`(${code.getText()})`, {
        fileName: "screen.tsx",
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.React,
        },
      })
      .outputText.replace(/^"use strict";/, "")
      .trim()
      .replace(/;$/, "");
    // `with` is sloppy-mode only, so the code runs outside strict mode.
    return new Function("names", `with (names) { return ${js}; }`)(names);
  };
  return compile(node);
};

/** How often `pattern` appears in each screen file, where it appears at all. */
const counts = (pattern: RegExp) =>
  Object.fromEntries(
    screens()
      .map((f) => [f, source(f).match(pattern)?.length ?? 0] as const)
      .filter(([, n]) => n > 0),
  );

describe("one pushed-screen header on iPhone and Android (#672, #673)", () => {
  it("draws a back chevron or arrow only in the shared bar, never by hand", () => {
    // Every other left chevron or arrow, and why it isn't a screen's back.
    const notBack: Record<string, number> = {
      "documents/DocumentViewer.tsx": 1,
      "shell/ChartStep.tsx": 1,
      "reports/WorkReportScreen.tsx": 1, // the dates before these
      "reports/WorkReportSheets.tsx": 1, // the calendar's previous month
      "requests/RequestPhotos.tsx": 1,
      "work-orders/PlannerWeekScreen.tsx": 1, // the week stepper's previous week
      "work-orders/SlideToComplete.tsx": 1, // the slider thumb
      "work-orders/CloseOutSheet.tsx": 1, // a step back inside the close-out sheet
      "flags/FlagsScreen.tsx": 1, // a step back inside the flag photo sheet
      "locations/MovePicker.tsx": 1, // up one level in the picker's path
      "locations/AssetsTab.tsx": 1, // the Android search bar's close
    };
    assert.deepEqual(
      counts(/"(?:chevron|arrow)-left"/g),
      notBack,
      "pass `back={{ label, onPress }}` to ScreenBar, or use BackControl from src/sites/ui.tsx",
    );
  });

  it("draws More only in the shared bar, the frosted round control on iOS", () => {
    assert.deepEqual(
      counts(/"more-(?:horizontal|vertical)"/g),
      {
        "work-orders/TodayScreen.tsx": 1, // a card's More, not a bar's
        "asset-types/ui.tsx": 1, // a field row's menu, not a bar's
        "asset-types/DefaultPmSheet.tsx": 2,
        "inbox/NotificationFeed.tsx": 1, // a feed row's Mark read menu (#824 G2)
        "meters/MeterPage.tsx": 1, // a reading row's Void menu (#517)
      },
      "use MoreControl from src/sites/ui.tsx",
    );
  });

  it("gives no pushed screen its own leading control, except tasks that close", () => {
    const tasks = new Set([
      "labels/PrintScreen.tsx", // closes the print task
      "assets/picture.tsx", // Done on the full-size picture
      "requests/ReportProblemSheet.tsx", // Cancel on a new request
    ]);
    const problems: string[] = [];
    for (const file of screens()) {
      const tree = parse(file);
      for (const el of jsxIn(tree))
        if (
          tag(el) === "ScreenBar" &&
          attr(el, "kind") === "screen" &&
          attr(el, "leading") !== undefined &&
          !tasks.has(file)
        )
          problems.push(`${line(file, tree, el)} passes its own leading`);
    }
    assert.deepEqual(problems, [], "pass `back` to ScreenBar instead");
  });

  it("puts the shared back and More in the shell's own bars too", () => {
    const between = (file: string, from: string, to: string) => {
      const text = source(file);
      return text.slice(text.indexOf(from), text.indexOf(to));
    };
    const level = between(
      "locations/AssetsTab.tsx",
      "function LevelBar(",
      "function LevelTitle(",
    );
    assert.match(level, /<BackControl\b/);
    // An asset's page and a work order draw theirs through the one RecordBar.
    const record = source("work-orders/RecordBar.tsx");
    assert.match(record, /<BackControl\b/);
    assert.match(record, /<MoreControl\b/);
    assert.match(source("locations/AssetsTab.tsx"), /<RecordBar\b/);
    const inbox = between(
      "shell/PhoneShell.tsx",
      "function InboxBar(",
      "interface HeaderProps",
    );
    assert.match(inbox, /<BackControl\b/);
    assert.doesNotMatch(source("people/ui.tsx"), /function BackButton\b/);
    assert.doesNotMatch(
      source("asset-types/TypeScreen.tsx"),
      /function MoreButton\b/,
    );
  });

  it("shows the iOS back pill's chevron alone from AX1, and gives the room back", () => {
    const ui = source(OWNER);
    const frosted = ui.slice(
      ui.indexOf("export function BackControl("),
      ui.indexOf("export function MoreControl("),
    );
    assert.match(frosted, /chevronOnly\(platform, fontScale\)/);
    const at = (fontScale: number) =>
      layout.screenBarPillLayout({
        platform: "ios",
        fontScale,
        windowWidth: 390,
        action: "",
        trailing: true,
        pillLabel: "Synced · Just now",
        back: "Pump P-101 discharge line",
      }).titleRoom;
    assert.ok(
      at(1.786) > at(1.353),
      "the chevron alone frees the label's room",
    );
  });

  it("keeps a sync-pill screen's title in the content, with no title fit to measure (#717)", () => {
    assert.equal(
      (layout as Record<string, unknown>).titlePlacement,
      undefined,
      "no title placement by text size alone",
    );
    const ui = source("sites/ui.tsx");
    assert.doesNotMatch(ui, /useBarTitle|barSyncStates|\bplace\?: /);
    assert.match(ui, /export function PageTitle\(/);
    assert.doesNotMatch(source("shell/sync.ts"), /barSyncStates/);
    for (const file of [
      "work-orders/PlannerWeekScreen.tsx",
      "documents/DocumentsEntry.tsx",
      "documents/WorkOrderDocuments.tsx",
    ]) {
      const s = source(file);
      assert.doesNotMatch(s, /useBarTitle|\splace=\{/, file);
      assert.match(s, /<PageTitle/, file);
    }
  });
});

describe("one phone sheet header (#655)", () => {
  it("draws no sheet dismiss by hand beside a sheet title: SheetDismiss owns it", () => {
    // A Press holding the close icon, or a Cancel BarButton, next to a header.
    const dismiss = (el: Jsx) =>
      (tag(el) === "Press" &&
        ts.isJsxElement(el) &&
        el.children
          .filter(isJsx)
          .some((k) => tag(k) === "Icon" && attr(k, "name") === "close")) ||
      (tag(el) === "BarButton" && /cancel/i.test(attr(el, "label") ?? ""));
    // Left as they are, and why. Each count is per file.
    const known: Record<string, number> = {
      "auth/Picker.tsx": 1, // the shared picker sheet; not in #655's list
      "shell/SiteSheet.tsx": 1, // the site sheet; not in #655's list
      // Change status: the bottom sheet's Cancel moves above the title at
      // large text (sheetLayout, #502); the rows are its confirms.
      "work-orders/WorkOrdersScreen.tsx": 1,
    };
    const found: Record<string, number> = {};
    const problems: string[] = [];
    for (const file of screens()) {
      const tree = parse(file);
      for (const el of jsxIn(tree)) {
        if (!ts.isJsxElement(el)) continue;
        const kids = el.children.flatMap((k) =>
          isJsx(k)
            ? [k]
            : ts.isJsxExpression(k) && k.expression
              ? jsxIn(k.expression)
              : [],
        );
        if (
          kids.some(dismiss) &&
          el.children
            .filter(isJsx)
            .some(
              (k) =>
                tag(k) === "HumText" &&
                attr(k, "accessibilityRole") === "header",
            )
        ) {
          found[file] = (found[file] ?? 0) + 1;
          if (found[file] > (known[file] ?? 0))
            problems.push(
              `${line(file, tree, el)} draws its own sheet dismiss`,
            );
        }
      }
    }
    assert.deepEqual(
      problems,
      [],
      "use SheetDismiss or SheetHeader from src/sites/ui.tsx",
    );
    assert.deepEqual(
      found,
      known,
      "a known exception moved to the standard: drop it",
    );
  });

  it("dismisses the asset-type forms and drawing picker with the shared controls", () => {
    const forms = source("asset-types/ui.tsx");
    const sheet = forms.slice(forms.indexOf("function SheetBar("));
    assert.equal(
      sheet.match(/<SheetDismiss\b/g)?.length ?? 0,
      2,
      "FormSheet's iOS bar and Android dialog both use SheetDismiss",
    );
    for (const file of ["asset-types/ui.tsx", "asset-types/NewTypeSheet.tsx"])
      assert.doesNotMatch(
        source(file),
        /name="close"/,
        `${file} draws its own ×`,
      );
    assert.match(source("asset-types/NewTypeSheet.tsx"), /<SheetHeader\b/);
  });

  it("builds no title-and-Cancel row by hand: SheetHeader owns it", () => {
    const problems: string[] = [];
    // The draft week's row is a step back to the draft above its title, not
    // a sheet's Cancel.
    const stepBack = new Set(["work-orders/DraftWeekSheet.tsx"]);
    for (const file of screens().filter((f) => !stepBack.has(f))) {
      const tree = parse(file);
      for (const el of jsxIn(tree)) {
        if (!ts.isJsxElement(el)) continue;
        const kids = el.children.filter(isJsx);
        if (
          kids.some((k) => tag(k) === "TextButton") &&
          kids.some(
            (k) =>
              tag(k) === "HumText" && attr(k, "accessibilityRole") === "header",
          )
        )
          problems.push(`${line(file, tree, el)} builds its own sheet header`);
      }
    }
    assert.deepEqual(problems, [], "use SheetHeader from src/sites/ui.tsx");
  });

  it("keeps SheetHeader in the shared bar module, used by the pinned-primary sheets", () => {
    assert.match(source(OWNER), /export function SheetHeader\(/);
    for (const file of screens())
      assert.doesNotMatch(
        source(file),
        /function SheetHeader\(/,
        `${file} defines its own SheetHeader`,
      );
    for (const file of [
      "work-orders/AddOtherCostSheet.tsx",
      "cost/CorrectOtherCostSheet.tsx",
      "work-orders/HoldSection.tsx",
      "cost/TimeEntries.tsx",
      // A pinned primary: title leading, Cancel trailing on iPhone (L565).
      "people/AddPersonSheet.tsx",
      "locations/MovePicker.tsx",
    ])
      assert.match(source(file), /<SheetHeader\b/, file);
  });

  it("keeps every SheetHeader off the sheet's rounded corners", () => {
    // SheetHeader has no side padding of its own: the caller's style or the
    // padded card around it insets the title and Cancel (#1121).
    const padded = new Set([
      "work-orders/HoldSection.tsx",
      "cost/TimeEntries.tsx",
      "parts/BinCountSheet.tsx",
    ]);
    const problems: string[] = [];
    for (const file of screens().filter((f) => !padded.has(f))) {
      const tree = parse(file);
      for (const el of jsxIn(tree))
        if (tag(el) === "SheetHeader" && attr(el, "style") === undefined)
          problems.push(`${line(file, tree, el)} touches the sheet's edges`);
    }
    assert.deepEqual(problems, [], "pass SheetHeader a style with the margin");
  });

  it("gives a full-screen sheet Cancel on iOS and × on Android through one dismiss", () => {
    // Sheets whose leading is something else, and what it is.
    const own = new Set([
      "labels/EditCode.tsx", // a close control on both platforms
      "assets/MainPhotoScreen.tsx", // Done, held while a photo uploads
      "people/PersonAdded.tsx", // iOS confirms with Done at the end
      "flags/FlagsScreen.tsx", // Back between its steps, a close on the first
    ]);
    const problems: string[] = [];
    for (const file of screens()) {
      const tree = parse(file);
      for (const el of jsxIn(tree)) {
        if (tag(el) !== "ScreenBar" || attr(el, "kind") !== "sheet") continue;
        if (attr(el, "leading") !== undefined && !own.has(file))
          problems.push(`${line(file, tree, el)} builds its own dismiss`);
      }
    }
    assert.deepEqual(problems, [], "pass `dismiss` to ScreenBar instead");
    const ui = source(OWNER);
    const sheetHeader = ui.slice(ui.indexOf("export function SheetHeader("));
    assert.match(sheetHeader, /<SheetDismiss\b/);
    assert.match(sheetHeader, /type="title-section"/);
  });

  it("sets an Android full-screen sheet's × at the top app bar inset, not the screen margin", () => {
    const bar = (layout as Record<string, unknown>).androidTopBar;
    // Material 3: a 24dp icon in a 48dp target 4dp from the edge, the title
    // on the 72dp keyline.
    assert.deepEqual(bar, { edge: 4, target: 48, icon: 24, keyline: 72 });
    const ui = source(OWNER);
    const header = ui.slice(
      ui.indexOf("export function SheetHeader("),
      ui.indexOf("\n}\n", ui.indexOf("export function SheetHeader(")),
    );
    const android = header.slice(
      0,
      header.indexOf("styles.sheetHeaderStacked"),
    );
    // The shared header owns the inset: it comes after the caller's style,
    // so a screen's own margin can't push the × in.
    assert.match(android, /style,\s*styles\.sheetHeaderAndroid\]/);
    const styleOf = (name: string) => {
      const at = ui.indexOf(`  ${name}: {`);
      return ui.slice(at, ui.indexOf("},", at));
    };
    assert.match(
      styleOf("sheetHeaderAndroid"),
      /paddingLeft: androidTopBar\.edge/,
    );
    assert.match(
      styleOf("sheetHeaderAndroid"),
      /gap: androidTopBar\.keyline - androidTopBar\.edge - androidTopBar\.target/,
    );
    assert.match(styleOf("barIcon"), /width: androidTopBar\.target/);
  });

  it("names the Cancel work order sheet's dismiss Close on iPhone, Cancel elsewhere", () => {
    const file = "work-orders/WorkOrdersScreen.tsx";
    const text = source(file);
    const frame = text.slice(
      text.indexOf("function ReasonFrame("),
      text.indexOf("function ReasonScreen("),
    );
    // ReasonFrame takes the header dismiss's word; Cancel when none is given.
    assert.match(frame, /dismiss = words\.cancel/);
    assert.match(frame, /cancel=\{dismiss\}/);
    const tree = parse(file);
    const frames = jsxIn(tree).filter((el) => tag(el) === "ReasonFrame");
    const named = frames.filter((el) => attr(el, "dismiss") !== undefined);
    assert.equal(named.length, 1, "only the Cancel work order sheet names it");
    assert.equal(
      attr(named[0] as Jsx, "dismiss"),
      '{move === "cancel" ? words.close : undefined}',
    );
  });
  it("opens work order sections and the platform's More menu independently", () => {
    const tree = parse("work-orders/WorkOrdersScreen.tsx");
    const bars = jsxIn(tree).filter((el) => tag(el) === "RecordBar");
    assert.equal(bars.length, 1);
    const bar = bars[0] as Jsx;
    const actions = [{ kind: "edit" }];
    for (const native of [true, false])
      for (const some of [true, false]) {
        const menus: unknown[][] = [];
        const steps: unknown[] = [];
        const value = (name: string) =>
          run(attrNode(bar, name), {
            actions: some ? actions : [],
            t: (key: string) => key,
            showMenu: (...args: unknown[]) => {
              menus.push(args);
              return native; // iOS shows its own menu; Android has none
            },
            setStep: (next: unknown) => steps.push(next),
          });
        (value("onSections") as () => void)();
        assert.deepEqual(steps.splice(0), [{ kind: "sections" }]);
        assert.equal(menus.length, 0);
        const onMore = value("onMore");
        if (!some) {
          assert.equal(onMore, null, "no More without an action");
          continue;
        }
        assert.equal(typeof onMore, "function", "More has an onPress");
        (onMore as () => void)();
        if (native) {
          assert.equal(menus.length, 1, "iOS opens the action menu");
          assert.deepEqual(menus[0]?.[1], actions, "with the order's actions");
        } else
          assert.deepEqual(steps, [{ kind: "more" }], "Android opens More");
      }
    // The bar draws one of each, wired to its own handler.
    const owner = source("work-orders/RecordBar.tsx");
    assert.match(
      owner,
      /label=\{t\("mobile\.assetSections\.go"\)\}\s+onPress=\{onSections\}/,
    );
    assert.match(
      owner,
      /moreLabel = t\("mobile\.work-orders\.WorkOrdersScreen\.more"\)/,
    );
    assert.match(
      owner,
      /\{onMore \? <MoreControl label=\{moreLabel\} onPress=\{onMore\} \/>/,
    );
  });
});

describe("the Sites discard confirm is the system dialog (#660)", () => {
  it("asks with Alert on Android and draws no dialog of its own", () => {
    assert.equal(
      existsSync(new URL("../src/sites/DiscardDialog.tsx", import.meta.url)),
      false,
    );
    const ask = readFileSync(
      new URL("../src/sites/ask-discard.ts", import.meta.url),
      "utf8",
    );
    assert.match(ask, /Alert\.alert\(/);
    assert.doesNotMatch(source("sites/SiteForm.tsx"), /Dialog\b/);
  });
});
