import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import ts from "typescript";
import * as documents from "../src/documents/model.ts";
import { workOrderDocumentsCopy } from "../src/documents/work-order-documents.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { weekCopy } from "../src/work-orders/week-lock.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #717: title in content. Android pushed screens with a sync pill (Planner
// week, Documents, Work order documents) keep the page title in the content
// at every width and text size; the bar holds Back, the sync pill and the
// overflow menu, with no title. The content title is the screen's heading
// and pane title: TalkBack lands on it once per title the screen shows.
//
// The regression table is the round-8 sweep: 3 screens × their titles ×
// 1/1.3/1.5× × 360/412dp × 4 sync states, 54 title/scale/width cases. Each
// screen's own bar component renders as shipped (render-bar.ts), beside the
// screen's content title. What the bar shows (title, More, Back) is read from
// that render, not from the screen's source text.

const states: Record<string, SyncState> = {
  "Saved on device": { kind: "saved-on-device" },
  "No connection": { kind: "no-connection" },
  "Uploading · 0 of 2": { kind: "uploading", done: 0, total: 2 },
  Synced: { kind: "synced", ago: "just-now" },
};
const scales = [1, 1.3, 1.5];
const widths = [360, 412];

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

/** Names the screens' bar components use that the bar files don't hold. */
const extra = { t, weekCopy };

interface Spies {
  back: number;
  more: number;
}

/**
 * The screens that keep their title in the content: the bar component each
 * renders, the props it gets, and the titles shown. `overflow` is whether the
 * screen hands its bar overflow actions; a More is right only when it does
 * (design lead, #717 issuecomment-7561665155).
 */
