import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  MAX_REPORT_NAME,
  openingBacklogView,
  openingPmComplianceView,
  parseReportDefinition,
  type ReportActivityEntry,
  type ReportDependent,
  type ReportRightsPerson,
  reportActivityEvents,
  reportTemplateOf,
  type SitePerson,
} from "@hum/session";
import ts from "typescript";
import {
  groupBy,
  newCombination,
} from "../src/reports/combined/combined-edits.ts";
import {
  activityEventText,
  audienceOptions,
  copyName,
  type DependentDraft,
  dependentKey,
  libraryErrorText,
  linkedPinOf,
  namedOnce,
  peopleToChoose,
  readTags,
  starterIds,
  starterReport,
  templateLeavesOut,
  trashChoices,
  type ViewRow,
  versionChangesText,
  viewMeta,
  viewNameTaken,
  viewRows,
} from "../src/reports/library/report-library-model.ts";
import { both } from "../src/reports/library/useLibrary.ts";
import { cssRules } from "./css-rules.ts";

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
    if (/\.css(\?.*)?$/.test(url))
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

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ReportLibrary } = await import(
  "../src/reports/library/ReportLibrary.tsx"
);
const { CombinedLeftOut } = await import(
  "../src/reports/combined/CombinedLeftOut.tsx"
);
const { FolderRights } = await import(
  "../src/reports/library/ReportFolders.tsx"
);
const { SharingList } = await import(
  "../src/reports/library/ReportSharing.tsx"
);
const { ActivityList } = await import(
  "../src/reports/library/ReportActivity.tsx"
);
const { FindReports, ReportTableLoading } = await import(
  "../src/reports/library/ReportList.tsx"
);

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = () => {
  let n = 100;
  return () => uuid(n++);
};
const nothing = () => {};

const backlogRow: ViewRow = {
  kind: "backlog",
  view: {
    id: uuid(1),
    name: "Line 3",
    revision: 1,
    settings: {
      filters: { ...openingBacklogView.filters, location: uuid(9) },
      measure: "count",
      presentation: "table",
      sort: openingBacklogView.sort,
      columns: openingBacklogView.columns,
    },
  },
};
const pmRow: ViewRow = {
  kind: "pm_compliance",
  view: {
    id: uuid(2),
    name: "Last month",
    revision: 1,
    settings: openingPmComplianceView,
  },
};

const person = (
  id: number,
  name: string,
  over: Partial<SitePerson> = {},
): SitePerson => ({
  id: uuid(id),
  name,
  roles: ["Technician"],
  active: true,
  ...over,
});

describe("saved Backlog and PM compliance views", () => {
  it("lists both kinds by name and says what each one is", () => {
    assert.ok(backlogRow.kind === "backlog" && pmRow.kind === "pm_compliance");
    const rows = viewRows([backlogRow.view], [pmRow.view]);
    assert.deepEqual(
      rows.map(({ view }) => view.name),
      ["Last month", "Line 3"],
    );
    assert.match(viewMeta(backlogRow), /^Backlog · .+ · 1 filter$/);
    assert.match(viewMeta(pmRow), /^PM compliance · Headline · Last 30 days$/);
  });

  it("refuses a used name only within its own kind", () => {
    const rows = [backlogRow, pmRow];
    assert.equal(viewNameTaken(rows, "backlog", " line 3 "), true);
    assert.equal(viewNameTaken(rows, "pm_compliance", "Line 3"), false);
    assert.equal(viewNameTaken(rows, "backlog", "Line 3", uuid(1)), false);
  });

  it("finds the linked pin and not a copy", () => {
    assert.ok(backlogRow.kind === "backlog");
    const pin = {
      id: uuid(5),
      kind: "backlog",
      view_id: uuid(1),
      state: "available",
      name: "Line 3",
      settings: backlogRow.view.settings,
    } as const;
    assert.equal(
      linkedPinOf([{ ...pin, link: "copy" }], backlogRow),
      undefined,
    );
    assert.equal(
      linkedPinOf([{ ...pin, link: "linked" }], backlogRow)?.id,
      uuid(5),
    );
    assert.equal(linkedPinOf([{ ...pin, link: "linked" }], pmRow), undefined);
  });
});

