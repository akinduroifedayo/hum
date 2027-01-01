import { t } from "@hum/i18n/web";
import {
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceBreakdownKind,
  type PmCompliancePeriod,
  type PmCompliancePresentation,
  type PmComplianceTotals,
  type PmCycleOutcome,
  pmComplianceBreakdown,
  pmComplianceGroupCode,
  pmCompliancePresentations,
  pmPageText,
} from "@hum/session";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import {
  pmComplianceBreakdownText,
  pmComplianceGroupLine,
  pmComplianceGroupText,
  pmComplianceInRangeNote,
  pmComplianceMoreText,
  pmComplianceNumberName,
  pmComplianceOffMeta,
  pmComplianceOffNote,
  pmComplianceOffPeriodText,
  pmCompliancePresentationText,
  pmComplianceQuote,
  pmComplianceRateName,
  pmComplianceRateText,
} from "../pm-compliance-copy.ts";
import { pmComplianceLead } from "../pm-compliance-filters.ts";
import {
  PM_COMPLIANCE_ASSETS_SHOWN,
  PM_COMPLIANCE_LEFT_OUT,
  type PmComplianceGroup,
  pmComplianceAssetMatches,
  pmComplianceBreakdownRows,
  pmComplianceGroupOpens,
  pmComplianceListKey,
  pmComplianceLook,
  pmComplianceOffPlace,
  pmComplianceOpens,
  pmComplianceRateOpens,
  pmComplianceScopeKey,
} from "../pm-compliance-model.ts";
import { type PmMore, pmMoreText } from "../pm-page-model.ts";
import { outcomeText } from "../pms-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { QuickView } from "../shell/QuickView.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { CountedRows } from "./CountedRows.tsx";
import { CycleTimeline } from "./CycleTimeline.tsx";
import { PmComparison } from "./PmComparison.tsx";
import { useShowAll } from "./pm-focus.ts";
import {
  type PmCompliance,
  type PmTable,
  type PmTableSort,
  type PmTables,
  placeFor,
} from "./usePmCompliance.ts";

const COLUMNS = [...PM_COUNTED_OUTCOMES, ...PM_COMPLIANCE_LEFT_OUT];
const SITE: PmComplianceGroup = { kind: "site" };
const PART: PmComplianceGroup = { kind: "site", part: true };
/** Everything the shown report counts: the whole site, or the part filters keep. */
export const allOf = ({ scope }: Pick<PmComplianceAnswer, "scope">) =>
  scope === "subset" ? PART : SITE;

export type Open = (
  number: PmCycleOutcome | "due",
  group: PmComplianceGroup,
  count: number,
  period?: PmCompliancePeriod,
) => void;

const plainTable: PmTable = { sort: null, all: false, query: "" };

/** A table's settings and how to change them. */
interface TableState {
  table: PmTable;
  setTable: (next: Partial<PmTable>) => void;
}

