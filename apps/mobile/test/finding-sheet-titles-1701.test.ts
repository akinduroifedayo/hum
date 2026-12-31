import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findingWords } from "@hum/session";
import { type Lines, largeTextScale, linesAt } from "../src/shell/layout.ts";
import { type Look, platforms, stage, styleOf } from "./draw-part.ts";
import { copy, files, phone } from "./inbox-1352.ts";
import {
  all,
  button,
  fieldNamed,
  has,
  pressable,
  right,
  said,
  tap,
  texts,
  typeName,
} from "./inbox-screen.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #1701: Android's bar cut "Link work to step 12" before its number. These
// draw the shipped sheets inside the shipped FormSheet. The kit estimates how
// wide words are, so this proves no limit is set on the title and that nothing
// is laid over it, not where a real phone breaks its lines.

const widths = [320, 346, 360, 376, 411];
const sizes = [1, 1.35, 1.5, 2, 3.1];
const step = 128;
const job = {
  id: "j1",
  code: "WO-1060",
  title: "Refit guard",
  title_by: null,
  site_id: "s1",
};
const long = "Arbeitsauftrag jetzt verbindlich verknüpfen";

const slot =
  (style: object = {}) =>
  (props: { style?: unknown; children?: unknown }) =>
    h("View", { style: [style, props.style], children: props.children });
/** What FormSheet needs of the phone round it. */
const window = {
  ...phone,
  largeTextScale,
  typePage: { cancel: "Cancel" },
  fieldForm: { close: "Close" },
  useBack: () => {},
  useBottomInset: () => 0,
  useTopInset: () => 0,
  useKeyboardShown: () => false,
  Modal: slot({ height: 640 }),
  KeyboardRoom: slot(),
  Screen: slot(),
  ScrollView: function ScrollView(p: {
    contentContainerStyle?: unknown;
    children: unknown;
  }) {
    return h("View", {
      style: { flexGrow: 1, flexShrink: 1 },
      children: h("View", {
        style: [{ flexShrink: 0 }, p.contentContainerStyle],
        children: p.children,
      }),
    });
  },
  SheetDismiss: function SheetDismiss() {
    return h("View", { style: { width: 48, height: 48 } });
  },
};

type Kind = "link" | "no_action" | "move";
const kinds: Kind[] = ["link", "no_action", "move"];
const titles: Record<Kind, string> = {
  link: `Link work to step ${step}`,
  no_action: `No action needed on step ${step}`,
  move: "Move what you recorded",
};
const confirms: Record<Kind, string> = {
  link: findingWords.link,
  no_action: findingWords.saveReason,
  move: copy.moveToChosen.confirm,
};

function sheet(kind: Kind, look: Look, translated = false) {
  const world = {
    kept: [] as unknown[],
    closed: 0,
    changed: false,
    work: [job] as unknown[],
  };
  const words = translated
    ? {
        ...findingWords,
        link: long,
        saveReason: long,
        linkTitle: (n: number) => `Arbeitsauftrag mit Prüfschritt ${n} koppeln`,
        noActionTitle: (n: number) =>
          `Für Prüfschritt ${n} ist keine Maßnahme erforderlich`,
      }
    : findingWords;
  const draw = stage(
    "work-orders/FindingSheet.tsx",
    kind === "move" ? "WorkSheet" : "FindingSheet",
    {
      ...look,
      extra: {
        ...window,
        words,
        useLeaveForm: (changed: boolean) => {
          world.changed = changed;
          return (leave: () => void) => leave();
        },
        OptionSheet: (p: { onPick: (id: string) => void }) => {
          pick = p.onPick;
          return h("View", {});
        },
      },
      more: files,
    },
  );
  let pick: (id: string) => void = () => {};
  const keep = (given: unknown) => {
    world.kept.push(given);
    return null;
  };
  const show = () =>
    draw({
      work: world.work,
      onClose: () => {
        world.closed++;
      },
      ...(kind === "move"
        ? {
            title: titles.move,
            intro: copy.moveToChosen.intro,
            confirm: translated ? long : confirms.move,
            gone: copy.moveToChosen.gone,
            onConfirm: keep,
          }
        : { kind, number: step, onSave: keep }),
    });
  return { world, show, pick: (id: string) => pick(id) };
}

/** What each sheet says under its title. */
const intros = [
  findingWords.linkIntro,
  findingWords.noActionIntro,
  copy.moveToChosen.intro,
];
/** FormSheet alone, as a form that asks for nothing special. */
const form = (over: object, look: Look = { platform: "android", width: 320 }) =>
  stage("asset-types/ui.tsx", "FormSheet", {
    ...look,
    extra: window,
    more: files,
  })({
    title: "Skip checkpoint",
    confirm: {
      label: "Save",
      disabled: false,
      busy: false,
      onPress: () => {},
    },
    onClose: () => {},
    children: h("View", { style: { height: 100 } }),
    ...over,
  });

const headings = (drawn: Drawn) =>
  texts(drawn).filter((p) => p.props.accessibilityRole === "header");
const bottom = (box: { y: number; height: number }) => box.y + box.height;