it("reads typed tags once each and says why it can't keep some", () => {
  assert.deepEqual(readTags(" weekly, Weekly,, line 3 "), {
    tags: ["weekly", "line 3"],
  });
  assert.deepEqual(readTags("x".repeat(41)), { problem: "too_long" });
  assert.deepEqual(
    readTags(Array.from({ length: 21 }, (_, n) => `t${n}`).join(",")),
    { problem: "too_many" },
  );
});

describe("who a report can be given to", () => {
  it("leaves out guests, people who left and those who can't read records", () => {
    const people = [
      person(1, "Sam Field"),
      person(2, "Ada Stone"),
      person(3, "Lee Gone", { active: false }),
      person(4, "Guest One", { guest: true, roles: [] }),
      person(5, "Ray Quest", { roles: ["Requester"] }),
    ];
    assert.deepEqual(
      peopleToChoose(people, [uuid(1)]).map(({ name }) => name),
      ["Ada Stone"],
    );
  });

  it("offers the site, reading roles and crews in use", () => {
    const crew = {
      id: uuid(7),
      site_id: uuid(8),
      name: "Days",
      shift_id: null,
      member_ids: [],
      archived_at: null,
      version: 1,
    };
    const keys = audienceOptions([
      crew,
      { ...crew, id: uuid(6), archived_at: "2026-12-01T00:00:00.000Z" },
    ]).map(({ key }) => key);
    assert.equal(keys[0], "site");
    assert.ok(keys.includes("role:Technician"));
    assert.ok(!keys.includes("role:Requester"));
    assert.deepEqual(
      keys.filter((key) => key.startsWith("crew:")),
      [`crew:${uuid(7)}`],
    );
  });
});

describe("deleting a report", () => {
  const link: ReportDependent = {
    kind: "link",
    id: uuid(1),
    name: "Weekly pack",
    actions: ["leave", "replace", "copy", "remove"],
  };
  const pin: ReportDependent = {
    kind: "pin",
    id: uuid(2),
    name: "Open work",
    revision: 4,
    actions: ["leave", "replace", "copy"],
  };
  const draft = (over: Partial<DependentDraft>): DependentDraft => ({
    action: "leave",
    report: "",
    chart: "",
    name: "",
    ...over,
  });
  const chosen = (first: DependentDraft, second?: DependentDraft) =>
    trashChoices([link, pin], {
      [dependentKey(link)]: first,
      ...(second && { [dependentKey(pin)]: second }),
    });

  it("waits for a whole choice for every dependent", () => {
    assert.equal(chosen(draft({})), null);
    assert.equal(chosen(draft({ action: "replace" }), draft({})), null);
    assert.equal(
      chosen(draft({}), draft({ action: "replace", report: uuid(3) })),
      null,
    );
    assert.equal(chosen(draft({}), draft({ action: "remove" })), null);
    assert.deepEqual(trashChoices([], {}), []);
  });

  it("sends a pin's revision and chart, and a trimmed copy name", () => {
    assert.deepEqual(
      chosen(
        draft({ action: "copy", name: " Pack copy " }),
        draft({ action: "replace", report: uuid(3), chart: uuid(4) }),
      ),
      [
        { kind: "link", id: uuid(1), action: "copy", name: "Pack copy" },
        {
          kind: "pin",
          id: uuid(2),
          action: "replace",
          revision: 4,
          report: uuid(3),
          chart: uuid(4),
        },
      ],
    );
  });
});

it("makes starter reports Hum can save and keep as templates", () => {
  for (const id of starterIds) {
    const { name, definition } = starterReport(id, ids());
    assert.ok(name.length > 0);
    assert.deepEqual(parseReportDefinition(definition), definition);
    assert.deepEqual(reportTemplateOf(definition, ids()).choose, []);
  }
});

it("counts exactly the combined cards a template leaves out", () => {
  const { definition } = starterReport("backlog_priority", ids());
  const kept = newCombination(uuid(1));
  const combined = [kept, groupBy(newCombination(uuid(2)), uuid(3))];
  const report = { ...definition, combined };
  assert.equal(templateLeavesOut(report), 1);
  assert.equal(
    reportTemplateOf(report, ids()).combined?.length,
    combined.length - templateLeavesOut(report),
  );
  assert.equal(templateLeavesOut(definition), 0);
});

it("warns before a snapshot or template that leaves combined cards out", () => {
  const words = (from: string, count: number) =>
    renderToStaticMarkup(createElement(CombinedLeftOut, { from, count }));
  assert.match(words("snapshot", 1), /won’t include 1 card under Combined/);
  assert.match(words("template", 2), /leave out 2 cards under Combined/);
  assert.equal(words("snapshot", 0), "");
});

