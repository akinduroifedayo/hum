import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { initialsOf } from "../src/work-orders/step-model.ts";
import { type Look, platforms, stage, styleOf } from "./draw-part.ts";
import { files as inboxFiles, NOW, phone, ZONE } from "./inbox-1352.ts";
import {
  all,
  around,
  button,
  fieldNamed,
  has,
  inside,
  isTarget,
  looks,
  paint,
  press,
  screen,
  set,
  slot,
  tap,
  typeName,
  words,
  write,
} from "./inbox-screen.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Comments on the phone (#1352), drawn from their shipped source: a refused
// edit is a neutral note with its two outlined buttons, and the box is the
// shared field, which keeps still while a comment is on its way.

const uuid = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const order = { table: "work_order", id: uuid(1) } as const;
const request = { table: "request", id: uuid(2) } as const;
const box = "Write a comment…";

const comment = (
  over: Partial<session.CommentView> = {},
): session.CommentView => ({
  id: "c-1",
  record: order,
  author: { id: "u-1", name: "Mina Park", role: null },
  madeAt: new Date(NOW - 3_600_000).toISOString(),
  reachedAt: new Date(NOW - 3_600_000).toISOString(),
  madeOffline: false,
  body: "Seal kit is on the shelf.",
  mentions: [],
  withdrawn: null,
  edited: false,
  history: null,
  editLeftMs: null,
  mayEdit: false,
  mayWithdraw: false,
  toRequester: false,
  carriedFrom: null,
  photos: [],
  uploading: false,
  ...over,
});

/** An edit that Hum sent back. */
const refused = (detail = "comment_edit_window") => ({
  detail,
  change: {
    change_id: "ch-1",
    record_id: "v-1",
    fields: { comment_id: "c-1", body: "Seal kit is in the cage." },
  },
});

const people = [
  { kind: "person", id: uuid(4), name: "Lena Okafor", detail: "Technician" },
  { kind: "crew", id: uuid(5), name: "Lena’s crew", detail: "Crew" },
];

const stands = {
  ...phone,
  ...session,
  workOrderCopy,
  initialsOf,
  toneLook: () => ({ color: "#000", icon: "alert" }),
  AgentMark: function AgentMark() {
    return h("View", {});
  },
  Avatar: slot({ width: 34, height: 34 }),
  Image: slot(),
  Attachments: slot(),
  PhotoCamera: function PhotoCamera() {
    return h("View", {});
  },
  DetentSheet: function DetentSheet(props: Record<string, unknown>) {
    return h("View", { children: props.children });
  },
  SheetScrollView: slot(),
};
const files = [
  ...inboxFiles,
  "work-orders/Timeline.tsx",
  "work-orders/step-blocks.tsx",
];

/** What the phone keeps and sends, in order. */
const outbox = () => {
  const sent: unknown[][] = [];
  const note =
    (name: string) =>
    (...given: unknown[]) => {
      sent.push([name, ...given]);
      return { record_id: "c-9" };
    };
  return {
    sent,
    store: {
      create: note("create"),
      discard: note("discard"),
      record: () => null,
    },
    write: () => sent.push(["write"]),
    mayQueue: () => true,
    queue: (table: string, fields: unknown, as?: string) =>
      note("create")(table, "s-1", fields, undefined, as).record_id,
  };
};

const thread = (over: Record<string, unknown> = {}) => ({
  ref: order,
  siteId: "s-1",
  zone: ZONE,
  viewer: { id: "u-1", roles: ["Technician"] },
  views: [],
  states: new Map(),
  photos: new Map(),
  requestOnly: false,
  mayWrite: true,
  mayMessage: false,
  refused: [],
  people,
  ...outbox(),
  ...over,
});