describe("The titles of the finding sheets (#1701)", () => {
  it("shows the whole title with its step number at every width and text size, and nothing over it", () => {
    for (const platform of platforms)
      for (const width of widths)
        for (const fontScale of sizes)
          for (const kind of kinds)
            for (const translated of [false, true]) {
              const at = `${kind} ${platform} ${width} at ${fontScale}${translated ? ", translated" : ""}`;
              const drawn = sheet(
                kind,
                { platform, width, fontScale },
                translated,
              ).show();
              const heads = headings(drawn);
              assert.equal(heads.length, 1, `one heading: ${at}`);
              const [head] = heads;
              assert.ok(head);
              if (kind !== "move")
                assert.ok(said(head).includes(String(step)), at);
              if (!translated) assert.equal(said(head), titles[kind], at);
              assert.equal(
                texts(drawn).filter((p) => said(p) === said(head)).length,
                1,
                `said once: ${at}`,
              );
              assert.equal(
                linesAt(head.props.lines as Lines | undefined, fontScale),
                undefined,
                `lines: ${at}`,
              );
              for (const limit of ["numberOfLines", "ellipsizeMode"])
                assert.equal(head.props[limit], undefined, `${limit}: ${at}`);

              const title = frame(head.node);
              assert.ok(title.x >= 16 && right(title) <= width - 16, at);
              // A keyboard scrolls the body. Android keeps the title out of
              // its reach until text is so large the field needs the room.
              const [scroll] = all(drawn, "ScrollView");
              assert.ok(scroll, at);
              assert.equal(
                has(scroll, head),
                platform === "ios" || fontScale > 2,
                `scrolls: ${at}`,
              );
              if (platform !== "android") continue;
              const save = frame(
                button(drawn, translated ? long : confirms[kind]).node,
              );
              assert.ok(save.x >= 0 && right(save) <= width, `button: ${at}`);
              assert.ok(save.height >= 48 && save.width >= 48, at);
              // Yoga rounds each box to a pixel.
              assert.ok(
                bottom(title) <= save.y + 0.5,
                `clear of the button: ${at}`,
              );
              const intro = texts(drawn).find(
                (p) => frame(p.node).y >= bottom(save),
              );
              assert.ok(intro, `the intro comes next: ${at}`);
            }
  });

  it("meets Close, the heading, the confirm, the intro, then the field, as any Android form does", () => {
    const order = (drawn: Drawn, confirm: string) =>
      drawn.parts.flatMap((p) => {
        if (typeName(p) === "SheetDismiss") return ["Close"];
        if (typeName(p) === "TextInput") return ["field"];
        if (p.type === "Press")
          return [p.props.label === confirm ? "confirm" : "field"];
        if (p.type !== "HumText") return [];
        if (p.props.accessibilityRole === "header") return ["heading"];
        return intros.includes(said(p)) ? ["intro"] : [];
      });
    for (const width of widths)
      for (const fontScale of sizes) {
        const look = { platform: "android", width, fontScale } as const;
        const plain = order(form({}, look), "Save");
        assert.deepEqual(plain, ["Close", "heading", "confirm"]);
        for (const kind of kinds)
          for (const translated of [false, true]) {
            const drawn = sheet(kind, look, translated).show();
            assert.deepEqual(
              order(drawn, translated ? long : confirms[kind]),
              [...plain, "intro", "field"],
              `${kind} ${width} at ${fontScale}${translated ? ", translated" : ""}`,
            );
          }
      }
  });

  it("keeps the order title, intro, field, and the button that confirms or stays off", () => {
    for (const platform of platforms)
      for (const kind of kinds) {
        const { world, show, pick } = sheet(kind, { platform, width: 320 });
        const confirm = () => button(show(), confirms[kind]);
        assert.equal(
          (confirm().props.state as { disabled: boolean }).disabled,
          true,
        );
        assert.equal(confirm().props.onPress, undefined);
        assert.equal(world.changed, false, "nothing to lose yet");
        const said_ = texts(show()).map(said);
        const intro = intros[kinds.indexOf(kind)] as string;
        assert.ok(
          said_.indexOf(titles[kind]) >= 0 &&
            said_.indexOf(intro) > said_.indexOf(titles[kind]),
        );
        if (kind === "no_action")
          (
            fieldNamed(show(), findingWords.reason).props.onChangeText as (
              v: string,
            ) => void
          )("Guard is back on");
        else {
          const choice = pressable(show()).find((p) =>
            String(p.props.label).startsWith(findingWords.work),
          );
          assert.ok(choice);
          tap(choice);
          show();
          pick(job.id);
        }
        show();
        assert.equal(world.changed, true, "leaving asks first");
        tap(confirm());
        assert.equal(world.kept.length, 1);
        if (kind !== "no_action") {
          world.work = [];
          assert.equal(confirm().props.onPress, undefined, "gone: off");
          assert.equal(world.changed, false);
        }
        const [cancel] = all(show(), "SheetDismiss");
        assert.ok(cancel);
        tap(cancel);
        assert.equal(world.closed, 1);
      }
  });

  it("changes no Android form that doesn't ask for it, and shows a busy button on one that does", () => {
    for (const fontScale of sizes) {
      const drawn = form({}, { platform: "android", width: 320, fontScale });
      const [head, ...rest] = headings(drawn);
      assert.ok(head);
      assert.equal(rest.length, 0);
      assert.deepEqual(head.props.lines, { normal: 2, large: "wrap" });
      assert.equal(styleOf(button(drawn, "Save")).flexShrink, undefined);
    }
    const busy = form({
      wholeTitle: true,
      confirm: { label: "Save", disabled: false, busy: true, onPress() {} },
    });
    assert.equal(headings(busy).length, 1, "only the whole one");
    const save = button(busy, "Save");
    assert.deepEqual(save.props.state, { disabled: true, busy: true });
    assert.equal(save.props.onPress, undefined);
    assert.equal(all(busy, "ActivityIndicator").length, 1);
  });
});
