import assert from "node:assert/strict";
import { it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { type SimilarFix, timeSheet, type WorkOrder } from "@hum/session";
import { createBackStack } from "../src/shell/back.ts";
import { codeOf } from "../src/work-orders/model.ts";
import * as model from "../src/work-orders/similar-fixes.ts";
import type { WorkOrderNode } from "../src/work-orders/store.ts";
import { order } from "./phone-week-1359-samples.ts";
import {
  credited,
  LINE,
  markFile,
  markStands,
  uncredited,
} from "./program-mark.ts";
import { type Drawn, h, mount, standInHooks } from "./render-bar.ts";

const at = "2026-08-12T23:00:00Z";
function job(n: number, extra: Partial<WorkOrder> = {}): WorkOrderNode {
  return {
    ...order(`40000000-0000-4000-8000-${String(n).padStart(12, "0")}`, {
      status: "closed",
      status_since: at,
      code: `WO-${n}`,
      assignee_ids: ["reader"],
      ...extra,
    }),
    sync: "synced",
    refusal: null,
    media: null,
  };
}
const current = job(7, { status: "scheduled" });
const prior = [job(1), job(2), job(3), job(4)];
function fix(w: WorkOrder): SimilarFix {
  return {
    id: w.id,
    code: codeOf(w),
    problem: "Belt slipping",
    cause: "Worn roller",
    remedy: "Replaced roller",
    parts: [{ quantity: 2, name: "Bearing" }],
    worked_ms: 12000000,
    completed_at: at,
    other_asset: null,
  };
}
function source(orders = [current, ...prior]) {
  return {
    orders,
    personId: "reader",
    roles: ["Viewer"],
    may: () => true,
    guest: false,
    assets: [{ id: current.asset_id, asset_type_id: "belt", code: "C-14" }],
    assetTypes: [{ id: "belt", name: "Conveyor" }],
    places: [],
    timeZone: "UTC",
    timeSheetOf: () => ({ ...timeSheet([], [], at), worked_ms: 5000 }),
  };
}
it("uses the authenticated lookup and keeps its order, up to three reachable records", async () => {
  const fixes = [3, 1, 4, 2].map((n) => fix(job(n)));
  const read = model.similarReader("https://hum.example.test", "test-token", {
    fetch: async (url, init) => {
      assert.equal(
        url,
        `https://hum.example.test/api/work-orders/${current.id}/similar-fixes`,
      );
      assert.equal(init.method, "GET");
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer test-token",
      );
      return Response.json({
        fixes: fixes.map((f) => ({ ...f, labour_cost: 42 })),
      });
    },
  });
  const answer = await read(current.id, new AbortController().signal);
  assert.equal(answer.kind, "ok");
  assert.deepEqual(
    model.liveFixes(source(), current, answer.value),
    fixes.slice(0, 3),
  );
  const limited = source([
    current,
    job(1, { site_id: "elsewhere" }),
    job(2, { assignee_ids: [] }),
    job(3),
  ]);
  limited.guest = true;
  assert.deepEqual(model.liveFixes(limited, current, answer.value), [fixes[0]]);
  assert.deepEqual(
    model.liveFixes({ ...limited, orders: [] }, current, answer.value),
    [],
  );
});
it("offline ranks only earlier finished work here, by work type, completion and id", () => {
  const w = job(7);
  const data = source([
    w,
    ...prior,
    job(5, { work_type: "safety" }),
    job(6, { status: "cancelled" }),
    job(8),
    job(9, { site_id: "elsewhere" }),
    job(10, { asset_id: "other" }),
    job(11, { version: 0 }),
  ]);
  const held = model.heldFixes(
    {
      ...data,
      similar: {
        reader: model.similarReader("https://hum.example.test", "test"),
        completions: () =>
          model.latestCompletions([
            {
              id: "first",
              work_order_id: job(2).id,
              kind: "moved",
              to_status: "complete",
              made_at: "2026-08-11T11:00:00Z",
              created_at: at,
            },
          ]),
      },
    },
    w,
    at,
  );
  assert.deepEqual(
    held.map((f) => f.code),
    ["WO-4", "WO-3", "WO-1"],
  );
  assert.equal(held[0]?.problem, job(4).title);
  assert.equal(held[0]?.worked_ms, 5000);
  assert.deepEqual(model.heldFixes({ ...data, may: () => false }, w, at), []);
});
it("offline location work excludes assets, other locations and unassigned guest jobs", () => {
  const w = job(7, { asset_id: null, status: "complete" });
  const data = source([
    w,
    job(1),
    job(2, { asset_id: null }),
    job(3, { asset_id: null, location_id: "other" }),
    job(4, { asset_id: null, assignee_ids: [] }),
  ]);
  const fixes = model.heldFixes({ ...data, guest: true }, w, at);
  assert.deepEqual(
    fixes.map((f) => [f.code, f.worked_ms]),
    [["WO-2", 0]],
  );
  assert.deepEqual(
    model.heldFixes({ ...data, guest: true, personId: "other" }, w, at),
    [],
  );
});
const file = "work-orders/SimilarFixes.tsx";
const probe = "../test/similar-fixes-probe.tsx";
const world = {
  platform: "ios",
  fontScale: 1,
  width: 320,
  sync: { kind: "synced", ago: "just-now" },
} as const;
function tap(d: Drawn, label: string) {
  const part = d.parts.find(
    (p) => p.props.label === label || p.props.spoken === label,
  );
  assert.ok(part, label);
  (part.props.onPress as () => void)();
}
const isRecordBar = (p: Drawn["parts"][number]) =>
  p.type === "Press" && p.path.includes("/RecordBar");
const words = (d: Drawn) =>
  d.parts
    .filter((p) => p.type === "HumText")
    .flatMap((p) => p.props.children)
    .join(" ");
