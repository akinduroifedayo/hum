import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale } from "@hum/i18n";
import { commentActivity } from "@hum/session";
import * as tokens from "@hum/tokens";
import { activity, trail as trailCopy } from "../src/audit/copy.ts";
import { type KindChip, kindChips, type Trail } from "../src/audit/model.ts";
import type { AuditEntryView } from "../src/audit/types.ts";
import { linesAt } from "../src/shell/layout.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { advance, type Frame, frame } from "./yoga-style.ts";

// #931: at large text the record Activity kind filter is one menu chip. It
// showed the long `Kind of change: Comments` on one line, so iPhone cut it to
// `Kind of change: Co…` and the Pixel pushed the chevron past the outline.
// The chip now shows `Kind: Comments` from its own catalog key, wraps between
// words and keeps its chevron inside, while screen readers still hear the
// full `Kind of change: Comments`. KindFilter is drawn as shipped
// (render-bar.ts) in a phone's width.

/** The QA fixture's work order: one comment, four work changes, no conflicts. */
const workOrderChips = () =>
  kindChips("work_order", { Comments: 1, Work: 4 }, 5);

/**
 * A long pseudo-localized kind, test only: the asset type's longest kind in
 * the test language (`pseudo` in @hum/i18n), so the menu has to wrap.
 */
const pseudoChips = () =>
  inLocale("pseudo", () => kindChips("asset_type", {}, 3));
const PSEUDO_KIND = "Defaults and drawing";

// iPhone 17 (402pt) and Pixel 7 (411dp) less the 16pt inset Activity sits in
// on the work order page, and the smallest phones less their margins: a 375pt
// iPhone SE, a 320dp Android phone.
const widths = { ios: [386, 359], android: [395, 288] } as const;
// React Native's iOS AX1 to AX5, and Android 1.5× and 2×.
const scales = { ios: [1.786, 2.143, 2.643, 3.571], android: [1.5, 2] };
const platforms = ["ios", "android"] as const;

const world = (
  platform: World["platform"],
  fontScale: number,
  width: number,
): World => ({ platform, fontScale, width, sync: { kind: "saved-on-device" } });

const words = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(words).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";

interface Sheet {
  title: string;
  options: { id: string; label: string; detail?: string }[];
  selected?: string;
  onPick: (id: string) => void;
  onClose: () => void;
}

/** KindFilter, mounted; the option sheet is a stand-in that keeps its props. */
function kindFilter(w: World) {
  const sheet: { open: Sheet | null } = { open: null };
  const filter = mount(w, "audit/ui.tsx", "KindFilter", {
    activityCopy: activity,
    ScrollView: "View",
    OptionSheet: (props: Sheet) => {
      sheet.open = props;
      return h("View");
    },
  });
  const show = (props: Record<string, unknown>) => {
    sheet.open = null;
    const frames = filter.show(() => props);
    return frames[frames.length - 1] as Drawn;
  };
  return { show, opened: () => sheet.open };
}

/** The large-text menu chip: its outline, button, words and chevron. */
function menuChip(drawn: Drawn) {
  const press = drawn.parts.find(
    (p) => p.type === "Press" && p.props.role === "button",
  );
  assert.ok(press, "no menu chip button");
  const outline = drawn.parts.find((p) => p.kids.includes(press.node));
  assert.ok(outline, "no chip outline");
  const inside = drawn.parts.filter((p) => press.kids.includes(p.node));
  const text = inside.find((p) => p.type === "HumText");
  const chevron = inside.find(
    (p) => p.type === "Icon" && p.props.name === "chevron-down",
  );
  assert.ok(text, "no chip words");
  assert.ok(chevron, "no chevron");
  return { press, outline, text, chevron };
}

const within = (inner: Frame, outer: Frame) =>
  inner.x >= outer.x - 0.01 &&
  inner.y >= outer.y - 0.01 &&
  inner.x + inner.width <= outer.x + outer.width + 0.01 &&
  inner.y + inner.height <= outer.y + outer.height + 0.01;

/** Words of `said` wider than the text box they're drawn in. */
function splitWords(
  platform: World["platform"],
  scale: number,
  said: string,
  width: number,
) {
  const size = tokens.nativeType[platform].body.size;
  return said
    .split(/\s+/)
    .filter(
      (word) =>
        [...word].reduce((sum, g) => sum + advance(g), 0) * size * scale >
        width + 0.01,
    );
}

