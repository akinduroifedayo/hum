import { t } from "@hum/i18n/web";
import {
  type PmComplianceFilterField,
  type PmCoverageAnswer,
  type PmCoverageMachine,
  pmCoverageIn,
  pmDueFacts,
  pmPageRange,
  pmPageText,
  pmScopeText,
  siteToday,
} from "@hum/session";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { Popover, PopoverTrigger } from "@/popover.tsx";
import { createChartInsightsApi } from "../chart-insights-api.ts";
import {
  pmComplianceErrorBody,
  pmComplianceOfflineText,
  pmComplianceRangeText,
} from "../pm-compliance-copy.ts";
import { pmComplianceFiltered } from "../pm-compliance-filters.ts";
import {
  PM_COMPLIANCE_MENU,
  pmComplianceRefused,
  pmComplianceShown,
} from "../pm-compliance-model.ts";
import { type PmJump, pmPageShowing } from "../pm-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import {
  EmptyView,
  LoadFailed,
  LoadFailedPill,
  TryAgain,
} from "../shell/States.tsx";
import { ChartInsight } from "./ChartInsight.tsx";
import { ChooseDates } from "./ChooseDates.tsx";
import { CyclesSheet } from "./CyclesSheet.tsx";
import { pmInsight } from "./chart-insight.ts";
import { LoadingPiece } from "./PmComplianceLoading.tsx";
import { type Open, PmComplianceMore } from "./PmComplianceMore.tsx";
import { PmDueWork } from "./PmDueWork.tsx";
import { PmExceptionDialog } from "./PmExceptionDialog.tsx";
import { type PmExceptionAct, PmMachinesNow } from "./PmMachinesNow.tsx";
import { CardHead, CoverCard, DueCard } from "./PmPageCards.tsx";
import { useActReturn } from "./pm-focus.ts";
import type { RecoveryPlanning } from "./RecoveryPlan.tsx";
import { RecoveryPlate } from "./RecoveryPlate.tsx";
import {
  pageTop,
  recordPlace,
  returnToOpener,
  returnToRecord,
  toPageTop,
} from "./record-place.ts";
import { type PmCompliance, placeAsk, placeFor } from "./usePmCompliance.ts";
import "../pm-compliance.css";
import "../pm-page.css";

const insights = createChartInsightsApi();

/** Filters that belong to due work alone, so they sit inside its card. */
const DUE_FIELDS = ["crew", "plan"] as const;