function screen() {
  const view = mount(
    world,
    probe,
    "SimilarFixes",
    {
      ...model,
      codeOf,
      t,
      AbortController,
      FactBox: "Press",
      Lane: "Icon",
      Screen: function InsetScreen(props: Record<string, unknown>) {
        return h("View", props);
      },
      SheetScrollView: "View",
      SheetHeader: "View",
      StepButton: "Press",
      StepBones: "View",
      useBottomInset: () => 0,
      Layer: function PageLayer(props: Record<string, unknown>) {
        return h("View", props);
      },
      goBack: () => {},
      useBack: () => {},
      useArrivalFocus: () => ({ title: null }),
    },
    [probe, file],
  );
  return (props: object) =>
    view
      .show(() => ({
        data: source(),
        order: current,
        online: true,
        ...props,
      }))
      .at(-1) as Drawn;
}
it("drops stale answers across viewers, roles, sites, offline and retry, and returns to the same list", async () => {
  const draw = screen();
  const requests: {
    resolve: (result: unknown) => void;
    signal: AbortSignal;
  }[] = [];
  const reader = (_: string, signal: AbortSignal) =>
    new Promise((resolve) => requests.push({ resolve, signal }));
  const data = source();
  const props = {
    reader,
    data,
    order: current,
    online: true,
    record: (id: string, close: () => void) =>
      h("Press", { label: id, onPress: close }),
  };
  tap(draw(props), "Similar past fixes, Looking for similar work");
  for (const change of [
    { personId: "second" },
    { roles: ["Technician"] },
    { orders: [job(7, { site_id: "second" }), job(1, { site_id: "second" })] },
  ]) {
    const old = requests.at(-1);
    Object.assign(data, change);
    props.order = data.orders[0] ?? current;
    draw(props);
    assert.ok(old?.signal.aborted);
    old.resolve({ kind: "ok", value: [fix(job(1))] });
    await Promise.resolve();
    assert.doesNotMatch(words(draw(props)), /For WO-7|Belt slipping/);
    tap(draw(props), "Similar past fixes, Looking for similar work");
    assert.doesNotMatch(words(draw(props)), /Belt slipping/);
  }
  requests.at(-1)?.resolve({ kind: "unreachable" });
  await Promise.resolve();
  const failed = draw(props);
  assert.match(words(failed), /Couldn’t look/);
  tap(failed, "Try again");
  draw(props);
  const f = fix(job(1));
  requests.at(-1)?.resolve({ kind: "ok", value: [f] });
  await Promise.resolve();
  const shown = draw(props);
  assert.match(words(shown), /For WO-7, conveyor C-14/);
  tap(shown, model.fixText(f, "This conveyor", "UTC").label);
  tap(draw(props), f.id);
  assert.match(words(draw(props)), /Belt slipping/);
  props.data = { ...data, orders: [props.order] };
  assert.doesNotMatch(words(draw(props)), /Belt slipping/);
  props.online = false;
  const offline = words(draw(props));
  assert.match(offline, /No earlier work on this conveyor is on this phone/);
  assert.doesNotMatch(offline, /No similar work finished yet/);
});
it("wraps every value and grows at large text on both phones", () => {
  const f = { ...fix(job(1)), other_asset: { name: "Sorter", code: "C-09" } };
  for (const platform of ["ios", "android"] as const) {
    const heights = [1, 2.5].map((fontScale) => {
      const row = mount({ ...world, platform, fontScale }, file, "FixRow", {
        fixText: model.fixText,
      }).show(() => ({ fix: f, here: "This conveyor", zone: "Asia/Tokyo" }))[0];
      assert.ok(row);
      assert.equal(row.parts.filter((p) => p.type === "Press").length, 1);
      const spoken = row.parts.find((p) => p.type === "Press")?.props.label;
      assert.equal(
        spoken,
        "Belt slipping. WO-1. C-09, same type. 13 Aug 2026. Cause Worn roller. Remedy Replaced roller. Parts 2 × Bearing. Time 3 h 20 min",
      );
      assert.ok(row.parts.every((p) => !p.props.lines));
      return row.root.getComputedHeight();
    });
    assert.ok(Number(heights[1]) > Number(heights[0]));
  }
});

it("distinguishes the online empty state on a typed asset, untyped asset and location", async () => {
  for (const kind of ["type", "asset", "location"]) {
    const draw = screen();
    const w = kind === "location" ? job(7, { asset_id: null }) : current;
    const data = {
      ...source([w]),
      assetTypes: kind === "type" ? source().assetTypes : [],
      places: [{ id: w.location_id, name: "Bay 2" }],
    };
    const props = {
      data,
      order: w,
      reader: async () => ({ kind: "ok", value: [] }),
    };
    draw(props);
    await Promise.resolve();
    tap(draw(props), "Similar past fixes, None yet");
    const text = words(draw(props));
    assert.match(text, /No similar work finished yet/);
    assert.match(
      text,
      kind === "type"
        ? /Nothing complete or closed on this conveyor, or on another of its type at this site\./
        : /Nothing complete or closed here yet\./,
    );
    if (kind === "location") assert.match(text, /For WO-7, Bay 2/);
  }
});

