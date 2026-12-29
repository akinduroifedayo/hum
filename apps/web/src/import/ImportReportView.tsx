import { t } from "@hum/i18n/web";
import {
  countImport,
  type ImportAskRead,
  type ImportBatchOutcome,
  type ImportKept,
  type ImportKind,
  type ImportReport,
  importKinds,
  importTotal,
} from "@hum/session";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import { type AnswerTarget, summaryWords } from "../import-ask-model.ts";
import { importFieldName, importCopy as words } from "../import-copy.ts";
import type { Filter } from "../import-model.ts";
import { newPeople } from "../import-people.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { SkeletonLines, TryAgain } from "../shell/States.tsx";
import { AnswerLines } from "./ImportAskPanel.tsx";
import { FilesPanel } from "./ImportFiles.tsx";
import {
  ImportCountsTable,
  ImportFilters,
  KeptList,
  RefreshUndo,
} from "./ImportParts.tsx";
import {
  DownloadErrors,
  firstColumns,
  MissingList,
  missingColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";

const NEXT_PAGE = 10;

/** The PMs a person has to approve text for and switch on, each a link to it. */
function NextPms({
  pms,
  onOpenPm,
}: {
  pms: readonly ImportBatchOutcome[];
  onOpenPm?: (id: string) => void;
}) {
  const [shown, setShown] = useState(NEXT_PAGE);
  if (pms.length === 0) return null;
  const more = Math.min(NEXT_PAGE, pms.length - shown);
  return (
    <>
      <p>{words.nextPms(pms.length)}</p>
      <ul className="import-kept">
        {pms.slice(0, shown).map(({ record_id, code, name, parent }) => (
          <li key={record_id}>
            <span className="import-file">{code}</span>
            {record_id && onOpenPm ? (
              <button
                type="button"
                className="ai-text-button"
                onClick={() => onOpenPm(record_id)}
              >
                {name}
              </button>
            ) : (
              <span className="import-list-name">{name}</span>
            )}
            <span className="import-by">{parent}</span>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setShown(shown + NEXT_PAGE)}
        >
          {words.showMore(more)}
        </button>
      ) : null}
    </>
  );
}
/** People and parts an undo keeps stay where they were. The rest is hidden. */
const staysInUse = ({ reason, kind }: ImportKept) =>
  reason === "invited" || kind === "person" || kind === "part";

export interface ReportSummary {
  /** Null while the AI is asked. */
  read: ImportAskRead | null;
  provider: string;
  online: boolean;
  onAgain: () => void;
}

/** The summary of an import that just ran here. The counts under it need no AI, so without one they stand alone. */
function SummaryPanel({
  report,
  summary: { read, provider, online, onAgain },
  onFollow,
}: {
  report: ImportReport;
  summary: ReportSummary;
  onFollow: (target: AnswerTarget) => void;
}) {
  const failed = read?.outcome === "try_again" || read?.outcome === "changed";
  if (read && read.outcome !== "answered" && !failed) return null;
  const words =
    read?.outcome === "answered"
      ? summaryWords(
          read.facts,
          report.outcomes,
          report.sources ? null : report.kind,
        )
      : null;
  return (
    <section className="form-panel import-summary" aria-busy={!read}>
      <div className="form-panel-head">
        <h2>{t("web.import.summary.title")}</h2>
        {words ? (
          <p>
            <AiMark>{t("web.import.ai.mark")}</AiMark>{" "}
            {t("web.import.summary.by")}
          </p>
        ) : null}
      </div>
      {words ? (
        <>
          <p>{words.sentences.join(" ")}</p>
          <AnswerLines lines={words.lines} onFollow={onFollow} />
        </>
      ) : failed ? (
        <>
          <p role="status">{t("web.import.ask.failed")}</p>
          <TryAgain onClick={onAgain} disabled={!online} />
        </>
      ) : (
        <SkeletonLines
          rows={2}
          label={t("web.import.summary.waiting", { provider })}
        />
      )}
    </section>
  );
}

/** What one import did: the preview's own counts and lists, as they went in. */
export function ImportReportView({
  report,
  summary = null,
  siteName,
  when,
  undo,
  compact,
  narrow,
  heading,
  onNext,
  onOpenPart,
  onOpenPeople,
  onOpenPm,
}: {
  report: ImportReport;
  /** Null for an import opened later, one that was undone, and with the AI off. */
  summary?: ReportSummary | null;
  siteName: string;
  when: (iso: string) => string;
  /** `Undo Import 1`, or what stands in its place. */
  undo: ReactNode;
  compact: boolean;
  narrow: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onNext: () => void;
  onOpenPart?: (id: string) => void;
  onOpenPeople?: () => void;
  onOpenPm?: (id: string) => void;
}) {
  const toInvite = newPeople(report.outcomes);
  const newPms = report.outcomes.filter(
    (o) => (o.kind ?? report.kind) === "pm" && o.result === "new",
  );
  const { undone, kept } = report;
  const stayed = new Set(kept.map(({ id }) => id));
  const { headers } = report;
  const kinds = importKinds.filter(
    (k) =>
      (report.sources?.some((s) => s.mapping?.kind === k) ??
        k === report.kind) ||
      // Work orders name people no file lists.
      report.outcomes.some((o) => o.kind === k),
  );
  /** Several files of one kind, which could be from one system or more. */
  const mixed = importKinds.some(
    (k) =>
      (report.sources?.filter((s) => s.mapping?.kind === k).length ?? 0) > 1,
  );
  const [kind, setKind] = useState(report.kind);
  const outcomes = report.outcomes.filter(
    (o) => (report.sources ? o.kind : report.kind) === kind,
  );
  const counts = countImport(outcomes);
  const missing = report.missing.filter((m) => m.kind === kind);
  const groups = kinds.map((k) => ({
    kind: k,
    file:
      report.sources
        ?.filter(
          (s) =>
            s.mapping?.kind === k ||
            report.outcomes.some(
              (o) =>
                o.kind === k &&
                o.origins?.some((at) => at.field && at.source === s.name),
            ),
        )
        .map((s) => s.name)
        .join(", ") ?? report.file_name,
    counts: countImport(
      report.outcomes.filter(
        (o) => (report.sources ? o.kind : report.kind) === k,
      ),
    ),
  }));
  const [tab, setTab] = useState<"whole" | "sheet">("whole");
  const [filter, setFilter] = useState<Filter>("all");
  const lines = outcomes.filter(
    ({ result }) => filter === "all" || result === filter,
  );
  // What the undo removed has no code in Hum any more.
  const codeOf = (o: ImportBatchOutcome) =>
    undone && o.result === "new" && !stayed.has(o.record_id ?? "")
      ? null
      : o.code;
  const onOpen =
    kind === "part" ? onOpenPart : kind === "pm" ? onOpenPm : undefined;
  const recordLink = (o: ImportBatchOutcome, tabIndex?: -1) => {
    const code = codeOf(o);
    const { record_id } = o;
    if (!code || !record_id || !onOpen) return code;
    return (
      <button
        type="button"
        className="ai-text-button"
        tabIndex={tabIndex}
        onClick={() => onOpen(record_id)}
      >
        {code}
      </button>
    );
  };
  const records = useRef<HTMLElement>(null);
  const open = (next: Filter, k = kind) => {
    setKind(k);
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
  const recordColumns = (): GridColumn[] => [
    ...firstColumns(kind, filter, compact, (at) => ({
      row: lines[at]?.rows.map(words.number).join(", ") ?? "",
      outcome: lines[at] ?? null,
    })),
    ...(kind === "person"
      ? []
      : [
          {
            ...text(
              "source",
              168,
              importFieldName("source_id", kind),
              (o) => o.source_id,
              "is-file",
            ),
            pinned: "wide" as const,
          },
        ]),
    text(
      "file",
      240,
      t("web.import.source"),
      (o) =>
        o.origins?.map((r) => `${r.source} · ${r.row}`).join(", ") ??
        report.file_name,
      "is-file",
    ),
    text("name", 280, importFieldName("name", kind), (o) => o.name),
    ...(kind === "person"
      ? []
      : [
          {
            ...text("code", 168, t("web.import.code"), codeOf, "is-file"),
            ...(onOpen && {
              cell: (at: number) => {
                const outcome = lines[at];
                return outcome ? recordLink(outcome, -1) : null;
              },
            }),
          },
        ]),
    ...(kind === "part" || kind === "person" || kind === "work_order"
      ? []
      : [
          text("parent", 240, importFieldName("parent", kind), (o) => o.parent),
        ]),
    ...(kind === "work_order"
      ? [text("asset", 240, importFieldName("asset", kind), (o) => o.parent)]
      : []),
    ...(kind === "asset" || kind === "work_order"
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
  const sheet =
    filter === "missing"
      ? {
          columns: missingColumns(kind, missing, compact),
          lines: missing.length,
        }
      : { columns: recordColumns(), lines: lines.length };
  const next = (
    <button type="button" className="hum-btn hum-btn--primary" onClick={onNext}>
      {t("web.import.nextFiles")}
    </button>
  );
  const download = (
    <DownloadErrors
      kind={kind}
      file={report.file_name}
      headers={headers}
      sources={report.sources}
      errors={report.outcomes.flatMap((outcome) =>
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
      {undone && report.refreshes ? (
        <>
          {report.counts.new > kept.length ? (
            <p>
              {t("web.import.undo.removed", {
                count: report.counts.new - kept.length,
                n: words.number(report.counts.new - kept.length),
              })}
            </p>
          ) : null}
          <RefreshUndo refreshes={report.refreshes} done />
        </>
      ) : undone && kept.length === 0 ? (
        <p>{t("web.import.undo.gone", { site: siteName })}</p>
      ) : null}
      {[
        {
          title: t("web.import.undo.kept", { site: siteName }),
          records: kept.filter((k) => !staysInUse(k)),
        },
        {
          title: t("web.import.undo.stayed", { site: siteName }),
          records: kept.filter(staysInUse),
        },
      ].map(({ title, records }) =>
        records.length > 0 ? (
          <section className="form-panel" key={title}>
            <h2>{title}</h2>
            <KeptList kept={records} />
          </section>
        ) : null,
      )}
      {summary && !undone ? (
        <SummaryPanel
          report={report}
          summary={{
            ...summary,
            onAgain: () => {
              // The button goes while Hum asks, and may not come back.
              heading.current?.focus();
              summary.onAgain();
            },
          }}
          onFollow={(target) => {
            if (target.to === "records")
              open(target.result, target.kind ?? kind);
          }}
        />
      ) : null}
      {!undone && (toInvite > 0 || newPms.length > 0) ? (
        <section className="form-panel">
          <h2>{t("web.import.next.title")}</h2>
          <NextPms pms={newPms} onOpenPm={onOpenPm} />
          {toInvite > 0 ? (
            <>
              <p>{words.toInvite(toInvite)}</p>
              <div className="import-actions">
                <button
                  type="button"
                  className="ai-text-button"
                  onClick={() => open("new", "person")}
                >
                  {t("web.import.next.show")}
                </button>
                {onOpenPeople ? (
                  <button
                    type="button"
                    className="ai-text-button"
                    onClick={onOpenPeople}
                  >
                    {t("web.import.next.people")}
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      <p className="import-by">
        {t(undone ? "web.import.undo.importedBy" : "web.import.by", {
          who: report.created_by,
          when: when(report.created_at),
        })}
      </p>
      <ImportCountsTable
        narrow={narrow}
        outcomes={report.outcomes}
        missing={report.missing}
        groups={groups}
        total={report.counts}
        onOpen={open}
      />
      <p>{words.sum(report.counts, importTotal(report.counts))}</p>
      {report.attachments ? (
        <FilesPanel found={report.attachments} outcomes={report.outcomes} />
      ) : null}
      {report.read_as?.length ? (
        <section className="form-panel">
          <h2>{t("web.import.from.asked")}</h2>
          <dl className="import-facts import-same">
            {report.read_as.map((read, _, all) => (
              <div key={read.source}>
                <dt className="import-file">{read.source}</dt>
                <dd>{words.readAs(read, all.length > 1)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : !undone && mixed ? (
        <p>
          {t("web.import.from.notAsked", { name: words.batch(report.number) })}
        </p>
      ) : null}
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
            missing={missing.length}
            filter={filter}
            onFilter={setFilter}
            narrow
          />
          {filter === "missing" ? (
            <MissingList kind={kind} missing={missing} />
          ) : (
            <RecordList
              key={filter}
              kind={kind}
              filter={filter}
              outcomes={outcomes}
              code={onOpen ? (o) => recordLink(o) : undefined}
            />
          )}
        </section>
        <div className="import-narrow-foot">{next}</div>
      </div>
    );
  return (
    <Tabs
      className="import-work"
      selectedKey={tab === "whole" ? "whole" : kind}
      onSelectionChange={(key) =>
        key === "whole" ? setTab("whole") : open("all", key as ImportKind)
      }
    >
      <div className="import-bar">
        <TabList aria-label={words.batch(report.number)}>
          <Tab id="whole">{t("web.import.wholeTab")}</Tab>
          {kinds.map((k) => (
            <Tab key={k} id={k}>
              {t(`web.import.kind.${k}`)}
            </Tab>
          ))}
        </TabList>
        <div className="import-bar-actions">{next}</div>
      </div>
      <TabPanel id="whole" className="import-panel">
        {whole}
      </TabPanel>
      {kinds.map((k) => (
        <TabPanel key={k} id={k} className="import-panel is-grid">
          <RecordGrid
            key={filter}
            label={t(`web.import.kind.${kind}`)}
            columns={sheet.columns}
            lines={sheet.lines}
            empty={t(`web.import.none.${filter}`)}
          />
          <SheetFoot
            counts={counts}
            missing={missing.length}
            filter={filter}
            onFilter={setFilter}
            shown=""
          >
            {filter === "error" ? download : null}
          </SheetFoot>
        </TabPanel>
      ))}
    </Tabs>
  );
}
