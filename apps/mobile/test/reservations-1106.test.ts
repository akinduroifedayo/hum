import assert from "node:assert/strict";
import test from "node:test";
import { t } from "@hum/i18n/session";
import * as panel from "@hum/session";
import { reservationFixture } from "../../../packages/session/test/reservation-fixture.ts";
import { checkReviewedMove } from "../../../packages/session/test/reservation-http.ts";
import { partsApi } from "../src/parts/api.ts";
import { h, mount } from "./render-bar.ts";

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
      parts.map((p) => p.props.children).join(" "),
      /Reserved 2 of 2.*North.*B1/,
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
    assert.ok(!offline.at(-1)?.parts.some((p) => p.props.label));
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
          KeyboardAvoidingView: "View",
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
