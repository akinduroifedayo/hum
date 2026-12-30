import assert from "node:assert/strict";
import { after, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { Action } from "@hum/session";
import type { PhoneStop } from "../src/assets/downtime.ts";
import { stopRights } from "../src/assets/stops.ts";
import { type Look, type Part, platforms, stage } from "./draw-part.ts";
import { isIn } from "./phone-assets-scene.ts";
import {
  button,
  input,
  NOW,
  placeRecord,
  TZ,
  tap,
} from "./phone-record-scene.ts";
import { asShipped, type Drawn, h } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// Where a stop's forms sit on the phone (#1734): clear of both system bars in
// a window of their own, and their dates whole on a narrow one. Invented data.

mock.timers.enable({ apis: ["Date", "setInterval"], now: NOW });
after(() => mock.timers.reset());

const PUMP = "22222222-2222-4222-8222-222222222222";
const say = t as (key: string, given?: Record<string, string>) => string;
const words = (key: string) => say(`mobile.assets.DowntimePanel.${key}`);
const RECORD = words("AssetDowntimePanel.label.3");
const RESTART = words("AssetDowntimePanel.label.2");
const CORRECT = words("AssetDowntimePanel.label.4");
const UNLINK = say("mobile.stops.unlink");
const LINK = say("mobile.stops.link");
const SAVE = words("DowntimeForm.label.2");
const minutes = (n: number) => new Date(NOW + n * 60_000).toISOString();

const HEIGHT = 915;
type Bars = { top: number; bottom: number };
const bars = {
  "three buttons": { top: 52, bottom: 48 },
  gestures: { top: 52, bottom: 24 },
};

/** The bars as the phone reports them, and what each window reads of them. */
const insetsOf = (device: Bars) => {
  const insets = { ...device, left: 0, right: 0 };
  const context = {
    current: insets,
    Provider: {
      within: (value: typeof insets) => {
        const was = context.current;
        context.current = value;
        return () => {
          context.current = was;
        };
      },
    },
  };
  return {
    SafeAreaInsetsContext: context,
    useSafeAreaInsets: () => context.current,
    SafeAreaProvider: ({ children }: { children: unknown }) =>
      h({ within: () => context.Provider.within(insets) }, { children }),
    SafeAreaView: ({ style, children }: Record<string, unknown>) =>
      h("View", {
        style: [
          style,
          {
            paddingTop: context.current.top,
            paddingBottom: context.current.bottom,
          },
        ],
        children,
      }),
  };
};

const order = (n: number) => ({
  id: `order-${n}`,
  asset_id: PUMP,
  status: "in_progress",
  code: `WO-00${40 + n}`,
  title: "Align case sealer drive",
  lead_id: "bo",
  assignee_ids: [],
  crew_id: null,
});
const stop = {
  id: "s1",
  site_id: "site",
  asset_id: PUMP,
  work_order_id: null,
  stopped_at: minutes(-20),
  restarted_at: null,
  planned: "unknown",
  start_uncertain: false,
  version: 1,
  recorded_by: "Ana Duarte",
  reached_at: minutes(-19),
  sync: "synced",
} as unknown as PhoneStop;
const pump = { id: PUMP, name: "Case Packer CP-04", state: "in_service" };
const may: Action[] = [
  "recordStopWithoutWorkOrder",
  "linkAssetDowntime",
  "correctAssetDowntime",
];

const place = (
  name: "StopsSheet" | "StopLead" | "StopsSection",
  props: object,
  { device, ...look }: Look & { device: Bars },
) => {
  const width = look.width ?? 412;
  const show = placeRecord(
    "assets/Stops.tsx",
    name,
    {
      ...look,
      width,
      height: HEIGHT,
      more: ["assets/Stops.tsx", "assets/DowntimePanel.tsx", "shell/frame.tsx"],
    },
    {
      stopRights,
      codeOf: (o: { code: string }) => o.code,
      stateTag: (state: string) => ({ label: state, tone: "amber" }),
      ...insetsOf(device),
      Screen: asShipped,
      AndroidModalFrame: asShipped,
      useTopInset: asShipped,
      useBottomInset: asShipped,
      useSafeWidth: asShipped,
      KeyboardRoom: ({ style, children }: Record<string, unknown>) =>
        h("View", { style, children }),
      KeyboardAvoidingView: ({ style, children }: Record<string, unknown>) =>
        h("View", { style, children }),
      ScrollView: ({
        style,
        contentContainerStyle,
        children,
      }: Record<string, unknown>) =>
        h("View", {
          style: [{ flexGrow: 1, flexShrink: 1 }, style],
          children: h("View", {
            testID: "scrolled",
            style: contentContainerStyle,
            children,
          }),
        }),
      // Each fills the display, as an edge-to-edge Android window does.
      Modal: function Modal({ children }: { children: unknown }) {
        return h("View", {
          style: {
            position: "absolute",
            left: 0,
            top: 0,
            width,
            height: HEIGHT,
          },
          children,
        });
      },
      SheetDismiss: ({ close, onPress }: Record<string, unknown>) =>
        h("Press", { label: close, onPress, style: { width: 48, height: 48 } }),
    },
  );
  return () => show({ onClose: () => {}, onOpenOrder: () => {}, ...props });
};

const dataOf = (over: Partial<PhoneStop> = {}, orders = 1) => ({
  timeZone: TZ,
  assets: [pump],
  personName: "Ana Duarte",
  personId: "bo",
  roles: ["Supervisor"],
  schedule: { crews: [] },
  downtime: {},
  may: (action: Action) => may.includes(action),
  orders: Array.from({ length: orders }, (_, i) => order(i + 1)),
  stopsOf: () => [{ ...stop, ...over }],
});

const windows = (drawn: Drawn) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === "Modal",
  );
