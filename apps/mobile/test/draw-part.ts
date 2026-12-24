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
  platform?: NativePlatform;
  scheme?: Scheme;
  fontScale?: number;
  /** Stand-ins for what the part's file imports. */
  extra?: Record<string, unknown>;
  /** More source files whose functions are drawn as shipped. */
  more?: string[];
};

export function draw(
  file: string,
  name: string,
  props: Record<string, unknown>,
  {
    platform = "ios",
    scheme = "light",
    fontScale = 1,
    extra = {},
    more = [],
  }: Look = {},
): Drawn {
  return mount(
    {
      platform,
      fontScale,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
    },
    file,
    name,
    {
      useShell: () => ({
        platform,
        scheme,
        fontScale,
        motion: { pressScale: 0.97 },
        colors: humTheme[scheme],
        type: phoneType[platform],
      }),
      ...extra,
    },
    more,
  )
    .show(() => props)
    .at(-1) as Drawn;
}

export type Part = Drawn["parts"][number];

/** The style a part is drawn with, its arrays flattened. */
export const styleOf = (part: Part | undefined) =>
  Object.assign({}, ...[part?.props.style].flat(9).filter(Boolean));
