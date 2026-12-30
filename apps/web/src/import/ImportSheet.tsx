import { t } from "@hum/i18n/web";
import {
  type ImportCounts,
  type ImportKind,
  type ImportMissing,
  type ImportOutcome,
  importTotal,
} from "@hum/session";
import { type ReactNode, useState } from "react";
import { saveFile } from "../audit/useAuditExport.ts";
import {
  importFieldName,
  importWhy,
  missingWhy,
  importCopy as words,
} from "../import-copy.ts";
import { errorRows, type Filter, importFileName } from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
import { QuickView } from "../shell/QuickView.tsx";
import { ImportFilters, OnImport } from "./ImportParts.tsx";
import type { GridColumn } from "./RecordGrid.tsx";

const PAGE = 50;

/** Every list but `All` says why, so its column is wide. `New` has nothing to say but for people. */
export const saysWhy = (filter: Filter, kind: ImportKind): boolean =>
  filter !== "all" && (filter !== "new" || kind === "person");

const whyWidth = (compact: boolean) => (compact ? 380 : 492);

/** The row's number and what its record does on import: the first columns of every sheet. */
export function firstColumns(
  kind: ImportKind,
  filter: Filter,
  compact: boolean,
  line: (at: number) => {
    row: string;
    /** Null before Hum has checked, and on a record's later rows. */
    outcome: ImportOutcome | null;
  },
): GridColumn[] {
  const why = saysWhy(filter, kind);
  return [
    {
      key: "row",
      width: 56,
      pinned: "always",
      className: "is-count",
      head: t("web.import.row"),
      cell: (at) => line(at).row,
      title: (at) => line(at).row,
    },
    {
      key: "on-import",
      width: why ? whyWidth(compact) : 112,
      pinned: "always",
      className: why ? "is-why" : undefined,
      head: t("web.import.onImport"),
      cell: (at) => {
        const { outcome } = line(at);
        if (!outcome) return null;
        const result = <OnImport outcome={outcome} kind={kind} why={why} />;
        // Keep the virtual sheet's 40px rows even for a long comparison.
        if (!why || outcome.reason?.code !== "edited") return result;
        return (
          <QuickView
            label={t("web.import.onImport")}
            tabIndex={-1}
            trigger={
              <>
                {result}
                <Icon id="chevron-down" size={14} />
              </>
            }
          >
            {() => <div>{importWhy(outcome, kind)}</div>}
          </QuickView>
        );
      },
      title: (at) => {
        const { outcome } = line(at);
        return why && outcome ? importWhy(outcome, kind) : undefined;
      },
    },
  ];
}

/** `Not in this file` has no row or cells to show, so its sheet holds Hum's own values. */
export function missingColumns(
  kind: ImportKind,
  missing: readonly ImportMissing[],
  compact: boolean,
): GridColumn[] {
  const column = (
    key: string,
    width: number,
    head: string,
    value: (record: ImportMissing) => string,
    more?: Partial<GridColumn>,
  ): GridColumn => {
    const of = (at: number) => {
      const record = missing[at];
      return record ? value(record) : "";
    };
    return { key, width, head, cell: of, title: of, ...more };
  };
  return [
    column(
      "on-import",
      whyWidth(compact),
      t("web.import.onImport"),
      missingWhy,
      {
        pinned: "always",
        className: "is-why",
      },
    ),
    column(
      "source",
      168,
      importFieldName("source_id", kind),
      (record) => record.source_id,
      { pinned: "wide", className: "is-file" },
    ),
    column("name", 280, importFieldName("name", kind), (record) => record.name),
    column("code", 168, t("web.import.code"), (record) => record.code, {
      className: "is-file",
    }),
  ];
}

/** The sheet's foot: which records show, how many, and what else can be done with them. */
export function SheetFoot({
  counts,
  missing,
  filter,
  onFilter,
  shown,
  only,
  children,
}: {
  counts: ImportCounts | null;
  missing: number;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  /** What stands in for the filters until Hum has checked. */
  shown: string;
  /** How many show, where that isn't the whole filter. */
  only?: number;
  children?: ReactNode;
}) {
  return (
    <footer ref={liftToast} className="import-foot">
      {counts ? (
        <ImportFilters
          counts={counts}
          missing={missing}
          filter={filter}
          onFilter={onFilter}
          narrow={false}
        />
      ) : null}
      <p role="status">
        {!counts
          ? shown
          : filter === "missing"
            ? words.shownMissing(missing)
            : t("web.import.shown", {
                shown: words.number(
                  only ??
                    (filter === "all" ? importTotal(counts) : counts[filter]),
                ),
                total: words.number(importTotal(counts)),
              })}
      </p>
      {children}
    </footer>
  );
}