/** The window opened last, and how far a part in it is from its two edges. */
function top(drawn: Drawn) {
  // Inside the one it was opened from, or drawn after it.
  const last = windows(drawn)
    .filter((w, _, all) => !all.some(isIn(w)))
    .at(-1);
  assert.ok(last);
  const page = frame(last.node);
  const inside = drawn.parts.filter(isIn(last));
  const gaps = (part: Part | undefined) => {
    assert.ok(part);
    const at = frame(part.node);
    return {
      above: Math.round(at.y - page.y),
      below: Math.round(page.y + page.height - (at.y + at.height)),
    };
  };
  const presses = inside.filter((p) => p.type === "Press");
  return {
    gaps,
    presses,
    /** What a scrolled list leaves under its last row. */
    roomUnder: (row: Part) => {
      const list = inside.filter(
        (p) => isIn(p)(row) && p.props.testID === "scrolled",
      )[0];
      assert.ok(list);
      const end = (part: Part) => {
        const at = frame(part.node);
        return at.y + at.height;
      };
      return Math.round(end(list) - end(row));
    },
    named: (label: string) =>
      gaps(presses.find((p) => p.props.label === label)),
  };
}
const CLOSE = "Close";
const fromStop = (
  action: string,
  look: Look & { device: Bars },
  over: Partial<PhoneStop> = {},
  orders = 1,
) => {
  const draw = place(
    "StopsSheet",
    {
      data: dataOf(over, orders),
      assetId: PUMP,
      start: { kind: "stop", id: "s1" },
    },
    look,
  );
  tap(draw(), action);
  return draw;
};
const direct = (mode: "restart" | "stop", look: Look & { device: Bars }) => {
  const data = dataOf();
  const draw = place(
    "StopLead",
    {
      data: mode === "stop" ? { ...data, stopsOf: () => [] } : data,
      assetId: PUMP,
    },
    look,
  );
  tap(draw(), mode === "stop" ? RECORD : RESTART);
  return draw;
};

for (const [nav, device] of Object.entries(bars))
  describe(`a stop's windows on Android, ${nav}`, () => {
    const look = { platform: "android", device } as const;
    // The bar's own height above its close button, and the footer's below Save.
    const clear = { x: device.top + 8, save: Math.max(device.bottom, 16) };

    for (const [action, save, over] of [
      [RESTART, SAVE, {}],
      [CORRECT, SAVE, {}],
      [UNLINK, UNLINK, { work_order_id: "order-1" }],
    ] as const)
      it(`keeps ${action} clear of both bars, once`, () => {
        const form = top(fromStop(action, look, over)());
        assert.deepEqual(
          [form.named(CLOSE).above, form.named(save).below],
          [clear.x, clear.save],
        );
      });

    it("puts the form where the asset's own button does", () => {
      const nested = top(fromStop(RESTART, look)());
      const own = top(direct("restart", look)());
      assert.deepEqual(nested.named(CLOSE), own.named(CLOSE));
      assert.deepEqual(nested.named(SAVE), own.named(SAVE));
      assert.deepEqual(
        [own.named(CLOSE).above, own.named(SAVE).below],
        [clear.x, clear.save],
      );
    });

    for (const count of [1, 12])
      it(`ends Link's list of ${count} above the navigation bar`, () => {
        const sheet = top(fromStop(LINK, look, {}, count)());
        const row = sheet.presses.at(-1);
        assert.ok(row);
        assert.match(String(row.props.label), new RegExp(`WO-00${40 + count}`));
        assert.equal(sheet.roomUnder(row), device.bottom + 16);
      });

    it("does the same for the form's own list of work orders", () => {
      const draw = direct("stop", look);
      tap(draw(), say("mobile.stops.workOrderOptional"));
      const sheet = top(draw());
      const row = sheet.presses.at(-1);
      assert.ok(row);
      assert.equal(sheet.gaps(row).below, device.bottom + 16);
      assert.equal(sheet.roomUnder(row), device.bottom + 16);
    });
  });

