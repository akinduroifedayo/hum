import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import ts from "typescript";
import { documentCopy } from "../src/documents/model.ts";
import { workOrderDocumentsCopy } from "../src/documents/work-order-documents.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #717: title in content. Android pushed screens with a sync pill (Planner
// week, Documents, Work order documents) keep the page title in the content
// at every width and text size; the bar holds Back, the sync pill and the
// overflow menu, with no title. The content title is the screen's heading
// and pane title: TalkBack lands on it when the screen arrives.
//
// The regression table is the round-8 sweep: 3 screens × their titles ×
// 1/1.3/1.5× × 360/412dp × 4 sync states, 54 title/scale/width cases. Each
// bar renders as shipped (render-bar.ts) with the title the screen hands it,
// read from the screen's source, beside the screen's content title.

const states: Record<string, SyncState> = {
  "Saved on device": { kind: "saved-on-device" },
  "No connection": { kind: "no-connection" },
  "Uploading · 0 of 2": { kind: "uploading", done: 0, total: 2 },
  Synced: { kind: "synced", ago: "just-now" },
};
const scales = [1, 1.3, 1.5];
const widths = [360, 412];
const noop = () => {};

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

/** The screens that keep their title in the content, with the titles shown. */
const screens: {
  name: string;
  file: string;
  back: string;
  more: boolean;
  titles: string[];
}[] = [
  {
    name: "Planner week",
    file: "work-orders/PlannerWeekScreen.tsx",
    back: t(
      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.back.label",
    ),
    more: true,
    titles: [t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.title")],
  },
  {
    name: "Documents",
    file: "documents/DocumentsEntry.tsx",
    back: "Pump P-101",
    more: false,
    titles: [
      documentCopy.documents,
      documentCopy.technical,
      documentCopy.add,
      documentCopy.replace,
      "Pump manual",
    ],
  },
  {
    name: "Work order documents",
    file: "documents/WorkOrderDocuments.tsx",
    back: "WO-1039",
    more: false,
    titles: [
      workOrderDocumentsCopy.entry,
      workOrderDocumentsCopy.add,
      documentCopy.replace,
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

/** What the screen hands its ScreenBar as `title`, as source text. */
function barTitle(file: string) {
  const [el] = jsx(file, "ScreenBar");
  assert.ok(el, `${file}: a ScreenBar`);
  const found = opening(el).attributes.properties.find(
    (a) => ts.isJsxAttribute(a) && a.name.getText() === "title",
  );
  assert.ok(found && ts.isJsxAttribute(found), `${file}: ScreenBar title`);
  return found.initializer?.getText() ?? "";
}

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

/** Every frame of the bar, given what the screen gives it on Android. */
function barFrames(c: Case) {
  const given = barTitle(c.screen.file);
  return mount(world(c), "sites/ui.tsx", "ScreenBar").show((component) => ({
    kind: "screen",
    // `{null}` is no title; anything else puts the title in the bar.
    title: given === "{null}" ? null : c.title,
    back: { label: c.screen.back, onPress: noop },
    trailing: c.screen.more
      ? h(component("MoreControl"), { label: "More", onPress: noop })
      : undefined,
  }));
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

/** Anything wrong with one bar frame beside the settled content title. */
function wrongs(c: Case, bar: Drawn, content: Drawn, focus: unknown[]) {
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
  const back = bar.parts.find(
    (p) =>
      !measuring(p) && p.path.includes("/BackControl>") && p.type === "Press",
  );
  if (back?.props.label !== `Back to ${c.screen.back}`)
    wrong.push(`Back reads "${String(back?.props.label)}"`);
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
            for (const d of barFrames(c))
              for (const w of wrongs(c, d, settled, content.focus))
                out.push(`${at}: ${w}`);
          }
        }
  // One line per case and fault, not per frame and sync state.
  return { out: [...new Set(out)], cases };
}

describe("Android pushed screens with a sync pill keep the title in the content (#717)", () => {
  it("hands the bar no title and draws the content title on every render", () => {
    const off: string[] = [];
    for (const screen of screens) {
      const given = barTitle(screen.file);
      if (given !== "{null}")
        off.push(`${screen.name}: ScreenBar title=${given}`);
      if (!contentTitleAlways(screen.file))
        off.push(`${screen.name}: no unconditional PageTitle in its content`);
    }
    assert.deepEqual(off, []);
  });

  it("across 54 cases: no bar title, one header title in the content, controls on the bar, Back to the parent", () => {
    const { out, cases } = sweep();
    assert.equal(cases.size, 54);
    assert.deepEqual(out, []);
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
      .show(() => ({ children: documentCopy.documents }))
      .slice(-1) as Drawn[];
    const heading = d?.parts.find((p) => p.type === "HumText");
    assert.equal(heading?.props.accessibilityRole, "header");
    assert.deepEqual(focus, []);
  });
});
