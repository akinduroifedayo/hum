import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { spacing } from "@hum/tokens";
import { assetCopy as formWords } from "../src/assets/copy.ts";
import { type Look, platforms } from "./draw-part.ts";
import { does, shows } from "./phone-assets-scene.ts";
import {
  assets,
  button,
  inner,
  input,
  labelOf,
  NOW,
  placeRecord,
  press,
  tank,
  tankType,
  tap,
  write,
} from "./phone-record-scene.ts";
import type { Drawn } from "./render-bar.ts";

// How an asset's sheets behave on phones (#1354): DESIGN.md "Asset and
// meters" and "Forms and fields › Phones".

mock.timers.enable({ apis: ["Date"], now: NOW });

const none = () => {};
const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
/** Everything written in the code font. */
const inCodeFont = (part: unknown): string[] => {
  if (Array.isArray(part)) return part.flatMap(inCodeFont);
  const props = (part as { props?: Record<string, unknown> } | null)?.props;
  if (!props) return [];
  if (props.mono) return [[props.children].flat(9).join("")];
  return inCodeFont(props.children);
};

describe("a new asset with something to fix (#1354)", () => {
  /** The form, with the fields' places down it and where it goes. */
  const form = (look: Look = {}, props: object = {}) => {
    const went: unknown[] = [];
    const show = placeRecord("assets/AssetForm.tsx", "AssetForm", look, {
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: { name: string }, kind: string) =>
          went.push([node.name, kind]),
      },
    });
    const sent: unknown[] = [];
    const draw = () => {
      const drawn = show({
        locationId: "l2",
        tree: assets,
        types: [tankType],
        offline: false,
        onSave: (edit: unknown) => {
          sent.push(edit);
          return { ok: true, id: "a9" };
        },
        onClose: none,
        onSaved: none,
        ...props,
      });
      const [sheet] = named(drawn, "FormSheet");
      assert.ok(sheet, "no form");
      (sheet.props.scroll as { current: unknown }).current = {
        getInnerViewRef: () => ({}),
        scrollTo: (to: { y: number }) => went.push(to.y),
      };
      const fields = [...named(drawn, "Field"), ...named(drawn, "ChoiceField")];
      for (const { props } of fields) {
        const name = String(props.label);
        const ref = props.ref as ((node: unknown) => void) | undefined;
        ref?.({
          name,
          focus: () => went.push(name),
          measureLayout: (_: unknown, done: (x: number, y: number) => void) =>
            done(0, tops[name] ?? 0),
        });
      }
      return drawn;
    };
    return { draw, went, sent };
  };
  const tops: Record<string, number> = {
    "Name *": 60,
    Model: 700,
    Installed: 860,
    "Volume *": 940,
  };
  const above = (name: string) =>
    Math.max(0, (tops[name] ?? 0) - spacing["3xl"]);

  for (const platform of platforms)
    it(`${platform}: sent empty, it goes to the name and says why`, () => {
      const { draw, went, sent } = form({ platform });
      tap(draw(), "Add");
      const after = draw();
      assert.deepEqual(went, [above("Name *"), "Name *"]);
      assert.ok(
        shows(after).includes("Give the asset a name so people can find it."),
      );
      assert.equal(sent.length, 0);
    });

  it("goes to the first wrong one down the form, each time", () => {
    const { draw, went, sent } = form();
    write(draw(), "Installed", "last year");
    write(draw(), "Model", "x".repeat(400));
    write(draw(), "Name *", "Rinse pump");
    tap(draw(), "Add");
    draw();
    assert.deepEqual(went, [above("Model"), "Model"]);
    write(draw(), "Model", "RP-1");
    tap(draw(), "Add");
    draw();
    assert.deepEqual(went.slice(2), [above("Installed"), "Installed"]);
    tap(draw(), "Add");
    draw();
    assert.deepEqual(went.slice(4), [above("Installed"), "Installed"]);
    assert.equal(sent.length, 0);
    write(draw(), "Installed", "2024-02-01");
    tap(draw(), "Add");
    assert.equal(sent.length, 1);
  });

  it("goes to a type's own field after the nameplate", () => {
    const { draw, went, sent } = form({}, { asset: tank });
    write(draw(), "Volume *", "");
    tap(draw(), "Save");
    draw();
    assert.deepEqual(went, [above("Volume *"), "Volume *"]);
    assert.equal(sent.length, 0);
  });

  it("scrolls the sheet it is in", () => {
    const { draw } = form();
    const drawn = draw();
    const [sheet] = named(drawn, "FormSheet");
    const body = drawn.parts.find(
      (p) =>
        (typeof p.type === "function" ? p.type.name : p.type) === "ScrollView",
    );
    assert.ok(body?.props.ref);
    assert.equal(body.props.ref, sheet?.props.scroll);
  });

  it("types numbers in the text font and a serial number in the code font", () => {
    const drawn = form({}, { asset: tank }).draw();
    const mono = (label: string) =>
      named(drawn, "Field").find((p) => p.props.label === label)?.props.mono;
    assert.equal(Boolean(mono("Volume *")), false);
    assert.equal(Boolean(mono("Serial number")), true);
  });

  it("says it works with no signal before the first field", () => {
    const drawn = form({}, { offline: true }).draw();
    assert.deepEqual(shows(drawn).slice(1, 3), [
      formWords.offline,
      formWords.basics,
    ]);
    assert.equal(named(drawn, "Note")[0]?.props.tone, "neutral");
  });
});

