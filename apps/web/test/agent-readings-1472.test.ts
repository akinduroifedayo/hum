import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  type AgentProposalQueueRow,
  type AgentProposalRow,
  type AgentProposalView,
  whatChanges,
} from "@hum/session";
import {
  confirmBody,
  confirmEnabled,
  decisionToast,
  draftsOf,
  proposedReading,
  readingFlagNote,
  returnedLine,
} from "../src/agent-proposals-model.ts";
import { acceptedText } from "../src/meters-copy.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";
import { mountPart, pressed } from "./drive-form.ts";

const { ProposalBlock } = await import("../src/conflicts/ProposalBlock.tsx");
const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
afterEach(unmountAll);

const METER = "00000000-0000-4000-8000-0000000000e1";
const row = (
  field: AgentProposalRow["field"],
  value: string | number,
): AgentProposalRow => ({
  field,
  base: null,
  now: null,
  proposed: { value, names: [] },
  changed_since: null,
  saved: null,
  outcome: null,
});

function reading(
  value: number,
  over: Partial<AgentProposalView> = {},
): AgentProposalView {
  return {
    id: "00000000-0000-4000-8000-0000000000a9",
    kind: "meter_reading",
    site_id: "00000000-0000-4000-8000-000000000d02",
    agent: {
      id: "00000000-0000-4000-8000-00000000a603",
      name: "Shift Log",
      acting_role: "Technician",
      acting_company: false,
      site_code: "D02",
      key_ending: "7Q2m",
      key_revoked_at: null,
    },
    record: {
      id: "00000000-0000-4000-8000-000000000108",
      code: "AST-0108",
      title: "Compressor 1",
      status: null,
    },
    place: null,
    rows: [
      row("meter_id", METER),
      row("value", value),
      row("recorded_at", "2026-12-09T07:00:00.000Z"),
    ],
    reason: "Read at shift change.",
    sources: [],
    cited: false,
    created_at: "2026-12-09T08:12:00.000Z",
    may_decide: true,
    needs: { roles: ["Technician"], site_code: "D02" },
    waits_for: { names: [], more: 0 },
    state: "waiting",
    final: false,
    decided: null,
    undo_until: null,
    reject_reason: null,
    closed_as: null,
    seen: { history: 12 },
    urgency: null,
    reading: {
      meter: {
        id: METER,
        name: "Run hours",
        kind: "hours",
        unit: "hours",
        flag_multiple: 3,
        recent_confirmed: [
          {
            id: "00000000-0000-4000-8000-0000000000f1",
            value: 1200,
            at: "2026-12-08T07:00:00.000Z",
            adjustment: 0,
            reset: false,
          },
        ],
      },
      last: { value: 1200, at: "2026-12-08T07:00:00.000Z" },
      changed: false,
    },
    ...over,
  } as AgentProposalView;
}

const pick = (drafts: Record<string, string> | null) => ({
  choices: {},
  drafts,
  urgency: null,
});