export function DownloadErrors({
  kind,
  file,
  headers,
  sources,
  errors,
}: {
  kind: ImportKind;
  file: string;
  headers: readonly string[];
  sources?: Parameters<typeof errorRows>[3];
  errors: Parameters<typeof errorRows>[2];
}) {
  if (errors.length === 0) return null;
  const named = file.toLowerCase().endsWith(".csv") ? file : `${file}.csv`;
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={() =>
        saveFile({
          name: importFileName(t("web.import.errorFile", { file: named })),
          blob: new Blob([errorRows(kind, headers, errors, sources)], {
            type: "text/csv;charset=utf-8",
          }),
        })
      }
    >
      <Icon id="download" size={14} />
      {t("web.import.downloadErrors")}
    </button>
  );
}

/** Where there is no room for the sheet: its records, one under another. */
export function RecordList<T extends ImportOutcome>({
  kind,
  filter,
  outcomes,
  code,
  lead,
}: {
  kind: ImportKind;
  filter: Filter;
  outcomes: readonly T[];
  /** The record's code in Hum, once it has one. */
  code?: (outcome: T) => ReactNode;
  /** What stands before the record. */
  lead?: (outcome: T) => ReactNode;
}) {
  const records = outcomes.filter(
    ({ result }) => filter === "all" || result === filter,
  );
  const { shown, more } = usePages(records.length);
  if (records.length === 0)
    return <p className="import-none">{t(`web.import.none.${filter}`)}</p>;
  return (
    <>
      <ul className="import-list">
        {records.slice(0, shown).map((outcome) => (
          <li
            key={JSON.stringify([outcome.origins, outcome.rows])}
            className={lead && "has-lead"}
          >
            {lead ? <div className="import-lead">{lead(outcome)}</div> : null}
            {outcome.origins ? (
              <span className="import-file">
                {outcome.origins
                  .map((o) => `${o.source} · ${o.row}`)
                  .join(", ")}
              </span>
            ) : null}
            <span className="import-list-name">
              {outcome.name ||
                t("web.import.ref.row", {
                  row: words.number(outcome.rows[0] ?? 0),
                })}
            </span>
            {outcome.source_id ? (
              <span className="import-file">
                <span className="sr-only">
                  {importFieldName(
                    kind === "person" ? "email" : "source_id",
                    kind,
                  )}{" "}
                </span>
                {outcome.source_id}
              </span>
            ) : null}
            {outcome.rate ? (
              <span>{t("web.import.people.rate", { rate: outcome.rate })}</span>
            ) : null}
            {code?.(outcome)}
            <OnImport
              outcome={outcome}
              kind={kind}
              why={saysWhy(filter, kind)}
            />
          </li>
        ))}
      </ul>
      {more}
    </>
  );
}

/** `Not in this file` where there is no room for the sheet. */
export function MissingList({
  kind,
  missing,
}: {
  kind: ImportKind;
  missing: readonly ImportMissing[];
}) {
  const { shown, more } = usePages(missing.length);
  if (missing.length === 0)
    return <p className="import-none">{t("web.import.none.missing")}</p>;
  return (
    <>
      <ul className="import-list">
        {missing.slice(0, shown).map((record) => (
          <li key={record.id}>
            <span className="import-list-name">{record.name}</span>
            <OldNumber kind={kind} value={record.source_id} />
            <span className="import-file">
              {t("web.import.code")} {record.code}
            </span>
            <span>{missingWhy(record)}</span>
          </li>
        ))}
      </ul>
      {more}
    </>
  );
}

function OldNumber({ kind, value }: { kind: ImportKind; value: string }) {
  return (
    <span className="import-file">
      <span className="sr-only">{importFieldName("source_id", kind)} </span>
      {value}
    </span>
  );
}

/** How many of a long list show, and the button for the next of them. */
function usePages(length: number) {
  const [shown, setShown] = useState(PAGE);
  const next = Math.min(PAGE, length - shown);
  return {
    shown,
    more:
      next > 0 ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setShown(shown + PAGE)}
        >
          {words.showMore(next)}
        </button>
      ) : null,
  };
}
