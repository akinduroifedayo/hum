import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { buildAssetTree } from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  criticalityCopy,
  assetCopy as formWords,
  lifecycleCopy,
} from "../src/assets/copy.ts";
import { type Look, type Part, platforms } from "./draw-part.ts";
import { does, isIn, placeRows, shows } from "./phone-assets-scene.ts";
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
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How an asset's sheets behave on phones (#1354): DESIGN.md "Asset and
// meters" and "Forms and fields › Phones".

mock.timers.enable({ apis: ["Date"], now: NOW });

const none = () => {};
const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
const codes = (part: unknown): string[] => {
  if (Array.isArray(part)) return part.flatMap(codes);
  const props = (part as { props?: Record<string, unknown> } | null)?.props;
  if (!props) return [];
  if (props.mono) return [[props.children].flat(9).join("")];
  return codes(props.children);
};
/** What is written in the code font, once each. */
const inCodeFont = (parts: readonly Part[]) => [
  ...new Set(parts.flatMap(codes)),
];

describe("a new asset with something to fix (#1354)", () => {
  /** The form, with the fields' places down it and where it goes. */
  const form = (look: Look = {}, props: object = {}, over: object = {}) => {
    const went: unknown[] = [];
    const show = placeRecord("assets/AssetForm.tsx", "AssetForm", look, {
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: { name: string }, kind: string) =>
          went.push([node.name, kind]),
      },
      ...over,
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

  it("keeps the photo unless the tick is taken off", async () => {
    const kept: unknown[] = [];
    const { draw, sent } = form(
      {},
      {
        offline: true,
        nameplateReader: {},
        onSaved: (_id: string, photoWaits: boolean) => kept.push(photoWaits),
      },
      { useDocumentsApi: () => ({}) },
    );
    write(draw(), "Name *", "Rinse pump");
    const [plate] = named(draw(), "NameplatePanel");
    assert.ok(plate, "no way to add a photo");
    (plate.props.onPhoto as (photo: object) => void)({ uri: "photo" });
    const tick = () => button(draw(), "Keep this photo on the asset");
    assert.deepEqual(tick().props.state, { checked: true, disabled: false });
    assert.equal(tick().props.hint, "Connection needed to keep the photo.");
    tap(draw(), "Keep this photo on the asset");
    assert.deepEqual(tick().props.state, { checked: false, disabled: false });
    tap(draw(), "Add");
    assert.equal(sent.length, 1);
    assert.deepEqual(kept, [false]);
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
      assert.deepEqual(inCodeFont(drawn.parts), ["LOC-0004"]);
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

  it("Android: a crumb goes back up, and an asset shows its ID", () => {
    const draw = sheet(
      "assets/Lifecycle.tsx",
      "MoveSheet",
      { asset: inner },
      { platform: "android" },
    );
    const inside = draw();
    const holder = button(inside, "Wash tank, AST-0001, Here now");
    assert.deepEqual(inCodeFont(inside.parts.filter(isIn(holder))), [
      "AST-0001",
    ]);
    tap(inside, "Open Packing hall");
    assert.deepEqual(
      rows(draw()).map((p) => labelOf(p).split(",")[0]),
      ["Wash line", "Bay two"],
    );
    tap(draw(), "Open Lakeside Plant");
    assert.deepEqual(
      rows(draw()).map((p) => labelOf(p).split(",")[0]),
      ["Packing hall", "Dock"],
    );
  });

  for (const platform of platforms)
    it(`${platform}: says so when no place is found`, () => {
      const draw = sheet(
        "assets/Lifecycle.tsx",
        "MoveSheet",
        { asset: { ...tank, location_id: "gone" } },
        { platform },
      );
      assert.ok(!shows(draw()).includes(lifecycleCopy.noPlaces));
      write(draw(), "Find a location or asset", "zzz");
      assert.deepEqual(rows(draw()), []);
      assert.ok(shows(draw()).includes(lifecycleCopy.noPlaces));
    });

  it("iPhone: a place inside another starts further in", () => {
    const drawn = sheet("assets/Lifecycle.tsx", "MoveSheet", {})();
    const start = (label: string) => {
      const row = button(drawn, label);
      const mark = drawn.parts.filter(isIn(row)).find((p) => p.type === "Icon");
      assert.ok(mark, `no icon in ${label}`);
      return frame(mark.node).x;
    };
    assert.equal(
      start("Wash line") - start("Packing hall"),
      spacing.lg,
      "one level in",
    );
    assert.equal(start("Dock"), start("Packing hall"));
  });

  it("retires what is inside only when it is asked to", () => {
    const sent: unknown[] = [];
    const draw = sheet("assets/Lifecycle.tsx", "RetireSheet", {
      send: (command: unknown) => {
        sent.push(command);
        return { ok: true, id: "a1" };
      },
    });
    assert.ok(chosen(draw())[0]?.startsWith(lifecycleCopy.moveUp("Wash line")));
    tap(draw(), lifecycleCopy.retireToo);
    assert.equal(chosen(draw()).length, 1);
    assert.ok(chosen(draw())[0]?.startsWith(lifecycleCopy.retireToo));
    write(draw(), lifecycleCopy.reason, "Replaced");
    tap(draw(), lifecycleCopy.retireConfirm);
    assert.deepEqual(sent, [
      {
        kind: "retire",
        reason: "Replaced",
        children: "retire",
        child_ids: ["a2"],
      },
    ]);
  });

  it("opens the retired asset that must come back first", () => {
    const opened: string[] = [];
    const away = { ...inner, state: "retired" as const };
    const draw = sheet("assets/Lifecycle.tsx", "RestoreSheet", {
      asset: away,
      tree: buildAssetTree(placeRows(), [{ ...tank, state: "retired" }, away]),
      onOpenParent: (id: string) => opened.push(id),
    });
    tap(draw(), lifecycleCopy.openParent("Wash tank"));
    assert.deepEqual(opened, ["a1"]);
  });

  it("asks for the four answers in a quiet note", () => {
    const drawn = sheet("assets/ScoreSheet.tsx", "ScoreSheet", {
      personName: "Dana Lee",
    })();
    const note = named(drawn, "Note").find(
      (p) => p.props.title === criticalityCopy.unscoredTitle,
    );
    assert.equal(note?.props.tone, "neutral");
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

describe("the main photo's choices (#1354)", () => {
  const photo = (id: string, over: object = {}) => ({
    photo: { kind: "work_photo", id },
    title: "Seal before the change",
    code: "WO-0012",
    number: 2,
    added_at: "2026-12-10T15:00:00.000Z",
    ...over,
  });
  const screen = (platform: "ios" | "android" = "ios") => {
    const asked: unknown[] = [];
    let finish: (answer: unknown) => void = none;
    const show = placeRecord(
      "assets/MainPhotoScreen.tsx",
      "MainPhotoScreen",
      { platform, more: ["documents/ui.tsx"] },
      {
        samePhoto: (a: { id: string } | null, b: { id: string } | null) =>
          a?.id === b?.id,
        usePictureAccess: () => access,
        useDocumentsApi: () => null,
        parseAssetPhotos: none,
        documentStyles: {},
        apiCaller: () => call,
        ScreenBar: (p: { leading: unknown }) =>
          h("View", { children: p.leading }),
        BarButton: (p: Record<string, unknown>) => h("Press", p),
        SafeAreaView: function SafeAreaView(p: { children: unknown }) {
          return h("View", { children: p.children });
        },
        SheetInsets: function SheetInsets(p: { children: unknown }) {
          return h("View", { children: p.children });
        },
      },
    );
    const list = {
      main_photo: { kind: "work_photo", id: "p1" },
      may_edit: true,
      photos: [
        photo("p1"),
        photo("p2", { title: "Nameplate", code: null, number: 3 }),
      ],
    };
    const call = (_path: string, init: { method: string; body?: unknown }) => {
      if (init.method === "GET")
        return Promise.resolve({ kind: "ok", value: list });
      asked.push(init.body);
      return new Promise((done) => {
        finish = done;
      });
    };
    const access = { server: "s", token: "t", online: true, onChanged: none };
    const said: string[] = [];
    const draw = () =>
      show({
        assetId: "a1",
        name: "Wash tank",
        timeZone: "UTC",
        onClose: none,
        onSaved: (text: string) => said.push(text),
      });
    return { draw, asked, said, finish: (answer: unknown) => finish(answer) };
  };
  const settle = () => new Promise((done) => setImmediate(done));

  // The iPhone's sheet starts below the status bar; Android's window doesn't.
  for (const platform of platforms)
    it(`leaves the status bar's height to the bar alone, ${platform}`, () => {
      const drawn = screen(platform).draw();
      const page = named(drawn, "SafeAreaView")[0];
      assert.deepEqual(page?.props.edges, ["left", "right", "bottom"]);
      assert.deepEqual(
        named(drawn, "SheetInsets").map((p) => p.props.top),
        platform === "ios" ? [0] : [],
      );
    });

  it("chooses one of them, and holds them still while it saves", async () => {
    const { draw, asked, said, finish } = screen();
    draw();
    await settle();
    const rows = () => press(draw()).filter((p) => p.props.role === "radio");
    const states = () => rows().map((p) => p.props.state);
    assert.deepEqual(states(), [
      { checked: true, disabled: false },
      { checked: false, disabled: false },
    ]);
    const drawn = draw();
    const first = button(drawn, labelOf(rows()[0] as Part));
    assert.deepEqual(inCodeFont(drawn.parts.filter(isIn(first))), ["WO-0012"]);
    // Nothing new is chosen yet.
    assert.deepEqual(button(draw(), formWords.useMainPhoto).props.state, {
      disabled: true,
      busy: false,
    });
    tap(draw(), "Nameplate");
    assert.deepEqual(states(), [
      { checked: false, disabled: false },
      { checked: true, disabled: false },
    ]);
    tap(draw(), formWords.useMainPhoto);
    assert.deepEqual(asked, [{ main_photo: { kind: "work_photo", id: "p2" } }]);
    assert.deepEqual(states(), [
      { checked: false, disabled: true },
      { checked: true, disabled: true },
    ]);
    finish({ kind: "ok", value: undefined });
    await settle();
    assert.deepEqual(said, [formWords.mainPhotoChosen]);
  });
});
