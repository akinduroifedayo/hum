import assert from "node:assert/strict";
import * as session from "@hum/session";
import { programIcon } from "../src/agents/model.ts";
import { styleOf } from "./draw-part.ts";
import { has, icons, right, said, texts, words } from "./phone-screen.ts";
import { asShipped, type Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// What a row asks of the program's name beside words it wrote (#1475).

export const LINE = { agent_name: "Line Watch", kind: "integration" } as const;

/** A scene's extras and files, with the mark drawn from its own file. */
export const markStands = {
  WordsBy: asShipped,
  programIcon,
  spokenText: session.spokenText,
  wordsByText: session.wordsByText,
};
export const markFile = "agents/WordsBy.tsx";

const marks = (drawn: Drawn) =>
  drawn.parts.filter(
    (p) => p.props.accessibilityLabel === "by Integration Line Watch",
  );

/** The name follows `title` once, with its glyph, whole and outside the words that may be cut. */
export function credited(drawn: Drawn, title: string) {
  const [mark, ...rest] = marks(drawn);
  assert.ok(mark, `no name in ${texts(drawn).map(said).join(" | ")}`);
  assert.equal(rest.length, 0);
  const name = words(drawn, "Line Watch");
  assert.ok(has(mark, name));
  assert.ok(
    icons(drawn).some(
      (p) => has(mark, p) && p.props.name === "source-integration",
    ),
  );
  assert.equal(name.props.lines, undefined);
  const box = frame(name.node);
  assert.ok(box.width > 0 && box.height > 0);
  assert.ok(box.x >= -0.5 && right(box) <= 390.5, "the name is cut");
  for (const outer of drawn.parts.filter((p) => has(p, name))) {
    assert.notEqual(outer.type, "HumText");
    if (styleOf(outer).overflow !== "hidden") continue;
    const clip = frame(outer.node);
    assert.ok(
      right(box) <= right(clip) + 0.5 &&
        box.y + box.height <= clip.y + clip.height + 0.5,
      "the name is clipped",
    );
  }
  const above = frame(words(drawn, title).node);
  assert.ok(
    box.y >= above.y + above.height - 0.5 ||
      box.x >= above.x + above.width - 0.5,
    "the name is over the words",
  );
}

export const uncredited = (drawn: Drawn) => {
  assert.equal(marks(drawn).length, 0);
  assert.ok(!texts(drawn).some((p) => said(p).includes("Line Watch")));
};
