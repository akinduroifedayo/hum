import { t } from "@hum/i18n/web";
import {
  type ImportCounts,
  type ImportKind,
  type ImportOutcome,
  importTotal,
} from "@hum/session";
import { type ReactNode, useState } from "react";
import { saveFile } from "../audit/useAuditExport.ts";
import { importFieldName, importCopy as words } from "../import-copy.ts";
import { errorRows, type Filter, importFileName } from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { ImportFilters, OnImport } from "./ImportParts.tsx";
import type { GridColumn } from "./RecordGrid.tsx";

const PAGE = 50;

/** Every list but `All` and `New` says why, so its column is wide. */
export const saysWhy = (filter: Filter): boolean =>
  filter !== "all" && filter !== "new";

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
  const why = saysWhy(filter);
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
      width: why ? (compact ? 380 : 492) : 112,
      pinned: "always",
      className: why ? "is-why" : undefined,
      head: t("web.import.onImport"),
      cell: (at) => {
        const { outcome } = line(at);
        return outcome ? (
          <OnImport outcome={outcome} kind={kind} why={why} />
        ) : null;
      },
    },
  ];
}

/** The sheet's foot: which records show, how many, and what else can be done with them. */
export function SheetFoot({
  counts,
  filter,
  onFilter,
  shown,
  children,
}: {
  counts: ImportCounts | null;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  /** What stands in for the filters until Hum has checked. */
  shown: string;
  children?: ReactNode;
}) {
  return (
    <footer className="import-foot">
      {counts ? (
        <ImportFilters
          counts={counts}
          filter={filter}
          onFilter={onFilter}
          narrow={false}
        />
      ) : null}
      <p role="status">
        {counts
          ? t("web.import.shown", {
              shown: words.number(
                filter === "all" ? importTotal(counts) : counts[filter],
              ),
              total: words.number(importTotal(counts)),
            })
          : shown}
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
}: {
  kind: ImportKind;
  filter: Filter;
  outcomes: readonly T[];
  /** The record's code in Hum, once it has one. */
  code?: (outcome: T) => ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  const records = outcomes.filter(
    ({ result }) => filter === "all" || result === filter,
  );
  if (records.length === 0)
    return <p className="import-none">{t(`web.import.none.${filter}`)}</p>;
  const more = Math.min(PAGE, records.length - shown);
  return (
    <>
      <ul className="import-list">
        {records.slice(0, shown).map((outcome) => (
          <li key={JSON.stringify([outcome.origins, outcome.rows])}>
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
                  {importFieldName("source_id", kind)}{" "}
                </span>
                {outcome.source_id}
              </span>
            ) : null}
            {code?.(outcome)}
            <OnImport outcome={outcome} kind={kind} why={saysWhy(filter)} />
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setShown(shown + PAGE)}
        >
          {words.showMore(more)}
        </button>
      ) : null}
    </>
  );
}
