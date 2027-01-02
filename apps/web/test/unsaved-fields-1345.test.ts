/**
 * Which typing on an open job is held, so leaving the job asks first (#1345).
 * Each field is one a person can fill without opening a window over the page.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ChecklistStep,
  type CloseOutDraft,
  type CommentView,
  defaultCloseOutSetting,
  type Media,
  type WorkOrderDetail,
} from "@hum/session";
import { createElement } from "react";
import { EMPTY_TRAIL } from "../src/audit-model.ts";
import { createSends } from "../src/comment-send.ts";
import { createProposalGuard } from "../src/proposal-press.ts";
import { shownDetail } from "../src/work-orders-model.ts";
import { drawHeld, job, type Use } from "./work-orders-page.ts";

const { ChecklistSection, StepEditor } = await import(
  "../src/work-orders/ChecklistSection.tsx"
);
const { CloseOutSummary } = await import(
  "../src/work-orders/CloseOutSection.tsx"
);
const { CommentComposer } = await import("../src/comments/Thread.tsx");
const { MentionField } = await import("../src/comments/MentionField.tsx");
const { RecordDetails } = await import("../src/work-orders/RecordPanels.tsx");

const nothing = () => {};
const order = job("one", { status: "in_progress" });
const DANA = "p-dana";
const SAM = "p-sam";

const change =
  (value: unknown): Use["fire"] =>
  (props) =>
    (props.onChange as (given: unknown) => void)(value);
/** Types `value` in the field whose id ends in `name`. */
const type = (name: string, value: string): Use => ({
  what: name,
  when: (_, props) =>
    typeof props.onChange === "function" &&
    String(props.id).endsWith(`-${name}`),
  fire: change({ target: { value } }),
});
const choose = (name: string): Use => ({
  what: name,
  when: (_, props) =>
    typeof props.onAction === "function" && props.children === name,
  fire: (props) => (props.onAction as () => void)(),
});

const step: ChecklistStep = {
  id: "belt",
  site_id: order.site_id,
  work_order_id: order.id,
  position: 1,
  from_template_id: null,
  version: 1,
  section: "Drive",
  kind: "reading",
  title: "Belt tension",
  required: false,
  reading_min: 20,
  reading_max: 40,
  reading_unit: "N",
};

describe("writing a checklist step", () => {
  const editor = (uses: Use[], nested = false) =>
    drawHeld(
      createElement(StepEditor, {
        number: 1,
        step,
        section: "Drive",
        sections: ["Drive"],
        online: true,
        onCancel: nothing,
        onSave: async () => null,
        announce: nothing,
        nested,
      }),
      uses,
    ).held;

  it("holds nothing while the step reads as it was opened", () => {
    assert.equal(editor([]), null);
  });

  for (const [name, now, was] of [
    ["title", "Belt wear", "Belt tension"],
    ["section", "Guards", "Drive"],
    ["reading_unit", "kN", "N"],
    ["reading_min", "25", "20"],
    ["reading_max", "45", "40"],
  ] as const) {
    it(`holds a change to the ${name.replace("_", " ")} alone, until it is put back`, () => {
      assert.equal(editor([type(name, now)]), "record");
      assert.equal(editor([type(name, now), type(name, was)]), null);
    });
    it(`leaves the ${name.replace("_", " ")} of a PM's own setup to the PM's form`, () => {
      assert.equal(editor([type(name, now)], true), null);
    });
  }
});