it("switches to held notes during a pending request, without fetching again until reconnect", async () => {
  const draw = screen();
  let calls = 0;
  let finish: (value: unknown) => void = () => assert.fail();
  const reader = () => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  const data = {
    ...source([current, job(1), job(2), job(3, { asset_id: "other" })]),
    closeOut: {
      shown: (id: string) =>
        id === job(1).id
          ? {
              problem: { text: "Loose guard" },
              cause: null,
              remedy: { text: "Tightened screws" },
              parts_used: [{ quantity: 2, name: "Screw", cost: 30 }],
            }
          : null,
    },
  };
  const props = { data, reader, online: true };
  tap(draw(props), "Similar past fixes, Looking for similar work");
  props.online = false;
  draw(props);
  finish({ kind: "ok", value: [fix(job(3))] });
  await Promise.resolve();
  const held = draw(props);
  const text = words(held);
  assert.ok(held.parts.some((p) => p.props.spoken === "Similar past fixes, 2"));
  assert.match(text, /No signal/);
  assert.match(text, /Closed without notes/);
  assert.match(text, /Loose guard/);
  assert.match(text, /Tightened screws/);
  assert.match(text, /2 × Screw/);
  assert.doesNotMatch(text, /Belt slipping|Cause|30/);
  assert.equal(calls, 1);
  props.online = true;
  assert.doesNotMatch(words(draw(props)), /Loose guard|Belt slipping/);
  assert.equal(calls, 2);
});

it("keeps the open list across rebuilt orders and version bumps, then reloads on an asset change", async () => {
  const draw = screen();
  let calls = 0;
  const reader = async () => {
    calls++;
    return { kind: "ok", value: [fix(job(1))] };
  };
  tap(draw({ reader }), "Similar past fixes, Looking for similar work");
  await Promise.resolve();
  assert.match(words(draw({ reader })), /Belt slipping/);
  for (const version of [current.version, current.version + 1]) {
    const order = { ...current, version };
    const updated = draw({ reader, order, data: source([order, ...prior]) });
    assert.equal(calls, 1);
    assert.match(words(updated), /Belt slipping/);
  }
  const order = { ...current, asset_id: "another" };
  assert.doesNotMatch(
    words(draw({ reader, order, data: source([order, ...prior]) })),
    /Belt slipping/,
  );
  assert.equal(calls, 2);
});

it("opens the earlier record inside the layer but outside the screen that consumes the top inset", async () => {
  const draw = screen();
  const f = fix(job(1));
  const props = {
    reader: async () => ({ kind: "ok", value: [f] }),
    record: () => h("View", { testID: "earlier" }),
  };
  tap(draw(props), "Similar past fixes, Looking for similar work");
  await Promise.resolve();
  tap(draw(props), model.fixText(f, "This conveyor", "UTC").label);
  const path = draw(props).parts.find(
    (p) => p.props.testID === "earlier",
  )?.path;
  assert.ok(path);
  assert.match(path, /\/PageLayer/);
  assert.doesNotMatch(path, /\/InsetScreen/);
});

it("keeps the last answer on screen while it reloads after a dropped signal", async () => {
  const draw = screen();
  const answers: ((result: unknown) => void)[] = [];
  const data = source();
  const props = {
    data,
    online: true,
    reader: () => new Promise((resolve) => answers.push(resolve)),
  };
  tap(draw(props), "Similar past fixes, Looking for similar work");
  answers[0]?.({ kind: "ok", value: [fix(job(1))] });
  await Promise.resolve();
  assert.match(words(draw(props)), /Belt slipping/);
  props.online = false;
  draw(props);
  props.online = true;
  assert.match(words(draw(props)), /Belt slipping/);
  assert.equal(answers.length, 2);
  data.personId = "second";
  assert.doesNotMatch(words(draw(props)), /Belt slipping/);
});

it("hides the list from screen readers only while an earlier record covers it", async () => {
  const draw = screen();
  const f = fix(job(1));
  const props = {
    reader: async () => ({ kind: "ok", value: [f] }),
    record: (_: string, close: () => void) =>
      h("Press", { label: "Back", onPress: close }),
  };
  const hidden = () => {
    const list = draw(props).parts.find((p) => p.path.endsWith("/InsetScreen"));
    assert.ok(list);
    return [
      list.props.accessibilityElementsHidden,
      list.props.importantForAccessibility,
    ];
  };
  tap(draw(props), "Similar past fixes, Looking for similar work");
  await Promise.resolve();
  assert.deepEqual(hidden(), [false, "auto"]);
  tap(draw(props), model.fixText(f, "This conveyor", "UTC").label);
  assert.deepEqual(hidden(), [true, "no-hide-descendants"]);
  tap(draw(props), "Back");
  assert.deepEqual(hidden(), [false, "auto"]);
});

it("draws a purchase window only on the deepest open record", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { screen } = await records("android", 2);
  for (const n of [2, 1]) {
    await screen.last("Similar past fixes, 1");
    await screen.last(model.fixText(fix(job(n)), "This asset", "UTC").label);
  }
  await screen.with({ over: h("View", { testID: "purchase" }) });
  const purchases = screen
    .drawn()
    .parts.filter((p) => p.props.testID === "purchase");
  assert.deepEqual(
    purchases.map((p) => p.path.split("/WorkOrderPage").length - 1),
    [3],
  );
});

async function records(
  platform: "ios" | "android",
  parent: number,
  windows = windowsUp(),
) {
  const { workForms } = await import("./form-cases-1363-work.ts");
  const { openForm } = await import("./form-exits-1363.ts");
  const form = workForms["Cancel a work order"];
  assert.ok(form);
  const base = form.props(() => {});
  const reader = async (id: string) => ({
    kind: "ok",
    value: [fix(job(id === current.id ? 2 : 1))],
  });
  const shell: unknown[] = [];
  const data = {
    ...(base.data as object),
    orders: [
      job(7, { status: "scheduled", follow_up_of: job(parent).id }),
      job(2, { follow_up_of: job(1).id }),
      job(1),
      job(3, { follow_up_of: job(1).id }),
    ],
    similar: { reader },
  };
  const { screen } = await openForm(
    {
      ...form,
      name: "WorkOrderScreens",
      start: undefined,
      names: {
        ...form.names,
        AbortController,
        RecordBar: ({ code }: { code: string }) => {
          const [draft, edit] = standInHooks.useState("") as [
            string,
            (s: string) => void,
          ];
          return h("Press", {
            label: code + draft,
            onPress: () => edit(" unsent"),
          });
        },
        Screen: "View",
        SheetHeader: "View",
        useBottomInset: () => 0,
        useShellStatus: () => ({ connection: "online", sync: world.sync }),
        ...windows.names,
      },
      given: {
        open: { kind: "page", id: current.id },
        onOpen: (next: unknown) => shell.push(next),
        data,
      },
    },
    { platform },
  );

  return { screen, shell, data };
}

