import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Drawn } from "./render-bar.ts";
import { frame, widths } from "./yoga-style.ts";

// The phone's own Geist, measured from the font files the app ships, for a
// scene where a word either fits or breaks. `advance` in yoga-style.ts only
// comes near it.

const here = createRequire(import.meta.url);
const labels = createRequire(
  new URL("../../../packages/labels/package.json", import.meta.url),
);
interface Font {
  unitsPerEm: number;
  layout(said: string): { advanceWidth: number };
}
const { default: fontkit } = (await import(
  labels.resolve("@pdf-lib/fontkit")
)) as { default: { create(file: Buffer): Font } };
const face = (name: string) =>
  fontkit.create(
    readFileSync(here.resolve(`@expo-google-fonts/geist/${name}.ttf`)),
  );
const faces: Record<string, Font> = {
  "400": face("400Regular/Geist_400Regular"),
  "500": face("500Medium/Geist_500Medium"),
  "600": face("600SemiBold/Geist_600SemiBold"),
  "700": face("700Bold/Geist_700Bold"),
};

/** How wide Geist sets a line, in em. */
export const geist = (said: string, weight = "400"): number => {
  const font = faces[weight];
  assert.ok(font, `no Geist ${weight}`);
  return font.layout(said).advanceWidth / font.unitsPerEm;
};

/** Every scene of this file sets its words in Geist. */
export const drawInGeist = () => {
  widths.by = geist;
};

/** The text sizes people choose: Android's steps, then an iPhone's. */
export const textSizes = {
  android: [1, 1.15, 1.3, 2],
  ios: [1, 1.15, 1.235, 1.3, 1.353, 2, 3.571],
} as const;

/** What each `DateField` says, and the room its words have. */
export const datesIn = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === "DateField")
    .map((field) => {
      const inside = drawn.parts.filter((p) => p.path.startsWith(field.path));
      const press = inside.find(
        (p) =>
          p.type === "Press" &&
          String(p.props.label).startsWith(String(field.props.label)),
      );
      assert.ok(press);
      const said = inside.find(
        (p) => p.type === "HumText" && p.path.startsWith(press.path),
      );
      assert.ok(said);
      return {
        label: String(field.props.label),
        said: String(said.props.children),
        size: (said.props.text as { fontSize: number }).fontSize,
        room: frame(said.node).width,
      };
    });

/** No date in a form breaks inside a word or a number. */
export const wholeDates = (drawn: Drawn, fontScale: number) => {
  for (const { label, said, size, room } of datesIn(drawn))
    for (const word of said.split(" "))
      assert.ok(
        geist(word) * size * fontScale <= room,
        `${label}: "${word}" breaks in ${Math.round(room)}`,
      );
};
