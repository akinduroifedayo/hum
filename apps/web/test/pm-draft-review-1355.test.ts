import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { type PmDraftView, parsePmDraftView } from "@hum/session";
import "./drive-component.ts";

// The review of a PM that Hum drafted (#1355): what is still marked AI, and
// the foot that approves it, at each width.

let screenWidth = 1440;
Object.assign(globalThis, {
  window: {
    matchMedia: (query: string) => ({
      matches: screenWidth < Number(query.match(/\d+/)?.[0]),
      addEventListener() {},
      removeEventListener() {},
    }),
  },
});
const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { PmDraftReview } = await import(
  "../src/pms/pm-drafts/PmDraftReview.tsx"
);

const noop = () => {};
const field = (key: string, state: string, value: unknown) => {
  const read = state !== "no_support";
  const decided = state === "confirmed";
  return {
    key,
    state,
    ai_value: read ? value : null,
    value: read ? value : null,
    why: read ? "The manual says so." : null,
    source: read
      ? { kind: "page", page: 42, heading: "Schedule", quote: "3 months" }
      : null,
    decided_by_name: decided ? "Ana Ruiz" : null,
    decided_at: decided ? "2026-12-12T10:00:00.000Z" : null,
  };
};

function draft(states: Record<string, string>): PmDraftView {
  const values: Record<string, unknown> = {
    title: "Inlet filter service",
    mode: "fixed",
    interval_days: 90,
    lead_days: 7,
    estimated_hours: 1.5,
    urgency: "normal",
  };
  const fields = Object.entries(values).map(([key, value]) =>
    field(key, states[key] ?? "confirmed", value),
  );
  const count = (state: string) =>
    fields.filter((one) => one.state === state).length;
  const view = parsePmDraftView({
    id: "d1",
    state: "ready",
    pm_id: null,
    asset: { id: "a1", name: "Air compressor 2", code: "AC-02" },
    start_on: "2027-01-04",
    source: { kind: "description", text: "quarterly filter check" },
    language: "en",
    requested_by: "p1",
    requested_by_name: "Ana Ruiz",
    created_at: "2026-12-12T09:00:00.000Z",
    decided_by_name: null,
    decided_at: null,
    reject_reason: null,
    revision: 2,
    fields,
    counts: {
      drafted: fields.length - count("no_support"),
      ai: count("ai"),
      confirmed: count("confirmed"),
      edited: 0,
      cleared: 0,
    },
    cited_pages: [],
    safety_left_out: [],
    procedure_id: null,
    procedures: [],
    may_decide: true,
  });
  assert.ok(view);
  return view;
}

function review(view: PmDraftView, width = 1440, online = true): string {
  screenWidth = width;
  return renderToStaticMarkup(
    createElement(PmDraftReview, {
      pms: { online, siteId: "s1", may: { editTolerance: true } },
      api: {},
      view,
      form: {},
      me: "p1",
      timeZone: "America/Chicago",
      notify: noop,
      onView: noop,
      onApproved: noop,
      onRejected: noop,
      onLeave: noop,
    }),
  );
}

const widths = [1440, 1280, 1024, 768, 390];
const row = (html: string, key: string) => {
  const at = html.indexOf(`id="pmd-row-${key}"`);
  assert.notEqual(at, -1, key);
  return html.slice(at, html.indexOf("</fieldset>", at));
};
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(
    ([, tag, inside]) => ({
      tag: tag ?? "",
      name: (inside ?? "").replace(/<[^>]*>/g, "").trim(),
    }),
  );

describe("the review of a PM that Hum drafted", () => {
  const mixed = draft({
    title: "ai",
    interval_days: "ai",
    lead_days: "no_support",
  });

  it("marks a value still from AI with an icon and today's word, and says it once", () => {
    for (const width of widths) {
      const title = row(review(mixed, width), "title");
      assert.match(
        title,
        /<span[^>]*data-badge="focus"[^>]*aria-hidden="true"[^>]*>.*?<svg.*?AI<\/span>/,
      );
      assert.match(title, /aria-label="Title, drafted by Hum, not confirmed"/);
      assert.match(title, />Inlet filter service</);
    }
  });

  it("marks nothing a person confirmed, and says what the page did not hold", () => {
    const html = review(mixed);
    assert.doesNotMatch(row(html, "urgency"), /data-badge/);
    const missing = row(html, "lead_days");
    assert.match(missing, /data-badge/);
    assert.doesNotMatch(missing, /data-badge="focus"/);
  });

  it("keeps every field on the page at every width", () => {
    for (const width of widths) {
      const html = review(mixed, width);
      for (const one of mixed.fields) row(html, one.key);
    }
  });

  it("ends with what is left, then Reject draft, then Approve and save PM", () => {
    for (const width of widths) {
      const html = review(mixed, width);
      const names = buttons(html).map(({ name }) => name);
      assert.deepEqual(names.slice(-2), [
        "Reject draft",
        "Approve and save PM",
      ]);
      assert.equal(names.filter((name) => name === "Reject draft").length, 1);
      const left = html.lastIndexOf(
        'aria-live="polite"',
        html.indexOf("Reject draft"),
      );
      assert.ok(left > html.lastIndexOf("</fieldset>"));
    }
  });

  it("fills Approve only when nothing is still marked AI and nothing is missing", () => {
    const filled = (view: PmDraftView) =>
      buttons(review(view))
        .filter(({ tag }) => tag.includes("hum-btn--primary"))
        .map(({ name }) => name);
    assert.deepEqual(filled(mixed), []);
    assert.deepEqual(filled(draft({ title: "ai" })), []);
    assert.deepEqual(filled(draft({ title: "no_support" })), []);
    assert.deepEqual(filled(draft({})), ["Approve and save PM"]);
  });

  it("keeps both buttons offline, switched off", () => {
    const last = buttons(review(mixed, 1440, false)).slice(-2);
    assert.deepEqual(
      last.map(({ name, tag }) => [name, /\bdisabled\b/.test(tag)]),
      [
        ["Reject draft", true],
        ["Approve and save PM", true],
      ],
    );
  });
});
