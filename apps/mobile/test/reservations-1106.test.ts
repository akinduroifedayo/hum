import assert from "node:assert/strict";
import test, { after } from "node:test";
import { t } from "@hum/i18n/session";
import * as panel from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import {
  checkKitAdapter,
  kitFixture,
  kitScope,
  pickedKit,
} from "../../../packages/session/test/part-kit-fixture.ts";
import { reservationFixture } from "../../../packages/session/test/reservation-fixture.ts";
import { checkReviewedMove } from "../../../packages/session/test/reservation-http.ts";
import { partsApi } from "../src/parts/api.ts";
import { h, mount } from "./render-bar.ts";

/** A review can't be confirmed until it has been up for 600 ms. */
const clock = heldClock();
after(clock.restore);

/** The words themselves: a line may hold a code in its own face. */
const said = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(said).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : children && typeof children === "object" && "props" in children
        ? said((children.props as { children?: unknown }).children)
        : "";

for (const platform of ["ios", "android"] as const) {
  test(`${platform} renders allocations, expands move menu and hides offline actions`, () => {
    const host = reservationFixture();
    const tree = mount(
      {
        platform,
        fontScale: 1.6,
        width: 320,
        sync: { kind: "synced", ago: "just-now" },
      },
      "work-orders/PartsRequired.tsx",
      "PartsRequired",
      { ...panel, t, TextButton: "Press" },
    );
    const frames = () => tree.show(() => ({ ...host }));
    const first = frames();
    const parts = first.at(-1)?.parts ?? [];
    assert.match(
      parts.map((p) => said(p.props.children)).join(" "),
      /Held.*North · B1.*Covered 2 of 2.*Held 1.*Picked 1/,
    );
    const press = parts.find((p) =>
      String(p.props.label).includes("Actions for"),
    )?.props.onPress;
    assert.ok(typeof press === "function");
    press();
    const next = frames();
    assert.ok(
      next
        .at(-1)
        ?.parts.some((p) => String(p.props.label).includes("Move reservation")),
    );
    host.online = false;
    const offline = frames();
    // Offline nothing can be pressed, and the one label is the state's word.
    const left = offline.at(-1)?.parts ?? [];
    assert.deepEqual(
      left.filter((p) => p.props.onPress),
      [],
    );
    assert.deepEqual(
      left.flatMap((p) => p.props.label ?? []),
      ["Held"],
    );
    for (const frame of [...first, ...next, ...offline])
      frame.root.freeRecursive();
    tree.unmount();
  });
}

test("Move sends the reviewed token, clears a 409 and checks a lost response without reposting", () =>
  checkReviewedMove(
    (fetchImpl) =>
      partsApi("https://example.invalid", "test", { fetch: fetchImpl })
        .reservations,
  ));