/** The phone's windows, and its Back. */
function windowsUp() {
  let up = 0;
  let most = 0;
  let back = () => {};
  const Modal = ({
    visible = true,
    onRequestClose,
    children,
  }: {
    visible?: boolean;
    onRequestClose?: () => void;
    children?: unknown;
  }) => {
    standInHooks.useEffect(() => {
      if (!visible) return;
      most = Math.max(most, ++up);
      return () => {
        up--;
      };
    }, [visible]);
    // The last one drawn stands on top, and hears Android's Back.
    if (visible && onRequestClose) back = onRequestClose;
    return visible ? h("View", { children }) : null;
  };
  const stack = createBackStack();
  return {
    names: {
      Modal,
      goBack: stack.back,
      useBack: (onBack: () => void, enabled = true) => {
        const [place] = standInHooks.useState(stack.place) as [number];
        standInHooks.useEffect(
          () => (enabled ? stack.open(place, onBack) : undefined),
          [place, enabled, onBack],
        );
      },
    },
    back: () => back(),
    up: () => up,
    most: () => most,
  };
}

/** Opens WO-2 from the work order's list, then WO-1 from WO-2's. */
async function openRecords(
  screen: Awaited<ReturnType<typeof records>>["screen"],
  depth: number,
) {
  for (const n of [2, 1].slice(0, depth)) {
    await screen.last("Similar past fixes, 1");
    await screen.last(model.fixText(fix(job(n)), "This asset", "UTC").label);
  }
}

for (const platform of ["ios", "android"] as const) {
  // An iPhone that closes several at once can stop answering touches.
  it(`keeps every earlier record in the page's own window on ${platform}`, async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const windows = windowsUp();
    const { screen } = await records(platform, 2, windows);
    await openRecords(screen, 2);
    assert.equal(screen.drawn().parts.filter(isRecordBar).length, 3);
    assert.deepEqual([windows.up(), windows.most()], [1, 1]);
  });

  it(`drops only the layers over a record taken away on ${platform}`, async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const windows = windowsUp();
    const { screen, data } = await records(platform, 2, windows);
    await openRecords(screen, 2);
    const orders = data.orders.filter((w) => w.id !== job(2).id);
    await screen.with({ data: { ...data, orders } });
    assert.equal(screen.drawn().parts.filter(isRecordBar).length, 1);
    assert.equal(windows.up(), 1);
  });
}

it("opens another work order from an earlier record's follow-up link", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { screen, shell } = await records("ios", 2);
  await openRecords(screen, 1);
  await screen.last(`Follow-up of WO-1 ${job(1).title}`);
  assert.deepEqual(shell, [{ kind: "page", id: job(1).id }]);
});

it("gives Android's Back to the top layer, one at a time", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const windows = windowsUp();
  const { screen } = await records("android", 2, windows);
  await openRecords(screen, 2);
  const seen = [];
  for (let n = 0; n < 4; n++) {
    windows.back();
    await screen.redraw();
    const { parts } = screen.drawn();
    seen.push([
      parts.filter(isRecordBar).length,
      parts.filter((p) => p.props.title === "Similar past fixes").length,
    ]);
  }
  assert.deepEqual(seen, [
    [2, 2],
    [2, 1],
    [1, 1],
    [1, 0],
  ]);
});

for (const platform of ["ios", "android"] as const)
  for (const [depth, target] of [
    [1, 7],
    [2, 2],
    [2, 7],
    [2, 3],
  ] as const) {
    it(`returns through ${depth} earlier records to WO-${target} on ${platform}`, async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { screen, shell } = await records(
        platform,
        depth === 2 && target === 7 ? 1 : 2,
      );
      for (const n of depth === 1 ? [2] : [2, 1]) {
        if (n === (target === 7 ? 2 : 1) && target !== 3) {
          const bar = screen
            .drawn()
            .parts.filter(
              (p) => p.type === "Press" && p.path.includes("/RecordBar"),
            )
            .at(-1);
          assert.ok(bar);
          (bar.props.onPress as () => void)();
        }
        await screen.last("Similar past fixes, 1");
        await screen.last(
          model.fixText(fix(job(n)), "This asset", "UTC").label,
        );
      }
      await screen.last(`WO-${target} · ${job(target).title}`);
      assert.deepEqual(
        shell,
        target === 3 ? [{ kind: "page", id: job(3).id }] : [],
      );
      if (target === 3) return;
      await screen.with({ over: h("View", { testID: "purchase" }) });
      const parts = screen.drawn().parts;
      assert.deepEqual(
        parts
          .filter((p) => p.props.testID === "purchase")
          .map((p) => p.path.split("/WorkOrderPage").length - 1),
        [target === 7 ? 1 : 2],
      );
      assert.match(
        String(
          parts
            .filter((p) => p.type === "Press" && p.path.includes("/RecordBar"))
            .at(-1)?.props.label,
        ),
        /unsent/,
      );
    });
  }

