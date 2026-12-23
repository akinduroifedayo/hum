// The new look's phone values (DESIGN.md "New look, behind the switch",
// "Phones"). The phone app reads them only when its build setting is on.
import { nextResolvedColors } from "./next.ts";
import {
  type HumColors,
  type NativePlatform,
  type NativeTextStyle,
  type ThemeKey,
  themeKeyToCssToken,
} from "./theme.ts";
import { nativeFontFamilies, type Scheme } from "./tokens.ts";

/** Every key today's theme has, plus what only the new look draws. */
export interface NextPhoneColors extends HumColors {
  readonly link: string;
  /** The line under a heading, darker than `hairline`. */
  readonly headerRule: string;
  /** An outlined button's border. A field uses `controlLine`. */
  readonly buttonOutline: string;
  readonly railBg: string;
  readonly railText: string;
  readonly railTextQuiet: string;
  readonly railSelectedBg: string;
  readonly railSelectedText: string;
  readonly railLine: string;
  readonly railOutline: string;
  readonly dataLimit: string;
}

function build(scheme: Scheme): NextPhoneColors {
  const page = nextResolvedColors(scheme, "page");
  const rail = nextResolvedColors(scheme, "rail");
  const shared = Object.fromEntries(
    Object.entries(themeKeyToCssToken).map(([key, token]) => [
      key,
      page[token],
    ]),
  ) as Record<ThemeKey, string>;
  return {
    ...shared,
    link: page["link-fg"],
    headerRule: page["header-rule"],
    buttonOutline: page["border-strong"],
    railBg: page["rail-bg"],
    railText: rail["text-primary"],
    railTextQuiet: rail["nav-fg"],
    railSelectedBg: rail["tab-current-bg"],
    railSelectedText: rail["tab-current-fg"],
    railLine: rail["border-hairline"],
    railOutline: rail["border-strong"],
    dataLimit: page["data-limit"],
  };
}

const colors: Readonly<Record<Scheme, NextPhoneColors>> = {
  light: build("light"),
  dark: build("dark"),
};

export function nextPhoneColors(scheme: Scheme): NextPhoneColors {
  return colors[scheme];
}

/** `pt` on iPhone, `dp` on Android, at the standard text size. */
export const nextPhoneSizes = {
  sidePadding: 16,
  recordBar: { ios: 48, android: 56 },
  target: { ios: 44, android: 48 },
  statusIcon: 17,
  tabs: { height: { ios: 44, android: 48 }, radius: 12 },
  row: { paddingVertical: 12 },
  card: { radius: 18 },
  panel: { radius: 20, padding: 16 },
  machinePicture: { size: 72, radius: 16, icon: 32 },
  check: { minHeight: 64, buttonHeight: 48, buttonRadius: 12 },
  fact: { minHeight: 40, tappable: { ios: 44, android: 48 } },
  barButton: { height: 56, radius: 14 },
} as const;

export interface NextPhoneTextStyle extends NativeTextStyle {
  lineHeight: number;
  letterSpacing?: number;
}

export type NextPhoneTypeRole =
  | "listTitle"
  | "recordTitle"
  | "status"
  | "rowTitle"
  | "rowMeta"
  | "checkTitle"
  | "checkReason"
  | "fact"
  | "barButton";

function text(
  fontSize: number,
  lineHeight: number,
  fontWeight: NativeTextStyle["fontWeight"],
  em?: number,
): NextPhoneTextStyle {
  return {
    fontFamily: nativeFontFamilies.sans,
    fontSize,
    lineHeight,
    fontWeight,
    // React Native takes points, DESIGN.md gives em.
    ...(em === undefined ? {} : { letterSpacing: fontSize * em }),
  };
}

const sharedType = {
  status: text(15, 20, "400"),
  rowTitle: text(16, 22, "600"),
  rowMeta: text(14, 18, "400"),
  checkTitle: text(16, 21, "600"),
  checkReason: text(14, 18, "400"),
  fact: text(16, 22, "400"),
  barButton: text(17, 22, "600"),
};

export const nextPhoneType: Readonly<
  Record<
    NativePlatform,
    Readonly<Record<NextPhoneTypeRole, NextPhoneTextStyle>>
  >
> = {
  ios: {
    ...sharedType,
    listTitle: text(34, 40, "700", -0.03),
    recordTitle: text(28, 33, "700", -0.028),
  },
  android: {
    ...sharedType,
    listTitle: text(26, 33, "700", -0.03),
    recordTitle: text(26, 33, "700", -0.028),
  },
};