describe("an asset's choices are rows of one card (#1354)", () => {
  const sheet = (
    file: string,
    name: string,
    props: object,
    look: Look = {},
  ) => {
    const show = placeRecord(file, name, look);
    return () =>
      show({
        asset: tank,
        tree: assets,
        site: "Lakeside Plant",
        mayRetire: true,
        send: () => ({ ok: true, id: "a1" }),
        onRetire: none,
        onClose: none,
        onSaved: none,
        ...props,
      });
  };
  const rows = (drawn: Drawn) =>
    press(drawn).filter((p) => p.props.role === "radio");
  const chosen = (drawn: Drawn) =>
    rows(drawn)
      .filter((p) => (p.props.state as { checked: boolean }).checked)
      .map(labelOf);

  for (const platform of platforms) {
    it(`${platform}: a state is chosen from rows, and Retire stands apart`, () => {
      let retired = 0;
      const draw = sheet(
        "assets/Lifecycle.tsx",
        "StateSheet",
        { onRetire: () => retired++ },
        { platform },
      );
      const first = draw();
      const before = chosen(first);
      assert.equal(before.length, 1);
      const retire = press(first).find((p) => labelOf(p).startsWith("Retire"));
      assert.ok(retire, does(first).join(" | "));
      assert.notEqual(retire.props.role, "radio");
      const other = rows(first)
        .map(labelOf)
        .find((label) => !before.includes(label));
      assert.ok(other);
      tap(first, other);
      assert.deepEqual(chosen(draw()), [other]);
      (retire.props.onPress as () => void)();
      assert.equal(retired, 1);
    });

    it(`${platform}: the place it is in now can't be chosen`, () => {
      const draw = sheet("assets/Lifecycle.tsx", "MoveSheet", {}, { platform });
      const here = button(draw(), "Wash line, LOC-0002, Here now");
      assert.deepEqual(here.props.state, { checked: false, disabled: true });
      assert.equal(here.props.onPress, undefined);
      tap(draw(), "Bay two");
      const after = draw();
      assert.deepEqual(chosen(after).length, 1);
      assert.ok(chosen(after)[0]?.startsWith("Bay two, LOC-0003"));
    });

    it(`${platform}: a code is in the code font, its count and path are not`, () => {
      const show = placeRecord("asset-types/ui.tsx", "PickRow", { platform });
      const drawn = show({
        label: "Dock",
        title: "Dock",
        code: "LOC-0004",
        detail: "1 asset",
        chosen: false,
        onPress: none,
      });
      assert.deepEqual(
        [...new Set(drawn.parts.flatMap(inCodeFont))],
        ["LOC-0004"],
      );
      assert.deepEqual(shows(drawn), ["Dock", "LOC-0004 · 1 asset"]);
    });
  }

  it("clears the search for a place", () => {
    const draw = sheet("assets/Lifecycle.tsx", "MoveSheet", {});
    const all = rows(draw()).length;
    write(draw(), "Find a location or asset", "zzz");
    assert.equal(rows(draw()).length, 1);
    tap(draw(), "Clear search");
    assert.equal(rows(draw()).length, all);
    assert.equal(input(draw(), "Find a location or asset").props.value, "");
  });

  it("Android: opening a place looks inside it and chooses nothing", () => {
    const draw = sheet(
      "assets/Lifecycle.tsx",
      "MoveSheet",
      {},
      { platform: "android" },
    );
    tap(draw(), "Open Lakeside Plant");
    const top = draw();
    assert.ok(rows(top).some((p) => labelOf(p).startsWith("Dock")));
    tap(top, "Open Packing hall");
    const inside = draw();
    assert.deepEqual(chosen(inside), []);
    assert.deepEqual(
      rows(inside).map((p) => labelOf(p).split(",")[0]),
      ["Wash line", "Bay two"],
    );
  });

  it("asks what happens to the assets inside before it retires", () => {
    const draw = sheet("assets/Lifecycle.tsx", "RetireSheet", {});
    assert.equal(rows(draw()).length, 2);
    const without = sheet("assets/Lifecycle.tsx", "RetireSheet", {
      asset: inner,
    });
    assert.equal(rows(without()).length, 0);
  });
});

describe("a nameplate photo on phones (#1354)", () => {
  it("a photo that can't be opened says so with its icon", async () => {
    const show = placeRecord(
      "assets/NameplatePanel.tsx",
      "NameplatePanel",
      {},
      {
        launchImageLibraryAsync: async () => {
          throw new Error("no photo");
        },
      },
    );
    const draw = () =>
      show({
        form: {
          draft: { nameplate: {}, typeId: "", fields: {} },
          photo: null,
          read: { kind: "idle" },
        },
        offline: false,
        onSelect: none,
        onPhoto: none,
        onRead: none,
        onStop: none,
        onClear: none,
        onRemove: none,
      });
    tap(draw(), "Choose");
    await new Promise((done) => setImmediate(done));
    const drawn = draw();
    const [note] = named(drawn, "StepNote");
    assert.ok(note, shows(drawn).join(" | "));
    assert.equal(note.props.icon, "alert");
  });

  for (const platform of platforms)
    it(`${platform}: keeping the photo is one tick, on until it is taken off`, () => {
      const show = placeRecord("asset-types/ui.tsx", "PickRow", { platform });
      const row = (chosen: boolean) =>
        show({
          many: true,
          label: "Keep",
          hint: "It uploads later",
          title: "Keep this photo",
          chosen,
          onPress: none,
        });
      const on = button(row(true), "Keep");
      assert.equal(on.props.role, "checkbox");
      assert.equal(on.props.hint, "It uploads later");
      assert.deepEqual(on.props.state, { checked: true, disabled: false });
      const mark = named(row(true), "ChosenMark")[0];
      assert.equal(mark?.props.many, true);
    });
});