describe("the rest of the checklist", () => {
  const section = (uses: Use[]) =>
    drawHeld(
      createElement(ChecklistSection, {
        order,
        api: {} as never,
        siteId: order.site_id,
        siteName: "North works",
        timeZone: "Europe/London",
        online: true,
        checklist: {
          load: {
            kind: "loaded",
            record: {
              steps: [step],
              results: [],
              signoff: null,
              late: [],
              checkpoints: [],
              checkpointResults: [],
              findings: [],
              may: { build: true, record: true, sign: false },
            },
          },
          reload: nothing,
          settle: nothing,
        } as never,
        orders: [],
        siteOrders: [],
        missingShown: false,
        readOnly: false,
        onOpenOrder: nothing,
        onFollowUp: nothing,
        nameOf: () => null,
        assetCode: null,
        mayRaise: false,
        maySaveTemplate: true,
        onRefused: nothing,
        notify: nothing,
      }),
      uses,
    );
  const answer = (value: string): Use => ({
    what: "the answer",
    when: (_, props) => typeof props.onDraft === "function",
    fire: (props) => (props.onDraft as (text: string) => void)(value),
  });

  it("holds an answer, and nothing once it is emptied", () => {
    assert.equal(section([]).held, null);
    const typed = section([answer("31")]);
    assert.match(typed.html, /value="31"/);
    assert.equal(typed.held, "record");
    assert.equal(section([answer("31"), answer("")]).held, null);
  });

  it("keeps an answer while a new step is written", () => {
    const typed = section([answer("31"), choose("New step")]);
    assert.match(typed.html, /class="cl-editor"/);
    assert.equal(typed.held, "record");
  });

  it("holds the name of a template being saved", () => {
    const save = choose("Save as template");
    assert.equal(section([save]).held, null);
    assert.equal(section([save, type("name", "Belts")]).held, "record");
  });
});

describe("confirming a close-out", () => {
  const draft: CloseOutDraft = {
    id: order.id,
    site_id: order.site_id,
    state: "ready",
    source_media_id: "m-1",
    source_digest: "abc",
    transcript: "The pump was leaking at the seal.",
    spoken_language: "en",
    language: "en",
    proposal: {
      problem: { key: "leaking", text: "Leaking" },
      cause: null,
      remedy: null,
      parts_used: [{ name: "Seal kit", quantity: 2 }],
      follow_up: { title: "Replace the coupling guard" },
    },
    failed_reason: null,
    attempts: 1,
    decided_by: null,
    decided_by_name: null,
    decided_at: null,
    confirmed_at: null,
    updated_at: null,
    version: 2,
  };
  const recording: Media = {
    id: "m-1",
    site_id: order.site_id,
    work_order_id: order.id,
    kind: "recording",
    mime_type: "audio/mp4",
    byte_size: 1000,
    part_size: 65536,
    part_count: 1,
    duration_ms: 42_000,
    digest: "abc",
    verified_at: "2026-12-22T09:00:00.000Z",
    purged_at: null,
    purge_reason: null,
    deleted_at: null,
    missing: null,
    arrived_after_missing: false,
    created_by: DANA,
    created_at: "2026-12-22T09:00:00.000Z",
  };
  const summary = (role: "edit" | "confirm_for", uses: Use[]) =>
    drawHeld(
      createElement(CloseOutSummary, {
        proposalEdits: {
          key: "",
          edits: {},
          setEdits: () => {},
          openRow: { current: null, guard: createProposalGuard() },
        },
        detail: {
          ...shownDetail(undefined, order),
          closeout_draft: draft,
          media: [recording],
        } as WorkOrderDetail,
        setting: { kind: "loaded", setting: defaultCloseOutSetting },
        siteName: "North works",
        siteCode: "NW",
        timeZone: "Europe/London",
        nowIso: "2026-12-22T10:00:00.000Z",
        viewer: { id: "p-1", name: "Priya Nair" },
        people: [],
        timeRows: [],
        online: true,
        works: {} as never,
        notify: nothing,
        onRefused: nothing,
        checklist: null,
        mayBuildChecklists: false,
        onTypeInstead: nothing,
        draftRole: role,
        mayConfirmOwn: false,
        mayKeepFollowUp: true,
        candidates: [
          { id: DANA, name: "Dana Reyes" },
          { id: SAM, name: "Sam Okafor" },
        ],
        onPanel: nothing,
      }),
      uses,
    ).held;
  const row = (label: string): Use => ({
    what: `the ${label} row`,
    when: (_, props) =>
      typeof props.onEdit === "function" &&
      (props.row as { label: string }).label === label,
    fire: (props) => (props.onEdit as () => void)(),
  });
  const other = (what: string, given: unknown, when: Use["when"]): Use => ({
    what,
    when,
    fire: change(given),
  });

  for (const [label, use] of [
    ["Problem", type("value", "")],
    ["Follow-up", type("value", "Replace both guards")],
    [
      "Parts used",
      other("a quantity", { target: { value: "3" } }, (_, props) =>
        String(props.className).includes("co-quantity"),
      ),
    ],
  ] as const)
    it(`holds a change to the ${label} Hum drafted`, () => {
      assert.equal(summary("edit", [row(label)]), null);
      assert.equal(summary("edit", [row(label), use]), "close-out");
    });

  it("holds a quantity typed before its part has a name", () => {
    const add: Use = {
      what: "Add part",
      when: (_, props) => [props.children].flat().includes("Add a part"),
      fire: (props) => (props.onClick as () => void)(),
    };
    const last = other(
      "the new quantity",
      { target: { value: "3" } },
      (_, props) => props["aria-label"] === "Part 2 quantity",
    );
    assert.equal(summary("edit", [row("Parts used"), add]), null);
    assert.equal(summary("edit", [row("Parts used"), add, last]), "close-out");
  });

  const panel: Use = {
    what: "Confirm for",
    when: (_, props) => /^Confirm for/.test(String(props.children)),
    fire: (props) => (props.onClick as () => void)(),
  };
  for (const [name, use] of [
    ["who it is for", type("for", SAM)],
    ["the note", type("note", "On leave")],
    [
      "why they can't",
      other(
        "a reason",
        "other",
        (_, props) => props.value === "has_left" && "onChange" in props,
      ),
    ],
    [
      "leaving the follow-up out",
      other(
        "Leave out",
        true,
        (_, props) => props.isSelected === false && "onChange" in props,
      ),
    ],
  ] as const)
    it(`holds ${name} when confirming for someone`, () => {
      assert.equal(summary("confirm_for", [panel]), null);
      assert.equal(summary("confirm_for", [panel, use]), "close-out");
    });
});