const screens: {
  name: string;
  file: string;
  bar: { file: string; name: string };
  props: (spies: Spies) => Record<string, unknown>;
  overflow: boolean;
  back: string;
  titles: string[];
}[] = [
  {
    name: "Planner week",
    file: "work-orders/PlannerWeekScreen.tsx",
    bar: { file: "work-orders/PlannerWeekScreen.tsx", name: "WeekBar" },
    props: (spies) => ({
      onClose: () => spies.back++,
      onOptions: () => spies.more++,
    }),
    overflow: true,
    back: t(
      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.back.label",
    ),
    titles: [], // read from the screen's PageTitle below
  },
  {
    name: "Documents",
    file: "documents/DocumentsEntry.tsx",
    bar: { file: "documents/DocumentsEntry.tsx", name: "DocumentsBar" },
    props: (spies) => ({
      back: { label: "Pump P-101", onPress: () => spies.back++ },
    }),
    overflow: false,
    back: "Pump P-101",
    titles: [
      documents.documentCopy.documents,
      documents.documentCopy.technical,
      documents.documentCopy.add,
      documents.documentCopy.replace,
      "Pump manual",
    ],
  },
  {
    name: "Work order documents",
    file: "documents/WorkOrderDocuments.tsx",
    bar: { file: "documents/DocumentsEntry.tsx", name: "DocumentsBar" },
    props: (spies) => ({
      back: { label: "WO-1039", onPress: () => spies.back++ },
    }),
    overflow: false,
    back: "WO-1039",
    titles: [
      workOrderDocumentsCopy.entry,
      workOrderDocumentsCopy.add,
      documents.documentCopy.replace,
    ],
  },
];

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;
const opening = (el: Jsx) => (ts.isJsxElement(el) ? el.openingElement : el);
function jsx(file: string, name: string): Jsx[] {
  const tree = ts.createSourceFile(
    file,
    source(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const out: Jsx[] = [];
  const walk = (n: ts.Node) => {
    if (
      (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) &&
      opening(n).tagName.getText() === name
    )
      out.push(n);
    ts.forEachChild(n, walk);
  };
  walk(tree);
  return out;
}

/** The function declaration `name` in `file`. */
function declared(file: string, name: string) {
  const tree = ts.createSourceFile(
    file,
    source(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  return tree.statements.find(
    (s): s is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(s) && s.name?.text === name,
  );
}

const inside = (n: ts.Node, fn: ts.Node | undefined) =>
  !!fn && n.pos >= fn.pos && n.end <= fn.end;

const attribute = (el: Jsx, name: string) =>
  opening(el).attributes.properties.find(
    (a): a is ts.JsxAttribute =>
      ts.isJsxAttribute(a) && a.name.getText() === name,
  );

/** The catalog keys of the `t("…")` calls the screen's PageTitle shows. */
function pageTitleKeys(file: string) {
  const keys: string[] = [];
  for (const el of jsx(file, "PageTitle"))
    if (ts.isJsxElement(el))
      el.children.forEach(function walk(n: ts.Node) {
        if (
          ts.isCallExpression(n) &&
          n.expression.getText() === "t" &&
          n.arguments[0] &&
          ts.isStringLiteral(n.arguments[0])
        )
          keys.push(n.arguments[0].text);
        ts.forEachChild(n, walk);
      });
  return keys;
}

(screens[0] as (typeof screens)[number]).titles = pageTitleKeys(
  "work-orders/PlannerWeekScreen.tsx",
).map((key) => (t as (key: string) => string)(key));

/**
 * Whether the screen draws its content title on every render of its scroll
 * content: one `PageTitle`, with no condition between it and the ScrollView.
 */
function contentTitleAlways(file: string) {
  const found = jsx(file, "PageTitle");
  if (found.length !== 1) return false;
  for (let at = (found[0] as Jsx).parent; at; at = at.parent) {
    if (
      ts.isJsxElement(at) &&
      at.openingElement.tagName.getText() === "ScrollView"
    )
      return true;
    if (ts.isConditionalExpression(at) || ts.isBinaryExpression(at))
      return false;
  }
  return false;
}

type Part = Drawn["parts"][number];
const named = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
const measuring = (p: Part) => p.path.includes("/MeasureLayer");
const said = (p: Part): string =>
  [p.props.children]
    .flat(4)
    .filter((c) => typeof c === "string")
    .join("");

interface Case {
  screen: (typeof screens)[number];
  title: string;
  state: string;
  scale: number;
  width: number;
}

const world = (c: Case): World => ({
  platform: "android",
  fontScale: c.scale,
  width: c.width,
  sync: states[c.state] as SyncState,
});

/** Every frame of the screen's own bar component, as it renders on Android. */
function barFrames(c: Case, spies: Spies) {
  return mount(world(c), c.screen.bar.file, c.screen.bar.name, extra).show(() =>
    c.screen.props(spies),
  );
}

/** Every frame of the content title, and where it moved TalkBack's focus. */
function contentFrames(c: Case) {
  const focus: unknown[] = [];
  const frames = mount(
    { ...world(c), focus },
    "sites/ui.tsx",
    "PageTitle",
  ).show(() => ({ children: c.title }));
  return { frames, focus };
}

const pressOf = (d: Drawn, control: string) =>
  d.parts.find(
    (p) =>
      !measuring(p) && p.path.includes(`/${control}>`) && p.type === "Press",
  );

/** Anything wrong with one bar frame beside the settled content title. */
function wrongs(
  c: Case,
  bar: Drawn,
  content: Drawn,
  focus: unknown[],
  spies: Spies,
) {
  const wrong: string[] = [];
  const titles = (d: Drawn) =>
    d.parts.filter(
      (p) =>
        p.type === "HumText" &&
        !measuring(p) &&
        (p.props.accessibilityRole === "header" || said(p) === c.title),
    );
  const inBar = titles(bar);
  if (inBar.length > 0)
    wrong.push(`a title in the bar: "${said(inBar[0] as Part)}"`);
  const inContent = titles(content);
  if (inBar.length + inContent.length !== 1)
    wrong.push(`${inBar.length + inContent.length} titles`);
  const heading = inContent[0];
  if (!heading || said(heading) !== c.title)
    wrong.push("no content title with the screen's words");
  else if (heading.props.accessibilityRole !== "header")
    wrong.push("the content title isn't a header");
  // The pane title: TalkBack lands on it once as the screen arrives.
  if (focus.length !== 1)
    wrong.push(`TalkBack's focus moved to the title ${focus.length} times`);
  // TalkBack hears one title: the hidden measuring layer holds none.
  for (const p of bar.parts)
    if (measuring(p) && p.props.accessibilityRole === "header")
      wrong.push("a header in the measuring layer");
    else if (measuring(p) && p.type === "HumText" && said(p) === c.title)
      wrong.push("the title in the measuring layer");
  // Back, the pill and More stay on the bar (styles.androidBar's padding).
  for (const p of bar.parts)
    if (
      !measuring(p) &&
      ["BackControl", "BarPill", "MoreControl"].includes(named(p.type))
    ) {
      const f = frame(p.node);
      if (f.x < 3.5 || f.x + f.width > c.width - 3.5)
        wrong.push(`${named(p.type)} at x=${f.x}..${f.x + f.width}`);
    }
  if (!bar.parts.some((p) => !measuring(p) && named(p.type) === "BarPill"))
    wrong.push("no sync pill");
  // Back names the parent and takes the screen back.
  const back = pressOf(bar, "BackControl");
  if (back?.props.label !== `Back to ${c.screen.back}`)
    wrong.push(`Back reads "${String(back?.props.label)}"`);
  const backs = spies.back;
  (back?.props.onPress as (() => void) | undefined)?.();
  if (spies.back !== backs + 1) wrong.push("Back doesn't take the screen back");
  // More only with overflow actions, and never an empty menu.
  const more = pressOf(bar, "MoreControl");
  if (more && !c.screen.overflow) wrong.push("a More with no overflow actions");
  if (!more && c.screen.overflow)
    wrong.push("no More for the overflow actions");
  if (more) {
    const mores = spies.more;
    (more.props.onPress as (() => void) | undefined)?.();
    if (spies.more !== mores + 1) wrong.push("More opens nothing");
  }
  return wrong;
}

function sweep() {
  const out: string[] = [];
  const cases = new Set<string>();
  for (const screen of screens)
    for (const title of screen.titles)
      for (const scale of scales)
        for (const width of widths) {
          const at = `${screen.name} "${title}" ${width}dp ${scale}×`;
          cases.add(at);
          for (const state of Object.keys(states)) {
            const c = { screen, title, state, scale, width };
            let content: ReturnType<typeof contentFrames>;
            try {
              content = contentFrames(c);
            } catch (error) {
              out.push(`${at}: no content title (${(error as Error).message})`);
              continue;
            }
            const settled = content.frames.at(-1) as Drawn;
            const spies = { back: 0, more: 0 };
            let bars: Drawn[];
            try {
              bars = barFrames(c, spies);
            } catch (error) {
              out.push(`${at}: no bar (${(error as Error).message})`);
              continue;
            }
            for (const d of bars)
              for (const w of wrongs(c, d, settled, content.focus, spies))
                out.push(`${at}: ${w}`);
          }
        }
  // One line per case and fault, not per frame and sync state.
  return { out: [...new Set(out)], cases };
}

const android = (focus: unknown[]): World => ({
  platform: "android",
  fontScale: 1,
  width: 412,
  sync: states.Synced as SyncState,
  focus,
});

describe("Android pushed screens with a sync pill keep the title in the content (#717)", () => {
  it("renders each screen's bar from its own bar component, More wired to the screen's options", () => {
    const off: string[] = [];
    for (const screen of screens) {
      const fn = declared(screen.bar.file, screen.bar.name);
      if (!fn) {
        off.push(`${screen.bar.file}: no function ${screen.bar.name}`);
        continue;
      }
      // The screen draws no ScreenBar of its own beside its bar component.
      for (const el of jsx(screen.file, "ScreenBar"))
        if (!inside(el, fn) || screen.file !== screen.bar.file)
          off.push(`${screen.name}: a ScreenBar outside ${screen.bar.name}`);
      const used = jsx(screen.file, screen.bar.name);
      if (used.length !== 1)
        off.push(`${screen.name}: ${used.length} <${screen.bar.name}>`);
      if (!contentTitleAlways(screen.file))
        off.push(`${screen.name}: no unconditional PageTitle in its content`);
    }
    // Planner's More opens the week options, only when there are some.
    const [week] = jsx("work-orders/PlannerWeekScreen.tsx", "WeekBar");
    const options =
      week && attribute(week, "onOptions")?.initializer?.getText();
    if (!options || !/\bopenOptions\b/.test(options) || !/null/.test(options))
      off.push(`Planner: WeekBar onOptions=${String(options)}`);
    assert.deepEqual(off, []);
  });

  it("reads Planner's title from the key the screen shows, not the retired bar-title key", () => {
    const keys = pageTitleKeys("work-orders/PlannerWeekScreen.tsx");
    assert.deepEqual(keys, [
      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen",
    ]);
    const catalog = readFileSync(
      new URL(
        "../../../packages/i18n/src/messages/en/mobile.ts",
        import.meta.url,
      ),
      "utf8",
    );
    assert.equal(
      catalog.includes(
        '"mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.title"',
      ),
      false,
      "the retired bar-title key is still in the catalog",
    );
  });

  it("across 54 cases: no bar title, one header title in the content, controls on the bar, Back to the parent, More only with actions", () => {
    const { out, cases } = sweep();
    assert.equal(cases.size, 54);
    assert.deepEqual(out, []);
  });

  it("draws no More on Planner's bar when the week has no options", () => {
    const spies = { back: 0, more: 0 };
    const frames = mount(
      android([]),
      "work-orders/PlannerWeekScreen.tsx",
      "WeekBar",
      extra,
    ).show(() => ({ onClose: () => spies.back++, onOptions: null }));
    for (const d of frames) assert.equal(pressOf(d, "MoreControl"), undefined);
  });

  it("moves TalkBack to a new title at once, even when its bounds don't change, and not on a relayout", () => {
    const focus: unknown[] = [];
    const w = android(focus);
    const title = mount(w, "sites/ui.tsx", "PageTitle");
    const box = (d: Drawn[]) =>
      JSON.stringify((d.at(-1) as Drawn).root.getComputedLayout());
    // Work order documents shows its fallback title until the list has the
    // row, then the row's title, in the same scroll view.
    const first = title.show(() => ({ children: "Documents" }));
    assert.equal(focus.length, 1);
    const second = title.show(() => ({ children: "Pump P-1" }));
    assert.equal(
      box(first),
      box(second),
      "equal bounds: Fabric sends no onLayout",
    );
    assert.equal(focus.length, 2, "the new title takes focus");
    // A later resize is a relayout, not a new title.
    w.width = 360;
    title.show(() => ({ children: "Pump P-1" }));
    w.fontScale = 1.3;
    title.show(() => ({ children: "Pump P-1" }));
    assert.equal(focus.length, 2);
  });

  it("holds TalkBack's focus while a held title is under an alert, and moves it once when the alert closes", () => {
    const focus: unknown[] = [];
    const title = mount(android(focus), "sites/ui.tsx", "PageTitle");
    title.show(() => ({ children: "Pump manual", held: true }));
    assert.deepEqual(focus, []);
    title.show(() => ({ children: "Pump manual", held: false }));
    assert.equal(focus.length, 1);
    title.show(() => ({ children: "Pump manual", held: false }));
    assert.equal(focus.length, 1);
  });

  it("holds the Documents title while the note-saved alert is open", () => {
    // The helper the note save calls: hold, then alert, release on close.
    const log: string[] = [];
    const buttons: { text?: string; onPress?: () => void }[] = [];
    let options: { cancelable?: boolean; onDismiss?: () => void } = {};
    documents.alertHeld(
      (message, _body, given, opts) => {
        log.push(`alert ${message}`);
        buttons.push(...(given ?? []));
        options = opts ?? {};
      },
      "Note sent",
      (held) => log.push(`held ${held}`),
    );
    assert.deepEqual(log, ["held true", "alert Note sent"]);
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0]?.text, documents.documentCopy.ok);
    buttons[0]?.onPress?.();
    assert.equal(log.at(-1), "held false");
    assert.equal(options.cancelable, true);
    options.onDismiss?.();
    assert.equal(log.at(-1), "held false");
    // The note save uses it, and the content title follows the hold.
    const file = "documents/DocumentsEntry.tsx";
    const [title] = jsx(file, "PageTitle");
    const held = title && attribute(title, "held")?.initializer?.getText();
    assert.equal(held, "{notice}");
    const text = source(file);
    assert.match(
      text,
      /alertHeld\(\s*\(\.\.\.a\) => Alert\.alert\(\.\.\.a\),[^;]*setNotice/s,
    );
    const [form] = jsx(file, "DocumentNoteForm");
    const saved = form && attribute(form, "onSaved")?.initializer?.getText();
    assert.match(saved ?? "", /alertHeld/);
    assert.doesNotMatch(saved ?? "", /Alert\.alert\(\s*t\(/);
  });

  it("leaves iPhone's content title a heading that doesn't take VoiceOver's focus", () => {
    const focus: unknown[] = [];
    const [d] = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 390,
        sync: states.Synced as SyncState,
        focus,
      },
      "sites/ui.tsx",
      "PageTitle",
    )
      .show(() => ({ children: documents.documentCopy.documents }))
      .slice(-1) as Drawn[];
    const heading = d?.parts.find((p) => p.type === "HumText");
    assert.equal(heading?.props.accessibilityRole, "header");
    assert.deepEqual(focus, []);
  });
});