/** One of the panels under `More on due work`, which takes focus as it opens. */
export function PmComplianceMore({
  more,
  ask,
  place,
  value,
  presentation,
  onPresent,
  fresh,
  timeZone,
  narrow,
  open,
  openList,
  insight,
  takesFocus,
}: {
  more: PmMore;
  /** The site, range and filters this report answers. */
  ask: string;
  place: PmCompliance["place"];
  value: PmComplianceAnswer;
  presentation: PmCompliancePresentation;
  onPresent: (next: PmCompliancePresentation) => void;
  /** False offline and after a failed refresh: no count of cycles still needed. */
  fresh: boolean;
  timeZone: string;
  narrow: boolean;
  open: Open;
  openList: (group: PmComplianceGroup) => void;
  /** Explain and the observation, at the end of the cycles. */
  insight: ReactNode;
  takesFocus: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!takesFocus) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    // Only what was just opened takes focus.
  }, []);
  const [tables, setTables] = useState<PmTables>(
    () => placeFor(place.current, ask).tables,
  );
  const keepDay = (day: string | null) => {
    place.current = { ...placeFor(place.current, ask), day };
  };
  const tableOf = (name: keyof PmTables): TableState => {
    const table = tables[name] ?? plainTable;
    return {
      table,
      setTable: (next) => {
        const now = { ...tables, [name]: { ...table, ...next } };
        place.current = { ...placeFor(place.current, ask), tables: now };
        setTables(now);
      },
    };
  };
  const figuresOf = (name: "timeline" | "comparison") => {
    const { table, setTable } = tableOf(name);
    return [table.all, (all: boolean) => setTable({ all })] as const;
  };
  const breakdown = (kind: PmComplianceBreakdownKind) => (
    <Breakdown
      {...tableOf(kind)}
      kind={kind}
      value={value}
      narrow={narrow}
      open={open}
      openList={openList}
    />
  );
  const cycles = () => {
    const all = allOf(value);
    const list = (
      <CountedList
        value={value}
        narrow={narrow}
        offPlace={pmComplianceOffPlace(
          "compact",
          value.switched_off.list.length > 0,
        )}
        open={open}
        more={
          pmComplianceLook(value.site.state, fresh).showMore
            ? value.site.more_on_time_needed
            : null
        }
      />
    );
    const timeline =
      value.periods?.length && value.site.due > 0 ? (
        <div className="pmc-brief is-timeline wash-card">
          <CycleTimeline
            periods={value.periods}
            today={value.range.today}
            open={(period) => open("due", all, period.due, period)}
            day={placeFor(place.current, ask).day}
            onDay={keepDay}
            figures={figuresOf("timeline")}
          />
        </div>
      ) : null;
    const compared = value.comparison ? (
      <PmComparison
        value={value}
        comparison={value.comparison}
        open={(period) => open("due", all, period.due, period)}
        figures={figuresOf("comparison")}
      />
    ) : null;
    const lead = pmComplianceLead(presentation, value);
    return (
      <>
        <SegmentedControl
          aria-label={t("web.pm-compliance.showFirst")}
          className="pmp-first"
          selectedKeys={[presentation]}
          onSelectionChange={onChoice(onPresent)}
        >
          {pmCompliancePresentations.map((as) => (
            <SegmentedControlItem key={as} id={as} fitLabel>
              {pmCompliancePresentationText(as)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {lead === "timeline" ? timeline : null}
        {lead === "comparison" ? compared : null}
        {list}
        {lead === "timeline" ? null : timeline}
        {lead === "comparison" ? null : compared}
        {insight}
      </>
    );
  };
  const body = () => {
    switch (more) {
      case "how":
        return <HowCounted value={value} />;
      case "cycles":
        return cycles();
      case "crew":
        return narrow ? (
          <CrewRows value={value} openList={openList} />
        ) : (
          <CrewTable value={value} open={open} {...tableOf("crew")} />
        );
      case "asset":
        return (
          <>
            {breakdown("asset")}
            {value.locations?.length ? breakdown("location") : null}
            {value.plans?.length ? breakdown("plan") : null}
          </>
        );
      case "off":
        return value.switched_off.list.length > 0 ? (
          <SwitchedOff value={value} narrow={narrow} timeZone={timeZone} />
        ) : (
          <section className="pmc-plate wash-card">
            <PlateHead title={pmPageText.switchedOff()} />
            <p className="pmp-none">{pmPageText.noneHere()}</p>
          </section>
        );
    }
  };
  return (
    <section
      className="pmp-more"
      id={`pmp-more-${more}`}
      aria-label={pmMoreText(more)}
      tabIndex={-1}
      ref={ref}
    >
      {body()}
    </section>
  );
}

function HowCounted({ value }: { value: PmComplianceAnswer }) {
  const d = value.definition;
  const rest = [d.target, d.route].filter((s): s is string => s !== null);
  return (
    <section className="pmc-plate wash-card">
      <PlateHead title={pmPageText.how()} />
      <div className="pmp-how">
        <p>{d.metric}</p>
        <p className="pmc-muted-text">{rest.join(" ")}</p>
      </div>
    </section>
  );
}

function PlateHead({ title, note }: { title: string; note?: string }) {
  return (
    <header className="pmc-plate-head">
      <h2 className="hum-type-title-section">{title}</h2>
      {note ? <p className="pmc-note">{note}</p> : null}
    </header>
  );
}

function CountedList({
  value,
  narrow,
  offPlace,
  open,
  more,
}: {
  value: PmComplianceAnswer;
  narrow: boolean;
  offPlace: "right" | "below" | null;
  open: Open;
  /** How many more were needed on time to reach the target. */
  more: number | null;
}) {
  const site = value.site;
  const total = site.due + site.left_out;
  return (
    <section className="pmc-plate wash-card pmc-list">
      <PlateHead
        title={t("web.pm-compliance.inRange")}
        note={pmComplianceInRangeNote(total)}
      />
      <CountedRows
        totals={site}
        group={allOf(value)}
        narrow={narrow}
        offPlace={offPlace}
        onOpen={(outcome, count) => open(outcome, allOf(value), count)}
      />
      {more === null ? null : (
        <footer className="pmc-plate-foot">
          <p>{pmComplianceMoreText(more)}</p>
        </footer>
      )}
    </section>
  );
}

function SwitchedOff({
  value,
  narrow,
  timeZone,
}: {
  value: PmComplianceAnswer;
  narrow: boolean;
  timeZone: string;
}) {
  const off = value.switched_off;
  return (
    <section className="pmc-plate wash-card pmc-off">
      <PlateHead
        title={
          narrow
            ? t("web.pm-compliance.off.titleNarrow")
            : t("web.pm-compliance.off.title")
        }
        note={pmComplianceOffNote(off.pms, off.cycles)}
      />
      <ul className="pmc-off-rows">
        {off.list.map((row) => {
          const periods = [...row.periods].reverse();
          return (
            <li key={row.pm.id} className="pmc-off-row">
              <div className="pmc-off-title">
                <span className="hum-type-row-title">{row.pm.name}</span>
                <span className="pmc-code">{row.pm.number}</span>
              </div>
              {periods.map((period, i) => (
                <div key={period.at} className="pmc-off-period">
                  <p className="pmc-meta">
                    {[
                      i === 0 ? pmComplianceOffMeta(row) : null,
                      pmComplianceOffPeriodText(period, timeZone),
                    ]
                      .filter((part): part is string => part !== null)
                      .join(" · ")}
                  </p>
                  {period.reason && !period.imported ? (
                    <p className="pmc-quote">
                      {pmComplianceQuote(period.reason)}
                    </p>
                  ) : null}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NumberCell({
  number,
  count,
  group,
  open,
}: {
  number: PmCycleOutcome | "due";
  count: number;
  group: PmComplianceGroup;
  open: Open;
}) {
  return (
    <td className="pmc-num">
      {pmComplianceOpens(count) ? (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={pmComplianceNumberName(number, count, group)}
          data-opens={pmComplianceScopeKey({ number, group })}
          onClick={() => open(number, group, count)}
        >
          {count}
        </button>
      ) : (
        <span className="pmc-zero">{count}</span>
      )}
    </td>
  );
}

function RateCell({
  totals,
  group,
  open,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  open: Open;
}) {
  if (totals.rate === null)
    return (
      <td className="pmc-num pmc-rate is-none">
        {t("web.pm-compliance.noneDue")}
      </td>
    );
  return (
    <td className="pmc-num pmc-rate">
      <span aria-hidden="true" className="pmc-rate-track">
        <span style={{ width: `${totals.rate}%` }} />
      </span>
      {pmComplianceRateOpens(totals) ? (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={pmComplianceRateName(totals.rate, group)}
          data-opens={pmComplianceScopeKey({ number: "due", group })}
          onClick={() => open("due", group, totals.due)}
        >
          {pmComplianceRateText(totals.rate)}
        </button>
      ) : (
        <span className="pmc-zero">{pmComplianceRateText(totals.rate)}</span>
      )}
    </td>
  );
}

function GroupBreakdown({
  totals,
  group,
  open,
  children,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  open: Open;
  children: ReactNode;
}) {
  return (
    <QuickView
      label={pmComplianceGroupText(group)}
      trigger={
        <>
          <span>{children}</span>
          <Icon id="chevron-down" size={14} />
        </>
      }
    >
      {(close) => (
        <div className="quick-list">
          {(["due", ...COLUMNS] as const).map((outcome) => {
            const count =
              outcome === "due" ? totals.due : totals.counts[outcome];
            return (
              <button
                key={outcome}
                type="button"
                disabled={!pmComplianceOpens(count)}
                className="quick-line"
                onClick={() => {
                  close();
                  open(outcome, group, count);
                }}
              >
                <span>
                  {outcome === "due"
                    ? t("web.pm-compliance.col.due")
                    : outcomeText(outcome)}
                </span>
                <strong>{count}</strong>
              </button>
            );
          })}
        </div>
      )}
    </QuickView>
  );
}
function TotalsCells({
  totals,
  group,
  open,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  open: Open;
}) {
  return (
    <>
      <NumberCell number="due" count={totals.due} group={group} open={open} />
      {COLUMNS.map((o) => (
        <NumberCell
          key={o}
          number={o}
          count={totals.counts[o]}
          group={group}
          open={open}
        />
      ))}
      <RateCell totals={totals} group={group} open={open} />
    </>
  );
}

function sortTotals<T extends PmComplianceTotals>(
  rows: readonly T[],
  sort: PmTableSort | null,
) {
  if (!sort) return rows;
  const { metric, descending } = sort;
  const get = (row: T) =>
    metric === "rate" || metric === "due" ? row[metric] : row.counts[metric];
  return [...rows].sort((a, b) => {
    const x = get(a),
      y = get(b);
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    return descending ? y - x : x - y;
  });
}
function TableHead({
  first,
  sort,
  setSort,
}: {
  first: string;
  sort: PmTableSort | null;
  setSort: (sort: PmTableSort | null) => void;
}) {
  const heading = (metric: PmTableSort["metric"], label: string) => {
    const active = sort?.metric === metric;
    return (
      <th
        scope="col"
        key={metric}
        className="pmc-num"
        aria-sort={
          active ? (sort.descending ? "descending" : "ascending") : undefined
        }
      >
        <button
          type="button"
          onClick={() =>
            setSort(
              active && !sort.descending
                ? null
                : { metric, descending: !active },
            )
          }
        >
          {label}
          {active && (
            <Icon id={sort.descending ? "arrow-down" : "arrow-up"} size={13} />
          )}
        </button>
      </th>
    );
  };
  return (
    <thead>
      <tr>
        <th scope="col" className="pmc-name">
          {first}
        </th>
        {heading("due", t("web.pm-compliance.col.due"))}
        {COLUMNS.map((o) => heading(o, outcomeText(o)))}
        {heading("rate", t("web.pm-compliance.title"))}
      </tr>
    </thead>
  );
}

function CrewTable({
  value,
  open,
  table: { sort },
  setTable,
}: { value: PmComplianceAnswer; open: Open } & TableState) {
  const target = value.site.target;
  return (
    <section className="pmc-plate wash-card pmc-crews">
      <PlateHead
        title={t("web.pm-compliance.byCrew")}
        note={t("web.pm-compliance.crewNote")}
      />
      <div className="pmc-table-wrap">
        <table className="pmc-table" aria-label={t("web.pm-compliance.byCrew")}>
          <TableHead
            sort={sort}
            setSort={(sort) => setTable({ sort })}
            first={t("web.pm-compliance.col.crew")}
          />
          <tbody>
            {sortTotals(value.crews, sort).map((row) => {
              const group: PmComplianceGroup = { kind: "crew", crew: row.crew };
              return (
                <tr key={row.crew?.id ?? "none"}>
                  <th scope="row" className="pmc-name">
                    <GroupBreakdown totals={row} group={group} open={open}>
                      {pmComplianceGroupText(group)}
                    </GroupBreakdown>
                  </th>
                  <TotalsCells totals={row} group={group} open={open} />
                </tr>
              );
            })}
            <tr className="is-total">
              <th scope="row" className="pmc-name">
                {value.scope === "subset"
                  ? t("web.pm-compliance.part.total")
                  : t("web.pm-compliance.siteTotal")}
              </th>
              <TotalsCells
                totals={value.site}
                group={allOf(value)}
                open={open}
              />
            </tr>
          </tbody>
        </table>
      </div>
      <footer className="pmc-plate-foot">
        <p>{t("web.pm-compliance.crewFoot")}</p>
        {target !== null ? (
          <p>{t("web.pm-compliance.siteTotalTarget", { target })}</p>
        ) : null}
      </footer>
    </section>
  );
}

function GroupRow({
  group,
  totals,
  openList,
}: {
  group: PmComplianceGroup;
  totals: PmComplianceTotals;
  openList: (group: PmComplianceGroup) => void;
}) {
  const opens = pmComplianceGroupOpens(totals);
  const meta = [pmComplianceGroupCode(group), pmComplianceGroupLine(totals)]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const body = (
    <>
      <span className="pmc-group-text">
        <span className="pmc-group-name">{pmComplianceGroupText(group)}</span>
        <span className="pmc-meta">{meta}</span>
      </span>
      <span className="pmc-group-rate">
        {totals.rate === null ? null : pmComplianceRateText(totals.rate)}
      </span>
      <span className="pmc-row-go">
        {opens ? <Icon id="chevron-right" size={14} /> : null}
      </span>
    </>
  );
  return (
    <li data-row>
      {opens ? (
        <button
          type="button"
          className="pmc-group-row"
          data-opens={pmComplianceListKey(group)}
          onClick={() => openList(group)}
        >
          {body}
        </button>
      ) : (
        <div className="pmc-group-row is-zero">{body}</div>
      )}
    </li>
  );
}

function CrewRows({
  value,
  openList,
}: {
  value: PmComplianceAnswer;
  openList: (group: PmComplianceGroup) => void;
}) {
  return (
    <section className="pmc-plate wash-card pmc-crews">
      <header className="pmc-plate-head is-stacked">
        <h2 className="hum-type-title-section">
          {t("web.pm-compliance.byCrew")}
        </h2>
        <p className="pmc-note">{t("web.pm-compliance.crewNoteNarrow")}</p>
      </header>
      <ul className="pmc-rows">
        {value.crews.map((row) => (
          <GroupRow
            key={row.crew?.id ?? "none"}
            group={{ kind: "crew", crew: row.crew }}
            totals={row}
            openList={openList}
          />
        ))}
      </ul>
    </section>
  );
}

function Breakdown({
  kind,
  value,
  narrow,
  open,
  openList,
  table: { sort, all, query },
  setTable,
}: {
  kind: PmComplianceBreakdownKind;
  value: PmComplianceAnswer;
  narrow: boolean;
  open: Open;
  openList: (group: PmComplianceGroup) => void;
} & TableState) {
  const every = pmComplianceBreakdown(value, kind);
  const rows = query.trim()
    ? every.filter((row) =>
        pmComplianceAssetMatches(
          { name: pmComplianceGroupText(row.group), code: row.code },
          query,
        ),
      )
    : pmComplianceBreakdownRows(every, all || (!!sort && !narrow));
  const list = useRef<HTMLElement>(null);
  const showFocus = useShowAll(list, rows.length);
  const total = every.length;
  const words = pmComplianceBreakdownText(
    kind,
    rows.length,
    total,
    query.trim(),
  );
  const more =
    !all &&
    (!sort || narrow) &&
    !query.trim() &&
    total > PM_COMPLIANCE_ASSETS_SHOWN;
  const showAll = more ? (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={() => {
        showFocus();
        setTable({ all: true });
      }}
    >
      {words.showAll}
    </button>
  ) : null;
  const head = (
    <header className="pmc-plate-head pmc-asset-head">
      <div>
        <h2 className="hum-type-title-section">{words.title}</h2>
        <p className="pmc-note">{narrow ? words.noteNarrow : words.note}</p>
      </div>
      {total > 0 || query ? (
        <RecordSearch
          label={words.find}
          query={query}
          onChange={(query) => setTable({ query })}
        />
      ) : null}
    </header>
  );
  const foot = (
    <footer className="pmc-plate-foot">
      <p role="status">
        {query.trim()
          ? rows.length === 0
            ? words.none
            : words.matches
          : words.foot}
      </p>
      {showAll}
    </footer>
  );
  if (narrow)
    return (
      <section className="pmc-plate wash-card pmc-assets" ref={list}>
        {head}
        <ul className="pmc-rows">
          {rows.map((row) => (
            <GroupRow
              key={row.id}
              group={row.group}
              totals={row}
              openList={openList}
            />
          ))}
        </ul>
        {showAll || query.trim() ? foot : null}
      </section>
    );
  return (
    <section className="pmc-plate wash-card pmc-assets" ref={list}>
      {head}
      <div className="pmc-table-wrap">
        <table className="pmc-table" aria-label={words.title}>
          <TableHead
            sort={sort}
            setSort={(sort) => setTable({ sort })}
            first={words.column}
          />
          <tbody>
            {sortTotals(rows, sort).map((row) => (
              <tr key={row.id} data-row>
                <th scope="row" className="pmc-name">
                  <GroupBreakdown totals={row} group={row.group} open={open}>
                    {pmComplianceGroupText(row.group)}
                    {row.code ? (
                      <span className="pmc-asset-code">{row.code}</span>
                    ) : null}
                  </GroupBreakdown>
                </th>
                <TotalsCells totals={row} group={row.group} open={open} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {foot}
    </section>
  );
}
