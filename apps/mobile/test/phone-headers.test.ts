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

/**
 * Presses `el`'s `prop` handler as the screen wrote it: an inline function,
 * or the name of one declared in an enclosing block. Every name it closes
 * over comes from `scope`; anything else is an inert stand-in.
 */
const press = (el: Jsx, prop: string, scope: Record<string, unknown>) => {
  const found = opening(el).attributes.properties.find(
    (a) => ts.isJsxAttribute(a) && a.name.getText() === prop,
  );
  assert.ok(found && ts.isJsxAttribute(found), `no ${prop}`);
  const value = found.initializer;
  assert.ok(value && ts.isJsxExpression(value) && value.expression);
  let fn: ts.Node = value.expression;
  if (ts.isIdentifier(fn)) {
    const name = fn.text;
    let declared: ts.Node | undefined;
    for (let at: ts.Node | undefined = el; at && !declared; at = at.parent) {
      if (!ts.isBlock(at)) continue;
      for (const statement of at.statements) {
        if (
          ts.isFunctionDeclaration(statement) &&
          statement.name?.text === name
        )
          declared = statement;
        if (ts.isVariableStatement(statement))
          for (const d of statement.declarationList.declarations)
            if (d.name.getText() === name) declared = d.initializer;
      }
    }
    assert.ok(declared, `${prop}={${name}} is declared nowhere above it`);
    fn = declared;
  }
  const js = ts
    .transpileModule(`(${fn.getText()})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    })
    .outputText.replace(/^"use strict";/, "")
    .trim()
    .replace(/;$/, "");
  const names = new Proxy(scope, {
    has: (_, key) => typeof key === "string" && !(key in globalThis),
    get: (target, key) =>
      typeof key === "string" && key in target ? target[key] : { key },
  });
  // `with` is sloppy-mode only, so the handler runs outside strict mode.
  const handler = new Function("names", `with (names) { return ${js}; }`)(
    names,
  ) as () => void;
  handler();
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
    assert.match(level, /<MoreControl\b/);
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

  it("puts an Android title inline in the bar, and in the content from 1.5×", () => {
    const place = (layout as Record<string, unknown>).titlePlacement as
      | ((
          p: "ios" | "android",
          s: number,
        ) => { bar: boolean; content: boolean })
      | undefined;
    assert.equal(typeof place, "function", "layout.ts exports titlePlacement");
    if (!place) return;
    assert.deepEqual(place("android", 1), { bar: true, content: false });
    assert.deepEqual(place("android", 1.3), { bar: true, content: false });
    assert.deepEqual(place("android", 1.5), { bar: false, content: true });
    assert.deepEqual(place("ios", 1), { bar: false, content: true });
    assert.deepEqual(place("ios", 3), { bar: false, content: true });
    for (const file of [
      "work-orders/PlannerWeekScreen.tsx",
      "documents/DocumentsEntry.tsx",
      "documents/WorkOrderDocuments.tsx",
    ])
      assert.match(source(file), /titlePlacement\(/, file);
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

  it("gives a full-screen sheet Cancel on iOS and × on Android through one dismiss", () => {
    // Sheets whose leading is something else, and what it is.
    const own = new Set([
      "labels/EditCode.tsx", // a close control on both platforms
      "assets/MainPhotoScreen.tsx", // Done, held while a photo uploads
      "people/PersonAdded.tsx", // iOS confirms with Done at the end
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
  it("opens the work order's More from its bar on both platforms", () => {
    const tree = parse("work-orders/WorkOrdersScreen.tsx");
    const more = jsxIn(tree).filter((el) => tag(el) === "MoreControl");
    assert.equal(more.length, 1);
    const actions = [{ kind: "edit" }];
    for (const native of [true, false]) {
      const menus: unknown[][] = [];
      const steps: unknown[] = [];
      press(more[0] as Jsx, "onPress", {
        actions,
        showMenu: (...args: unknown[]) => {
          menus.push(args);
          return native; // iOS shows its own menu; Android has none
        },
        setStep: (step: unknown) => steps.push(step),
      });
      if (native) {
        assert.equal(menus.length, 1, "iOS opens the action menu");
        assert.equal(menus[0]?.[1], actions, "with the order's actions");
      } else assert.deepEqual(steps, [{ kind: "more" }], "Android opens More");
    }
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