it("says what a version changed", () => {
  assert.equal(versionChangesText({ changes: null }), "First version");
  assert.equal(
    versionChangesText({
      changes: {
        renamed_from: "Old name",
        rearranged: false,
        charts: [
          { id: uuid(1), title: null, change: "added" },
          { id: uuid(2), title: null, change: "added" },
        ],
        dates_changed: true,
      },
    }),
    "Renamed from “Old name” · 2 charts added · Period changed",
  );
});

it("names every kind of report activity differently", () => {
  const names = reportActivityEvents.map(activityEventText);
  assert.equal(new Set(names).size, reportActivityEvents.length);
});

it("lists a person or report once, by name", () => {
  assert.deepEqual(
    namedOnce([
      { id: "2", name: "Sam Field" },
      { id: "1", name: "Ada Stone" },
      { id: "2", name: "Sam Before" },
    ]),
    [
      { id: "1", name: "Ada Stone" },
      { id: "2", name: "Sam Field" },
    ],
  );
});

it("names a copy within the length Hum saves", () => {
  assert.equal(copyName("Weekly pack"), "Copy of Weekly pack");
  assert.equal(copyName("x".repeat(MAX_REPORT_NAME)).length, MAX_REPORT_NAME);
});

it("explains a refusal by what the person can do", () => {
  assert.equal(
    libraryErrorText("backlog_view_name_taken"),
    libraryErrorText("name_taken"),
  );
  assert.equal(
    libraryErrorText("pm_compliance_view_changed"),
    libraryErrorText("changed"),
  );
  assert.notEqual(
    libraryErrorText("owner_active"),
    libraryErrorText("server_error"),
  );
});

it("answers with the first refusal when two reads go together", async () => {
  assert.deepEqual(
    await both<number, string>(
      Promise.resolve({ ok: true, value: 1 }),
      Promise.resolve({ ok: false, error: { error: "not_found" } }),
    ),
    { ok: false, error: { error: "not_found" } },
  );
});