for (const outcome of [
  "caught up",
  "missing",
  "failed",
  "partial",
  "offline",
]) {
  it(`waits for one sync before resolving fresh missing fixes: ${outcome}`, async () => {
    const draw = screen();
    let syncs = 0,
      reads = 0,
      finish = () => {};
    let signal: AbortSignal | undefined;
    const sync = (s: AbortSignal) =>
      new Promise<boolean>((resolve) => {
        syncs++;
        signal = s;
        finish = () => resolve(outcome !== "failed");
      });
    const data = {
      ...source([current, job(2)]),
      similar: { sync, completions: () => new Map() },
    };
    const props = {
      data,
      online: true,
      reader: async () => {
        reads++;
        return {
          kind: "ok",
          value:
            outcome === "partial" ? [fix(job(1)), fix(job(2))] : [fix(job(1))],
        };
      },
    };
    tap(draw(props), "Similar past fixes, Looking for similar work");
    await Promise.resolve();
    const waiting = draw(props);
    assert.equal(syncs, 1);
    assert.doesNotMatch(words(waiting), /No similar|Belt slipping/);
    if (outcome === "offline") props.online = false;
    if (outcome === "caught up")
      props.data = { ...data, orders: [...data.orders, job(1)] };
    draw(props);
    if (outcome === "offline") assert.ok(signal?.aborted);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    const answer = draw(props);
    assert.equal(syncs, 1);
    assert.equal(
      reads,
      outcome === "caught up" || outcome === "offline" ? 1 : 2,
    );
    if (outcome === "offline") assert.match(words(answer), /No signal/);
    else if (outcome === "caught up" || outcome === "partial") {
      assert.match(words(answer), /Belt slipping/);
      assert.ok(
        answer.parts.some((p) => p.props.spoken === "Similar past fixes, 1"),
      );
      props.data = { ...data, orders: [current] };
      // It looks again before it says there is nothing.
      const gone = draw(props);
      assert.ok(
        gone.parts.some(
          (p) =>
            p.props.spoken === "Similar past fixes, Looking for similar work",
        ),
      );
      assert.doesNotMatch(words(gone), /Belt slipping|No similar/);
      assert.equal(syncs, 1);
    } else assert.match(words(answer), /Couldn’t look/);
  });
}

