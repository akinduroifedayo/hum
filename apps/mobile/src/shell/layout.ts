import { humMarkTiles } from "@hum/session";
import {
  type NativePlatform,
  type NativeTypeRole,
  nativeType,
  spacing,
} from "@hum/tokens";

/**
 * The Material 3 top app bar's leading inset (#655): a 24dp icon in a 48dp
 * target, 4dp from the edge, the title on the 72dp keyline.
 */
export const androidTopBar = {
  edge: 4,
  target: 48,
  icon: 24,
  keyline: 72,
} as const;

export const touchTarget: Readonly<
  Record<NativePlatform, { size: number; gap: number }>
> = {
  ios: { size: 44, gap: 0 },
  android: { size: 48, gap: 8 },
};

export const fabSize = 56;

/** The Android fade drawn behind a list's floating action button. */
export const fabFade = spacing["3xl"] * 4;

/**
 * An Android list's bottom padding under its FAB: the last row scrolls to
 * 16dp above the button and never stops inside the fade behind it (#505).
 */
export const fabListBottom = (bottomInset: number, fabHeight: number) =>
  Math.max(bottomInset + spacing.lg + fabHeight + spacing.lg, fabFade);

export const largeTextScale = 1.5;
/** Past this text scale half a card is too narrow for a count's name. */
export const countRowScale = 2.4;

/** Android's add button with 16dp above and below it (DESIGN.md, `53-27`). */
export const fabClearance = fabSize + 2 * spacing.lg;

/**
 * The room a page leaves after its last row, for what covers it there. The
 * iPhone's tab bar floats over the page, so `floating` is where it ends.
 * Android's tab bar is in line below the page and covers nothing: only the
 * gesture inset without a bar, and the add button with its 16dp, do.
 */
export function pageEndOf(input: {
  platform: NativePlatform;
  /** The iPhone's room for the bar over the page. */
  floating: number;
  /** Whether the round add button shows over the page. */
  add: boolean;
  barHeight: number;
  safeBottom: number;
}): number {
  if (input.platform === "ios") return input.floating;
  const edge = input.barHeight > 0 ? 0 : input.safeBottom;
  return edge + (input.add ? fabClearance : spacing.lg);
}

/**
 * Android: the fade to the page colour that Home and Assets (a location or an
 * asset's page) draw behind the add button, from the navigation bar's top, and
 * where the list under it ends (`53-27`). Null where there is none: no button,
 * another tab, iOS, which has its own under the floating bar, or large text.
 */
export function addFadeOf(input: {
  platform: NativePlatform;
  tab: string;
  add: boolean;
  large: boolean;
  barHeight: number;
  safeBottom: number;
}): { bottom: number; height: number; listEnd: number } | null {
  if (input.platform === "ios" || !input.add || input.large) return null;
  if (input.tab !== "home" && input.tab !== "assets") return null;
  const bottom = input.barHeight || input.safeBottom;
  return {
    bottom,
    height: fabClearance + spacing.sm,
    // The page ends at the bar's top, so its list needs only the button's room.
    listEnd: pageEndOf({ ...input, floating: 0 }),
  };
}

/**
 * The phone Inbox tray's box (DESIGN.md Notifications (#409) › States ›
 * Empty): `128 × 79pt`, and `88 × 55pt` from `largeTextScale` up so the
 * heading keeps the room. The drawing fits inside at its own proportions and
 * never scales with text.
 */
export function inboxTrayBox(fontScale: number): {
  width: number;
  height: number;
} {
  return fontScale >= largeTextScale
    ? { width: 88, height: 55 }
    : { width: 128, height: 79 };
}

/**
 * A record's title, tag chip and mono meta stop growing at 2× (#257): past
 * it the title splits words. Body, ordinary meta and controls keep scaling.
 */
export const recordTextMaxScale = 2;
/**
 * A main tab's root title (Today, Assets, Inbox) stops growing at 1.5×,
 * under the record title's 2× (Ink on #783, #676).
 */
export const rootTitleMaxScale = 1.5;
/**
 * A page title's kind (#821): `root` on a main tab's root over the wash
 * (`38pt` / `36sp`), `record` on a pushed page or record (`28pt` / `26sp`).
 */