export function PmComplianceReport({
  pmc,
  timeZone,
  narrow,
  views,
  onViews,
  onExport,
  planning,
  recoveryPlan,
  notify,
  onOpenOrder,
  onOpenPm,
  onOpenAsset,
}: {
  pmc: PmCompliance;
  /** Given to a Planner, who may change the work in the recovery list. */
  planning?: RecoveryPlanning | undefined;
  timeZone: string;
  /** Under 768px: one column, rows in place of tables. */
  narrow: boolean;
  views: ReactNode;
  onViews?: (() => void) | undefined;
  onExport: () => void;
  /** The suggested plan, under the work needing attention (#1265), given how many changes were made there by hand. */
  recoveryPlan: (changes: number) => ReactNode;
  notify: (text: string) => void;
  /** `row` is true from due work or its sheet, false from the attention list. */
  onOpenOrder?: ((id: string, row: boolean) => void) | undefined;
  onOpenPm: (id: string) => void;
  onOpenAsset: (id: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const sheetPage = useRef<HTMLElement>(null);
  const attention = useRef<HTMLDivElement>(null);
  const { place, page, setPage, coverage } = pmc;
  const ask = placeAsk(pmc.report);
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current) return;
    heading.current?.focus({ preventScroll: true });
    const left = place.current;
    if (left.top !== null && left.ask === ask)
      toPageTop(sheetPage.current, left.top);
    left.top = null;
    if (pmc.sheet && left.sheet)
      returnToOpener(sheetPage.current, left.sheet.opener);
    else left.sheet = null;
    arrived.current = true;
    // Only the page's first showing is a return.
  }, []);
  // After the effect above has read what was left.
  useEffect(() => {
    place.current = placeFor(place.current, ask);
  }, [place, ask]);
  // A machine's row waits for coverage, which is read again on every return.
  const covered = coverage.view !== null;
  useEffect(() => {
    const { row } = place.current;
    if (!covered || !row) return;
    returnToRecord(sheetPage.current, row);
    place.current.row = null;
  }, [covered, place]);
  const leave = () => {
    place.current = {
      ...placeFor(place.current, ask),
      top: pageTop(sheetPage.current),
    };
    pmc.closeSheet();
  };
  const leaving = (open: (id: string) => void) => (id: string) => {
    leave();
    open(id);
  };
  const openOrder =
    onOpenOrder && leaving((id) => onOpenOrder(id, pmc.sheet !== null));
  const openPm = leaving(onOpenPm);
  const [choosing, setChoosing] = useState(false);
  const [changes, setChanges] = useState(0);
  // The form outlives the view it was opened from, with what was typed.
  const [act, setAct] = useState<
    | (PmExceptionAct & {
        siteId: string;
        reader: object;
        grant: object;
        /** Its save was refused for the role: it only says so, until closed. */
        refused?: true;
        opening: number;
        as_of: PmCoverageAnswer["as_of"];
      })
    | null
  >(null);
  const openings = useRef(0);
  const [taken, setTaken] = useState(0);
  // A right that is lost takes the form with it, so no draft waits for it to
  // return. Other roles that keep it, a lost connection, a failed read or a
  // refused save don't, and a form that says why it was refused stays to say it.
  if (
    act &&
    (!pmc.may ||
      act.siteId !== coverage.siteId ||
      act.reader !== coverage.reader ||
      (!act.refused && act.grant !== coverage.grant) ||
      pmComplianceRefused(coverage.failed))
  ) {
    setAct(null);
    setTaken((n) => n + 1);
  }
  const hadFocus = useRef(false);
  const keepPlace = useActReturn(
    sheetPage,
    coverage.siteId,
    act !== null,
    taken,
    hadFocus,
  );
  const [jumps, setJumps] = useState({ missed: 0, gaps: 0 });
  const [said, setSaid] = useState("");
  const shown = pmc.report;
  const facts = useMemo(() => shown && pmDueFacts(shown.work), [shown]);
  // Both sections answer the same Assets and Locations, also while new due work loads.
  const { asset, location } = (shown ?? pmc.settings).filters;
  const site = coverage.view;
  const cover = useMemo(
    () => site && pmCoverageIn(site, { asset, location }),
    [site, asset, location],
  );
  const today = shown?.value.range.today ?? siteToday(new Date(), timeZone);
  const open: Open = (number, group, count, period) =>
    pmc.openSheet({ number, group, period }, count);
  const state = pmComplianceShown({
    online: pmc.online,
    rangeFailed: pmc.askFailed !== null,
    refreshFailed: pmc.refreshFailed !== null,
  });
  const show = (to: PmJump, count: number) => {
    setPage((was) => pmPageShowing(was, to));
    setJumps((was) => ({ ...was, [to]: was[to] + 1 }));
    setSaid(
      to === "gaps"
        ? pmPageText.shownGaps(count)
        : pmPageText.shownMissed(count),
    );
  };
  const openMachine = (machine: PmCoverageMachine) => {
    leave();
    place.current.row = recordPlace(sheetPage.current, machine.asset.id);
    onOpenAsset(machine.asset.id);
  };
  const showAttention = () => {
    setPage((was) => ({ ...was, attention: true }));
    requestAnimationFrame(() => {
      attention.current?.focus({ preventScroll: true });
      attention.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
    });
  };

  if (!pmc.may)
    return (
      <main className="shell-sheet pmc-sheet is-washed">
        <EmptyView
          className="pm-empty"
          title={t("web.pm-compliance.accessTitle")}
          body={t("web.pm-compliance.accessBody")}
        />
      </main>
    );

  const filter = (fields: readonly PmComplianceFilterField[]) =>
    fields.map((field) => <Filter key={field} pmc={pmc} field={field} />);
  const range = pmc.online ? (
    <RangeMenu
      label={t("web.pm-compliance.rangeLabel", {
        range: pmComplianceRangeText(pmc.range),
      })}
      onDays={(days) => pmc.choose({ kind: "days", days })}
      onDates={() => setChoosing(true)}
    >
      <Icon id="calendar" size={14} />
      <span>{pmComplianceRangeText(pmc.range)}</span>
      <Icon id="chevron-down" size={14} />
    </RangeMenu>
  ) : null;
  const dates = shown ? pmPageRange(shown.value.range) : "";
  const { filters } = pmc.settings;
  const dueFiltered = filters.crew !== null || filters.plan !== null;

  const dueCard =
    shown && facts ? (
      <DueCard
        facts={facts}
        part={shown.value.scope === "subset"}
        fresh={state.fresh}
        dates={dates}
        saved={pmc.online ? null : pmComplianceOfflineText(shown.at, timeZone)}
        controls={
          <>
            <ScopeButton
              label={pmPageText.crewAndPm()}
              icon="filter"
              chosen={
                DUE_FIELDS.map((field) => chosenName(pmc, field))
                  .filter(Boolean)
                  .join(" · ") || null
              }
              disabled={!pmc.online}
            >
              {() => (
                <>
                  {filter(DUE_FIELDS)}
                  {dueFiltered ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => pmc.clearFilters(DUE_FIELDS)}
                    >
                      {pmScopeText.clear()}
                    </button>
                  ) : null}
                </>
              )}
            </ScopeButton>
            {range}
          </>
        }
        onShow={() => show("missed", facts.missed)}
      />
    ) : pmc.failed || !pmc.online ? (
      <section className="pmp-card">
        <CardHead title={pmPageText.dueTitle()} sub={null}>
          <div className="pmp-controls">{range}</div>
        </CardHead>
        <LoadFailed
          className="pmp-failed"
          title={pmPageText.workFailed()}
          body={
            pmc.online
              ? pmComplianceErrorBody(pmc.range)
              : t("web.pm-compliance.offlineNothing")
          }
          offline={!pmc.online}
          onRetry={pmc.retry}
          busy={pmc.loading}
        />
      </section>
    ) : (
      <LoadingCard
        title={pmPageText.dueTitle()}
        said={pmPageText.workLoading()}
        controls={range}
      />
    );

  const coverCard =
    cover && site ? (
      <CoverCard
        shown={cover}
        site={site}
        onShow={() => show("gaps", cover.counts.gaps)}
      />
    ) : !pmc.online ? (
      <section className="pmp-card">
        <CardHead title={pmPageText.coverTitle()} sub={null} />
        <p className="pmp-none">
          <Icon id="wifi-off" size={14} />
          {pmPageText.needsConnection()}
        </p>
      </section>
    ) : coverage.failed ? (
      <section className="pmp-card">
        <CardHead title={pmPageText.coverTitle()} sub={null} />
        <LoadFailed
          className="pmp-failed"
          title={pmPageText.coverFailed()}
          {...(pmComplianceRefused(coverage.failed)
            ? { body: t("web.pm-compliance.accessBody") }
            : {
                body: pmPageText.coverFailedBody(),
                onRetry: coverage.reload,
                busy: coverage.busy,
              })}
        />
      </section>
    ) : (
      <LoadingCard
        title={pmPageText.coverTitle()}
        said={pmPageText.coverLoading()}
      />
    );

  return (
    <main
      className="shell-sheet pmc-sheet is-washed"
      aria-busy={pmc.loading || coverage.busy}
      ref={sheetPage}
    >
      <div className="pmp-nav">{views}</div>
      <header className="pmp-head">
        <div className="pmp-title">
          <h1 tabIndex={-1} ref={heading}>
            {t("web.pm-compliance.title")}
          </h1>
          <p>{pmPageText.bothFilter()}</p>
        </div>
        <RecordSearch
          label={pmPageText.search()}
          query={page.query}
          onChange={(query) => setPage((was) => ({ ...was, query }))}
        />
        <span className="pmp-divider" aria-hidden="true" />
        {(["asset", "location"] as const).map((field) => (
          <ScopeButton
            key={field}
            label={
              field === "asset" ? pmScopeText.assets() : pmScopeText.locations()
            }
            chosen={chosenName(pmc, field)}
            all={pmScopeText.all()}
            disabled={!pmc.online}
          >
            {(close) => (
              <>
                <Filter pmc={pmc} field={field} onChosen={close} />
                {filters[field] === null ? null : (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => {
                      pmc.clearFilters([field]);
                      close();
                    }}
                  >
                    {pmScopeText.clear()}
                  </button>
                )}
              </>
            )}
          </ScopeButton>
        ))}
        <MenuTrigger>
          <button
            type="button"
            className="hum-btn hum-btn--secondary pmp-more-button"
            aria-label={pmPageText.moreActions()}
          >
            <Icon id="more" size={16} />
          </button>
          <Menu placement="bottom end" aria-label={pmPageText.moreActions()}>
            {onViews ? (
              <MenuItem id="views" onAction={onViews}>
                {t("web.report-viewer.views")}
              </MenuItem>
            ) : null}
            <MenuItem id="export" isDisabled={!shown} onAction={onExport}>
              {t("web.report-delivery.exportCsv")}
            </MenuItem>
            <MenuItem id="attention" onAction={showAttention}>
              {pmPageText.attention()}
            </MenuItem>
          </Menu>
        </MenuTrigger>
      </header>
      <p className="sr-only" role="status">
        {said || pmc.announced}
      </p>
      <div className="pmp-body">
        {state.failure && shown ? (
          <div className="pmc-range-failed wash-card" role="alert">
            <LoadFailedPill />
            <p className="hum-type-row-title">
              {t("web.pm-compliance.loadFailed")}
            </p>
            <p className="hum-type-body">
              {pmComplianceFiltered(shown.filters) ||
              (pmc.askFailed && pmComplianceFiltered(pmc.askFailed.filters))
                ? t("web.pm-compliance.filter.failed")
                : pmComplianceErrorBody(shown.range)}
            </p>
            <TryAgain onClick={pmc.retry} busy={pmc.loading} />
          </div>
        ) : null}
        <div className="pmp-cards">
          {dueCard}
          {coverCard}
        </div>
        {cover ? (
          <PmMachinesNow
            shown={cover}
            page={page}
            setPage={setPage}
            turn={jumps.gaps}
            narrow={narrow}
            onOpen={openMachine}
            onExcept={(next) => {
              keepPlace(next.kind, next.machine.asset.id);
              openings.current += 1;
              setAct({
                ...next,
                siteId: coverage.siteId,
                reader: coverage.reader,
                grant: coverage.grant,
                opening: openings.current,
                as_of: cover.as_of,
              });
            }}
          />
        ) : null}
        {shown && facts ? (
          <>
            <PmDueWork
              work={shown.work}
              facts={facts}
              dates={dates}
              page={page}
              setPage={setPage}
              turn={jumps.missed}
              narrow={narrow}
              onOpen={pmc.openCycle}
              onOpenOrder={
                openOrder &&
                ((id, cycle) => {
                  leave();
                  place.current.row = recordPlace(sheetPage.current, cycle);
                  onOpenOrder?.(id, true);
                })
              }
            />
            {page.more ? (
              <PmComplianceMore
                key={`${page.more}/${ask}`}
                more={page.more}
                ask={ask}
                place={place}
                value={shown.value}
                presentation={pmc.settings.presentation}
                onPresent={pmc.present}
                fresh={state.fresh}
                timeZone={timeZone}
                narrow={narrow}
                open={open}
                openList={pmc.openList}
                takesFocus={arrived.current}
                insight={
                  <ChartInsight
                    auto
                    name={t("web.pm-compliance.title")}
                    timeZone={timeZone}
                    online={pmc.online}
                    reading={shown.at}
                    source={() => pmInsight(insights, shown.site, shown)}
                    onRefused={pmc.retry}
                  />
                }
              />
            ) : null}
          </>
        ) : null}
        {page.attention ? (
          // biome-ignore lint/a11y/useSemanticElements: the plates inside are the sections
          <div
            className="pmp-more"
            role="group"
            aria-label={pmPageText.attention()}
            tabIndex={-1}
            ref={attention}
          >
            {pmc.filtered ? (
              <p className="pmc-note">
                {t("web.pm-compliance.filter.recovery")}
              </p>
            ) : null}
            <RecoveryPlate
              key={planning?.siteId}
              planning={planning}
              recovery={pmc.recovery}
              online={pmc.online}
              timeZone={timeZone}
              onChanged={() => setChanges((n) => n + 1)}
              onOpenOrder={openOrder}
              onOpenPm={openPm}
            />
            {recoveryPlan(changes)}
          </div>
        ) : null}
      </div>
      {shown ? (
        <CyclesSheet
          sheet={pmc.sheet}
          value={shown.value}
          online={pmc.online}
          timeZone={timeZone}
          onCycles={(scope, count) => pmc.openSheet(scope, count)}
          onBack={pmc.sheetBack}
          onClose={pmc.closeSheet}
          onOpenOrder={openOrder}
          onOpenPm={openPm}
          place={place}
        />
      ) : null}
      {act ? (
        <PmExceptionDialog
          key={act.opening}
          machine={act.machine}
          withdrawing={act.kind === "withdraw"}
          as_of={act.as_of}
          coverage={coverage}
          hadFocus={hadFocus}
          onRefused={() =>
            setAct((was) =>
              was?.opening === act.opening ? { ...was, refused: true } : was,
            )
          }
          onDone={(done) => {
            setAct((was) => (was?.opening === act.opening ? null : was));
            if (done !== null) notify(done);
          }}
          onClose={() => setAct(null)}
        />
      ) : null}
      {choosing ? (
        <ChooseDates
          today={today}
          from={shown?.value.range.from ?? today}
          to={shown?.value.range.to ?? today}
          onChoose={(from, to) => {
            setChoosing(false);
            pmc.choose({ kind: "dates", from, to });
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </main>
  );
}

const chosenName = (
  { choices, settings }: Pick<PmCompliance, "choices" | "settings">,
  field: PmComplianceFilterField,
) =>
  choices[field].find(({ id }) => id === settings.filters[field])?.name ?? null;

function fieldText(field: PmComplianceFilterField) {
  switch (field) {
    case "crew":
      return {
        label: pmScopeText.crew(),
        all: t("web.pm-compliance.filter.allCrews"),
      };
    case "asset":
      return {
        label: pmScopeText.assets(),
        all: t("web.pm-compliance.filter.allAssets"),
      };
    case "location":
      return {
        label: pmScopeText.locations(),
        all: t("web.pm-compliance.filter.allLocations"),
      };
    case "plan":
      return {
        label: pmScopeText.pm(),
        all: t("web.pm-compliance.filter.allPms"),
      };
  }
}

function Filter({
  pmc,
  field,
  onChosen,
}: {
  pmc: PmCompliance;
  field: PmComplianceFilterField;
  onChosen?: () => void;
}) {
  const { label, all } = fieldText(field);
  return (
    <RecordPicker
      key={`${field}:${pmc.filterResets}`}
      label={label}
      placeholder={all}
      disabled={!pmc.online}
      options={pmc.choices[field]}
      value={pmc.settings.filters[field]}
      onChange={(id) => {
        pmc.filterBy(field, id);
        if (id !== null) onChosen?.();
      }}
    />
  );
}

/** A filter as one button that names what is chosen, and its choices under it. */
function ScopeButton({
  label,
  icon,
  chosen,
  all,
  disabled,
  children,
}: {
  label: string;
  icon?: "filter";
  chosen: string | null;
  /** Said while nothing is chosen. */
  all?: string;
  disabled: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const face = chosen ?? all;
  return (
    <PopoverTrigger
      isOpen={open}
      onOpenChange={(next) => {
        // The picker's list opens outside this popover, so a press in it is
        // not a press away from the filter.
        if (next || !document.querySelector(".record-options")) setOpen(next);
      }}
    >
      <button
        type="button"
        ref={button}
        className={`hum-btn hum-btn--secondary pmp-scope${icon ? " is-plain" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
      >
        {icon ? <Icon id={icon} size={14} /> : null}
        <span>{label}</span> {face ? <strong>{face}</strong> : null}
        {icon ? null : <Icon id="chevron-down" size={14} />}
      </button>
      <Popover
        aria-label={label}
        triggerRef={button}
        placement="bottom end"
        offset={4}
      >
        <FilterFields>
          {children(() => {
            setOpen(false);
            button.current?.focus();
          })}
        </FilterFields>
      </Popover>
    </PopoverTrigger>
  );
}

/** Puts focus in the first picker, so a person can type straight away. */
function FilterFields({ children }: { children: ReactNode }) {
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fields.current?.querySelector("input")?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="pmp-filter" ref={fields}>
      {children}
    </div>
  );
}

function LoadingCard({
  title,
  said,
  controls,
}: {
  title: string;
  said: string;
  controls?: ReactNode;
}) {
  return (
    <section className="pmp-card" aria-busy="true">
      <CardHead title={title} sub={null}>
        {controls ? <div className="pmp-controls">{controls}</div> : null}
      </CardHead>
      <p className="sr-only" role="status">
        {said}
      </p>
      <LoadingPiece kind="is-card" bars={["40%", "28%", "56%", "56%"]} plain />
    </section>
  );
}

type MenuDays = (typeof PM_COMPLIANCE_MENU)[number];

/** Draws its own button: MenuTrigger wires a plain `<button>`, not a component around one. */
function RangeMenu({
  className = "",
  label,
  children,
  onDays,
  onDates,
}: {
  className?: string;
  label?: string;
  children: ReactNode;
  onDays: (days: MenuDays) => void;
  onDates: () => void;
}) {
  return (
    <MenuTrigger>
      <button
        type="button"
        className={`hum-btn hum-btn--secondary ${className}`}
        aria-description={label}
      >
        {children}
      </button>
      <Menu placement="bottom end" aria-label={t("web.pm-compliance.title")}>
        {PM_COMPLIANCE_MENU.map((days) => (
          <MenuItem key={days} id={`d${days}`} onAction={() => onDays(days)}>
            {pmComplianceRangeText({ kind: "days", days })}
          </MenuItem>
        ))}
        <MenuItem id="dates" onAction={onDates}>
          {t("web.pm-compliance.chooseDates")}
        </MenuItem>
      </Menu>
    </MenuTrigger>
  );
}