describe("an edit that Hum sent back", () => {
  const row = (
    over: Record<string, unknown>,
    look: Look = {},
    of = comment(),
  ) =>
    stage("comments/Thread.tsx", "PhoneCommentRow", {
      ...look,
      extra: stands,
      more: files,
    })({
      thread: thread({ refused: [refused()], ...over }),
      comment: of,
      controls: { editing: null, start: press, edit: press, close: press },
    });
  const late = [
    "Your edit wasn’t applied. It reached Hum after the 15 minutes.",
    "Seal kit is in the cage.",
  ];
  const after = (drawn: Drawn) => {
    const lines = screen(drawn);
    return lines.slice(lines.indexOf("Seal kit is on the shelf.") + 1);
  };

  it("says why, shows the words, and offers both ways on", () => {
    for (const platform of platforms)
      assert.deepEqual(after(row({}, { platform })), [
        ...late,
        "[Post as new comment]",
        "[Discard]",
      ]);
  });

  it("offers only what the person may still do", () => {
    assert.deepEqual(after(row({ mayWrite: false })), [...late, "[Discard]"]);
    assert.deepEqual(
      after(row({}, {}, comment({ toRequester: true }))).slice(-1),
      ["[Discard]"],
      "a message to a requester needs the right to write one",
    );
    assert.deepEqual(after(row({ refused: [refused("network")] })), [
      "The change didn’t reach Hum. Your draft is kept.",
      "Seal kit is in the cage.",
      "[Discard]",
    ]);
  });

  it("outlines both, with red words on Discard, and paints the note no colour", () => {
    for (const look of looks) {
      const drawn = row({}, look);
      const { scheme } = look;
      assert.equal(paint(drawn, "Post as new comment", scheme), "outlined");
      assert.equal(paint(drawn, "Discard", scheme), "outlined, red words");
      const colors = humTheme[scheme];
      assert.equal(
        words(drawn, late[0] as string).props.color,
        colors.textPrimary,
      );
      for (const label of ["Post as new comment", "Discard"])
        isTarget(button(drawn, label), look.platform);
      inside(drawn);
    }
  });

  it("posts the words as a new comment, then lets the refusal go", () => {
    const { sent, ...phoneOutbox } = outbox();
    const drawn = row(phoneOutbox);
    tap(button(drawn, "Post as new comment"));
    assert.deepEqual(
      sent.map(([what]) => what),
      ["create", "discard", "write"],
    );
    assert.deepEqual(sent[0]?.slice(1, 4), [
      "comment",
      "s-1",
      {
        work_order_id: order.id,
        body: "Seal kit is in the cage.",
        mentions: [],
        to_requester: false,
      },
    ]);
    sent.length = 0;
    tap(button(drawn, "Discard"));
    assert.deepEqual(sent, [["discard", "ch-1"], ["write"]]);
  });
});

describe("a comment an agent or integration wrote (#1473)", () => {
  it("names the program and who confirmed it, with its mark in place of initials", () => {
    const drawn = stage("comments/Thread.tsx", "PhoneCommentRow", {
      extra: stands,
      more: files,
    })({
      thread: thread(),
      comment: comment({
        author: { id: "a-1", name: "Line Watch", role: "Technician" },
        program: {
          kind: "integration",
          confirmed: { by_name: "Priya Nair", edited: true },
        },
      }),
      controls: { editing: null, start: press, edit: press, close: press },
    });
    const lines = screen(drawn);
    assert.ok(lines.includes("Integration Line Watch"), lines.join("|"));
    assert.ok(lines.includes("Edited and confirmed by Priya Nair"));
    assert.ok(!lines.some((line) => line.includes("Technician")));
    assert.equal(all(drawn, "AgentMark").length, 1);
    assert.equal(all(drawn, "Avatar").length, 0);
  });
});

it("expands withdrawn comment history to fit each version on Android", () => {
  const row = stage("comments/Thread.tsx", "PhoneCommentRow", {
    extra: stands,
    more: files,
    platform: "android",
  });
  const at = new Date(NOW).toISOString();
  const updated = "The sensor was checked twice.";
  const original = "Check the sensor before restarting.";
  const props = {
    thread: thread({ viewer: { id: "supervisor", roles: ["Supervisor"] } }),
    comment: comment({
      body: null,
      withdrawn: { name: "Line Watch", at },
      history: [
        { number: 3, kind: "withdraw", body: null, at },
        { number: 2, kind: "edit", body: updated, at },
        { number: 1, kind: "post", body: original, at },
      ],
    }),
    controls: { editing: null, start: press, edit: press, close: press },
  };
  tap(button(row(props), "History"));
  const expanded = row(props);
  for (const label of ["Comment history", updated]) {
    const container = around(
      expanded,
      words(expanded, label),
      (part) => part.type === "View",
    );
    assert.equal(styleOf(container).flex ?? 0, 0, label);
  }
  for (const label of ["Comment history", "Withdraw", updated, original]) {
    const text = words(expanded, label).node;
    const bounds = frame(text);
    assert.ok(bounds.height > 0, label);
    for (let parent = text.getParent(); parent; parent = parent.getParent()) {
      const container = frame(parent);
      assert.ok(
        bounds.y + bounds.height <= container.y + container.height + 1,
        `${label} extends below its container`,
      );
    }
  }
  const redacted = screen(
    row({ ...props, comment: { ...props.comment, history: null } }),
  );
  assert.ok(!redacted.includes("[History]"));
  assert.ok(!redacted.includes(updated));
  assert.ok(!redacted.includes(original));
});

