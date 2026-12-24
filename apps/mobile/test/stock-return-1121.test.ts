import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countRegister,
  dueCountBins,
  mayHere,
  sampleSession,
  countRegisterWords as shelf,
  stockList,
  stockViewWords,
} from "@hum/session";
import { stockCopy } from "../src/parts/copy.ts";
import * as model from "../src/parts/model.ts";
import { h, mount, standInHooks } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const statusBar = 52;
const part = {
  id: "p1",
  name: "Dry Running Seal",
  code: "PRT-0001",
  scope: "local",
  stock_unit: "each",
  totals: { on_hand: 5, reserved: 0, available: 5, on_order: 0 },
  storerooms: [
    {
      bins: [
        {
          id: "b1",
          bin_name: "A1",
          bin_id: "a",
          on_hand: 5,
          reserved: 0,
          available: 5,
          on_order: 0,
          storeroom_name: "Main",
          balance_version: 1,
          needs_count: true,
        },
      ],
    },
  ],
};
const nothing = () => {};
const styleOf = (props: object): Record<string, unknown> =>
  Object.assign({}, ...[(props as { style?: object }).style].flat(9));

type Found = { kind: "ok"; value: { parts: object[] } };

function stock({
  parts: stocked = [part],
  pending = new Set<string>(),
  fontScale = 2,
  answer = () => ({ kind: "ok", value: { parts: stocked } }),
}: {
  parts?: object[];
  pending?: ReadonlySet<string>;
  fontScale?: number;
  answer?: (query: string) => Found | Promise<Found>;
} = {}) {
  const asked: string[] = [];
  const api = {
    listParts: async (_site: string, query: string) => {
      asked.push(query);
      return answer(query);
    },
    submitBinCount: nothing,
    pendingBinCounts: () => pending,
    detail: async () => ({ kind: "ok", value: { part } }),
  };
  const tree = mount(
    {
      platform: "android",
      fontScale,
      width: 411,
      sync: { kind: "synced", ago: "just-now" },
    },
    "parts/StockScreen.tsx",
    "StockScreen",
    {
      ...model,
      words: stockCopy,
      siteSnapshots: new Map(),
      mayHere,
      countRegister,
      shelf,
      dueCountBins,
      stockList,
      stockViewWords,
      useBack: nothing,
      useBottomInset: () => 0,
      useSafeAreaInsets: () => ({ top: statusBar, bottom: 0 }),
      SafeAreaInsetsContext: { Provider: "Inert" },
      useReducer: <S, A>(
        reduce: (state: S, action: A) => S,
        from: string,
        init: (from: string) => S,
      ) => {
        const [state, set] = standInHooks.useState(() => init(from)) as [
          S,
          (next: (old: S) => S) => void,
        ];
        return [state, (action: A) => set((old) => reduce(old, action))];
      },
      ScrollView: "View",
      Press: "Pressable",
      BackControl: (props: Record<string, unknown>) => h("Pressable", props),
      Modal: () => h("View"),
      SearchField: (props: Record<string, unknown>) => h("View", props),
      BinCountSheet: ({ bin }: { bin: { id: string } }) =>
        h("View", { accessibilityLabel: "Bin count sheet", counts: bin.id }),
      Segments: (props: Record<string, unknown>) => h("View", props),
      PartRecordView: ({ onBack }: { onBack: () => void }) =>
        h("Pressable", { accessibilityLabel: "Back", onPress: onBack }),
    },
    [
      "shell/frame.tsx",
      "shell/states.tsx",
      "asset-types/ui.tsx",
      "auth/ui.tsx",
    ],
  );
  const show = (onSignedOut: () => void = nothing) => {
    const last = tree
      .show(() => ({
        siteId: "site-a",
        siteName: "Dallas Plant 02",
        session: sampleSession,
        api,
        online: true,
        auditAccess: null,
        onSignedOut,
      }))
      .at(-1);
    assert.ok(last);
    return last.parts;
  };
  type Parts = ReturnType<typeof show>;
  const find = (parts: Parts, prop: string, value?: string) => {
    const found = parts.find(({ props }) =>
      value === undefined ? prop in props : props[prop] === value,
    );
    assert.ok(found, `nothing has ${prop} ${value ?? ""}`);
    return found;
  };
  const press = (target: Parts[number]) =>
    (target.props.onPress as () => void)();
  return {
    asked,
    show,
    back: (parts: Parts) => find(parts, "accessibilityLabel", "Back"),
    list: (parts: Parts) => find(parts, "onScroll"),
    press,
    async loaded() {
      show();
      await new Promise(setImmediate);
      return show();
    },
    row: (parts: Parts) =>
      parts.find(
        ({ path, type }) =>
          type === "Pressable" && path.includes(`key=${part.id}`),
      ),
    scroll: (parts: Parts, y: number) =>
      (find(parts, "onScroll").props.onScroll as (e: object) => void)({
        nativeEvent: { contentOffset: { x: 0, y } },
      }),
    search: (parts: Parts, query: string) =>
      (find(parts, "onChangeText").props.onChangeText as (q: string) => void)(
        query,
      ),
  };
}