export type TitleKind = "root" | "record";
export function titleType(kind: TitleKind) {
  return kind === "root" ? ("large-title" as const) : ("title-page" as const);
}
/** A word in a record title shrinks to this before it may wrap mid-word. */
export const titleWordMinScale = 0.7;
/** The size a title word is measured at: its cap shrunk that far, never below 1×. */
export const titleWordFloor = (
  fontScale: number,
  maxScale: number = recordTextMaxScale,
) => Math.max(1, Math.min(fontScale, maxScale) * titleWordMinScale);
/**
 * The text scale at which a title's longest word still fits on a line, so a
 * long word makes its title smaller at large text and doesn't split. An
 * estimate for 600 weight, never below the record title's own 2×.
 */
export function wholeWordScale(title: string, size: number, width: number) {
  return Math.max(recordTextMaxScale, width / longestWordWidth(title, size));
}
/**
 * About how wide the longest word of `words` is, on the wide side: `em` is for
 * one letter, 0.68 for 600 weight.
 */
export const longestWordWidth = (words: string, size: number, em = 0.68) =>
  Math.max(1, ...words.split(/\s+/).map((w) => w.length)) * size * em;
/**
 * The tighter of a caller's cap and a type role's own (a Barlow title's
 * `nativeTitleMaxScale`); `undefined` when neither caps the text.
 */
export function capScale(
  callerMax: number | undefined,
  roleMax: number | undefined,
): number | undefined {
  if (callerMax === undefined) return roleMax;
  if (roleMax === undefined) return callerMax;
  return Math.min(callerMax, roleMax);
}
/** The pinned bar's one action at large text sizes: 56pt high, its text to 1.6×. */
export const pinnedAction = { height: 56, maxScale: 1.6 };

/** A text's line limit: a count, or `"wrap"` for as many lines as it needs. */
export type LineLimit = number | "wrap";

/**
 * A clamped text's lines below `largeTextScale` and from it up. Both are
 * required, so a clamp copied from a 100% screen says what it does at
 * accessibility sizes, where DESIGN.md has names wrap and nothing truncate
 * (#242). Counts, codes and bar items that keep their line say why.
 */
export interface Lines {
  normal: LineLimit;
  large: LineLimit;
}

/** `numberOfLines` for a text at this font scale; undefined wraps. */
export function linesAt(lines: Lines | undefined, fontScale: number) {
  const limit = lines?.[fontScale >= largeTextScale ? "large" : "normal"];
  return limit === "wrap" ? undefined : limit;
}

export const tabLabelMaxScale: Readonly<Record<NativePlatform, number>> = {
  ios: 1,
  android: 1.5,
};

export const chip = {
  height: 36,
  avatar: 28,
  padStart: 4,
  padEnd: 10,
  gap: 8,
  chevron: { ios: 12, android: 16 },
};
/**
 * Every bar and toolbar label keeps one line, so it never breaks mid-word,
 * and grows with the text size to its cap, then holds (#263): on iOS a size
 * in points, on Android 1.3×. A long press shows the full label.
 */
export const barLabels = {
  pill: { type: "meta", mono: false, ios: 15 },
  // iOS ignores a maxFontSizeMultiplier below 1. Keep the 16pt telemetry size.
  siteChip: { type: "telemetry", mono: true, ios: 16 },
  scanTitle: { type: "body", mono: false, ios: 17 },
  scanSite: { type: "meta", mono: false, ios: 13 },
  scanTool: { type: "meta", mono: false, ios: 15 },
} as const satisfies Record<
  string,
  { type: NativeTypeRole; mono: boolean; ios: number }
>;
export type BarLabel = keyof typeof barLabels;
export const barLabelLines = 1;
const androidBarMaxScale = 1.3;

export function barMaxScale(platform: NativePlatform, label: BarLabel) {
  const { type, ios } = barLabels[label];
  return platform === "ios"
    ? ios / nativeType.ios[type].size
    : androidBarMaxScale;
}

export const barScale = (
  platform: NativePlatform,
  label: BarLabel,
  fontScale: number,
) => Math.min(fontScale, barMaxScale(platform, label));

/**
 * The sync pill stays in its bar at every text size (#263). Only where its
 * full label doesn't fit at its cap does it drop its suffix and keep the
 * state word.
 */