it("closing the list while it looks still gives the row its count", async () => {
  const draw = screen();
  let signal: AbortSignal | undefined;
  let answer = (_: unknown) => {};
  const reader = (_: string, s: AbortSignal) => {
    signal = s;
    return new Promise((resolve) => {
      answer = resolve;
    });
  };
  const props = { data: source(), online: true, reader };
  tap(draw(props), "Similar past fixes, Looking for similar work");
  const header = draw(props).parts.find((p) => p.props.cancel === "Close");
  assert.ok(header);
  (header.props.onClose as () => void)();
  draw(props);
  assert.equal(signal?.aborted, false);
  answer({ kind: "ok", value: [fix(job(1))] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(
    draw(props).parts.some((p) => p.props.spoken === "Similar past fixes, 1"),
  );
});

it("a cancelled list wait discards the result of its sync", async () => {
  let finish: Parameters<Parameters<typeof model.fixSync>[0]>[1];
  const sync = model.fixSync((trigger, done) => {
    assert.equal(trigger, "try-again");
    finish = done;
  });
  const control = new AbortController();
  const waiting = sync(control.signal, "try-again");
  control.abort();
  finish?.(true, "synced");
  assert.equal(await waiting, false);
});

it("distinguishes an unsuccessful sync from a skipped or expired wait", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let finish: Parameters<Parameters<typeof model.fixSync>[0]>[1];
  const sync = model.fixSync((_trigger, done) => {
    finish = done;
  });
  const signal = new AbortController().signal;

  const failures: string[] = [];
  const attempt = (name: string) =>
    sync(signal, "sync", () => failures.push(name));
  const failed = attempt("failed");
  finish?.(false, "failed");
  t.mock.timers.tick(1);
  assert.equal(await failed, false);

  const unanswered = attempt("unanswered");
  finish?.(false, "no-answer");
  t.mock.timers.tick(1);
  assert.equal(await unanswered, false);

  const skipped = attempt("skipped");
  finish?.(false, "skipped");
  t.mock.timers.tick(1);
  assert.equal(await skipped, null);

  const expired = attempt("expired");
  t.mock.timers.tick(30000);
  finish?.(false, "failed");
  t.mock.timers.tick(1);
  assert.equal(await expired, null);
  assert.deepEqual(failures, ["failed"]);
});

it("shows held work while waiting to send, then searches when synced", async () => {
  for (const count of [1, 0]) {
    const draw = screen();
    const order = {
      ...current,
      code: null,
      title: "Refit the guard",
      version: 0,
    };
    let reads = 0;
    const reader = async () => {
      reads++;
      return { kind: "ok", value: [] };
    };
    const data = source([order, ...prior.slice(0, count)]);
    const props = { data, order, reader };
    const row = draw(props);
    assert.ok(
      row.parts.some((p) => p.props.spoken === `Similar past fixes, ${count}`),
      "expected a numeric held count",
    );
    tap(row, `Similar past fixes, ${count}`);
    const text = words(draw(props));
    assert.match(text, /Waiting to send/);
    assert.match(text, /For Refit the guard, /);
    assert.doesNotMatch(text, /No signal|None yet|No similar/);
    assert.match(
      text,
      count
        ? /Hum looks further once this work order has synced/
        : /No earlier work on this conveyor is on this phone. Hum looks again once this work order has synced/,
    );
    assert.equal(reads, 0);
    draw({ reader });
    await Promise.resolve();
    assert.match(words(draw({ reader })), /No similar work finished yet/);
    assert.equal(reads, 1);
  }
});

for (const [state, online, version, heading] of [
  ["with no signal", false, 1, "No signal"],
  ["waiting to send with signal", true, 0, "Waiting to send"],
] as const)
  it(`names an unknown part the same way ${state}`, () => {
    const draw = screen();
    const props = {
      online,
      reader: async () => ({ kind: "ok", value: [] }),
      order: { ...current, version },
      data: {
        ...source([{ ...current, version }, job(1)]),
        partIssueAccess: {
          siteId: current.site_id,
          api: {
            movements: {
              snapshot: () => ({
                issues: [{ status: "issued", remaining_quantity: 2 }],
              }),
            },
          },
        },
      },
    };
    tap(draw(props), "Similar past fixes, 1");
    const text = words(draw(props));
    assert.ok(text.includes(heading), text);
    assert.match(text, /2 × Part name unavailable(?! offline)/);
  });

it("says Date unknown in the row and speech for a guest's undated work", () => {
  const closed = job(1);
  for (const [guest, status, event, expected] of [
    [true, "closed", false, "Date unknown"],
    [true, "complete", false, "12 Aug 2026"],
    [false, "closed", false, "12 Aug 2026"],
    [true, "closed", true, "10 Aug 2026"],
  ] as const) {
    const data = {
      ...source([current, { ...closed, status }]),
      guest,
      similar: {
        reader: model.similarReader("https://hum.example.test", "test"),
        completions: () =>
          event
            ? new Map([[closed.id, "2026-08-10T12:00:00Z"]])
            : new Map<string, string>(),
      },
    };
    const [f] = model.heldFixes(data, current, at);
    assert.ok(f);
    const row = mount(world, file, "FixRow", { fixText: model.fixText }).show(
      () => ({ fix: f, here: "This conveyor", zone: "UTC" }),
    )[0];
    assert.ok(row);
    const spoken = row.parts.find((p) => p.type === "Press")?.props.label;
    for (const said of [words(row), String(spoken)]) {
      assert.ok(said.includes(expected), said);
      assert.equal(said.includes("Aug"), expected !== "Date unknown", said);
    }
  }
});

it("lists a guest's undated work after all their dated work, whatever its closing date", () => {
  const closedOn = (n: number, day: number, extra: Partial<WorkOrder> = {}) =>
    job(n, { status_since: `2026-08-${day}T12:00:00Z`, ...extra });
  const dated = new Map([
    [job(1).id, "2026-08-10T12:00:00Z"],
    [job(2).id, "2026-08-11T12:00:00Z"],
  ]);
  const listed = (orders: WorkOrderNode[], order = current) =>
    model
      .heldFixes(
        {
          ...source([order, ...orders]),
          guest: true,
          similar: {
            reader: model.similarReader("https://hum.example.test", "test"),
            completions: () => dated,
          },
        },
        order,
        at,
      )
      .map((f) => [f.code, f.completed_at !== null]);
  assert.deepEqual(
    listed([closedOn(1, 13), closedOn(2, 14), closedOn(3, 20)]),
    [
      ["WO-2", true],
      ["WO-1", true],
      ["WO-3", false],
    ],
  );
  assert.deepEqual(
    listed([closedOn(1, 13, { work_type: "safety" }), closedOn(3, 20)]),
    [
      ["WO-1", true],
      ["WO-3", false],
    ],
    "a date comes before the work type",
  );
  assert.deepEqual(
    listed([
      closedOn(3, 20),
      closedOn(4, 15),
      closedOn(5, 25, { work_type: "safety" }),
    ]),
    [
      ["WO-3", false],
      ["WO-4", false],
      ["WO-5", false],
    ],
    "undated work keeps its own order",
  );
  // What closed after a finished work order still isn't earlier work.
  assert.deepEqual(
    listed(
      [closedOn(3, 20), closedOn(4, 15)],
      job(7, { status: "complete", status_since: "2026-08-18T12:00:00Z" }),
    ),
    [["WO-4", false]],
  );
});

it("names the program whose title a fix quotes, live and held, and not over a person's problem", () => {
  const title = "Outfeed bearing is hot";
  const quoted = { ...job(1), title, title_by: LINE };
  const held = (problem: string | null) =>
    model.heldFixes(
      {
        ...source([current, quoted]),
        closeOut: {
          shown: () => ({
            problem: problem === null ? null : { text: problem },
            cause: null,
            remedy: null,
            parts_used: [],
          }),
        },
      } as unknown as Parameters<typeof model.heldFixes>[0],
      current,
      at,
    )[0];
  const draw = (f: model.PhoneFix | undefined) => {
    assert.ok(f);
    const row = mount(
      { ...world, width: 390 },
      file,
      "FixRow",
      { ...markStands, fixText: model.fixText },
      [file, markFile],
    ).show(() => ({ fix: f, here: "This conveyor", zone: "UTC" }))[0];
    assert.ok(row);
    return {
      row,
      spoken: String(row.parts.find((p) => p.type === "Press")?.props.label),
    };
  };
  for (const f of [
    held(null),
    { ...fix(job(1)), problem: title, problem_by: LINE },
  ]) {
    const { row, spoken } = draw(f);
    credited(row, title);
    assert.ok(
      spoken.startsWith(`${title} · by Integration Line Watch. WO-1. `),
      spoken,
    );
  }
  const own = draw(held("Loose guard"));
  uncredited(own.row);
  assert.ok(own.spoken.startsWith("Loose guard. WO-1. "), own.spoken);
});

/** Close-outs as the phone shows them: a reason by work order number. */
function reasons(by: Record<number, string | null>) {
  return {
    shown: (id: string) => {
      const key = by[Number(id.slice(-12))];
      return key
        ? {
            problem: { key, text: "Sample reason" },
            cause: null,
            remedy: null,
            parts_used: null,
          }
        : null;
    },
  } as unknown as Parameters<typeof model.heldFixes>[0]["closeOut"];
}

it("held work with the same recorded problem comes first, before the limit of three (#1694)", () => {
  const old = job(1, {
    status_since: "2026-01-02T08:00:00Z",
    work_type: "safety",
  });
  const listed = (
    by: Record<number, string | null>,
    order = current,
    orders = [old, job(2), job(3), job(4)],
  ) =>
    model
      .heldFixes(
        { ...source([order, ...orders]), closeOut: reasons(by) },
        order,
        at,
      )
      .map((f) => f.code);
  const usual = ["WO-4", "WO-3", "WO-2"];
  assert.deepEqual(listed({ 1: "leaking" }), usual);
  assert.deepEqual(listed({ 7: "leaking", 1: "leaking", 4: "noise" }), [
    "WO-1",
    "WO-4",
    "WO-3",
  ]);
  assert.deepEqual(listed({ 7: "noise", 1: "leaking" }), usual);
  assert.deepEqual(listed({ 7: "other", 1: "other" }), usual);
  // A place is no machine: two leaks there may be two different things.
  const place = { asset_id: null };
  assert.deepEqual(
    listed({ 7: "leaking", 1: "leaking" }, job(7, { ...current, ...place }), [
      { ...old, ...place },
      job(2, place),
      job(3, place),
      job(4, place),
    ]),
    usual,
  );
});

it("asks again when the problem is recorded, changed or cleared, once the phone has sent it (#1694)", async () => {
  const draw = screen();
  const calls: string[] = [];
  let finish = () => {};
  const problems: Record<number, string | null> = { 1: "leaking" };
  const sync = () =>
    new Promise<boolean>((resolve) => {
      calls.push("sync");
      finish = () => resolve(true);
    });
  const phone = (unsent: boolean) => {
    const order: WorkOrderNode = {
      ...current,
      ...(unsent && { details_unsent: true }),
    };
    return {
      order,
      data: {
        ...source([order, ...prior]),
        closeOut: reasons({ ...problems }),
        similar: { sync, completions: () => new Map() },
      },
    };
  };
  const props = {
    ...phone(false),
    reader: async () => {
      calls.push("read");
      return { kind: "ok", value: [fix(job(2))] };
    },
  };
  const settle = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    draw(props);
    await new Promise((resolve) => setImmediate(resolve));
    draw(props);
  };
  draw(props);
  await settle();
  assert.deepEqual(calls.splice(0), ["read"]);
  for (const key of ["leaking", "noise", null]) {
    problems[7] = key;
    Object.assign(props, phone(true));
    draw(props);
    await settle();
    // Hum would still rank by the old problem.
    assert.deepEqual(calls.splice(0), ["sync"], String(key));
    Object.assign(props, phone(false));
    draw(props);
    finish();
    await settle();
    assert.deepEqual(calls.splice(0), ["read"], String(key));
  }
  // Recorded by someone else: it came with a sync, so there is nothing to send.
  problems[7] = "leaking";
  Object.assign(props, phone(false));
  draw(props);
  await settle();
  assert.deepEqual(calls.splice(0), ["read"]);
});