describe("the library on screen", () => {
  const library = (over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(ReportLibrary, {
        siteId: uuid(1),
        siteName: "Example Bottling",
        timeZone: "America/Chicago",
        personId: uuid(2),
        admin: false,
        online: true,
        onSignedOut: nothing,
        onClose: nothing,
        current: null,
        onOpenBacklogView: nothing,
        onOpenPmView: nothing,
        onOpenReport: nothing,
        onStartReport: nothing,
        onOpenDraft: nothing,
        onOpenSnapshot: nothing,
        ...over,
      }),
    );

  it("names itself and its site, and offers new owners to Admins only", () => {
    const html = library();
    assert.match(html, /<dialog[^>]*aria-labelledby="rl-title"/);
    assert.match(html, /<h2[^>]*id="rl-title"[^>]*>Views and reports</);
    assert.match(html, /Example Bottling/);
    assert.doesNotMatch(library({ tab: "reports" }), /without an owner/);
    assert.match(
      library({ tab: "reports", admin: true }),
      /Reports without an owner/,
    );
  });

  it("says there is no connection instead of an empty list", () => {
    const html = library({ online: false });
    assert.match(html, /No connection/);
    assert.doesNotMatch(html, /No saved views yet/);
  });

  it("offers report activity to Admins only", () => {
    assert.doesNotMatch(library({ tab: "reports" }), /Report activity/);
    assert.match(library({ tab: "reports", admin: true }), /Report activity/);
  });

  it("lists who changed what by site day, and withholds a hidden name", () => {
    const by = { person_id: uuid(2), name: "Sam Field" };
    const entries: ReportActivityEntry[] = [
      {
        id: "3",
        at: "2026-12-20T04:30:00.000Z",
        by,
        report: { report_id: uuid(5), name: "Weekly pack" },
        event: "access_changed",
        who: { kind: "crew", crew_id: uuid(7), name: "Days" },
        was: "viewer",
        now: "editor",
      },
      {
        id: "2",
        at: "2026-12-19T15:00:00.000Z",
        by: null,
        report: { report_id: uuid(6), name: null },
        event: "changed",
      },
    ];
    const html = renderToStaticMarkup(
      createElement(ActivityList, {
        entries,
        timeZone: "America/Chicago",
        narrowed: false,
      }),
    );
    assert.match(html, /Crew: Days: Can view to Can edit/);
    assert.match(html, /A report you can’t open/);
    assert.match(html, /Person not recorded/);
    assert.doesNotMatch(html, new RegExp(uuid(6)));
    assert.equal(html.match(/<h4/g)?.length, 1);
    const none = renderToStaticMarkup(
      createElement(ActivityList, {
        entries: [],
        timeZone: "America/Chicago",
        narrowed: true,
      }),
    );
    assert.match(none, /No activity matches these filters/);
  });

  it("previews folder access with no change, then confirms each grant", () => {
    const people: ReportRightsPerson[] = [
      {
        person_id: uuid(3),
        name: "Ada Stone",
        access: null,
        group_access: null,
        blocked: false,
        in_folder: true,
      },
    ];
    const rights = (over: Record<string, unknown>) =>
      renderToStaticMarkup(
        createElement(FolderRights, {
          people,
          choices: [],
          moved: false,
          disabled: false,
          onChoices: nothing,
          onConfirm: nothing,
          ...over,
        }),
      );
    assert.doesNotMatch(rights({}), /Gains access|Loses access|>Confirm</);
    const choices = [{ person_id: uuid(3), access: "viewer" }];
    const before = rights({ choices });
    assert.match(before, /Gains access: Ada Stone: Can view/);
    assert.doesNotMatch(before, />Confirm</);
    assert.match(rights({ choices, moved: true }), />Confirm</);
  });

  it("shows how each reader got access and who is kept out", () => {
    const html = renderToStaticMarkup(
      createElement(SharingList, {
        shared: {
          audiences: [
            { audience: { kind: "site" }, name: null, access: "viewer" },
          ],
          blocks: [{ person_id: uuid(4), name: "Lee Park" }],
          readers: [
            {
              person_id: uuid(3),
              name: "Ada Stone",
              access: "viewer",
              through: [{ audience: { kind: "site" }, access: "viewer" }],
            },
          ],
        },
        grants: [],
        people: [person(3, "Ada Stone"), person(4, "Lee Park")],
        crews: [],
        ownerId: uuid(2),
        disabled: false,
        onGrant: nothing,
        onRevoke: nothing,
        onShare: nothing,
        onUnshare: nothing,
        onBlock: nothing,
        onUnblock: nothing,
      }),
    );
    assert.match(html, /Can view · Everyone at this site/);
    assert.match(html, /aria-label="Allow Lee Park again"/);
    assert.doesNotMatch(html, /<option[^>]*>Lee Park</);
  });

  it("puts reports opened lately first and leaves out ones never opened", () => {
    const item = (id: number, name: string, opened_at: string | null) => ({
      report_id: uuid(id),
      name,
      access: "owner",
      owner: { person_id: uuid(2), name: "Sam Field" },
      favorite: false,
      tags: [],
      opened_at,
      folder_ids: [],
    });
    const html = renderToStaticMarkup(
      createElement(FindReports, {
        library: {
          reports: [
            item(3, "Never opened", null),
            item(4, "Opened lately", "2026-12-20T10:00:00.000Z"),
          ],
          folders: [],
        },
        onOpen: nothing,
        onDetails: nothing,
        onTemplates: nothing,
      }),
    );
    const [, recent = ""] =
      /Recently opened<\/th>([\s\S]*?)<th[^>]*>All reports/.exec(html) ?? [];
    assert.match(recent, /Opened lately/);
    assert.doesNotMatch(recent, /Never opened/);
  });

  describe("the Reports tab's table", () => {
    const report = {
      report_id: uuid(3),
      name: "Weekly review",
      access: "view",
      owner: { person_id: uuid(2), name: "Sam Field" },
      favorite: true,
      tags: ["Pumps", "Weekly"],
      opened_at: null,
      folder_ids: [uuid(8)],
    };
    const folder = {
      id: uuid(8),
      name: "Line 3",
      access: "owner",
      owner: { person_id: uuid(1), name: "Lee Park" },
    };
    const table = (reports: object[], loading = false) =>
      renderToStaticMarkup(
        loading
          ? createElement(ReportTableLoading)
          : createElement(FindReports, {
              library: { reports, folders: [folder] },
              onOpen: nothing,
              onDetails: nothing,
              onTemplates: nothing,
            }),
      );
    const words = (html: string) =>
      html
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    it("names a report, its owner, folder and tags, then what else can be done", () => {
      const html = table([report]);
      const [, head = ""] = /<thead>([\s\S]*?)<\/thead>/.exec(html) ?? [];
      assert.equal(words(head), "Name Owner Folder Tags More");
      const cells = [...html.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];
      assert.deepEqual(
        cells.slice(0, 3).map(([, cell = ""]) => words(cell)),
        ["Sam Field", "Line 3", "Pumps, Weekly"],
      );
      assert.match(html, /<button[^>]*class="rl-name"/);
      assert.match(html, /aria-label="Manage Weekly review"/);
    });

    it("marks a favorite beside its name and says it in words", () => {
      const name = (html: string) =>
        words(
          /<button[^>]*class="rl-name"[^>]*>([\s\S]*?)<\/button>/.exec(
            html,
          )?.[1] ?? "",
        );
      assert.equal(name(table([report])), "Weekly review Favorite");
      assert.equal(
        name(table([{ ...report, favorite: false }])),
        "Weekly review",
      );
    });

    it("says whose a report is under its name when the columns leave", () => {
      const under = (access: string) =>
        words(
          /<small class="rl-under-owner">([\s\S]*?)<\/small>/.exec(
            table([{ ...report, access }]),
          )?.[1] ?? "",
        );
      assert.match(under("view"), /^From Sam Field · Line 3/);
      assert.match(under("owner"), /^Yours · Line 3/);
    });

    it("keeps every filter in one row, and Clear filters only while one is on", () => {
      const html = table([report]);
      for (const label of ["Search reports", "Whose reports", "Tag", "Folder"])
        assert.match(html, new RegExp(`aria-label="${label}"`));
      assert.match(html, /aria-pressed="false"[^>]*>Favorites only</);
      assert.doesNotMatch(html, /Clear filters/);
    });

    it("offers a template when there is no report yet", () => {
      const html = table([]);
      assert.match(html, /Choose a template to start your first report\./);
      assert.match(html, /<button[^>]*>Open templates<\/button>/);
      assert.doesNotMatch(html, /<table/);
    });

    it("loads as its own header over still rows", () => {
      const html = table([], true);
      assert.match(html, /role="status"[^>]*>Loading/);
      assert.match(html, /<thead>[\s\S]*Owner[\s\S]*<\/thead>/);
      assert.equal(html.match(/hum-skeleton/g)?.length, 5);
    });

    it("follows the width table", () => {
      const rules = cssRules(
        readFileSync(
          new URL("reports/library/report-library.css", src),
          "utf8",
        ),
      );
      const value = (selector: string, property: string, within: string) =>
        rules
          .filter(
            (rule) =>
              rule.selectors.includes(selector) &&
              rule.within.join() === within,
          )
          .flatMap((rule) => rule.declarations)
          .findLast(([name]) => name === property)?.[1];
      const phone = "@media (width < 768px)";
      const narrow = "@container rl-body (width < 720px)";
      assert.equal(value(".rl-dialog", "width", ""), "880px");
      assert.equal(value(".rl-dialog", "--rl-row", ""), "40px");
      assert.equal(value(".rl-dialog", "--rl-row", phone), "44px");
      assert.equal(value(".rl-dialog", "width", phone), "100vw");
      assert.equal(value(".rl-table .rl-col-tags", "display", narrow), "none");
      assert.equal(
        value(".rl-table .rl-under-tags", "display", narrow),
        "block",
      );
      assert.equal(
        value(".rl-table .rl-under-owner", "display", phone),
        "block",
      );
      for (const column of [".rl-col-owner", ".rl-col-folder"])
        assert.ok(
          rules.some(
            ({ selectors, within, declarations }) =>
              within.join() === phone &&
              selectors.some((each) => each.includes(column)) &&
              declarations.some(
                ([name, set]) => name === "display" && set === "none",
              ),
          ),
          `${column} leaves below 768px`,
        );
    });
  });

  it("takes every word from the catalog", () => {
    const text = inLocale("pseudo", () => library({ siteName: "1" }))
      .replace(/<[^>]*>/g, " ")
      .replace(/&[^;]+;/g, " ");
    assert.deepEqual(untranslatedWords(text), []);
  });
});

it("keeps the reference design and sample data out of the library", () => {
  const folder = new URL("reports/library/", src);
  for (const file of readdirSync(folder)) {
    const text = readFileSync(new URL(file, folder), "utf8");
    assert.doesNotMatch(text, /m5-ref|localStorage/, file);
  }
});