describe("a stop's windows on an iPhone", () => {
  const look = { platform: "ios", device: { top: 59, bottom: 34 } } as const;
  // An iPhone shows a window only over the one in front.
  for (const [action, count] of [
    [CORRECT, 1],
    [LINK, 1],
    [LINK, 12],
  ] as const)
    it(`opens ${action} (${count}) from inside the stop's`, () => {
      const drawn = fromStop(action, look, {}, count)();
      const [outer, inner, ...more] = windows(drawn).sort(
        (a, b) => a.path.length - b.path.length,
      );
      assert.ok(inner && more.length === 0);
      assert.ok(isIn(outer)(inner));
    });
});

const CLOCKS = {
  stop: say("mobile.stops.stopClock"),
  restart: say("mobile.stops.restartClock"),
};
const DAYS = {
  stop: words("DowntimeForm.2"),
  restart: words("DowntimeForm.3"),
};
const CLEAR = say("mobile.date.clearSpoken", { label: DAYS.restart });

/** Every word of a date is narrower than the room its text has. */
const wholeWords = (drawn: Drawn, day: Part, fontScale: number) => {
  const said = drawn.parts.filter(isIn(day)).find((p) => p.type === "HumText");
  assert.ok(said);
  const { width } = frame(said.node);
  const size = (said.props.text as { fontSize: number }).fontSize * fontScale;
  for (const word of String(said.props.children).split(" "))
    assert.ok(
      [...word].reduce((sum, glyph) => sum + advance(glyph), 0) * size <= width,
      `"${word}" breaks in ${width}`,
    );
};

describe("a stop's dates on a narrow phone", () => {
  const device = bars.gestures;
  const forms = {
    record: (look: Look) => direct("stop", { ...look, device }),
    earlier: (look: Look) => {
      const draw = place(
        "StopsSection",
        { data: dataOf(), asset: pump },
        { ...look, device },
      );
      tap(draw(), say("mobile.stops.earlier"));
      return draw;
    },
    restart: (look: Look) => fromStop(RESTART, { ...look, device }),
    correct: (look: Look) =>
      fromStop(CORRECT, { ...look, device }, { restarted_at: minutes(-5) }),
  };
  const now = words("DowntimeForm.label").split("{")[0] as string;
  // A 1080 px Android phone set to 400 wide: its density is a 32-bit 2.7, so
  // React Native says 399.99999.
  const android400 = 1080 / Math.fround(2.7);
  assert.ok(android400 < 400);
  for (const platform of platforms)
    for (const width of [320, 360, 375, 390, 399, android400, 400, 402, 412])
      for (const fontScale of [1, 1.3, 2])
        for (const [mode, open] of Object.entries(forms))
          it(`${mode}, ${width} wide at ${fontScale}x, ${platform}`, () => {
            const draw = open({ platform, width, fontScale });
            const stacked = width < 399.5 || fontScale >= 1.5;
            const pairs =
              mode === "restart"
                ? (["restart"] as const)
                : (["stop", "restart"] as const);
            const check = () => {
              const drawn = draw();
              for (const pair of pairs) {
                const day = button(drawn, DAYS[pair]);
                const clock = input(drawn, CLOCKS[pair]);
                assert.ok(day && clock);
                const [a, b] = [frame(day.node), frame(clock.node)];
                assert.equal(b.y >= a.y + a.height, stacked, pair);
                assert.ok(
                  drawn.parts.indexOf(day) < drawn.parts.indexOf(clock),
                );
                assert.ok(a.x >= 0 && b.x + b.width <= width);
                wholeWords(drawn, day, fontScale);
              }
            };
            const clears = () =>
              draw().parts.some((p) => p.props.label === CLEAR);
            if (mode === "correct") {
              assert.ok(clears());
              check();
              tap(draw(), CLEAR);
            } else if (mode !== "earlier") {
              tap(draw(), now);
              assert.ok(clears());
              check();
              tap(draw(), CLEAR);
            }
            assert.ok(!clears());
            check();
          });

  it("leaves other pairs side by side", () => {
    const drawn = stage("auth/ui.tsx", "FieldPair", { width: 320 })({
      children: [
        h("View", { key: "a", style: { height: 40 } }),
        h("View", { key: "b", style: { height: 40 } }),
      ],
    });
    const [a, b] = drawn.parts
      .filter((p) => p.type === "View" && p.kids.length === 0)
      .map((p) => frame(p.node));
    assert.ok(a && b);
    assert.equal(a.y, b.y);
  });
});