describe("the large-text kind menu chip's words (#931)", () => {
  it("shows the short prefix and says the full name and value", () => {
    assert.deepEqual(activity.kindMenu("Comments"), {
      shown: "Kind: Comments",
      spoken: "Kind of change: Comments",
    });
    assert.deepEqual(activity.kindMenu("All"), {
      shown: "Kind: All",
      spoken: "Kind of change: All",
    });
  });

  it("takes the short prefix from its own catalog key", () => {
    const pseudo = inLocale("pseudo", () => activity.kindMenu("Comments"));
    // Both words are the test language's; the short one isn't the long one cut.
    assert.match(pseudo.shown, /^⟦Ķíñď: Comments⟧$/);
    assert.match(pseudo.spoken, /^⟦Ķíñď óƒ çĥáñğé⟧: Comments$/);
  });

  it("keeps the picker title and the 1× group name as `Kind of change`", () => {
    assert.equal(activity.kinds, "Kind of change");
  });
});

describe("the large-text kind menu chip fits its row (#931)", () => {
  const cases = [
    { chips: workOrderChips, value: null, shown: "Kind: All" },
    { chips: workOrderChips, value: "Comments", shown: "Kind: Comments" },
    { chips: workOrderChips, value: "Conflicts", shown: "Kind: Conflicts" },
    { chips: pseudoChips, value: PSEUDO_KIND, shown: null },
  ];
  for (const platform of platforms)
    for (const width of widths[platform])
      for (const scale of scales[platform])
        for (const { chips, value, shown } of cases)
          it(`${value ?? "All"} on ${platform} at ${scale}× in ${width}pt`, () => {
            const list = chips();
            const label = (list.find((c) => c.value === value) as KindChip)
              .label;
            const drawn = inLocale(
              chips === pseudoChips ? "pseudo" : "en",
              () =>
                kindFilter(world(platform, scale, width)).show({
                  chips: list,
                  value,
                  onChange: () => {},
                }),
            );
            const { press, outline, text, chevron } = menuChip(drawn);
            const said = words(text.props.children);
            if (shown) assert.equal(said, shown);
            else assert.ok(said.endsWith(`: ${label}⟧`), said);
            // Screen readers hear the full name and the value.
            assert.equal(
              press.props.label,
              inLocale(chips === pseudoChips ? "pseudo" : "en", () =>
                activity.kindMenu(label),
              ).spoken,
            );
            // Never clamped: the words wrap between words.
            assert.equal(
              linesAt(text.props.lines as never, scale),
              undefined,
              "clamped",
            );
            const box = frame(text.node);
            assert.deepEqual(splitWords(platform, scale, said, box.width), []);
            const chip = frame(outline.node);
            assert.ok(within(box, chip), "words outside the chip");
            assert.ok(within(frame(chevron.node), chip), "chevron outside");
            // The row runs to the screen's edges (#1345) and the chip keeps to
            // the margins either side, which is all of Activity's own width.
            assert.ok(chip.x >= -0.01, `chip starts at ${chip.x}`);
            assert.ok(
              chip.x + chip.width <= width + 0.01,
              `chip ends at ${chip.x + chip.width} in ${width}`,
            );
          });

  it("wraps the long pseudo-localized value rather than cutting it", () => {
    const drawn = inLocale("pseudo", () =>
      kindFilter(world("ios", 2.143, 386)).show({
        chips: pseudoChips(),
        value: PSEUDO_KIND,
        onChange: () => {},
      }),
    );
    const { text } = menuChip(drawn);
    const line = tokens.nativeType.ios.body.size * 1.2 * 2.143;
    assert.ok(frame(text.node).height > line * 1.5, "one line");
  });
});