export const pill = {
  height: 32,
  icon: 15,
  gap: 6,
  shrink: 0,
};
/** The quiet line, measured (DESIGN.md › Quiet and empty states, #822). */
export const quietLine = { icon: 20, gap: 10, space: 18 } as const;
export const screenMargin = 16;
/** The square a list row's mark stands in: a photo, a type icon or initials. */
export const rowMark = 40;
/** The flag tip's widest card, its caret (iOS popover only) and close. */
export const tipMaxWidth = 320;
export const tipCaret = { width: 16, height: 8 } as const;
export const tipClose = 24;
export const headerGap = 8;
export const scanHeaderGap = spacing.md;

/** React Native's iOS font scale at Accessibility Medium (AX1). */
const iosAX1 = 1.786;
const barTitleHiddenFrom: Readonly<Record<NativePlatform, number>> = {
  ios: iosAX1,
  android: 1.5,
};

/** An iOS back button shows the chevron alone from AX1, to leave the pill room. */
export function chevronOnly(platform: NativePlatform, fontScale: number) {
  return platform === "ios" && fontScale >= iosAX1;
}

export function barShowsTitle(platform: NativePlatform, fontScale: number) {
  return fontScale < barTitleHiddenFrom[platform];
}

/**
 * A bottom sheet of choices. It never grows past the safe area, and its rows
 * scroll. At accessibility sizes it opens at the large detent, and on iOS
 * its Cancel moves to the top bar so it stays in reach.
 */
export function sheetLayout(
  platform: NativePlatform,
  fontScale: number,
): { detent: "fit" | "large"; cancel: "top" | "bottom" | null } {
  if (platform === "android")
    return {
      detent: fontScale >= largeTextScale ? "large" : "fit",
      cancel: null,
    };
  return fontScale >= iosAX1
    ? { detent: "large", cancel: "top" }
    : { detent: "fit", cancel: "bottom" };
}

const monoGlyphWidthRatio = 0.6;
const monoWidth = (chars: number, size: number, scale: number) =>
  chars * size * monoGlyphWidthRatio * scale;

/** `word` shows the pill's state word alone: `Uploading` for `Uploading · 0 of 2`. */
export type PillFit = "full" | "word";

/** The sync pill before its words: the icon and the gap after it. */
export function syncPillChrome(platform: NativePlatform, fontScale: number) {
  return (pill.icon + pill.gap) * barScale(platform, "pill", fontScale);
}

/** The sync pill's width before its words are measured: an estimate. */
export function syncPillWidth(
  platform: NativePlatform,
  fontScale: number,
  label: string,
) {
  const scale = barScale(platform, "pill", fontScale);
  return (
    syncPillChrome(platform, fontScale) +
    monoWidth(label.length, nativeType[platform].meta.size, scale)
  );
}

/**
 * An Android screen bar's spacing: the row's gap and padding, then the end
 * slot's padding after the last control and its gap between pill and action.
 */
export const androidScreenBar = {
  gap: spacing.unit,
  padX: spacing.unit,
  endPad: spacing.md,
  endGap: spacing.sm,
} as const;

/**
 * The sync pill's fit in an Android screen bar, from measured widths: the
 * title comes first (#673). The full label shows only if the title keeps its
 * natural width beside it; otherwise the state word, beside which the title
 * truncates if it must. Never icon-only (DESIGN.md › Sync pill at
 * accessibility text sizes). `row` is inside the bar's padding; `lead` and
 * `trailing` are the controls' widths (0 for none), `title` the title's
 * natural width with its padding (0 for none), `pill` the pill's width in
 * each fit.
 */
export function titleFirstPill({
  row,
  lead,
  title,
  pill: widths,
  trailing,
}: {
  row: number;
  lead: number;
  title: number;
  pill: Record<PillFit, number>;
  trailing: number;
}): PillFit {
  const end =
    androidScreenBar.endPad +
    widths.full +
    (trailing > 0 ? androidScreenBar.endGap + trailing : 0);
  return lead + androidScreenBar.gap * 2 + title + end <= row ? "full" : "word";
}

/** A bar with no pill (null: sync needs no attention, #821) has nothing to fit. */
function pillFit(
  platform: NativePlatform,
  fontScale: number,
  label: string | null,
  room: number,
): PillFit {
  return label !== null && syncPillWidth(platform, fontScale, label) > room
    ? "word"
    : "full";
}