for (const platform of ["ios", "android"] as const)
  test(
    platform +
      " keeps Move open across a rejected save and parent stock refresh",
    async () => {
      const host = reservationFixture();
      let opened: string | undefined;
      host.open = (id) => {
        opened = id;
      };
      let loads = 0,
        writes = 0,
        changes = 0;
      const tokens: (string | undefined)[] = [];
      const gate = Promise.withResolvers<void>();
      const client: panel.ReservationClient = async (_site, _order, signal) => {
        const revision = String(++loads);
        if (loads === 2) await gate.promise;
        return {
          ...host.source,
          revision,
          current: () => !signal.aborted,
          preview: async (command) => {
            const preview = await host.source.preview(command);
            assert.ok(preview);
            return { ...preview, review_token: revision.repeat(64) };
          },
          commit: async (_, token) => {
            tokens.push(token);
            return ++writes === 1 ? "stale" : "saved";
          },
        };
      };
      const tree = mount(
        {
          platform,
          fontScale: 1,
          width: 375,
          sync: { kind: "synced", ago: "just-now" },
        },
        "../test/reservation-parent-1106.tsx",
        "ReservationParent",
        {
          ...panel,
          t,
          TextButton: "Press",
          PrimaryButton: "Press",
          Choice: "Press",
          Modal: "View",
          KeyboardRoom: "View",
          SheetHeader: "View",
          ScrollView: "View",
          PinnedActionBar: "View",
          PinnedBarScope: ({
            bar,
            children,
          }: {
            bar: unknown;
            children: () => unknown;
          }) => h("View", { children: [bar, children()] }),
        },
        ["work-orders/PartsRequired.tsx"],
      );
      const draw = () => {
        const frames = tree.show(() => ({
          host,
          client,
          changed: () => changes++,
        }));
        const parts = frames.at(-1)?.parts.map((p) => p.props) ?? [];
        for (const frame of frames) frame.root.freeRecursive();
        return parts;
      };
      const press = (label: string) => {
        const button = draw().find(
          (p) =>
            String(p.label).startsWith(label) &&
            typeof p.onPress === "function",
        );
        assert.ok(button && typeof button.onPress === "function", label);
        assert.ok(!button.disabled);
        button.onPress();
      };
      const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
      try {
        draw();
        await tick();
        press("Actions for");
        press("Move reservation");
        const choice = draw().find((p) => typeof p.onChange === "function");
        assert.ok(choice && typeof choice.onChange === "function");
        const destination = host.source.accessibleOrders[1]?.id;
        choice.onChange(destination);
        press("Review move");
        await tick();
        const confirm = () => {
          draw();
          clock.pass(panel.REVIEW_HOLD_MS);
          const b = draw().find(
            (p) =>
              p.label === t("session.reservations.move") &&
              typeof p.onPress === "function",
          );
          assert.ok(b && typeof b.onPress === "function" && !b.disabled);
          b.onPress();
        };
        confirm();
        await tick();
        assert.equal(changes, 0);
        assert.equal(loads, 2);
        assert.ok(draw().some((p) => p.value === destination));
        gate.resolve();
        await tick();
        const refreshed = draw();
        assert.ok(refreshed.some((p) => p.value === destination));
        assert.ok(
          refreshed.some(
            (p) => p.children === t("session.reservations.refreshed"),
          ),
        );
        assert.ok(
          !refreshed.some((p) => p.label === t("session.reservations.move")),
        );
        press("Review move");
        await tick();
        assert.equal(writes, 1);
        confirm();
        await tick();
        assert.equal(changes, 1);
        draw();
        await tick();
        press("WO-2");
        assert.equal(opened, destination);
        assert.deepEqual(tokens, ["1".repeat(64), "2".repeat(64)]);
      } finally {
        tree.unmount();
      }
    },
  );

test("phone kitting uses bearer authentication, exact JSON and lost-response reconciliation", () =>
  checkKitAdapter(
    (fetchImpl) =>
      partsApi("https://example.invalid", "fixture", { fetch: fetchImpl })
        .reservations,
    true,
  ));

for (const platform of ["ios", "android"] as const) {
  test(`${platform} shows confirmed progress, split spots and queued state at large text`, () => {
    const host = reservationFixture();
    host.source.viewerId = kitScope.viewerId;
    host.source.kit = {
      api: panel.partKitClient(async () => ({ error: "unreachable" })),
      result: { kit: kitFixture() },
    };
    const tree = mount(
      {
        platform,
        fontScale: 2,
        width: 320,
        sync: { kind: "synced", ago: "just-now" },
      },
      "work-orders/PartsRequired.tsx",
      "PartsRequired",
      { ...panel, t, TextButton: "Press" },
      ["work-orders/PartKit.tsx"],
    );
    const draw = () => {
      const frames = tree.show(() => ({ ...host }));
      const parts = frames.at(-1)?.parts ?? [];
      for (const frame of frames) frame.root.freeRecursive();
      return parts.map(({ props }) => props.children ?? props.label).join(" ");
    };
    assert.match(
      draw(),
      /Parts required.*Pick list.*1 held · 1 picked · 0 short.*Confirm pick/,
    );
    host.kitQueued = true;
    assert.match(
      draw(),
      /1 held · 1 picked · 0 short.*Awaiting sync and confirmation/,
    );
    assert.doesNotMatch(draw(), /Confirm pick/);
    host.kitQueued = false;
    host.source.kit.result = { kit: pickedKit() };
    assert.match(
      draw(),
      /0 held · 2 picked · 0 short.*Multiple staging spots.*Bay A.*bay A.*Mark kit ready/,
    );
    host.order.status = "closed";
    assert.doesNotMatch(draw(), /Mark kit ready/);
    tree.unmount();
  });
}
