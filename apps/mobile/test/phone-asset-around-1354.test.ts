import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import { emptyTypes, loadError, typesScreen } from "../src/asset-types/copy.ts";
import { labelCopy } from "../src/labels/copy.ts";
import { fabFill } from "../src/shell/fab.ts";
import { screenMargin } from "../src/shell/layout.ts";
import { type Part, platforms, styleOf } from "./draw-part.ts";
import { does, isIn, shows } from "./phone-assets-scene.ts";
import { placeRecord, tap } from "./phone-record-scene.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// What stands around an asset on phones (#1354): its label buttons, the choice
// chips, and the asset types with nothing to list.

const none = () => {};
const gradient = { Defs: none, LinearGradient: none, Stop: none };
const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );

describe("the label buttons (#1354)", () => {
  const record = {
    kind: "asset",
    id: "a1",
    name: "Wash tank",
    code: "AST-0001",
  };
  for (const platform of platforms)
    for (const scheme of ["light", "dark"] as const)
      it(`${platform}, ${scheme}: each is the shared outlined button`, () => {
        const did: string[] = [];
        const drawn = placeRecord(
          "labels/LabelActions.tsx",
          "LabelActions",
          { platform, scheme },
          { words: labelCopy },
        )({
          labels: {
            scan: () => did.push("scan"),
            editCode: () => did.push("edit"),
            print: () => did.push("print"),
          },
          records: [record],
        });
        const labels = [labelCopy.scan, labelCopy.editCode, labelCopy.printOne];
        assert.deepEqual(does(drawn), labels);
        for (const label of labels) tap(drawn, label);
        assert.deepEqual(did, ["scan", "edit", "print"]);
        const marks: string[] = [];
        for (const button of drawn.parts.filter((p) => p.type === "Press")) {
          for (const p of drawn.parts.filter(isIn(button)))
            if (p.type === "Icon") marks.push(String(p.props.name));
          const { borderColor, borderWidth } = styleOf(button);
          assert.equal(borderWidth, 1);
          // The shared outlined button's line, not a card's faint one.
          assert.equal(borderColor, humTheme[scheme].hairlineStrong);
        }
        assert.deepEqual(marks, ["scan", "pencil", "share"]);
      });
});

describe("a choice chip on Android (#1354)", () => {
  const chips = placeRecord("asset-types/ui.tsx", "ViewChips", {
    platform: "android",
  });
  const draw = (value: string, stack = false) =>
    chips({
      label: "Readings",
      choices: [
        { value: "all", label: "All" },
        { value: "check", label: "To check", count: 2 },
      ],
      value,
      onChange: none,
      stack,
    });
  /** The words of a chip that nobody sees or hears. */
  const sizer = (drawn: Drawn, chip: Part) => {
    const box = drawn.parts
      .filter(isIn(chip))
      .find((p) => p.props.accessibilityElementsHidden);
    assert.ok(box, "words that hold the width");
    assert.equal(styleOf(box).height, 0);
    assert.equal(styleOf(box).overflow, "hidden");
    assert.equal(box.props.importantForAccessibility, "no-hide-descendants");
    return drawn.parts.filter(isIn(box)).find((p) => p.type === "HumText");
  };

  it("keeps its width when it is chosen", () => {
    for (const value of ["all", "check"]) {
      const drawn = draw(value);
      const pressed = drawn.parts.filter((p) => p.type === "Press");
      assert.equal(pressed.length, 2);
      // The bolder words are measured in both states.
      for (const chip of pressed)
        assert.equal(styleOf(sizer(drawn, chip)).fontWeight, "600");
      assert.deepEqual(shows(drawn), ["All", "To check 2"]);
    }
  });

  it("stands in the middle beside others, and starts the row alone", () => {
    const at = (stack: boolean) =>
      styleOf(draw("all", stack).parts.find((p) => p.type === "Press"))
        .alignItems;
    assert.equal(at(false), "center");
    assert.equal(at(true), undefined);
  });
});