describe("Stock's pushed record and the way back (#1121)", () => {
  it("draws Back below the status bar, even one grown by 200% text", async () => {
    const at = stock();
    const list = await at.loaded();
    const row = at.row(list);
    assert.ok(row, "the part is in the list");
    at.press(row);
    const back = at.back(at.show());
    assert.ok(
      frame(back.node).y >= statusBar,
      `Back starts at ${frame(back.node).y}, under a ${statusBar} status bar`,
    );
  });

  it("keeps the list below the status bar, padded once, on the shell's wash", async () => {
    const at = stock();
    const parts = await at.loaded();
    const list = at.list(parts);
    assert.equal(frame(list.node).y, statusBar);
    const frames = parts.filter(
      ({ props }) => styleOf(props).paddingTop === statusBar,
    );
    assert.equal(frames.length, 1);
    assert.equal(
      styleOf(frames[0]?.props ?? {}).backgroundColor,
      undefined,
      "the shell's wash shows behind the status bar",
    );
  });

  it("filters the same snapshot and resets without reloading", async () => {
    const at = stock();
    const all = await at.loaded();
    const { onChange } =
      all.find(({ props }) => props.label === stockViewWords.label)?.props ??
      {};
    assert.ok(typeof onChange === "function");
    assert.ok(at.row(all));
    onChange("unavailable");
    const empty = at.show();
    assert.equal(at.row(empty), undefined);
    const reset = empty.find(
      ({ props }) => props.label === stockViewWords.clear,
    );
    assert.ok(reset);
    at.press(reset);
    assert.ok(at.row(at.show()));
    assert.equal(at.asked.length, 1);
  });

  it("opens a bin count outside the list's frame, so the sheet keeps its top inset", async () => {
    const at = stock();
    await at.loaded();
    const press = (words: string) => {
      const parts = at.show();
      const said = parts.find(({ props }) => props.children === words);
      const button = parts.find(
        ({ type, path }) => type === "Pressable" && said?.path.startsWith(path),
      );
      assert.ok(button, `no button reads ${words}`);
      at.press(button);
    };
    press(stockCopy.counts);
    press(stockCopy.binCount.action);
    const parts = at.show();
    const sheet = parts.find(
      ({ props }) => props.accessibilityLabel === "Bin count sheet",
    );
    assert.ok(sheet, "the sheet opens");
    const padded = parts.find(
      ({ props }) => styleOf(props).paddingTop === statusBar,
    );
    assert.ok(padded);
    assert.ok(!sheet.path.startsWith(`${padded.path}/`), sheet.path);
  });

  it("returns to the same query at the same scroll position", async () => {
    const at = stock();
    at.search(await at.loaded(), "Seal");
    const list = await at.loaded();
    at.scroll(list, 240);
    const row = at.row(list);
    assert.ok(row);
    at.press(row);
    const record = at.show();
    at.press(at.back(record));
    const again = at.show();
    assert.deepEqual(at.list(again).props.contentOffset, { x: 0, y: 240 });
    assert.equal(at.asked.at(-1), "Seal");
    at.scroll(again, 300);
    assert.deepEqual(
      at.list(at.show()).props.contentOffset,
      { x: 0, y: 240 },
      "scrolling on never asks the list to move",
    );
  });

  it("keeps the rows drawn while the same search refreshes", async () => {
    const at = stock();
    await at.loaded();
    const refreshing = at.show(() => {});
    assert.equal(at.asked.length, 2, "a new sign-out handler asks again");
    assert.ok(
      at.row(refreshing),
      "the rows stay, so the list keeps its scroll position",
    );
  });

  it("shows the loading rows for a new search", async () => {
    const at = stock();
    at.search(await at.loaded(), "Bearing");
    assert.equal(at.row(at.show()), undefined);
  });

  it("keeps the newer search's rows when an older search answers last", async () => {
    const waiting = new Map<string, (found: Found) => void>();
    const at = stock({
      answer: (query) =>
        new Promise<Found>((answer) => waiting.set(query, answer)),
    });
    const answer = async (query: string, name: string) => {
      const reply = waiting.get(query);
      assert.ok(reply, `nothing asked for ${query}`);
      reply({ kind: "ok", value: { parts: [{ ...part, id: name, name }] } });
      await new Promise(setImmediate);
    };
    const names = () =>
      at
        .show()
        .map(({ props }) => props.children)
        .filter((words) => words === "Seal" || words === "Bearing");
    at.search(at.show(), "Bear");
    at.search(at.show(), "Seal");
    at.show();
    await answer("Seal", "Seal");
    assert.deepEqual(names(), ["Seal"]);
    await answer("Bear", "Bearing");
    assert.deepEqual(names(), ["Seal"]);
  });
});

