import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as copy from "../src/approvals/copy.ts";
import { orderWithApprovalBack } from "../src/approvals/review.ts";
import { canAnswer } from "../src/approvals/store.ts";
import { notificationCopy } from "../src/inbox/copy.ts";
import { toast } from "../src/shell/copy.ts";
import { TAP_GUARD_MS } from "../src/shell/gestures.ts";
import { backLabelOf } from "../src/work-orders/record-page.ts";
import { recordBarControls } from "../src/work-orders/record-view.ts";
import { fixText } from "../src/work-orders/similar-fixes.ts";
import {
  brief,
  decided,
  later,
  lines,
  phone,
  screen,
  settle,
} from "./approvals-scene.ts";
import { draw } from "./draw-part.ts";
import { ZONE } from "./inbox-1352.ts";
import {
  all,
  button,
  isTarget,
  pressable,
  tap,
  words,
} from "./inbox-screen.ts";
import { files, stands } from "./proposals-1352.ts";
import { h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

for (const platform of ["android", "ios"] as const) {
  test(`${platform}: sources name the approval on Back, direct records name Inbox`, async () => {
    const { store } = phone();
    store.open("a");
    await settle();
    const before = store.state();
    const opened: string[] = [];
    const page = screen(store, platform, [], [], {
      onOrder: (id: string, code: string) => {
        const direct = { kind: "page", id, fromInbox: true } as const;
        assert.equal(orderWithApprovalBack(direct, null), direct);
        assert.equal(backLabelOf(direct), "Inbox");
        const order = orderWithApprovalBack(direct, store.state().id);
        assert.ok(order.kind === "page");
        const bar = draw(
          "work-orders/RecordBar.tsx",
          "RecordBar",
          {
            code,
            fit: { id: "bar", pill: "word" },
            back: {
              label: backLabelOf(order),
              onPress: () => opened.push(order.id),
            },
          },
          { platform, extra: { recordBarControls, t: stands.t } },
        );
        tap(button(bar, "Back to Approval"));
      },
    })();
    tap(button(page, "WO-30"));
    tap(button(page, "WO-1"));
    const fix = pressable(page).find((p) =>
      String(p.props.label).startsWith("Seal leak 1."),
    );
    assert.ok(fix);
    tap(fix);
    assert.equal(opened.length, 3);
    assert.equal(opened[0], "job-a");
    assert.equal(opened[1], opened[2]);
    assert.equal(store.state(), before);
  });

  test(`${platform}: a missing source can return to its approval while it downloads`, () => {
    for (const parent of ["Approval", undefined]) {
      let returned = false;
      const fetching = draw(
        "inbox/NotificationFeed.tsx",
        "FetchingRecord",
        {
          code: "WO-0005",
          back: parent,
          onBack: () => {
            returned = true;
          },
        },
        { platform, extra: { notificationCopy } },
      );
      tap(button(fetching, parent ? "Back to Approval" : "Back to Inbox"));
      assert.ok(returned);
    }
  });

  for (const fontScale of [1, 2, 3.1]) {
    test(`${platform} at ${fontScale}: Approved clears both actions while the old brief finishes`, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const { store, server, calls, close } = phone();
      t.after(close);
      const slow = later();
      t.after(() => slow.resolve(brief("a")));
      server.brief = (id) => (id === "a" ? slow.promise : brief(id));
      server.post = async () =>
        Response.json({
          decided: { ...decided, decision: "approved", reason: null },
        });
      await store.queue();
      store.open("a");
      await settle();
      assert.equal(lines(store.state()), "awaited");
      const sent: string[] = [];
      const width = fontScale === 2 ? 320 : 390;
      const view = mount(
        {
          platform,
          fontScale,
          width,
          sync: { kind: "synced", ago: "just-now" },
        },
        "approvals/ApprovalScreen.tsx",
        "ApprovalScreen",
        {
          ...stands,
          ...copy,
          canAnswer,
          fixText,
          toast,
          useContext: () => ({ keyboard: false }),
          TAP_GUARD_MS,
          useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
        },
        [
          ...files,
          "approvals/ApprovalEvidence.tsx",
          "pms/drafts/ui.tsx",
          "shell/pinned-bar.tsx",
          "shell/use-tap-guard.ts",
        ],
      );
      const show = () => {
        const page = view
          .show((component) => ({
            phone: { store },
            id: store.state().id,
            zone: ZONE,
            siteName: "Maple Works",
            onChanged: () => {},
            onOpen: () => {},
            onDone: (text: string) => sent.push(text),
            confirmation: sent.length
              ? h(component("MessageCard"), {
                  message: { kind: "later", text: sent.at(-1), body: null },
                  onAction: () => sent.pop(),
                })
              : null,
          }))
          .at(-1);
        assert.ok(page);
        return page;
      };
      const approve = button(show(), "Approve");
      tap(approve);
      tap(approve);
      await settle();
      assert.deepEqual(sent, ["Approved"]);
      assert.equal(store.state().id, "b");
      show();
      t.mock.timers.tick(TAP_GUARD_MS);
      const page = show();
      const confirmation = button(page, "OK");
      const card = all(page, "MessageCard");
      assert.equal(card.length, 1);
      assert.ok(card[0]);
      isTarget(confirmation, platform);
      words(page, "Approved");
      // The shell has already taken the header, tabs and safe area out.
      // Apply native ScrollView's default flexShrink to the long facts.
      const detail = page.root.getChild(0);
      detail.getChild(0).setFlexShrink(1);
      for (const inset of [0, 34, 48]) {
        const available = 672 - inset;
        detail.setHeight(available);
        page.root.calculateLayout(width, available);
        const message = frame(card[0].node);
        const foot = frame(detail.getChild(2));
        assert.ok(message.y >= 0 && message.y + message.height <= foot.y);
        assert.ok(foot.y + foot.height <= available + 0.5);
        // Even when the long explanation scrolls, the complete pair fits
        // together at the end of the pinned bar, clear of the confirmation.
        const reject = frame(button(page, "Reject…").node);
        const accept = frame(button(page, "Approve").node);
        assert.ok(accept.y + accept.height - reject.y <= foot.height + 0.5);
        for (const name of ["Reject…", "Approve"]) {
          const action = button(page, name);
          isTarget(action, platform);
          assert.equal(typeof action.props.onPress, "function");
          assert.ok(frame(action.node).y >= foot.y);
        }
      }
      slow.resolve(brief("a"));
      await settle();
      assert.equal(store.state().item?.approval_id, "b");
      tap(approve);
      if (fontScale === 2) {
        // A deliberate second decision while Approved is still showing.
        server.post = async () =>
          Response.json({
            decided: {
              ...decided,
              approval_id: "b",
              work_order_id: "job-b",
              decision: "approved",
              reason: null,
            },
          });
        const next = button(page, "Approve");
        tap(next);
        tap(next);
        await settle();
        assert.deepEqual(sent, ["Approved", "Approved"]);
        assert.deepEqual(
          calls.filter((c) => c.body).map((c) => c.body),
          ["a", "b"].map((id) => ({
            decision: "approved",
            facts_version: `facts-${id}`,
          })),
        );
        return;
      }
      tap(button(page, "Reject…"));
      words(show(), "Reject this work order?");
      assert.deepEqual(sent, ["Approved"]);
      assert.equal(calls.filter((c) => c.body).length, 1);
    });
  }
}

// The full shell owns the timer and routes. Its hosts above draw the card,
// approval foot and record Back control separately.
test("the shell puts one confirmation inside the approval and labels the record over it", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.ok(shell.includes("setLater({ text, approval: true })"));
  assert.ok(shell.includes("confirmation={inApproval ? laterCard : null}"));
  assert.ok(shell.includes("{inApproval ? null : laterCard}"));
  assert.match(
    shell,
    /open=\{orderWithApprovalBack\(\s*workOrderOpen,\s*approvalPage \? inboxId : null,?\s*\)\}/,
  );
});
