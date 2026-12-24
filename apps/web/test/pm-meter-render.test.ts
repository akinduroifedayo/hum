import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// The #519 web pieces rendered with the invented samples, as the repo renders
// its copied parts: .tsx compiled the way Vite does, `@/` to `src/ui/`, and
// stylesheets and pictures loaded as nothing.
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const session = await import("@hum/session");
const { PmTriggerFields, PmFixSummary } = await import(
  "../src/pms/PmTriggerFields.tsx"
);
const { PmTriggerPreviewBody, PmPreviewLoading, PmPreviewWaiting } =
  await import("../src/pms/PmTriggerPreview.tsx");
const { PmNextDue, PmOpensAt, PmMeterNoteView, PmDueCell } = await import(
  "../src/pms/PmNextDue.tsx"
);
const { pmMeterBlock } = await import("../src/pm-meter-model.ts");
const samples = await import("./pm-meter-519-samples.ts");
const { ASSET, hourMeterB, meterOnlyRow, motorStarts, now, pmRow, runHours } =
  samples;
const { timeZone, today } = samples;

const meters = [runHours, motorStarts, hourMeterB];

/** The visible and spoken text, tags dropped and spaces squeezed. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

function draftOf(trigger: "time" | "meter" | "both") {
  const choice = session.pmMeterChoices(meters, ASSET)[0];
  assert.ok(choice);
  return session.pmPickMeter(
    {
      ...session.newPmDraft(today, ASSET),
      title: "Change compressor oil",
      interval_days: "90",
      lead_days: "7",
      trigger,
      meter_interval: "500",
    },
    choice,
  );
}

function fields(
  trigger: "time" | "meter" | "both",
  list: { saved?: typeof meters; failed: boolean } = {
    saved: meters,
    failed: false,
  },
  extra: Record<string, unknown> = {},
) {
  const draft = draftOf(trigger);
  const block = pmMeterBlock({
    assetId: ASSET,
    meterId: draft.meter_id ?? "",
    list,
    online: true,
    actions: { edit: true, editCopy: true },
  });
  const chosen =
    block.kind === "choose" ? (block.chosen ?? undefined) : undefined;
  return renderToStaticMarkup(
    createElement(PmTriggerFields, {
      draft,
      onDraft: () => {},
      touch: () => {},
      errorOf: () => null,
      meterErrors: {},
      setup: session.pmMeterSetup(draft, chosen, meters),
      block,
      leadMax: 89,
      disabled: false,
      timeZone,
      onAddMeter: () => {},
      onRetryMeters: () => {},
      ...extra,
    }),
  );
}

describe("setup trigger part (#519)", () => {
  it("draws three native radio cards with Time picked on a time PM", () => {
    const html = fields("time");
    assert.equal(html.match(/type="radio"/g)?.length, 3);
    assert.match(text(html), /Time Every set number of days\./);
    assert.match(text(html), /Meter reading/);
    assert.match(text(html), /Whichever comes first/);
    assert.match(html, /id="pm-interval_days"/);
    assert.match(html, /id="pm-lead_days"/);
    assert.doesNotMatch(html, /id="pm-meter_id"/);
    assert.match(
      text(html),
      /Whole days, 0 to 89 for a 90-day interval\. Must be shorter than the interval\./,
    );
  });

  it("shows the meter block alone for a meter PM, with labelled unit fields", () => {
    const html = fields("meter");
    assert.doesNotMatch(html, /id="pm-interval_days"/);
    assert.match(html, /id="pm-meter_id"/);
    assert.match(html, /<option value="">Choose a meter<\/option>/);
    assert.match(text(html), /Run hours · last 14,280 hr/);
    assert.match(text(html), /Motor starts · No readings yet/);
    assert.match(html, /aria-label="Meter interval, hr"/);
    assert.match(html, /aria-label="Start reading, hr"/);
    assert.match(html, /aria-label="Meter lead, percent"/);
    assert.match(html, /min="0"[^>]*max="99"|max="99"[^>]*min="0"/);
    assert.match(
      text(html),
      /Last confirmed 14,280 hr on 7 Dec\. Can be above 0\./,
    );
    assert.match(
      text(html),
      /Automatic work order when a confirmed reading reaches 14,730 hr, 50 hr before the due reading\./,
    );
    assert.match(html, /aria-live="polite"/);
  });

  it("shows both blocks for whichever comes first", () => {
    const html = fields("both");
    assert.match(html, /id="pm-interval_days"/);
    assert.match(html, /id="pm-meter_id"/);
  });

  it("shows a field's problem under it", () => {
    const html = fields("meter", undefined, {
      meterErrors: { meter_interval: "interval_above_zero" },
    });
    assert.match(text(html), /Enter an interval above 0\./);
    assert.match(
      html,
      /id="pm-meter_interval"[^>]*aria-invalid="true"|aria-invalid="true"[^>]*id="pm-meter_interval"/,
    );
  });

  it("draws loading, failed and empty meter states", () => {
    const loading = fields("meter", { failed: false });
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /role="status"[^>]*>Loading meters…/);
    assert.equal(loading.match(/hum-skeleton" aria-hidden="true"/g)?.length, 3);
    const failed = fields("meter", { failed: true });
    assert.match(
      text(failed),
      /Couldn't load this asset's meters Your other fields are still here\. Try again/,
    );
    const empty = fields("both", { saved: [], failed: false });
    assert.match(text(empty), /No meters on this asset/);
    assert.match(text(empty), /Add meter/);
    assert.match(text(empty), /Your PM draft stays here\./);
    assert.match(empty, /id="pm-interval_days"/);
  });

  it("points a person who may not add meters to a Planner, with time instead", () => {
    const draft = draftOf("meter");
    const html = renderToStaticMarkup(
      createElement(PmTriggerFields, {
        draft,
        onDraft: () => {},
        touch: () => {},
        errorOf: () => null,
        meterErrors: {},
        setup: session.pmMeterSetup(draft, undefined, []),
        block: { kind: "empty", add: "ask" },
        leadMax: null,
        disabled: false,
        timeZone,
        onAddMeter: () => {},
        onRetryMeters: () => {},
      }),
    );
    assert.match(text(html), /A Planner or Storekeeper can add one\./);
    assert.match(text(html), /Use a time trigger until then\./);
    assert.doesNotMatch(text(html), /Add meter/);
  });

  it("counts the fields to fix as an alert", () => {
    const html = renderToStaticMarkup(
      createElement(PmFixSummary, { count: 2 }),
    );
    assert.match(html, /role="alert"/);
    assert.match(
      text(html),
      /Fix 2 fields to save this PM\. The first one has focus\./,
    );
  });
});

describe("schedule preview (#519)", () => {
  it("shows both columns, the chip and the order note", () => {
    const html = renderToStaticMarkup(
      createElement(PmTriggerPreviewBody, {
        preview: {
          kind: "triggers",
          time: {
            due_on: "2027-03-08",
            order_on: "2027-03-01",
            on_time_from: "2027-02-27",
            on_time_through: "2027-03-17",
          },
          meter: {
            due: 14_780,
            order_at: 14_730,
            on_time_from: 14_730,
            on_time_through: 14_830,
            forecast: { kind: "date", on: "2027-01-21", average: 11.3 },
          },
          following: { kind: "set_when_cycle_ends" },
          outlook: { kind: "likely_first", trigger: "meter" },
          current: null,
          tolerance: { share: 0.1, source: "site", days: 9, reading: 50 },
          opens_order: null,
        },
        unit: "hr",
        today,
      }),
    );
    assert.match(text(html), /Time Meter First due 8 Mar 2027 14,780 hr/);
    assert.match(
      text(html),
      /Likely first Meter, forecast about 21 Jan 2027 from 11\.3 hr a day\./,
    );
    assert.match(text(html), /whichever comes first\. Never at the forecast\./);
  });

  it("says why there is no preview yet, and labels its loading", () => {
    assert.match(
      text(
        renderToStaticMarkup(
          createElement(PmPreviewWaiting, { why: "choose_meter" }),
        ),
      ),
      /^Choose a meter to see the schedule preview\. Your fields are kept\.$/,
    );
    const loading = renderToStaticMarkup(createElement(PmPreviewLoading));
    assert.match(loading, /role="status"[^>]*>Loading preview…/);
  });
});

describe("PM page and register (#519)", () => {
  const view = (row = pmRow()) => session.pmDueView(row, now, today);

  it("draws one Next due row per trigger with the chip on the likely first", () => {
    const html = renderToStaticMarkup(
      createElement(PmNextDue, {
        view: view(),
        today,
        timeZone,
        openCode: null,
        noPoint: "",
      }),
    );
    assert.equal(html.match(/class="pm-due-row"/g)?.length, 2);
    assert.match(
      text(html),
      /^14,520 hr Likely first Run hours · forecast about 29 Dec/,
    );
    assert.match(
      text(html),
      /12 Feb 2027 Time 24 of 90 days used · work order on 5 Feb 2027/,
    );
    assert.match(text(html), /Whichever comes first\./);
    assert.match(text(html), /260 of 500 hr used/, "the use is said in words");
    assert.doesNotMatch(html, /style=|<svg/, "with no bar or icon for it");
  });

  it("shows Opens at only when the server gives it", () => {
    const shown = renderToStaticMarkup(
      createElement(PmOpensAt, { view: view(), unit: "hr", today }),
    );
    assert.match(
      text(shown),
      /Opens at a confirmed 14,470 hr or on 5 Feb 2027/,
    );
    const hidden = renderToStaticMarkup(
      createElement(PmOpensAt, {
        view: view(pmRow({ opens_at: null })),
        unit: "hr",
        today,
      }),
    );
    assert.equal(hidden, "");
  });

  it("notes a late confirmed reading", () => {
    const html = renderToStaticMarkup(
      createElement(PmMeterNoteView, {
        note: {
          kind: "due_point_updated",
          work_order: { id: samples.ORDER, code: "WO-1240" },
          from: 14_520,
          to: 14_540,
          confirmed_at: "2026-12-08T15:00:00.000Z",
        },
        pm: "PM-0215",
        meter: "Run hours",
        unit: "hr",
        timeZone,
      }),
    );
    assert.match(html, /role="note"/);
    assert.match(text(html), /Due point updated\. WO-1240 stays open\./);
    assert.equal(
      renderToStaticMarkup(
        createElement(PmMeterNoteView, {
          note: null,
          pm: "PM-0215",
          meter: "Run hours",
          unit: "hr",
          timeZone,
        }),
      ),
      "",
    );
  });

  it("fills the register's due cell for combined and meter-only PMs", () => {
    const both = renderToStaticMarkup(
      createElement(PmDueCell, { view: view(), today }),
    );
    assert.equal(
      text(both),
      "14,520 hr Likely first About 29 Dec or 12 Feb 2027",
    );
    // Board 519-03: the date sits beside the chip, under the reading.
    assert.match(
      both,
      /<span class="pm-due-point"><span class="pm-likely">Likely first<\/span><span class="pm-muted">About 29 Dec<\/span><\/span>/,
    );
    const meterOnly = renderToStaticMarkup(
      createElement(PmDueCell, { view: view(meterOnlyRow()), today }),
    );
    assert.equal(text(meterOnly), "14,520 hr About 29 Dec");
    const flagged = renderToStaticMarkup(
      createElement(PmDueCell, {
        view: { ...view(meterOnlyRow()), readings_to_check: 1 },
        today,
      }),
    );
    assert.match(text(flagged), /About 29 Dec 1 reading to check$/);
  });
});