export function headerLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  siteCode: string;
  pillLabel: string | null;
  /** The bar also holds the Ask Hum button, its icon alone beside a pill. */
  ask?: boolean;
  /** The pill's shorter word, when it has one. */
  pillWord?: string;
  /** The bar also ends in the + button. */
  add?: boolean;
  /** Whether the bar holds Scan: not for people with a `Scan` tab (#857). */
  scan?: boolean;
}): {
  pill: PillFit;
  /** The site chip's arrow gives way first when even the short pill doesn't fit. */
  chevron: boolean;
  /** Its initials go next; the site code always shows. */
  initials: boolean;
} {
  const type = nativeType[input.platform];
  const chipWidth =
    chip.padStart +
    chip.avatar +
    chip.gap * 2 +
    monoWidth(
      input.siteCode.length,
      type.telemetry.size,
      barScale(input.platform, "siteChip", input.fontScale),
    ) +
    chip.chevron[input.platform] +
    chip.padEnd;
  const room =
    input.windowWidth -
    screenMargin * 2 -
    humMarkTiles.rootBar.tile -
    chipWidth -
    headerGap * 2 -
    (input.scan === false ? 0 : touchTarget[input.platform].size + headerGap) -
    (input.ask ? chip.height + headerGap : 0) -
    (input.add ? touchTarget[input.platform].size + headerGap : 0);
  const pill = pillFit(input.platform, input.fontScale, input.pillLabel, room);
  const shown =
    pill === "word" ? (input.pillWord ?? input.pillLabel) : input.pillLabel;
  const short = shown
    ? syncPillWidth(input.platform, input.fontScale, shown) - room
    : 0;
  return {
    pill,
    chevron: short <= 0,
    initials: short <= chip.gap + chip.chevron[input.platform],
  };
}

/**
 * A bar of icon buttons around the sync pill: one leading (back, close) and,
 * with `actions`, ⋯ at the end. Text beside them (a back label, a title)
 * gives way first.
 */
export function iconBarLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  actions: boolean;
  pillLabel: string | null;
}): { pill: PillFit } {
  const target = touchTarget[input.platform].size;
  const room =
    input.windowWidth -
    screenMargin * 2 -
    headerGap * 2 -
    target -
    (input.actions ? target : 0);
  return {
    pill: pillFit(input.platform, input.fontScale, input.pillLabel, room),
  };
}

export const messagePad = { start: 16, end: 4, action: 8 };
const textGlyphWidthRatio = 0.5;
const textWidth = (chars: number, size: number, scale: number) =>
  chars * size * textGlyphWidthRatio * scale;

/** The scanner reserves room for its title before fitting the sync suffix. */
export function scanBarLayout({
  platform,
  fontScale,
  windowWidth,
  title,
  pillLabel,
}: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  title: string;
  pillLabel: string | null;
}): { pill: PillFit } {
  const titleWidth = Math.ceil(
    textWidth(
      title.length,
      nativeType[platform][barLabels.scanTitle.type].size,
      barScale(platform, "scanTitle", fontScale),
    ),
  );
  const room =
    windowWidth -
    screenMargin * 2 -
    scanHeaderGap * 2 -
    touchTarget[platform].size -
    titleWidth;
  return { pill: pillFit(platform, fontScale, pillLabel, room) };
}

/** A bar's text button (`Edit`, `Save`) grows like the sync pill, then holds. */
export const barText = { maxScale: { ios: 1, android: androidBarMaxScale } };

/**
 * The iOS frosted back pill (WO-1039): chevron and the parent's name, 40pt
 * tall with a 48pt hit area. From AX1 it shows the chevron alone, a 40pt
 * round control like More (#263). The round More uses the same size.
 */
export const frostedBack = {
  height: 40,
  hit: 48,
  padStart: 8,
  padEnd: 14,
  chevron: 20,
  gap: 2,
};

/**
 * The flex styles of an iOS bar row with the frosted back pill (#672, #717):
 * `row` is the bar, `lead` and `side` the leading and trailing slots, `fill`
 * the title, `end` the sync pill and More. The pill and its label never
 * shrink: like the native back button it steps down instead, from the
 * parent's name to `Back` to the chevron alone (`backStep` in
 * `sites/back-step.ts`), so the title keeps its width and the trailing
 * controls stay on the bar. Shared with the layout tests, which run them
 * through Yoga.
 */
