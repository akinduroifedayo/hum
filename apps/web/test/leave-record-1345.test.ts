/**
 * Every way out of an open job asks first while it holds typing nobody saved
 * (#1345): from the Work Orders page itself, and from the shell around it.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import { createElement } from "react";
import { memoryStore } from "../src/device.ts";
import { holdDraft } from "../src/unsaved-draft.ts";
import {
  draw,
  drawPage,
  hold,
  job,
  type Props,
  type Use,
} from "./work-orders-page.ts";

const { LeaveDialog } = await import(
  "../src/priority/PrioritySettingsPage.tsx"
);
const { Shell } = await import("../src/shell/Shell.tsx");
const { Dock } = await import("../src/shell/Dock.tsx");

const orders = [
  job("one", { finish_by: "2026-12-22T18:00:00Z", status: "scheduled" }),
  job("two", { finish_by: "2026-12-22T19:00:00Z", status: "scheduled" }),
  job("three", { finish_by: "2026-12-22T20:00:00Z", status: "scheduled" }),
];

const keepEditing = "Keep editing";
let release = () => {};
/** Someone types on the open job. */
const type = () => {
  release = holdDraft("record");
};
const call = (what: string, name: string, ...given: unknown[]): Use => ({
  what,
  when: (_, props) => typeof props[name] === "function",
  fire: (props) => (props[name] as (...all: unknown[]) => void)(...given),
});
const leave: Use = {
  what: "Leave",
  when: (type) => type === LeaveDialog,
  fire: (props) => (props.onLeave as () => void)(),
};
const stay: Use = { ...leave, what: "Keep editing" };
stay.fire = (props) => (props.onStay as () => void)();

afterEach(() => release());

describe("leaving the open job from its own page", () => {
  /** Whether the page asks, and the job on screen, once `uses` ran on job two. */
  const after = (width: number, uses: Use[]) => {
    const { html } = drawPage({ orders, width, opening: "two", uses });
    return {
      asks: html.includes(keepEditing),
      job: /<h1 class="wo-title" title="Job (\w+)"/.exec(html)?.[1] ?? null,
    };
  };
  const ways: [name: string, width: number, use: Use, lands: string | null][] =
    [
      [
        "Back to list",
        900,
        {
          what: "Back to list",
          when: (type, props) =>
            type === "button" && String(props.className).includes("nq-back"),
          fire: (props) => (props.onClick as () => void)(),
        },
        null,
      ],
      ["the table button", 1280, call("the table button", "onTable"), null],
      ["another board", 1280, call("Week", "onBoard", "week"), null],
      [
        "a job just made",
        1280,
        call("a new job", "onCreated", "three"),
        "three",
      ],
    ];
  for (const [name, width, use, lands] of ways)
    it(`asks before ${name} takes it away`, () => {
      const held = (...uses: Use[]) => {
        type();
        const found = after(width, [use, ...uses]);
        release();
        return found;
      };
      assert.deepEqual(held(), { asks: true, job: "two" });
      assert.deepEqual(held(stay), { asks: false, job: "two" });
      assert.deepEqual(held(leave), { asks: false, job: lands });
      assert.deepEqual(after(width, [use]), { asks: false, job: lands });
    });

  it("asks before another row in the list beside it takes it away", () => {
    const row: Use = {
      what: "a row",
      when: (_, props) => "rows" in props && "onTable" in props,
      fire: ({ rows }) =>
        (rows as { onOpen: (id: string) => void }).onOpen("three"),
    };
    type();
    assert.deepEqual(after(1280, [row]), { asks: true, job: "two" });
  });
});

describe("leaving the open job for another screen", () => {
  const never = () => new Promise<never>(() => {});
  /** An API whose every read is still on its way. */
  const api = (): never =>
    new Proxy(
      {},
      { get: (_, name) => (name === "then" ? undefined : never) },
    ) as never;
  const session = withRole(sampleSession, "Admin");
  const went: string[] = [];
  const shell = (uses: Use[]) => {
    hold(orders);
    went.length = 0;
    return draw(
      createElement(Shell, {
        session,
        sites: {
          organisation: "North Works",
          online: true,
          api: api(),
          choices: () => ({}) as never,
          locale: "en-US",
          defaults: { timeZone: "America/Chicago", currency: "USD" },
          onSitesChanged: () => {},
          confirmAccess: async () => true,
          onSwitchSite: (id) => went.push(`site ${id}`),
        },
        locationsApi: api(),
        assetsApi: api(),
        assetTypes: {
          api: api(),
          identity: { organisationId: "o-1", personId: "p-1" },
          store: memoryStore(),
        },
        workOrders: { api: api() },
        sync: { kind: "synced" },
        onSignOut: () => went.push("signed out"),
      }),
      1280,
      uses,
    );
  };
  const dock = (what: string, name: string, ...given: unknown[]): Use => ({
    ...call(what, name, ...given),
    when: (type) => type === Dock,
  });
  const toJob = dock("Work orders", "onPage", "work-orders");
  const page = (drawn: { type: unknown; props: Props }[]) =>
    drawn.findLast(({ type }) => type === Dock)?.props.page;
  const asks = (html: string) => html.includes(keepEditing);

  for (const [name, way, lands] of [
    ["another page", dock("Assets", "onPage", "assets"), "assets"],
    ["another site", dock("a site", "onSwitchSite", "s-2"), "site s-2"],
    ["signing out", dock("Sign out", "onSignOut"), "signed out"],
  ] as const)
    it(`asks before ${name}`, () => {
      const typed: Use = {
        ...way,
        fire: (props) => {
          type();
          way.fire(props);
        },
      };
      const held = (...uses: Use[]) => {
        const { html, drawn } = shell([toJob, typed, ...uses]);
        release();
        return { asks: asks(html), at: went[0] ?? page(drawn) };
      };
      assert.deepEqual(held(), { asks: true, at: "work-orders" });
      assert.deepEqual(held(stay), { asks: false, at: "work-orders" });
      assert.deepEqual(held(leave), { asks: false, at: lands });
    });

  it("goes at once when nothing is typed", () => {
    const { html, drawn } = shell([toJob, dock("Assets", "onPage", "assets")]);
    assert.equal(asks(html), false);
    assert.equal(page(drawn), "assets");
  });
});