it("asks once more when a change still unsent at the first look arrives, and never loops on a refused one (#1694)", async () => {
  const draw = screen();
  let reads = 0;
  const phone = (unsent: boolean) => {
    const order: WorkOrderNode = {
      ...current,
      ...(unsent && { details_unsent: true }),
    };
    return {
      order,
      data: {
        ...source([order, ...prior]),
        closeOut: reasons({ 7: "leaking" }),
      },
    };
  };
  const props = {
    ...phone(true),
    reader: async () => {
      reads++;
      return { kind: "ok", value: [fix(job(1))] };
    },
  };
  for (const [unsent, expected] of [
    [true, 1],
    [true, 1],
    [false, 2],
    [false, 2],
  ] as const) {
    Object.assign(props, phone(unsent));
    draw(props);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(words(draw(props)), /Similar past fixes/);
    await new Promise((resolve) => setImmediate(resolve));
    draw(props);
    assert.equal(reads, expected);
  }
});

it("counts a source's own problem as a change only while it can move the list (#1694)", () => {
  const held = (by: Record<number, string | null>, unsent = false) => ({
    ...source([
      current,
      { ...job(1), ...(unsent && { details_unsent: true as const }) },
      job(2),
      job(3),
      job(4),
    ]),
    closeOut: reasons(by),
  });
  type Data = Parameters<typeof model.basisOf>[0];
  const changed = (from: unknown, to: unknown) => {
    const [was, now] = [from as Data, to as Data];
    const asked = model.basisOf(was, current, []);
    const basis = model.answeredBasis(asked, was, current, []);
    return model.changedSince(basis, now, current, []);
  };
  // WO-1 isn't among the likely three, so only its problem can bring it in.
  assert.equal(
    changed(held({ 7: "leaking" }), held({ 7: "leaking", 1: "leaking" })),
    "sources",
  );
  assert.equal(
    changed(
      held({ 7: "leaking", 1: "leaking" }, true),
      held({ 7: "leaking", 1: "leaking" }),
    ),
    "sources",
  );
  assert.equal(
    changed(held({ 7: "leaking" }), held({ 7: "leaking", 1: "noise" })),
    null,
  );
  assert.equal(changed(held({}), held({ 1: "leaking" })), null);
  assert.equal(changed(held({ 7: "other" }), held({ 1: "other" })), null);
  // A match is among the likely three, so its words count while Hum answers.
  const basis = model.basisOf(
    held({ 7: "leaking", 1: "leaking" }) as unknown as Data,
    current,
    [],
  );
  assert.deepEqual(
    [...basis.words.keys()],
    [job(1), job(4), job(3)].map(({ id }) => id),
  );
});