describe("writing a comment", () => {
  const open = (over: Record<string, unknown> = {}, look: Look = {}) => {
    const show = stage("comments/Thread.tsx", "PhoneCommentComposer", {
      ...look,
      extra: { ...stands, commentDrafts: sheetDrafts() },
      more: files,
    });
    const closed: string[] = [];
    const props = {
      thread: thread(over),
      label: "WO-1042",
      controls: {
        editing: { comment: null },
        start: press,
        close: () => closed.push("closed"),
      },
    };
    return { show: () => show(props), closed };
  };
  const opener = (platform: string) =>
    platform === "android" ? "[Comment]" : `[${box}]`;

  it("has the same things in the same order, with the box named above it", () => {
    for (const platform of platforms) {
      const { show } = open({}, { platform });
      assert.deepEqual(screen(show()), [
        opener(platform),
        "[Cancel]",
        `<${box}>`,
        "[Attach a photo]",
        "[Mention someone]",
        "[Comment, off]",
      ]);
      write(fieldNamed(show(), box), "On my way.");
      assert.ok(screen(show()).includes("[Comment]"));
    }
  });

  it("chooses who reads it in one row, and says where a message shows", () => {
    const { show } = open({ ref: request, mayMessage: true });
    assert.deepEqual(screen(show()).slice(2, 6), [
      "Comment",
      "[Internal, on]",
      "[To requester]",
      `<${box}>`,
    ]);
    tap(button(show(), "To requester"));
    const lines = screen(show());
    assert.deepEqual(lines.slice(2, 7), [
      "Comment",
      "[Internal]",
      "[To requester, on]",
      `<${box}>`,
      "Shown on the status page.",
    ]);
    assert.ok(lines.includes("[Send to requester, off]"));
  });

  it("lists the people who can read it in one card, and writes the one picked", () => {
    for (const look of looks) {
      const { show } = open({}, look);
      write(fieldNamed(show(), box), "Ask @len");
      const drawn = show();
      const names = people.map((pick) => `${pick.name} · ${pick.detail}`);
      const lines = screen(drawn);
      const at = lines.indexOf("Can read WO-1042");
      assert.deepEqual(
        lines.slice(at + 1, at + 3),
        names.map((name) => `[${name}]`),
      );
      const cards = names.map((name) =>
        around(
          drawn,
          button(drawn, name),
          (p) =>
            typeName(p) === "View" &&
            styleOf(p).backgroundColor === humTheme[look.scheme].surface &&
            Boolean(styleOf(p).borderRadius),
        ),
      );
      assert.equal(cards[0]?.path, cards[1]?.path);
      set(words(drawn, "Lena Okafor"), "16/22");
      for (const name of names) isTarget(button(drawn, name), look.platform);
      inside(drawn);
      tap(button(drawn, names[0] as string));
      const after = show();
      assert.equal(fieldNamed(after, box).props.value, "Ask @Lena Okafor ");
      assert.equal(screen(after).includes("Can read WO-1042"), false);
    }
  });

  it("locks the box while the comment is on its way", async () => {
    let land: (problem: string) => void = press;
    const { show, closed } = open({
      ref: { table: "purchase_order", id: uuid(3) },
      queuePurchasePhoto: () =>
        new Promise((done) => {
          land = done;
        }),
    });
    write(fieldNamed(show(), box), "Two cartons are torn.");
    tap(button(show(), "Attach a photo"));
    const [camera] = all(show(), "PhotoCamera");
    assert.ok(camera);
    (camera.props.onTaken as (uri: string) => void)("photo.jpg");
    assert.ok(screen(show()).includes(`<${box}: Two cartons are torn.>`));
    tap(button(show(), "Comment"));
    const waiting = screen(show());
    assert.ok(waiting.includes(`<${box}: Two cartons are torn., locked>`));
    assert.ok(waiting.includes("[Comment, off]"));
    land("The photo didn’t save.");
    await new Promise((done) => setImmediate(done));
    const back = show();
    assert.ok(screen(back).includes(`<${box}: Two cartons are torn.>`));
    assert.ok(screen(back).includes("The photo didn’t save."));
    assert.deepEqual(closed, []);
  });

  it("fills one button, the one that sends", () => {
    for (const { platform, scheme } of looks) {
      const { show } = open({}, { platform, scheme });
      write(fieldNamed(show(), box), "On my way.");
      const drawn = show();
      const [sheet] = all(drawn, "DetentSheet");
      const filled = all(drawn, "Press").filter(
        (p) =>
          sheet &&
          has(sheet, p) &&
          styleOf(p).backgroundColor === humTheme[scheme].ctaPrimaryBg,
      );
      assert.deepEqual(
        filled.map((p) => p.props.label),
        ["Comment"],
      );
    }
  });
});
