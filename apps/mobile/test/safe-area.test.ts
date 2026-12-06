import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const src = new URL("../src/", import.meta.url);

/** Every `.ts` and `.tsx` file under `src/`, relative to it. */
function sources(): string[] {
  return readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path))
    .sort();
}

/** The text of each `contentContainerStyle={…}` in a file. */
function contentStyles(code: string): string[] {
  const found: string[] = [];
  const open = "contentContainerStyle={";
  for (let at = code.indexOf(open); at !== -1; at = code.indexOf(open, at)) {
    let depth = 1;
    let end = at + open.length;
    while (depth > 0 && end < code.length) {
      if (code[end] === "{") depth++;
      else if (code[end] === "}") depth--;
      end++;
    }
    found.push(code.slice(at + open.length, end - 1));
    at = end;
  }
  return found;
}

/**
 * The top inset inside a scroll view's content: it scrolls away with the
 * content, which then runs under an edge-to-edge status bar (#234).
 */
function topInsetInScrollContent(code: string): string[] {
  const tops = [...code.matchAll(/const (\w+) = useTopInset\(\)/g)].map(
    (m) => m[1],
  );
  const insets = [...code.matchAll(/const (\w+) = useSafeAreaInsets\(\)/g)].map(
    (m) => `${m[1]}\\.top`,
  );
  const names = [...tops, ...insets, "useTopInset\\(", "useSafeAreaInsets\\("];
  const pattern = new RegExp(`\\b(${names.join("|")})`);
  return contentStyles(code).filter((style) => pattern.test(style));
}

describe("safe area (#234)", () => {
  it("finds the top inset in the scroll content of the AuthFrame #234 fixed", () => {
    const before = `
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: insets.top + (showMark ? markTop : size.headerTop),
            paddingHorizontal: size.margin,
          },
        ]}
      >`;
    assert.equal(
      topInsetInScrollContent(`const insets = useSafeAreaInsets();\n${before}`)
        .length,
      1,
    );
    assert.equal(
      topInsetInScrollContent(
        `const topInset = useTopInset();\n${before.replace("insets.top", "topInset")}`,
      ).length,
      1,
    );
    assert.deepEqual(
      topInsetInScrollContent(
        "contentContainerStyle={{ paddingBottom: bottomInset + spacing.lg }}",
      ),
      [],
    );
  });

  it("keeps the top inset out of every scroll view's content", () => {
    const wrong = sources().filter(
      (path) =>
        topInsetInScrollContent(readFileSync(new URL(path, src), "utf8"))
          .length > 0,
    );
    assert.deepEqual(
      wrong,
      [],
      `The top inset is inside a ScrollView's contentContainerStyle in ${wrong.join(", ")}, so it scrolls away and the content runs under the status bar (#234). Wrap the screen in Screen from src/shell/frame.tsx, which pads the status bar on the frame outside the scroll view, and keep the scroll content's top padding inset-free.`,
    );
  });
});