describe("asset types with nothing to list (#1354)", () => {
  const counts = { all: 35, starter: 34, custom: 0 };
  const list = { rows: [], counts, summary: "35 types" };
  for (const platform of platforms) {
    const draw = (props: object) => {
      const went: unknown[] = [];
      const note =
        (what: string) =>
        (...given: unknown[]) =>
          went.push([what, ...given]);
      const drawn = placeRecord(
        "asset-types/AssetTypesScreen.tsx",
        "ListFrame",
        { platform },
        {
          emptyTypes,
          fabFill,
          fabHeight: 56,
          loadError,
          typesScreen,
          ...gradient,
        },
      )({
        types: { types: [] },
        list,
        archived: [],
        browsing: "live",
        filter: "all",
        query: "",
        notice: null,
        loading: false,
        editable: true,
        mayEdit: true,
        mostUsed: false,
        onFilter: note("filter"),
        onSort: none,
        onQuery: note("query"),
        onBrowse: none,
        onOpen: none,
        onNew: note("new"),
        onRetry: note("retry"),
        onClose: none,
        sheet: null,
        ...props,
      });
      return { drawn, went };
    };
    const card = (drawn: Drawn) => {
      const parts = named(drawn, "EmptyState");
      assert.equal(parts.length, 1, shows(drawn).join(" | "));
      const inside = drawn.parts.filter(isIn(parts[0]));
      return {
        words: shows({ ...drawn, parts: inside }),
        does: does({ ...drawn, parts: inside }),
      };
    };

    it(`${platform}: no copy on this phone offers another try`, () => {
      const { drawn, went } = draw({ types: null, list: null });
      const { words, does: buttons } = card(drawn);
      assert.deepEqual(words, [
        emptyTypes.firstTitle,
        emptyTypes.firstBody,
        loadError.action,
      ]);
      assert.deepEqual(buttons, [loadError.action]);
      const [box] = named(drawn, "EmptyState");
      assert.ok(box);
      const { x, width } = frame(box.node);
      assert.deepEqual([x, 390 - x - width], [screenMargin, screenMargin]);
      tap(drawn, loadError.action);
      assert.deepEqual(went, [["retry"]]);
    });

    it(`${platform}: an empty archive is words only`, () => {
      const { drawn } = draw({ browsing: "archived" });
      assert.deepEqual(card(drawn), {
        words: [emptyTypes.archivedTitle, emptyTypes.archivedBody],
        does: [],
      });
    });

    it(`${platform}: no custom type yet offers one step for each role`, () => {
      const editor = draw({ filter: "custom" });
      assert.deepEqual(card(editor.drawn).does, [typesScreen.newType]);
      const reader = draw({ filter: "custom", editable: false });
      const browse = emptyTypes.browseStarter(34);
      assert.deepEqual(card(reader.drawn).does, [browse]);
      tap(reader.drawn, browse);
      assert.deepEqual(reader.went, [["filter", "starter"]]);
    });

    it(`${platform}: a search with no hit resets, or starts a type by that name`, () => {
      const editor = draw({ query: " Kiln " });
      assert.equal(named(editor.drawn, "SearchEmpty").length, 1);
      assert.equal(named(editor.drawn, "EmptyState").length, 0);
      const said = shows(editor.drawn);
      assert.ok(said.includes(emptyTypes.noMatchTitle("Kiln")));
      assert.ok(said.includes(emptyTypes.noMatchBody));
      tap(editor.drawn, emptyTypes.resetSearch);
      tap(editor.drawn, emptyTypes.newNamed("Kiln"));
      assert.deepEqual(editor.went, [
        ["query", ""],
        ["new", "Kiln"],
      ]);
      const reader = draw({ query: "Kiln", editable: false });
      const can = does(reader.drawn);
      assert.ok(can.includes(emptyTypes.resetSearch));
      assert.ok(!can.includes(emptyTypes.newNamed("Kiln")));
    });
  }
});
