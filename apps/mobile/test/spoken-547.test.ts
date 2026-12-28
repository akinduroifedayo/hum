import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { nativeTextStyle } from "@hum/tokens";
import { createElement } from "react";
import { spokenLabel } from "../src/shell/spoken.ts";
import { h, mount } from "./render-bar.ts";

// Screen-reader text for every ·-joined line (#547; DESIGN.md Plan block ›
// Screen-reader text for Day and shift): the visible text stays, and the
// screen reader hears commas and "to", never "dot" or "en dash".

const src = new URL("../src/", import.meta.url);
const sources = (readdirSync(src, { recursive: true }) as string[])
  .filter((rel) => /\.tsx?$/.test(rel))
  .map((rel) => ({ rel, text: readFileSync(new URL(rel, src), "utf8") }));
// The token sample screen is a design reference, never shown in the app.
const app = sources.filter(({ rel }) => rel !== "TokensSample.tsx");

describe("screen-reader text for ·-joined lines (#547)", () => {
  it("reads a text's own · line, range or stacked parts through the helper", () => {
    assert.equal(
      spokenLabel(undefined, "Tue 8 Dec · Day shift · 06:00–14:00"),
      "Tue 8 Dec, Day shift, 06:00 to 14:00",
    );
    assert.equal(
      spokenLabel(undefined, [
        "Wk 50",
        " · ",
        createElement("Text", null, "Dec 7–13"),
      ]),
      "Wk 50, Dec 7 to 13",
    );
    assert.equal(
      spokenLabel(undefined, "Tue 8 Dec\nCrew A"),
      "Tue 8 Dec, Crew A",
    );
    // Plain text keeps the visible words; a label given is read through the helper.
    assert.equal(spokenLabel(undefined, "Crew A"), undefined);
    assert.equal(
      spokenLabel("Stopped 06:02 · Restarted –", "x"),
      "Stopped 06:02, Restarted none",
    );
  });

  it("draws a new text when its label goes, since Android goes on speaking the old one", () => {
    const text = mount(
      {
        platform: "android",
        fontScale: 1,
        width: 375,
        sync: { kind: "synced", ago: "just-now" },
      },
      "shell/ui.tsx",
      "HumText",
      {
        useContext: () => null,
        TextScaleOverride: null,
        TextScaleCap: null,
        spokenLabel,
        Text: (props: Record<string, unknown>) => h("View", { text: props }),
      },
    );
    const show = (children: string) => {
      const drawn = text
        .show(() => ({ type: "meta", color: "ink", children }))
        .at(-1)
        ?.parts.find((part) => part.props.text)?.props.text as {
        key: string;
        accessibilityLabel?: string;
      };
      return { key: drawn.key, label: drawn.accessibilityLabel };
    };
    const said = show("6 of 6 on time · 100%");
    assert.equal(said.label, "6 of 6 on time, 100%");
    // Words that change under a label stay the same text, so focus stays.
    const next = show("5 of 6 on time · 83%");
    assert.deepEqual(next, { key: said.key, label: "5 of 6 on time, 83%" });
    const plain = show("No cycles due");
    assert.equal(plain.label, undefined);
    assert.notEqual(plain.key, said.key);
    assert.deepEqual(show("None due"), plain);
  });

  function fileText(platform: "ios" | "android", words: string, zoom: number) {
    return mount(
      {
        platform,
        fontScale: 1,
        width: 375,
        sync: { kind: "synced", ago: "just-now" },
      },
      "shell/ui.tsx",
      "VerbatimText",
      {
        useContext: () => null,
        TextScaleOverride: null,
        Text: (props: Record<string, unknown>) => h("View", { text: props }),
      },
    )
      .show(() => ({ color: "ink", zoom, onLayout() {}, children: words }))
      .at(-1)
      ?.parts.find((part) => part.props.text)?.props.text as Record<
      string,
      unknown
    >;
  }

  it("keeps tabbed values apart at Fit and enlarged without rewording", () => {
    const words = "\t12\t34\t\t56\n  锁定\tقفل → 7\t";
    for (const platform of ["ios", "android"] as const) {
      for (const zoom of [1, 1.5, 4]) {
        const drawn = fileText(platform, words, zoom);
        assert.equal(
          drawn.children,
          "    12    34        56\n  锁定    قفل → 7    ",
        );
        assert.equal(drawn.accessibilityLabel, undefined);
        assert.equal(drawn.selectable, true);
        assert.equal(drawn.allowFontScaling, true);
        const style = Object.assign({}, ...(drawn.style as object[]));
        assert.equal(
          style.fontSize,
          nativeTextStyle(platform, "body").fontSize * zoom,
        );
      }
    }
  });

  it("reads a file's own words exactly as written", () => {
    const words = "1. Stop → lock · tag\n2. Try – 06:00–14:00";
    const drawn = fileText("ios", words, 1);
    assert.equal(drawn.children, words);
    assert.equal(drawn.accessibilityLabel, undefined);
  });

  it("puts every text through HumText, which applies the helper", () => {
    const ui = app.find(({ rel }) => rel === "shell/ui.tsx")?.text ?? "";
    assert.match(
      ui,
      /accessibilityLabel=\{spokenLabel\(accessibilityLabel, children\)\}/,
    );
    assert.match(
      ui,
      /accessibilityRole=\{role\}\s+accessibilityLabel=\{spokenText\(label\)\}/,
    );
    const rawText = app.filter(
      ({ rel, text }) =>
        rel !== "shell/ui.tsx" &&
        /import\s*\{[^}]*\bText\b[^}]*\}\s*from\s*"react-native"/.test(text),
    );
    assert.deepEqual(
      rawText.map(({ rel }) => rel),
      [],
    );
  });

  it("builds every screen-reader label with the helper, so a new · line can't skip it", () => {
    const bare: string[] = [];
    for (const { rel, text } of app) {
      for (const m of text.matchAll(/accessibilityLabel(=\{|:)\s*/g)) {
        const after = text.slice((m.index ?? 0) + m[0].length);
        if (!/^spoken(Text|Parts|Label)\(/.test(after)) {
          const line = text.slice(0, m.index).split("\n").length;
          bare.push(`${rel}:${line}`);
        }
      }
      for (const m of text.matchAll(/accessibilityLabel="([^"]*)"/g))
        if (/[·–→]/.test(m[1] ?? "")) bare.push(`${rel}: "${m[1]}"`);
    }
    assert.deepEqual(bare, []);
  });
  it("reads an asset's open downtime as restarted not yet (Ink on #562)", () => {
    const panel = readFileSync(
      new URL("../src/assets/DowntimePanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(panel, /AssetDowntimePanel\.notYet/);
  });
});
