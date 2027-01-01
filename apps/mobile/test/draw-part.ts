import {
  humTheme,
  type NativePlatform,
  phoneType,
  type Scheme,
} from "@hum/tokens";
import { type Drawn, mount } from "./render-bar.ts";

// Draws one shared part from its shipped source, with the real colours.

export const schemes = ["light", "dark"] as const;
export const platforms = ["ios", "android"] as const;

export type Look = {
  width?: number;
  height?: number;
  platform?: NativePlatform;
  scheme?: Scheme;
  fontScale?: number;
  /** The text size from the next draw on, for a part that stays mounted. */
  live?: { fontScale: number };
  /** Stand-ins for what the part's file imports. */
  extra?: Record<string, unknown>;
  /** More source files whose functions are drawn as shipped. */
  more?: string[];
};

/** The part on screen, with the same mount across draws. */
export function mountPart(
  file: string,
  name: string,
  {
    platform = "ios",
    scheme = "light",
    fontScale = 1,
    live = { fontScale },
    width = 390,
    height = 800,
    extra = {},
    more = [],
  }: Look = {},
) {
  const mounted = mount(
    {
      platform,
      get fontScale() {
        return live.fontScale;
      },
      width,
      sync: { kind: "synced", ago: "just-now" },
    },
    file,
    name,
    {
      useShell: () => ({
        platform,
        scheme,
        fontScale: live.fontScale,
        motion: { pressScale: 0.97 },
        colors: humTheme[scheme],
        type: phoneType[platform],
      }),
      useWindowDimensions: () => ({ width, height }),
      ...extra,
    },
    more,
  );
  return {
    draw: (props: Record<string, unknown>) =>
      mounted.show(() => props).at(-1) as Drawn,
    unmount: mounted.unmount,
  };
}

/** The part on screen, kept there: what it is drawn as each time it is shown. */
export function stage(
  file: string,
  name: string,
  look?: Look,
): (props: Record<string, unknown>) => Drawn {
  return mountPart(file, name, look).draw;
}

export const draw = (
  file: string,
  name: string,
  props: Record<string, unknown>,
  look?: Look,
): Drawn => stage(file, name, look)(props);

export type Part = Drawn["parts"][number];

/** The style a part is drawn with, its arrays flattened. */
export const styleOf = (part: Part | undefined) =>
  Object.assign({}, ...[part?.props.style].flat(9).filter(Boolean));