export const backBar = {
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  side: { minWidth: 72 },
  lead: { minWidth: 72, flexShrink: 0 },
  fill: { flex: 1 },
  end: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    flexShrink: 0,
    minWidth: frostedBack.height,
    gap: frostedBack.gap,
    height: frostedBack.height,
    paddingLeft: frostedBack.padStart,
    paddingRight: frostedBack.padEnd,
  },
  label: { flexShrink: 0 },
} as const;

/** A back label's width before onLayout has measured it. */
export function backLabelWidth(label: string) {
  return textWidth(label.length, nativeType.ios["body-large"].size, 1);
}

/** An iOS bar title's width before onLayout has measured it. */
export function barTitleWidth(title: string) {
  return textWidth(title.length, nativeType.ios["title-section"].size, 1);
}

export function frostedBackWidth(label: string) {
  return (
    frostedBack.padStart +
    frostedBack.chevron +
    frostedBack.gap +
    backLabelWidth(label) +
    frostedBack.padEnd
  );
}

/**
 * A pushed screen's bar: leading button, title, sync pill, then a text
 * `action` or a `trailing` icon button. The action keeps a fixed slot
 * (`action` wide), the pill drops its suffix before it would crowd the
 * action, and the title gets only `titleRoom`. On iOS the pill also drops its
 * suffix before it would make the back pill step down from the parent's name
 * beside a `title` (#717), so the bar gives way in one order as it narrows:
 * the pill's suffix, the back label, then the title. A null `pillLabel`
 * (nothing needs attention, #821) takes no room.
 */
export function screenBarPillLayout({
  platform,
  fontScale,
  windowWidth,
  action,
  trailing,
  pillLabel,
  pillWord = pillLabel,
  back,
  title,
}: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  action: string;
  trailing: boolean;
  pillLabel: string | null;
  pillWord?: string | null;
  /** The frosted back pill's label, which keeps its room on iOS below AX1. */
  back?: string;
  /** The bar's title, which keeps its room on iOS beside the back label. */
  title?: string | null;
}): { pill: PillFit; title: boolean; action: number; titleRoom: number } {
  const ios = platform === "ios";
  const type = nativeType[platform];
  const leading = ios
    ? Math.max(
        72,
        back
          ? chevronOnly(platform, fontScale)
            ? frostedBack.height
            : frostedBackWidth(back)
          : 0,
      ) + headerGap
    : touchTarget.android.size;
  const margins = ios ? screenMargin * 2 : screenMargin + headerGap * 2;
  const actionWidth = action
    ? Math.max(
        touchTarget[platform].size,
        textWidth(
          action.length,
          type["body-large"].size,
          Math.min(fontScale, barText.maxScale[platform]),
        ),
      )
    : 0;
  const end = action
    ? actionWidth + headerGap
    : trailing
      ? touchTarget[platform].size + headerGap
      : 0;
  const showsTitle = barShowsTitle(platform, fontScale);
  // iOS: the title (or the fill in its place) has a gap on each side.
  const middle = ios
    ? headerGap + (title && showsTitle ? barTitleWidth(title) : 0)
    : 0;
  const room = windowWidth - margins - leading - end;
  const fit = pillFit(platform, fontScale, pillLabel, room - middle);
  return {
    pill: fit,
    title: showsTitle,
    action: actionWidth,
    titleRoom:
      room -
      (pillLabel === null
        ? 0
        : syncPillWidth(
            platform,
            fontScale,
            fit === "full" ? pillLabel : (pillWord ?? pillLabel),
          )),
  };
}

export interface MessageLayout {
  action: "inline" | "own-row";
}

export function messageLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  text: string;
  textRole: NativeTypeRole;
  action: string;
}): MessageLayout {
  const type = nativeType[input.platform];
  const actionWidth = Math.max(
    touchTarget[input.platform].size,
    messagePad.action * 2 +
      textWidth(input.action.length, type.body.size, input.fontScale),
  );
  const available =
    input.windowWidth -
    screenMargin * 2 -
    messagePad.start -
    messagePad.end -
    actionWidth;
  const needed = textWidth(
    input.text.length,
    type[input.textRole].size,
    input.fontScale,
  );
  return { action: needed > available * 2 ? "own-row" : "inline" };
}
