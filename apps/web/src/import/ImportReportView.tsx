import { t } from "@hum/i18n/web";
import {
  type ImportBatchOutcome,
  type ImportReport,
  importTotal,
} from "@hum/session";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import { importFieldName, importCopy as words } from "../import-copy.ts";
import type { Filter } from "../import-model.ts";
import { ImportCountsTable, ImportFilters } from "./ImportParts.tsx";
import {
  DownloadErrors,
  firstColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";

/** What one import did: the preview's own counts and lists, as they went in. */
export function ImportReportView({
  report,
  siteName,
  when,
  undo,
  compact,
  narrow,
  heading,
  onNext,
}: {
  report: ImportReport;
  siteName: string;
  when: (iso: string) => string;
  /** `Undo Import 1`, or what stands in its place. */
  undo: ReactNode;
  compact: boolean;
  narrow: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onNext: () => void;
}) {
  const { kind, counts, headers, outcomes, undone, kept } = report;
  const stayed = new Set(kept.map(({ id }) => id));
  const [tab, setTab] = useState<"whole" | "sheet">("whole");
  const [filter, setFilter] = useState<Filter>("all");
  const lines = outcomes.filter(
    ({ result }) => filter === "all" || result === filter,
  );
  const records = useRef<HTMLElement>(null);
  const open = (next: Filter) => {
    setFilter(next);
    setTab("sheet");
    records.current?.focus();
  };
  const text = (
    key: string,
    width: number,
    head: string,
    value: (outcome: ImportBatchOutcome) => string | null,
    className?: string,
  ): GridColumn => {
    const of = (at: number) => {
      const outcome = lines[at];
      return (outcome && value(outcome)) ?? "";
    };
    return { key, width, head, className, cell: of, title: of };
  };
  const columns: GridColumn[] = [
    ...firstColumns(kind, filter, compact, (at) => ({
      row: lines[at]?.rows.map(words.number).join(", ") ?? "",
      outcome: lines[at] ?? null,
    })),
    {
      ...text(
        "source",
        168,
        importFieldName("source_id", kind),
        (o) => o.source_id,
        "is-file",
      ),
      pinned: "wide",
    },
    text("name", 280, importFieldName("name", kind), (o) => o.name),
    text(
      "code",
      168,
      t("web.import.code"),
      // What the undo removed has no code in Hum any more.
      (o) =>
        undone && o.result === "new" && !stayed.has(o.record_id ?? "")
          ? null
          : o.code,
      "is-file",
    ),
    text("parent", 240, importFieldName("parent", kind), (o) => o.parent),
    ...(kind === "asset"
      ? [
          text(
            "location",
            240,
            importFieldName("location", kind),
            (o) => o.location,
          ),
        ]
      : []),
  ];
  const next = (
    <button type="button" className="hum-btn hum-btn--primary" onClick={onNext}>
      {t("web.import.nextFile")}
    </button>
  );
  const download = (
    <DownloadErrors
      kind={kind}
      file={report.file_name}
      headers={headers}
      errors={outcomes.flatMap((outcome) =>
        outcome.result === "error"
          ? [{ outcome, cells: outcome.cells ?? [] }]
          : [],
      )}
    />
  );
  const whole = (
    <div className="import-whole">
      <h1 ref={heading} tabIndex={-1} className="import-state">
        {t(undone ? "web.import.undo.done" : "web.import.done", {
          name: words.batch(report.number),
        })}
      </h1>
      {undone ? (
        <p className="import-by">
          {t("web.import.undo.by", { who: undone.by, when: when(undone.at) })}
        </p>
      ) : null}
      {undone && kept.length === 0 ? (
        <p>{t("web.import.undo.gone", { site: siteName })}</p>
      ) : null}
      {kept.length > 0 ? (
        <section className="form-panel">
          <h2>{t("web.import.undo.kept", { site: siteName })}</h2>
          <ul className="import-kept">
            {kept.map(({ id, code, name, reason }) => (
              <li key={id}>
                <span className="import-file">{code}</span>
                <span className="import-list-name">{name}</span>
                <span className="import-by">
                  {t(`web.import.undo.why.${reason}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="import-by">
        {t(undone ? "web.import.undo.importedBy" : "web.import.by", {
          who: report.created_by,
          when: when(report.created_at),
        })}
      </p>
      <ImportCountsTable
        kind={kind}
        file={report.file_name}
        counts={counts}
        records=""
        narrow={narrow}
        onOpen={open}
      />
      <p>{words.sum(counts, importTotal(counts))}</p>
      <div className="import-actions">
        {download}
        {undo}
      </div>
    </div>
  );
  if (narrow)
    return (
      <div className="import-narrow">
        {whole}
        <section
          ref={records}
          tabIndex={-1}
          className="import-records"
          aria-label={t("web.import.records")}
        >
          <ImportFilters
            counts={counts}
            filter={filter}
            onFilter={setFilter}
            narrow
          />
          <RecordList
            key={filter}
            kind={kind}
            filter={filter}
            outcomes={outcomes}
          />
        </section>
        <div className="import-narrow-foot">{next}</div>
      </div>
    );
  return (
    <Tabs
      className="import-work"
      selectedKey={tab}
      onSelectionChange={(key) => setTab(key === "sheet" ? "sheet" : "whole")}
    >
      <div className="import-bar">
        <TabList aria-label={words.batch(report.number)}>
          <Tab id="whole">{t("web.import.wholeTab")}</Tab>
          <Tab id="sheet">{t(`web.import.kind.${kind}`)}</Tab>
        </TabList>
        <div className="import-bar-actions">{next}</div>
      </div>
      <TabPanel id="whole" className="import-panel">
        {whole}
      </TabPanel>
      <TabPanel id="sheet" className="import-panel is-grid">
        <RecordGrid
          key={filter}
          label={t(`web.import.kind.${kind}`)}
          columns={columns}
          lines={lines.length}
          empty={t(`web.import.none.${filter}`)}
        />
        <SheetFoot
          counts={counts}
          filter={filter}
          onFilter={setFilter}
          shown=""
        >
          {filter === "error" ? download : null}
        </SheetFoot>
      </TabPanel>
    </Tabs>
  );
}