describe("the kind menu chip's corners (#1345)", () => {
  for (const platform of platforms)
    for (const scale of scales[platform])
      it(`stay clear of its words on ${platform} at ${scale}×`, () => {
        const drawn = kindFilter(world(platform, scale, 386)).show({
          chips: workOrderChips(),
          value: "Comments",
          onChange: () => {},
        });
        const { outline, text } = menuChip(drawn);
        const chip = frame(outline.node);
        const box = frame(text.node);
        const { borderRadius } = Object.assign(
          {},
          ...[outline.props.style].flat(9).filter(Boolean),
        ) as { borderRadius: number };
        const r = Math.min(borderRadius, chip.height / 2, chip.width / 2);
        // How far the outline has come down at the words' left edge.
        const x = Math.min(box.x - chip.x, r);
        const corner = r - Math.sqrt(r * r - (r - x) ** 2);
        assert.ok(
          corner <= box.y - chip.y + 1,
          `the corner reaches ${corner}, the words start at ${box.y - chip.y}`,
        );
      });

  it("are the 12 of every filter chip on one line", () => {
    const drawn = kindFilter(world("ios", 1.786, 386)).show({
      chips: workOrderChips(),
      value: null,
      onChange: () => {},
    });
    const { outline } = menuChip(drawn);
    const { borderRadius } = Object.assign(
      {},
      ...[outline.props.style].flat(9).filter(Boolean),
    ) as { borderRadius: number };
    assert.equal(borderRadius, tokens.phoneSizes.tabs.radius);
  });
});

describe("the large-text kind picker (#931)", () => {
  it("lists All then Comments first, titled `Kind of change`", () => {
    const { show, opened } = kindFilter(world("ios", 2.143, 386));
    const drawn = show({
      chips: workOrderChips(),
      value: null,
      onChange: () => {},
    });
    const { press } = menuChip(drawn);
    (press.props.onPress as () => void)();
    show({ chips: workOrderChips(), value: null, onChange: () => {} });
    const sheet = opened();
    assert.ok(sheet, "picker didn't open");
    assert.equal(sheet.title, "Kind of change");
    assert.deepEqual(
      sheet.options.map((o) => [o.label, o.detail]),
      [
        ["All", "5"],
        ["Comments", "1"],
        ["Work", "4"],
        ["Conflicts", "0"],
      ],
    );
  });

  it("applies the chosen kind and keeps it after reopening and dismissing", () => {
    const { show, opened } = kindFilter(world("android", 2, 395));
    let value: string | null = null;
    const props = () => ({
      chips: workOrderChips(),
      value,
      onChange: (next: string | null) => {
        value = next;
      },
    });
    (menuChip(show(props())).press.props.onPress as () => void)();
    show(props());
    opened()?.onPick("Comments");
    assert.equal(value, "Comments");
    let drawn = show(props());
    assert.equal(opened(), null, "picker stayed open");
    assert.equal(words(menuChip(drawn).text.props.children), "Kind: Comments");
    // Reopen, then dismiss without choosing.
    (menuChip(drawn).press.props.onPress as () => void)();
    show(props());
    assert.equal(opened()?.selected, "Comments");
    opened()?.onClose();
    drawn = show(props());
    assert.equal(opened(), null);
    assert.equal(value, "Comments");
    const chip = menuChip(drawn);
    assert.equal(words(chip.text.props.children), "Kind: Comments");
    assert.equal(chip.press.props.label, "Kind of change: Comments");
  });
});

/** An invented work order's Activity: one comment and four work changes. */
const WORK_ORDER = { id: "wo7", code: "WO-0007", name: "Guard rail check" };
const workEntry = (n: number): AuditEntryView => ({
  id: `e${n}`,
  table: "work_order",
  recordId: WORK_ORDER.id,
  code: WORK_ORDER.code,
  name: WORK_ORDER.name,
  kind: "Work orders",
  activityKind: "Work",
  action: "Edited",
  fields: [{ name: "Priority", before: "Low", after: "High" }],
  actorId: "p1",
  actorName: "Sam Okafor",
  actorRole: "Technician",
  companyRole: false,
  companyWide: false,
  madeAt: `2026-12-0${n}T14:00:00.000Z`,
  receivedAt: `2026-12-0${n}T14:00:01.000Z`,
  offline: false,
  clockAhead: false,
  source: "Person",
  reason: null,
});
const COMMENT = { id: "c1", madeAt: "2026-12-05T09:00:00.000Z" };