describe("a program's meter reading (#1472)", () => {
  it("says before anyone confirms that it would be flagged", () => {
    assert.equal(readingFlagNote(reading(1210), undefined), null);
    assert.equal(
      readingFlagNote(reading(1254), undefined),
      "54 hours in 1 day. An hour meter can’t run more than 24 hours a day. If you confirm it, it’s saved as flagged and doesn’t count towards due points until someone checks it.",
    );
    assert.match(
      readingFlagNote(reading(1100, { may_decide: false }), undefined) ?? "",
      /^Lower than the last confirmed reading \(1,200 hours\)\. If it’s confirmed,/,
    );
  });

  it("checks the value typed while editing, and drops the note once decided", () => {
    assert.equal(readingFlagNote(reading(1254), "1,210"), null);
    assert.match(readingFlagNote(reading(1210), "1254") ?? "", /^54 hours/);
    assert.equal(readingFlagNote(reading(1254), "12x"), null);
    assert.equal(
      readingFlagNote(
        reading(1254, {
          decided: { by_name: "Priya Nair", at: "2026-12-09T09:00:00.000Z" },
        }),
        undefined,
      ),
      null,
    );
  });

  it("warns about the value on screen when Save and confirm is pressed", () => {
    const sent: unknown[] = [];
    const block = mount(ProposalBlock as Drawn["type"], {
      view: reading(1210),
      online: true,
      offlineSince: "",
      timeZone: "UTC",
      busy: false,
      options: null,
      onConfirm: async (pick: unknown) => sent.push(pick),
      onReject: async () => true,
      onOpenSource() {},
    });
    button(block.tree(), proposalsCopy.edit).props.onClick(pressed());
    const table = mountPart(block, "ReadingTable", { redraw: true });
    const input = () => one(table.tree(), "UnitInput").props;
    const warning = () =>
      elements(table.tree())
        .filter((e) => e.props.className === "inbox-note is-amber")
        .map((e) => one(e, "span").props.children);
    const says = (value: string) => [readingFlagNote(reading(1210), value)];
    assert.deepEqual(warning(), []);
    // Each is read at once: a press can follow the last key with no wait.
    for (const value of ["1100", "1254", "1190"]) {
      input().onChange({ target: { value } });
      assert.deepEqual(warning(), says(value));
      input().onBlur();
      assert.deepEqual(warning(), says(value));
    }
    input().onChange({ target: { value: "1211" } });
    assert.deepEqual(warning(), []);
    input().onChange({ target: { value: "1254" } });
    button(block.tree(), proposalsCopy.saveAndConfirm).props.onClick(pressed());
    assert.deepEqual(sent, [pick({ value: "1254" })]);
  });

  it("lets a person edit only the value, as a number", () => {
    const view = reading(1210);
    assert.deepEqual(draftsOf(view), { value: "1210" });
    assert.ok(confirmEnabled(view, true, pick(null)));
    assert.ok(!confirmEnabled(view, true, pick({ value: "12x" })));
    assert.ok(!confirmEnabled(view, true, pick({ value: "" })));
    assert.deepEqual(confirmBody(view, pick({ value: "1,211.5" })), {
      seen: { history: 12 },
      edits: { value: 1211.5 },
    });
    assert.deepEqual(confirmBody(view, pick({ value: "1,210" })), {
      seen: { history: 12 },
    });
  });

  it("shows the value a person saved in the proposed one's place", () => {
    const view = reading(1210);
    view.rows = view.rows.map((r) =>
      r.field === "value" ? { ...r, saved: { value: 1211, names: [] } } : r,
    );
    assert.deepEqual(proposedReading(view), {
      value: 1210,
      saved: 1211,
      at: "2026-12-09T07:00:00.000Z",
    });
  });

  it("names the meter in the toast and the queue", () => {
    assert.equal(
      decisionToast(
        reading(1210),
        { kind: "confirm", pick: pick(null) },
        undefined,
      ),
      "Confirmed the reading for Run hours on AST-0108",
    );
    const fields: AgentProposalQueueRow["fields"] = [
      "meter_id",
      "value",
      "recorded_at",
    ];
    assert.equal(
      whatChanges(fields, "meter_reading", "Run hours"),
      "New reading, Run hours",
    );
    assert.equal(whatChanges(fields), "New reading");
  });

  it("says why a confirm came back once its Undo closed", () => {
    assert.equal(returnedLine(reading(1210)), null);
    assert.equal(
      returnedLine(reading(1210, { returned_as: "flag_changed" })),
      "AST-0108: Shift Log’s reading wasn’t saved. Something else changed on the meter first, so it’s waiting again. Check it once more.",
    );
    assert.equal(
      returnedLine(
        reading(1210, { returned_as: "role_refused", state: "confirmed" }),
      ),
      null,
    );
  });

  it("says who accepted it on the meter's history, and nothing under a grant", () => {
    const program = {
      id: "00000000-0000-4000-8000-00000000a603",
      name: "Shift Log",
      kind: "integration" as const,
    };
    assert.equal(acceptedText({ ...program, accepted: null }), null);
    assert.equal(
      acceptedText({
        ...program,
        accepted: { by_name: "Marco Vélez", edited: false },
      }),
      "Accepted by Marco Vélez",
    );
    assert.equal(
      acceptedText({
        ...program,
        accepted: { by_name: "Priya Nair", edited: true },
      }),
      "Edited and confirmed by Priya Nair",
    );
  });
});
