import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { at, heard } from "./phone-requests-1358-draw.ts";
import { shows } from "./phone-requests-1358-samples.ts";
import { today } from "./phone-requests-1358-today.ts";

// The request screens on phones (#1358). `today` was written from the screens
// before the redesign: a new look keeps every word, action and who sees it.

/**
 * What moved on purpose on the record of whoever decides, after DESIGN.md: the
 * request's words and photos come before its machine or place, and the actions
 * stay in a bar at the foot, after everything else on the page.
 */
function moved(lines: readonly string[]): string[] {
  const words = lines.findIndex((line) => line.startsWith("# Grinding noise"));
  if (!lines[words + 1]?.startsWith("Sent ")) return [...lines];
  const about = lines.slice(0, words);
  const photo = /^\[Request photo|^Waiting for upload|^Photos open on/;
  const rest = lines.slice(
    words + (photo.test(lines[words + 2] ?? "") ? 3 : 2),
  );
  const page = [...lines.slice(words, lines.length - rest.length), ...about];
  const note = rest.findIndex((line) => line.startsWith("Saved on this phone"));
  if (note < 0) return [...page, ...rest];
  const approve = rest.indexOf("[Approve into work order]");
  return [
    ...page,
    ...rest.slice(0, approve),
    ...rest.slice(note, note + 1),
    ...rest.slice(approve, note),
    ...rest.slice(note + 1),
  ];
}

describe("the request screens keep what they said", () => {
  it("covers every state that was written down", () =>
    assert.deepEqual(Object.keys(shows), Object.keys(today)));
  for (const [name, show] of Object.entries(shows))
    for (const platform of platforms)
      it(`${name} on ${platform}`, async () => {
        const said = heard(await show(at, { platform })).filter(
          // Android's top bar says the page's title as well.
          (line, i, all) =>
            !(line.startsWith("# ") && all.slice(i + 1).includes(line)),
        );
        assert.deepEqual(said, moved(today[name] ?? []));
      });
});