/** ActivityPanel for the fixture with `kind` chosen and Hum's answer for it. */
function activityPanel(kind: string | null, entries: AuditEntryView[]) {
  const trail: Trail = {
    key: kind ?? "all",
    entries,
    total: entries.length,
    nextCursor: null,
    timeZone: "UTC",
    people: [],
    activityCounts: { Work: 4 },
    loadedAt: 1,
  };
  const stub =
    (type: string) =>
    (props: Record<string, unknown>): unknown =>
      h("View", { stub: type, ...props, children: [] });
  const panel = mount(
    world("ios", 2.143, 386),
    "audit/ui.tsx",
    "ActivityPanel",
    {
      activityCopy: activity,
      trail: trailCopy,
      kindChips,
      commentActivity,
      trailFooter: () => null,
      clockText: () => "09:00",
      ScrollView: "View",
      OptionSheet: stub("OptionSheet"),
      usePhoneCommentControls: () => ({}),
      PhoneCommentRow: stub("PhoneCommentRow"),
      PhoneCommentComposer: stub("PhoneCommentComposer"),
      EntryRow: stub("EntryRow"),
      SearchEmpty: stub("SearchEmpty"),
    },
  );
  const frames = panel.show(() => ({
    activity: {
      trail,
      load: "ready",
      older: "none",
      local: [],
      kind,
      thread: { ref: { id: WORK_ORDER.id }, views: [COMMENT], zone: "UTC" },
      table: "work_order",
      recordId: WORK_ORDER.id,
      all: 5,
      setKind: () => {},
      retry: () => {},
    },
    access: null,
    name: WORK_ORDER.name,
    code: WORK_ORDER.code,
  }));
  const drawn = frames[frames.length - 1] as Drawn;
  const stubs = (type: string) =>
    drawn.parts.filter((p) => p.props.stub === type);
  const texts = drawn.parts
    .filter((p) => p.type === "HumText")
    .map((p) => words(p.props.children));
  return { drawn, stubs, texts };
}

describe("Activity by kind against the fixture (#931)", () => {
  const work = [1, 2, 3, 4].map(workEntry);

  it("Comments shows the comment and none of the work changes", () => {
    const { stubs, texts } = activityPanel("Comments", []);
    assert.deepEqual(
      stubs("PhoneCommentRow").map(
        (p) => (p.props.comment as { id: string }).id,
      ),
      ["c1"],
    );
    assert.equal(stubs("EntryRow").length, 0);
    assert.equal(texts.includes(activity.noKindTitle), false);
    assert.ok(texts.includes("Kind: Comments"), texts.join(" | "));
  });

  it("All shows the comment with the four work changes", () => {
    const { stubs } = activityPanel(null, work);
    assert.equal(stubs("PhoneCommentRow").length, 1);
    assert.equal(stubs("EntryRow").length, 4);
  });

  it("Conflicts shows the empty kind, with no comment or work change", () => {
    const { stubs, texts } = activityPanel("Conflicts", []);
    assert.equal(stubs("PhoneCommentRow").length, 0);
    assert.equal(stubs("EntryRow").length, 0);
    const [empty, ...more] = stubs("SearchEmpty");
    assert.ok(empty, "no empty kind");
    assert.equal(more.length, 0);
    assert.equal(empty.props.title, activity.noKindTitle);
    assert.equal(
      (empty.props.reset as { label: string }).label,
      activity.showAll,
    );
    assert.equal(
      empty.props.body,
      "No conflicts have been settled on Guard rail check. They show here when they are.",
    );
    assert.ok(texts.includes("Kind: Conflicts"), texts.join(" | "));
  });
});

describe("the 1× kind chip row is unchanged (#931)", () => {
  for (const platform of platforms)
    it(`stays a one-line radio chip row on ${platform}`, () => {
      const drawn = kindFilter(world(platform, 1, 386)).show({
        chips: workOrderChips(),
        value: "Comments",
        onChange: () => {},
      });
      const group = drawn.parts.find(
        (p) => p.props.accessibilityRole === "radiogroup",
      );
      assert.equal(group?.props.accessibilityLabel, "Kind of change");
      const radios = drawn.parts.filter(
        (p) => p.type === "Press" && p.props.role === "radio",
      );
      assert.deepEqual(
        radios.map((r) => [r.props.label, r.props.state]),
        [
          ["All 5", { checked: false }],
          ["Comments 1", { checked: true }],
          ["Work 4", { checked: false }],
          ["Conflicts 0", { checked: false }],
        ],
      );
      for (const text of drawn.parts.filter(
        (p) => p.type === "HumText" && p.props.lines,
      ))
        assert.deepEqual(text.props.lines, { normal: 1, large: 1 });
      assert.equal(
        drawn.parts.some((p) => p.type === "Icon"),
        false,
        "a chevron in the 1× row",
      );
    });
});