describe("writing a comment", () => {
  const typed = (uses: Use[], edit: Partial<CommentView> | null = null) => {
    let last = false;
    drawHeld(
      createElement(CommentComposer, {
        thread: {
          ref: { table: "work_order", id: order.id },
          online: true,
          rows: { viewer: { may_comment: true }, mentionable: [] },
          drafts: new Map(),
          gone: false,
          isGone: () => false,
          sends: createSends(),
          waiting: () => false,
          setWriting: nothing,
        } as never,
        label: "WO-one",
        edit: edit as CommentView | null,
        closeEdit: nothing,
        onDraftChange: (now) => {
          last = now;
        },
      }),
      uses,
    );
    return last;
  };
  const write = (value: string): Use => ({
    what: "the comment",
    when: (type) => type === MentionField,
    fire: (props) =>
      (props.onChange as (body: string, mentions: []) => void)(value, []),
  });

  it("hands over the words typed in its box, with their mentions moved along", () => {
    const sam = { kind: "person" as const, id: SAM, label: "Sam Kim", at: 0 };
    let given: unknown = null;
    drawHeld(
      createElement(MentionField, {
        body: "@Sam Kim look",
        mentions: [sam],
        mentionable: [],
        canRead: "Who can read it",
        onChange: (...now) => {
          given = now;
        },
      }),
      [
        {
          what: "the box",
          when: (type) => type === "textarea",
          fire: change({
            target: { value: "Hi @Sam Kim look", selectionStart: 3 },
          }),
        },
      ],
    );
    assert.deepEqual(given, ["Hi @Sam Kim look", [{ ...sam, at: 3 }]]);
  });

  it("counts words, and not an empty box", () => {
    assert.equal(typed([]), false);
    assert.equal(typed([write("Seal is weeping")]), true);
    assert.equal(typed([write("  ")]), false);
  });

  it("counts a photo with no words", () => {
    const photo: Use = {
      what: "a photo",
      when: (_, props) => props.type === "file",
      fire: (props) => {
        const adding = (props.onChange as (event: unknown) => Promise<void>)({
          currentTarget: { files: [new File(["x"], "seal.jpg")], value: "" },
        });
        adding.catch(nothing);
      },
    };
    assert.equal(typed([photo]), true);
  });

  it("counts a comment being edited once its words change", () => {
    const mine = { body: "Seal is weeping", mentions: [] };
    assert.equal(typed([], mine), false);
    assert.equal(typed([write("Seal is dry")], mine), true);
  });

  const sent = (id: string, body: string) => ({
    id,
    body,
    record: { table: "work_order", id: order.id },
    author: { id: DANA, name: "Dana Reyes", role: "technician" },
    madeAt: "2026-12-22T15:00:00Z",
    reachedAt: "2026-12-22T15:00:00Z",
    madeOffline: false,
    mentions: [],
    photos: [],
    withdrawn: null,
    edited: false,
    history: null,
    editLeftMs: 60_000,
    mayEdit: true,
    mayWithdraw: true,
    toRequester: false,
  });
  /** One open record. Each draw is its Activity in a new place on the page. */
  const activity = () => {
    const record = {
      thread: {
        key: "one",
        ref: { table: "work_order", id: order.id },
        online: true,
        rows: { viewer: { may_comment: true }, mentionable: [] },
        comments: [sent("c-1", "Seal is weeping")],
        drafts: new Map(),
        gone: false,
        isGone: () => false,
        sends: createSends(),
        waiting: () => false,
        setWriting: nothing,
      },
      table: "work_order",
      recordId: order.id,
      label: "WO-one",
      state: { ...EMPTY_TRAIL, status: "loaded" },
      kind: null,
      kinds: [],
      total: 1,
      timeZone: "Europe/London",
      online: true,
      setKind: nothing,
      loadMore: nothing,
      retry: nothing,
      returning: null,
      onReturned: nothing,
    };
    return (inColumn: boolean, uses: Use[] = []) => {
      const { html, held } = drawHeld(
        createElement(RecordDetails, {
          id: "rail",
          record: record as never,
          order,
          detail: null,
          loading: false,
          schedule: { needsDayAndShift: false } as never,
          given: null,
          subTypes: [],
          timeZone: "Europe/London",
          placeText: "Line 3",
          currency: "GBP",
          onEditEstimate: undefined,
          assetRetired: false,
          inColumn,
          onEdit: undefined,
          offline: false,
          onActivity: nothing,
        }),
        uses,
      );
      return { held, box: /<textarea[^>]*>([^<]*)/.exec(html)?.[1] ?? null };
    };
  };
  const comment: Use = {
    what: "Comment",
    when: (type, props) => type === "button" && props.children === "Comment",
    fire: (props) => (props.onClick as () => void)(),
  };
  const edit: Use = {
    what: "Edit on the sent comment",
    when: (_, props) => typeof props.edit === "function",
    fire: (props) => (props.edit as () => void)(),
  };
  const cancel: Use = {
    what: "Cancel",
    when: (type, props) => type === "button" && props.children === "Cancel",
    fire: (props) => (props.onClick as () => void)(),
  };

  it("keeps the words when the window changes width", () => {
    const draw = activity();
    assert.deepEqual(draw(true), { held: null, box: null });
    draw(true, [comment, write("Seal is dry")]);
    assert.deepEqual(draw(false), { held: "record", box: "Seal is dry" });
    assert.deepEqual(draw(true), { held: "record", box: "Seal is dry" });
  });

  it("keeps a new comment while a sent one is edited", () => {
    const draw = activity();
    draw(true, [comment, write("Seal is dry")]);
    draw(true, [edit, write("Seal is weeping again")]);
    assert.equal(draw(false).box, "Seal is weeping again");
    draw(true, [cancel]);
    assert.deepEqual(draw(true), { held: "record", box: "Seal is dry" });
  });
});
