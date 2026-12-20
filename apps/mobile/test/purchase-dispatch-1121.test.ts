import assert from "node:assert/strict";
import { test } from "node:test";
import * as session from "@hum/session";
import { type Drawn, mount } from "./render-bar.ts";

// The phone's order screens, rendered as shipped (#1121 slot 22): a recorded
// dispatch shows in order Activity with its result, who sent it and when.

const ready = (value: unknown) => ({
  // biome-ignore lint/suspicious/noThenProperty: answers at once, so a frame settles.
  then: (done: (value: unknown) => void) => void done(value),
});
const said = (frames: Drawn[]) =>
  (frames.at(-1)?.parts ?? [])
    .map((part) => [part.props.children].flat(9))
    .filter((kids) => kids.some((kid) => typeof kid === "string"))
    .map((kids) => kids.join(""));

const world = {
  platform: "android",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
} as const;
const stands = {
  ...session,
  w: session.purchaseCopy,
  TextInput: "View",
  Button: "View",
  HumText: "View",
  Note: "View",
};
const zone = "America/Chicago";
const dispatch = {
  at: "2026-12-18T15:30:00.000Z",
  actor_name: "Example Purchasing Buyer",
  actor_role: "Storekeeper",
};
const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: zone,
}).format(new Date(dispatch.at));

function combined(extra: object) {
  const answer = {
    kind: "ok",
    value: {
      order: { id: "order-1", version: 2, status: "dispatched" },
      vendor_name: "Example Seal Supply",
      available_actions: [],
      lines: [],
      ...extra,
    },
  };
  return said(
    mount(
      world,
      "parts/PhoneAllocatedOrder.tsx",
      "PhoneAllocatedOrder",
      { ...stands, AbortController },
      ["parts/PhoneDispatchEntry.tsx"],
    ).show(() => ({
      api: { allocatedOrder: () => ready(answer) },
      site: "site-1",
      zone,
      id: "order-1",
      online: true,
      revision: 0,
      onOpenRequest: () => {},
      onReceiptUnconfirmed: () => {},
    })),
  );
}

function single(props: object, thread: unknown = null) {
  return said(
    mount(
      world,
      "parts/PurchaseOrderNotice.tsx",
      "PurchaseOrderActivity",
      {
        ...stands,
        usePhoneComments: () => thread,
        usePhoneCommentControls: () => ({}),
        PurchaseChoice: "View",
        PhoneCommentRow: "View",
        PhoneCommentComposer: "View",
      },
      ["parts/PhoneDispatchEntry.tsx"],
    ).show(() => ({
      id: "order-1",
      siteId: "site-1",
      label: "Seal",
      timeZone: zone,
      ...props,
    })),
  );
}

test("a dispatched combined order shows who sent it and when under Activity", () => {
  const lines = combined({ dispatch });
  const activity = lines.indexOf(session.purchaseCopy.activity);
  assert.ok(activity >= 0, JSON.stringify(lines));
  assert.deepEqual(lines.slice(activity, activity + 3), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer, Storekeeper · ${when}`,
  ]);
  assert.ok(!combined({}).includes(session.purchaseCopy.activity));
});

test("a dispatched order shows its dispatch in Activity even with no comment thread", () => {
  assert.deepEqual(single({ dispatch: { ...dispatch, actor_role: null } }), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer · ${when}`,
  ]);
  // With comments, the dispatch sits right under the heading, before them.
  const withThread = single({ dispatch }, { views: [] });
  assert.deepEqual(withThread.slice(0, 3), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer, Storekeeper · ${when}`,
  ]);
});