/** An older repair, WO-1, with the open job's leak, and newer work on other problems. */
function editing(newer = [2, 3, 4, 5]) {
  const draw = screen();
  const problems: Record<number, string | null> = {
    7: "leaking",
    1: "leaking",
  };
  const causes: Record<number, string> = { 1: "Worn seal" };
  const pending = new Set<number>();
  const props = {
    online: false,
    data: source(),
    order: current,
    reader: async (): Promise<unknown> => assert.fail("asked Hum"),
  };
  const similar: { completions: () => Map<string, string>; sync?: unknown } = {
    completions: () => new Map(),
  };
  const show = () => {
    const node = (n: number, extra: Partial<WorkOrder> = {}) => ({
      ...job(n, extra),
      ...(pending.has(n) && { details_unsent: true as const }),
    });
    const orders = [
      current,
      node(1, { status_since: "2026-01-02T08:00:00Z" }),
      ...newer.map((n) => node(n)),
    ];
    props.data = Object.assign(source(orders), {
      similar,
      closeOut: {
        shown: (id: string) => {
          const n = Number(id.slice(-12));
          const key = problems[n];
          return {
            problem: key ? { key, text: `Reason ${key}` } : null,
            cause: causes[n] ? { text: causes[n] } : null,
            remedy: null,
            parts_used: null,
          };
        },
      },
    });
    const drawn = draw(props);
    const count = drawn.parts.find((p) =>
      String(p.props.spoken).startsWith("Similar past fixes, "),
    )?.props.spoken;
    const codes = drawn.parts.flatMap((p) =>
      p.type === "Press"
        ? (/ (WO-\d+)\. This conveyor/.exec(String(p.props.label))?.[1] ?? [])
        : [],
    );
    const said = drawn.parts.map((p) => p.props.label).join(" ");
    return { count, codes, text: `${words(drawn)} ${said}` };
  };
  tap(draw(props), `Similar past fixes, 3`);
  return { problems, causes, pending, props, similar, show };
}

it("fills the offline list past a match whose edit hasn't been sent, then puts it back (#1694)", () => {
  const { causes, pending, problems, show } = editing();
  assert.deepEqual(show().codes, ["WO-1", "WO-5", "WO-4"]);

  causes[1] = "Cracked casing";
  pending.add(1);
  const edited = show();
  assert.deepEqual(edited.codes, ["WO-5", "WO-4", "WO-3"]);
  assert.equal(edited.count, "Similar past fixes, 3");
  assert.doesNotMatch(edited.text, /WO-1\b|Worn seal|Cracked casing|leaking/);

  pending.delete(1);
  const sent = show();
  assert.deepEqual(sent.codes, ["WO-1", "WO-5", "WO-4"]);
  assert.match(sent.text, /Cracked casing/);

  // The open job's problem is cleared while the edit waits, and after it went.
  problems[7] = null;
  pending.add(1);
  assert.deepEqual(show().codes, ["WO-5", "WO-4", "WO-3"]);
  pending.delete(1);
  assert.deepEqual(show().codes, ["WO-5", "WO-4", "WO-3"]);
});

it("fills the offline list past every unsent edit, matching or not (#1694)", () => {
  const { pending, problems, show } = editing([2, 3, 4, 5, 6]);
  problems[2] = "leaking";
  assert.deepEqual(show().codes, ["WO-2", "WO-1", "WO-6"]);
  for (const [unsent, expected] of [
    [
      [1, 2],
      ["WO-6", "WO-5", "WO-4"],
    ],
    [
      [2, 6],
      ["WO-1", "WO-5", "WO-4"],
    ],
    [
      [1, 2, 6],
      ["WO-5", "WO-4", "WO-3"],
    ],
    [[1, 2, 4, 5, 6], ["WO-3"]],
  ] as const) {
    pending.clear();
    for (const n of unsent) pending.add(n);
    const { codes, count } = show();
    assert.deepEqual(codes, expected);
    assert.equal(count, `Similar past fixes, ${expected.length}`);
  }
});

it("says only No signal when every candidate has an unsent edit (#1694)", () => {
  const { pending, show } = editing([2, 3, 4, 5]);
  for (const n of [1, 2, 3, 4, 5]) pending.add(n);
  const all = show();
  assert.deepEqual([all.codes, all.count], [[], "Similar past fixes, 0"]);
  assert.match(all.text, /No signal/);
  assert.doesNotMatch(all.text, /WO-[1-5]\b|No earlier work|Worn seal/);
});

it("says only No signal when the sole candidate has an unsent edit (#1694)", () => {
  const draw = screen();
  const sole = { ...job(1), details_unsent: true as const };
  const props = { online: false, reader: async () => assert.fail("asked Hum") };
  const show = (orders: WorkOrderNode[]) =>
    words(draw({ ...props, data: source(orders) }));
  tap(
    draw({ ...props, data: source([current, sole]) }),
    "Similar past fixes, 0",
  );
  const text = show([current, sole]);
  assert.match(text, /No signal/);
  assert.doesNotMatch(text, /WO-1\b|No earlier work/);
  assert.match(show([current]), /No earlier work/);
});

it("puts a sent edit back in Hum's order after reconnecting (#1694)", async () => {
  const { causes, pending, props, similar, show } = editing();
  causes[1] = "Cracked casing";
  pending.add(1);
  assert.deepEqual(show().codes, ["WO-5", "WO-4", "WO-3"]);
  let finish = () => {};
  similar.sync = () =>
    new Promise<boolean>((resolve) => {
      finish = () => resolve(true);
    });
  props.reader = async () => ({
    kind: "ok",
    value: [1, 5, 4].map((n) => fix(job(n))),
  });
  props.online = true;
  const settle = async () => {
    for (let n = 0; n < 4; n++) {
      show();
      await new Promise((resolve) => setImmediate(resolve));
    }
    return show();
  };
  const waiting = await settle();
  assert.ok(!waiting.codes.includes("WO-1"));
  assert.doesNotMatch(waiting.text, /Worn seal|Cracked casing/);
  pending.delete(1);
  show();
  finish();
  assert.deepEqual((await settle()).codes, ["WO-1", "WO-5", "WO-4"]);
});