describe("Bins due for counting (#1121)", () => {
  const bins = ["b1", "b2", "b3"].map((id, i) => ({
    id,
    bin_name: `A${i + 1}`,
    storeroom_name: "Main Stores",
    balance_version: 1,
    needs_count: true,
  }));
  const due = async (fontScale: number) => {
    const at = stock({
      parts: [{ ...part, storerooms: [{ bins }] }],
      pending: new Set(["b3"]),
      fontScale,
    });
    const top = await at.loaded();
    const said = top.find(({ props }) => props.children === stockCopy.counts);
    const open = top.find(
      ({ type, path }) => type === "Pressable" && said?.path.startsWith(path),
    );
    assert.ok(open);
    at.press(open);
    const parts = at.show();
    const inRow = (id: string) =>
      parts.filter(({ path }) => path.includes(`key=${id}]/View`));
    return { at, parts, inRow };
  };

  for (const fontScale of [1, 2]) {
    it(`grows each row around its own text and action at ${fontScale * 100}% text`, async () => {
      const { inRow } = await due(fontScale);
      let end = 0;
      for (const { id } of bins) {
        const drawn = inRow(id).map(({ type, node, props }) => ({
          what: `${id} ${props.children instanceof Object ? type : props.children}`,
          top: frame(node).y,
          bottom: frame(node).y + frame(node).height,
        }));
        const row = drawn.at(-1);
        assert.ok(row);
        assert.ok(
          row.top >= end - 0.5,
          `${id} starts at ${row.top}, above ${end}`,
        );
        for (const { what, bottom } of drawn)
          assert.ok(
            bottom <= row.bottom + 0.5,
            `${what} ends at ${bottom}, past its row's ${row.bottom}`,
          );
        end = row.bottom;
      }
    });

    it(`gives the rows the width inside the margins at ${fontScale * 100}% text`, async () => {
      const { parts, inRow } = await due(fontScale);
      const heading = parts.find(
        // The heading says how many there are.
        ({ props }) => String(props.children).startsWith(stockCopy.dueBins),
      );
      const row = inRow("b1").at(-1);
      assert.ok(heading && row);
      const margin = frame(heading.node).x;
      const { x, width } = frame(row.node);
      assert.ok(x - margin <= 1, `the row starts at ${x}, not ${margin}`);
      assert.ok(
        411 - margin - (x + width) <= 1,
        `the row ends at ${x + width} of ${411 - margin}`,
      );
    });
  }

  it("opens the sheet for the bin whose Count bin is pressed, and none while pending", async () => {
    for (const id of ["b1", "b2"]) {
      const { at, inRow } = await due(2);
      const button = inRow(id).findLast(({ type }) => type === "Pressable");
      assert.ok(button);
      at.press(button);
      const sheet = at
        .show()
        .find(({ props }) => props.accessibilityLabel === "Bin count sheet");
      assert.equal(sheet?.props.counts, id);
    }
    const { inRow } = await due(2);
    // The state is a line of text inside another, so its words are deeper.
    const words = JSON.stringify(inRow("b3").map(({ props }) => props));
    assert.ok(words.includes(stockCopy.binCount.pending));
    assert.ok(!words.includes(stockCopy.binCount.action));
  });
});
