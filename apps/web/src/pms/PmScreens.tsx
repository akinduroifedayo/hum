import { t } from "@hum/i18n/web";
import {
  checkPmDraft,
  newPmDraft,
  PM_DEFAULT_SHARE,
  type PmCarriesRefusal,
  type PmDraft,
  type PmField,
  type PmOutcome,
  type PmPreview,
  type PmRow as PmRowData,
  type PmScheduleRow,
  type PmStateFilter,
  type PmSwitchMove,
  type PmView,
  pmAfterSave,
  pmDraftOf,
  pmFailedStepsText,
  pmGovernedText,
  pmHasTime,
  pmList,
  pmMeterInfoOf,
  pmMeterSetup,
  pmOpenOrderText,
  pmPercent,
  pmPickMeter,
  pmPointsText,
  pmPreview,
  pmRowSkipTarget,
  pmSaveBody,
  pmSkipTarget,
  pmSkipTitle,
  pmStaleText,
  pmStateFilters,
  pmSwitchLabel,
  pmSwitchOffer,
  routeList,
  routesByAsset,
  siteClock,
  siteToday,
  urgencies,
  urgencyLabels,
} from "@hum/session";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { RadioGroup } from "@/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import {
  pmAfterInstructionChange,
  pmContentsFailure,
  pmContentsProblemText,
} from "../pm-contents-model.ts";
import {
  cycleHappenedText,
  meterSettingRows,
  modeHelp,
  pmEveryText,
  pmIntervalText,
  pointFormat,
  registerDue,
  switchedText,
  toleranceHelp,
  toleranceReadout,
} from "../pm-meter-copy.ts";
import {
  type PmFormField,
  pmFirstProblem,
  pmFixSummary,
  pmMeterBlock,
  pmMeterErrors,
  pmMeterSaveBlocked,
  pmRefusedMeterField,
  pmShowsMeter,
} from "../pm-meter-model.ts";
import { pmRowNotes } from "../pm-state-model.ts";
import { isRouteDetail, type PmAnswer, type PmDetail } from "../pms-api.ts";
import {
  countText,
  daysText,
  filterText,
  hoursText,
  nextText,
  outcomeText,
  problemText,
  stateText,
  toleranceText,
} from "../pms-copy.ts";
import {
  outcomeChips,
  type PmFailure,
  pmDayText,
  pmDetailView,
  pmDueOf,
  pmFailure,
  pmListAsset,
  pmRangeText,
  pmRowView,
  pmWeekRange,
  routeRowView,
  stateChips,
} from "../pms-model.ts";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { Choice } from "../shell/Choice.tsx";
import { FieldValue } from "../shell/FieldValue.tsx";
import { FilterFold, useFolded } from "../shell/FilterFold.tsx";
import { Icon } from "../shell/Icon.tsx";
import { QuickView } from "../shell/QuickView.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import {
  EmptyView,
  LoadFailed,
  OfflineNote,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { PmAfterSave } from "./PmAfterSave.tsx";
import { PmContents, PmDetailCarries } from "./PmContents.tsx";
import { SkipDialog } from "./PmDialogs.tsx";
import { PmIntervalProposal } from "./PmIntervalProposal.tsx";
import { PmListHead, PmListMissing, PmListNotes } from "./PmListStates.tsx";
import {
  PmDueCell,
  PmMeterNoteView,
  PmNextDue,
  PmOpensAt,
} from "./PmNextDue.tsx";
import {
  LateOpen,
  PmFigure,
  PmFigures,
  PmRecordHead,
} from "./PmRecordParts.tsx";
import { PmStaleList } from "./PmStaleList.tsx";
import { PmStateNotes, SwitchDialog } from "./PmSwitch.tsx";
import {
  PmAddMeter,
  PmFixSummary,
  PmTriggerFields,
} from "./PmTriggerFields.tsx";
import {
  PmPreviewLoading,
  PmPreviewWaiting,
  PmTriggerPreviewBody,
} from "./PmTriggerPreview.tsx";
import {
  PmVersionHistory,
  PmVersionPage,
  PmVersionRow,
} from "./PmVersions.tsx";
import { PmDraftHost, type PmSetupEntry } from "./pm-drafts/PmDraftHost.tsx";
import { PmDraftSaved } from "./pm-drafts/PmDraftSaved.tsx";
import { useWidth } from "./pm-drafts/use-width.ts";
import { RouteBuilder } from "./RouteBuilder.tsx";
import { RoutePage } from "./RoutePage.tsx";
import { RouteGroup } from "./RouteRows.tsx";
import type { PmMeters } from "./usePmMeters.ts";
import type { PmKindFilter, Pms } from "./usePms.ts";
import { useStillOpen } from "./useStillOpen.ts";
import "../pms.css";
import "../routes.css";

export interface PageProps {
  pms: Pms;
  /** The meters of the asset the setup or a version names. */
  pmMeters: PmMeters;
  siteName: string;
  timeZone: string;
  notify: (message: string) => void;
  onOpenWorkOrder: (id: string) => void;
  onOpenAsset: (id: string) => void;
  onDirty: (dirty: boolean) => void;
  /** The reader's own name, so a drafted PM's notes can say `you` (#525). */
  me?: string;
  /** Back to the PM compliance report, for a PM opened from it (#523). */
  onBackToReport?: () => void;
}

export function PmsPage(props: PageProps) {
  const { pms } = props;
  if (!pms.may.read)
    return (
      <main className="shell-sheet pm-list-sheet is-washed">
        <EmptyView
          className="pm-empty"
          title={t("web.pms.listAccessTitle")}
          body={t("web.pms.listAccessBody")}
        />
      </main>
    );
  const screen = pms.screen;
  const route = pms.route?.value ?? null;
  const back =
    screen.kind === "page" &&
    screen.from === "pm-compliance" &&
    props.onBackToReport
      ? { onBack: props.onBackToReport }
      : {};
  if (screen.kind === "page" && route)
    return <RoutePage key={screen.id} {...props} detail={route} {...back} />;
  if (screen.kind === "setup" && route)
    return <RouteBuilder key={screen.id} {...props} base={route} />;
  if (screen.kind === "new_route")
    return <RouteBuilder key="new" {...props} base={null} />;
  if (screen.kind === "page")
    return <PmRecord key={screen.id} id={screen.id} {...props} {...back} />;
  if (screen.kind === "setup")
    return <PmSetup key={screen.id ?? "new"} id={screen.id} {...props} />;
  if (screen.kind === "versions")
    return (
      <PmVersionHistory
        key={screen.id}
        pms={pms}
        id={screen.id}
        timeZone={props.timeZone}
      />
    );
  if (screen.kind === "version")
    return (
      <PmVersionPage
        key={`${screen.id}/${screen.number}`}
        pms={pms}
        id={screen.id}
        number={screen.number}
        from={screen.from}
        pmMeters={props.pmMeters}
        timeZone={props.timeZone}
        onOpenWorkOrder={props.onOpenWorkOrder}
      />
    );
  if (screen.kind === "stale") return <PmStaleList {...props} />;
  return <PmRegister {...props} />;
}

export function useHeading<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

function OutcomeBadge({ outcome }: { outcome: PmView["last"] }) {
  if (!outcome)
    return <span className="pm-muted">{t("web.pms.noOutcome")}</span>;
  const chip = outcomeChips[outcome.outcome];
  return (
    <Badge color={chip.color} icon={chip.icon}>
      {outcomeText(outcome.outcome)}
    </Badge>
  );
}

export function StateBadge({ view }: { view: PmView<PmScheduleRow> }) {
  const chip = stateChips[view.state];
  return (
    <Badge color={chip.color} icon={chip.icon}>
      {stateText(view.state)}
    </Badge>
  );
}

export function PmOrderLine({
  open,
  onOpen,
}: {
  open: NonNullable<PmDetail["open"]>;
  onOpen: (id: string) => void;
}) {
  return (
    <p className="pm-open-line">
      <button
        type="button"
        className="hum-tag-id pm-order-action"
        onClick={() => onOpen(open.id)}
      >
        {open.code ?? t("web.pms.openOrder")}
        <Icon id="chevron-right" size={14} />
      </button>
      {open.status ? <StatusPill status={open.status} /> : null}
    </p>
  );
}

export function WithOrderLink({
  text,
  code,
  id,
  onOpen,
}: {
  text: string;
  code: string | null;
  id: string | null;
  onOpen: (id: string) => void;
}) {
  const at = code && id ? text.indexOf(code) : -1;
  if (!code || !id || at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <button type="button" className="audit-link" onClick={() => onOpen(id)}>
        {code}
      </button>
      {text.slice(at + code.length)}
    </>
  );
}

function PmRegister({ pms, siteName, timeZone, onOpenWorkOrder }: PageProps) {
  const heading = useHeading<HTMLHeadingElement>();
  const sheet = useRef<HTMLElement>(null);
  const today = siteToday(new Date(), timeZone);
  const saved = pms.list.saved;
  const views = saved?.value.map(pmRowView) ?? null;
  const routeViews = pms.routes.saved?.value.map(routeRowView) ?? [];
  const onRoutes = routesByAsset(routeViews.map((view) => view.pm));
  // Both kinds come together, so the groups never jump under a reader.
  const routesPending =
    !pms.routes.saved && !pms.routes.failed && pms.online && pms.routes.busy;
  const showsRoutes = pms.kind !== "asset";
  const showsAssets = pms.kind !== "route";
  const routes = showsRoutes
    ? routeList(routeViews, { query: pms.query, state: pms.filter })
    : [];
  const list =
    views && !routesPending
      ? pmList(views, (pm) => pmListAsset(pm), {
          query: pms.query,
          state: pms.filter,
          dueFirst: pms.dueFirst,
        })
      : null;
  const mayCreate = pms.may.build && pms.online;

  // Back restores the scroll the list was left at.
  const restored = useRef(false);
  const hasRows = list !== null;
  useLayoutEffect(() => {
    if (restored.current || !hasRows || !sheet.current) return;
    restored.current = true;
    sheet.current.scrollTop = pms.listScroll.current;
  }, [hasRows, pms.listScroll]);
  // The heading takes focus as the list mounts, so the row asks after it.
  useEffect(() => {
    const id = pms.leftFrom.current;
    if (!hasRows || !id) return;
    const row = sheet.current?.querySelector<HTMLElement>(`[data-pm="${id}"]`);
    row?.focus({ preventScroll: true });
  }, [hasRows, pms.leftFrom]);

  const reset = () => {
    pms.setQuery("");
    pms.setFilter("all");
    pms.setKind("all");
  };
  // A list that didn't load is not an empty one.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const groups = showsAssets ? (list?.groups ?? []) : [];
  const collapsed = groups.every((group) => folded.has(group.asset.id));
  const routesKnown = pms.routes.saved !== undefined;
  const empty =
    list !== null &&
    (list.total === 0 || !showsAssets) &&
    (!showsRoutes || (routesKnown && routeViews.length === 0));
  const noPms =
    list !== null && routesKnown && list.total + routeViews.length === 0;
  const narrowed = pms.query.trim() !== "" || pms.filter !== "all";
  // Under Routes alone there is nothing to list until the routes are here.
  const routesMissing =
    !showsAssets && !routesKnown && (pms.routes.failed || !pms.online);
  const clearFilters = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={reset}
    >
      {t("web.assets.reset")}
    </button>
  );
  const shown = (showsAssets ? (list?.shown ?? 0) : 0) + routes.length;
  const [toolsRow, toolsFolded] = useFolded();
  const noMatches =
    list !== null && shown === 0 && !empty && narrowed ? (
      <EmptyView
        className="pm-empty"
        title={
          pms.query.trim()
            ? t("web.pms.noMatchesTitle", { query: pms.query.trim() })
            : t("web.pms.noFilterTitle")
        }
        actions={clearFilters}
      />
    ) : null;

  return (
    <main
      ref={sheet}
      className="shell-sheet pm-list-sheet is-washed"
      onScroll={(e) => {
        pms.listScroll.current = e.currentTarget.scrollTop;
      }}
    >
      <header className="pm-list-head">
        <div>
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {t("web.pms.title")}
          </h1>
          <p className="pm-list-site">
            {list && routesKnown
              ? t("web.routes.listMeta", {
                  site: siteName,
                  pms: t("web.routes.assetPmCount", { count: list.total }),
                  routes: t("web.routes.routeCount", {
                    count: routeViews.length,
                  }),
                })
              : siteName}
          </p>
        </div>
        {mayCreate && !noPms ? (
          <div className="pm-list-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={pms.openNewRoute}
            >
              {t("web.routes.newRoute")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              onClick={() => pms.openSetup(null)}
            >
              <Icon id="plus" size={14} />
              {t("web.pms.newPm")}
            </button>
          </div>
        ) : null}
      </header>
      {noPms ? null : (
        <div ref={toolsRow} className="pm-list-tools wash-ground">
          <label className="tray-filter pm-search">
            <Icon id="search" size={14} />
            <span className="sr-only">{t("web.routes.search")}</span>
            <input
              type="search"
              className="hum-input"
              placeholder={t("web.pms.search")}
              value={pms.query}
              onChange={(e) => {
                setFolded(new Set());
                pms.setQuery(e.target.value);
              }}
            />
          </label>
          <FilterFold
            kind="filter"
            folded={toolsFolded}
            on={Number(pms.kind !== "all") + Number(pms.filter !== "all")}
          >
            <SegmentedControl
              aria-label={t("web.routes.kind")}
              selectedKeys={[pms.kind]}
              onSelectionChange={(keys) => {
                const [kind] = keys;
                if (kind) pms.setKind(kind as PmKindFilter);
              }}
            >
              <SegmentedControlItem id="all">
                {t("web.routes.kindAll")}
              </SegmentedControlItem>
              <SegmentedControlItem id="asset">
                {t("web.routes.kindAsset")}
              </SegmentedControlItem>
              <SegmentedControlItem id="route">
                {t("web.routes.kindRoute")}
              </SegmentedControlItem>
            </SegmentedControl>
            <label className="pm-filter">
              <span className="sr-only">{t("web.pms.stateFilter")}</span>
              <Select
                className="hum-input"
                value={pms.filter}
                onChange={(e) => pms.setFilter(e.target.value as PmStateFilter)}
              >
                {pmStateFilters.map((f) => (
                  <option key={f} value={f}>
                    {filterText(f)}
                  </option>
                ))}
              </Select>
            </label>
          </FilterFold>
          {showsAssets && (
            <FilterFold
              kind="sort"
              folded={toolsFolded}
              on={Number(pms.dueFirst)}
            >
              <Toggle
                className="wo-toggle"
                aria-description={t("web.pms.dueFirstLabel")}
                pressed={pms.dueFirst}
                onPressedChange={pms.setDueFirst}
              >
                <Icon id="arrow-down" size={14} />
                {t("web.pms.dueFirst")}
              </Toggle>
            </FilterFold>
          )}
          {groups.length > 1 && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary pm-fold"
              onClick={() =>
                setFolded(
                  collapsed
                    ? new Set()
                    : new Set(groups.map((group) => group.asset.id)),
                )
              }
            >
              {collapsed ? t("web.pms.unfold") : t("web.pms.fold")}
            </button>
          )}
          {list ? <p className="pm-list-count">{countText(shown)}</p> : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={pms.openStale}
          >
            {pmStaleText.entry()}
          </button>
        </div>
      )}
      {list === null ? (
        <PmListMissing pms={pms} />
      ) : routesMissing ? (
        <EmptyView
          className="pm-empty"
          title={
            pms.online
              ? t("web.routes.listLoadFailed")
              : t("web.routes.offlineNoneTitle")
          }
          {...(!pms.online && { body: t("web.pms.offlineNoneBody") })}
          actions={
            <>
              {pms.online ? (
                <TryAgain onClick={pms.routes.reload} busy={pms.routes.busy} />
              ) : null}
              {clearFilters}
            </>
          }
        />
      ) : empty && pms.kind !== "route" ? (
        <EmptyView
          className="pm-empty"
          title={
            pms.kind === "asset" && !noPms
              ? t("web.pms.emptyAssetTitle")
              : t("web.pms.emptyTitle")
          }
          body={
            pms.may.build
              ? t("web.pms.emptyBody")
              : t("web.pms.emptyViewerBody")
          }
          actions={
            mayCreate || (pms.kind === "asset" && !noPms) ? (
              <>
                {mayCreate ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => pms.openSetup(null)}
                  >
                    <Icon id="plus" size={14} />
                    {t("web.pms.newPm")}
                  </button>
                ) : null}
                {mayCreate && noPms ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={pms.openNewRoute}
                  >
                    {t("web.routes.newRoute")}
                  </button>
                ) : null}
                {pms.kind === "asset" && !noPms ? clearFilters : null}
              </>
            ) : undefined
          }
        />
      ) : (
        <div className="pm-table-wrap wash-card">
          <PmListNotes pms={pms} timeZone={timeZone} />
          {pms.online && pms.routes.failed ? (
            <div className="wo-note pm-note" role="status">
              <Icon id="alert" size={16} />
              <p>{t("web.routes.listLoadFailed")}</p>
              <TryAgain onClick={pms.routes.reload} busy={pms.routes.busy} />
            </div>
          ) : null}
          <table className="pm-table">
            <PmListHead />
            {routes.length || empty ? (
              <RouteGroup
                routes={routes}
                today={today}
                onOpen={pms.openPm}
                {...(empty && { onNew: mayCreate ? pms.openNewRoute : null })}
              />
            ) : null}
            {groups.map((group) => (
              <tbody key={group.asset.id}>
                <tr className="pm-asset-row">
                  <th scope="colgroup" colSpan={6}>
                    <div className="pm-asset-tools">
                      <button
                        type="button"
                        className="pm-asset-head"
                        aria-expanded={!folded.has(group.asset.id)}
                        onClick={() =>
                          setFolded((previous) => {
                            const next = new Set(previous);
                            if (!next.delete(group.asset.id))
                              next.add(group.asset.id);
                            return next;
                          })
                        }
                      >
                        <Icon id="chevron-right" size={15} />
                        <span className="pm-asset-icon" aria-hidden="true">
                          <Icon id="cube" size={16} />
                        </span>
                        {group.asset.code ? (
                          <span className="hum-tag-id">{group.asset.code}</span>
                        ) : null}
                        <span className="pm-asset-name">
                          {group.asset.name}
                        </span>
                        {group.asset.location ? (
                          <span className="pm-muted">
                            {group.asset.location}
                          </span>
                        ) : null}
                        <AlsoOnRoutes
                          count={onRoutes.get(group.asset.id) ?? 0}
                        />
                      </button>
                      <QuickView
                        label={group.asset.name}
                        trigger={
                          <>
                            <span className="pm-group-count">
                              {group.items.reduce(
                                (count, item) =>
                                  count +
                                  (item.kind === "row" ? 1 : item.rows.length),
                                0,
                              )}
                            </span>
                            <Icon id="chevron-down" size={14} />
                          </>
                        }
                      >
                        {(close) => (
                          <div className="quick-list">
                            {group.items
                              .flatMap((item) =>
                                item.kind === "row"
                                  ? [item.row]
                                  : [...item.rows],
                              )
                              .map((view) => (
                                <button
                                  className="quick-line"
                                  type="button"
                                  key={view.pm.id}
                                  onClick={() => {
                                    close();
                                    pms.openPm(view.pm.id);
                                  }}
                                >
                                  <span>
                                    {view.pm.title}
                                    <small>
                                      {nextText(view.next, today)} ·{" "}
                                      {pmIntervalText(view.pm)}
                                    </small>
                                  </span>
                                  <Icon id="chevron-right" size={14} />
                                </button>
                              ))}
                          </div>
                        )}
                      </QuickView>
                    </div>
                  </th>
                </tr>
                {!folded.has(group.asset.id) &&
                  group.items.flatMap((item) =>
                    item.kind === "row"
                      ? [
                          <PmRow
                            key={item.row.pm.id}
                            view={item.row}
                            today={today}
                            onOpen={pms.openPm}
                            onOpenWorkOrder={onOpenWorkOrder}
                          />,
                        ]
                      : [
                          <tr
                            key={`week:${item.week_start}`}
                            className="pm-week-row"
                          >
                            <td colSpan={6}>
                              <Icon id="calendar" size={14} />
                              {t("web.pms.weekBand", {
                                range: pmWeekRange(item.week_start),
                              })}
                            </td>
                          </tr>,
                          ...item.rows.map((view) => (
                            <PmRow
                              key={view.pm.id}
                              view={view}
                              today={today}
                              onOpen={pms.openPm}
                              onOpenWorkOrder={onOpenWorkOrder}
                            />
                          )),
                        ],
                  )}
              </tbody>
            ))}
          </table>
          {noMatches}
        </div>
      )}
    </main>
  );
}

function AlsoOnRoutes({ count }: { count: number }) {
  return count > 0 ? (
    <span className="route-also-on">{t("web.routes.alsoOn", { count })}</span>
  ) : null;
}

function PmRow({
  view,
  today,
  onOpen,
  onOpenWorkOrder,
}: {
  onOpenWorkOrder: (id: string) => void;
  view: PmView<PmRowData>;
  today: string;
  onOpen: (id: string) => void;
}) {
  const { pm } = view;
  const due = pmDueOf(pm, new Date(), today);
  const dueCell =
    due && registerDue(due, today) ? (
      <PmDueCell view={due} today={today} />
    ) : null;
  const notes = pmRowNotes(view);
  const open = view.open;
  return (
    <tr className="pm-row">
      <td className="pm-row-main">
        <button
          type="button"
          className="pm-row-open"
          data-pm={pm.id}
          title={[pm.title, ...notes].join(" · ")}
          onClick={() => onOpen(pm.id)}
        >
          <span className="pm-row-title">{pm.title}</span>
          {pm.code ? <span className="hum-tag-id">{pm.code}</span> : null}
          {notes.length ? (
            <span className="pm-row-notes">
              {notes.map((note, i) => (
                <span key={note}>{i ? ` · ${note}` : note}</span>
              ))}
            </span>
          ) : null}
          <span className="pm-row-interval-line">{pmIntervalText(pm)}</span>
          <span className="sr-only pm-row-last-said">
            {t("web.pms.colLast")}{" "}
            {view.last
              ? outcomeText(view.last.outcome)
              : t("web.pms.noOutcome")}
          </span>
        </button>
      </td>
      <td className="pm-row-interval wo-mono-reading">{pmIntervalText(pm)}</td>
      {dueCell ? (
        <td className="pm-row-due">{dueCell}</td>
      ) : (
        <td
          className={
            view.next.kind === "date"
              ? "pm-row-due wo-mono-reading"
              : "pm-row-due pm-muted"
          }
        >
          {nextText(view.next, today)}
        </td>
      )}
      <td className="pm-row-state">
        <div className="pm-row-schedule">
          <StateBadge view={view} />
          {open?.code && (
            <button
              type="button"
              className="audit-link pm-order"
              aria-label={`${t("web.pms.openOrder")} ${open.code}`}
              onClick={() => onOpenWorkOrder(open.id)}
            >
              {open.code} <Icon id="chevron-right" size={14} />
            </button>
          )}
        </div>
      </td>
      <td className="pm-row-last">
        <OutcomeBadge outcome={view.last} />
      </td>
      <td className="pm-chevron-col" aria-hidden="true">
        <Icon id="chevron-right" size={16} />
      </td>
    </tr>
  );
}

export function Crumbs({
  pms,
  current,
  onList,
  onBack,
}: {
  pms: Pms;
  current: string;
  onList?: () => void;
  onBack?: (() => void) | undefined;
}) {
  if (onBack)
    return (
      <header className="sheet-head pm-head">
        <button type="button" className="at-crumb pm-back" onClick={onBack}>
          <Icon id="chevron-right" size={14} />
          {t("web.pm-compliance.backToReport")}
        </button>
      </header>
    );
  return (
    <header className="sheet-head pm-head">
      <ol className="sheet-crumbs is-chevron at-crumbs pm-crumbs">
        <li>
          <button
            type="button"
            className="at-crumb"
            onClick={onList ?? pms.openList}
          >
            {t("web.pms.title")}
          </button>
        </li>
        <li aria-current="page">{current}</li>
      </ol>
    </header>
  );
}

export function DetailMissing({ pms, heading }: { pms: Pms; heading: string }) {
  const opensRoute = pms.routes.saved?.value.some((r) => r.id === pms.pmId);
  if (pms.detail.failed === "role_refused" || pms.detail.failed === "not_found")
    return (
      <EmptyView
        className="pm-empty"
        title={t("web.pms.accessTitle")}
        body={t("web.pms.accessBody")}
        actions={
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={pms.openList}
          >
            {t("web.pms.backToPms")}
          </button>
        }
      />
    );
  if (!pms.online)
    return (
      <LoadFailed
        className="pm-empty"
        offline
        title={t("web.pms.pmOfflineNoneTitle")}
        body={t("web.pms.pmOfflineNoneBody")}
        onRetry={pms.detail.reload}
      />
    );
  if (pms.detail.failed)
    return (
      <LoadFailed
        className="pm-empty"
        title={
          opensRoute
            ? t("web.routes.loadFailed")
            : t("web.pms.pmLoadFailedTitle")
        }
        body={t("web.pms.loadFailedBody")}
        onRetry={pms.detail.reload}
        busy={pms.detail.busy}
      />
    );
  return (
    <div className="pm-skeleton-page">
      <h1 className="sr-only">{heading}</h1>
      <SkeletonLines
        rows={5}
        widths={["48%", "32%", "100%", "100%", "72%"]}
        label={t("web.pms.loadingPm")}
      />
    </div>
  );
}

export function DetailNotes({ pms, timeZone }: { pms: Pms; timeZone: string }) {
  const saved = pms.detail.saved ?? pms.route;
  if (!saved) return null;
  if (!pms.online)
    return (
      <OfflineNote
        className="pm-note"
        body={`${t("web.pms.pmOfflineSaved")} ${siteClock(saved.at, timeZone)}`}
      />
    );
  if (pms.detail.failed)
    return (
      <div className="wo-note pm-note" role="status">
        <Icon id="alert" size={16} />
        <p>{t("web.pms.pmRefreshFailed")}</p>
        <TryAgain onClick={pms.detail.reload} busy={pms.detail.busy} />
      </div>
    );
  return null;
}

function PmRecord({
  id,
  pms,
  timeZone,
  notify,
  onOpenWorkOrder,
  onOpenAsset,
  onBack,
}: PageProps & { id: string; onBack?: () => void }) {
  const heading = useHeading<HTMLHeadingElement>();
  const today = siteToday(new Date(), timeZone);
  const detail = pms.detail.saved?.value ?? null;
  const activity = useRecordActivity(
    "pm",
    id,
    detail?.pm.title ?? "",
    detail !== null,
  );
  const skipButton = useRef<HTMLButtonElement>(null);
  const switchButton = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState<PmSwitchMove | null>(null);
  const beside = useWidth() === "wide";
  if (!detail)
    return (
      <section className="shell-sheet pm-sheet">
        <Crumbs pms={pms} current={t("web.pms.crumbRecord")} onBack={onBack} />
        <div className="pm-body">
          <DetailMissing pms={pms} heading={t("web.pms.crumbRecord")} />
        </div>
      </section>
    );
  const view = pmDetailView(detail);
  const { pm } = view;
  const due = pmDueOf(pm, new Date(), today);
  const unit = pm.meter?.unit ?? "";
  const points = pointFormat(today, unit);
  const nextPoint = due
    ? registerDue(due, today)?.lead
    : view.next.kind === "date"
      ? nextText(view.next, today)
      : null;
  const target =
    pmHasTime(pm) && !pm.meter_id
      ? pmSkipTarget({ ...view, pm })
      : pmRowSkipTarget(view, detail.open);
  const failed =
    view.last &&
    pmFailedStepsText(view.last, {
      word: outcomeText(view.last.outcome),
      reading: pointFormat(today, cycleUnit(view.last)).reading,
    });
  const openText = detail.open ? pmOpenOrderText(detail.open, points) : null;
  const late = detail.open?.late === true && view.state !== "paused";
  const openLine = late ? "pm-meta is-late" : "pm-meta";
  const mayEdit = pms.may.build && pms.online && view.state !== "ended";
  const maySkip = pms.may.skip && pms.online && target !== null;
  const offer = pmSwitchOffer(view, pms.may, pms.online);

  return (
    <section className="shell-sheet pm-sheet pm-record">
      <Crumbs pms={pms} current={t("web.pms.crumbRecord")} onBack={onBack} />
      <div className="pm-body">
        <PmRecordHead
          title={pm.title}
          headingRef={heading}
          facts={[
            [
              "code",
              pm.code ? <span className="hum-tag-id">{pm.code}</span> : null,
            ],
            ["state", <StateBadge key="state" view={view} />],
            ["interval", pmEveryText(pm)],
            [
              "asset",
              pm.asset_name || pm.asset_code ? (
                <>
                  {pm.asset_name ? (
                    <button
                      type="button"
                      className="audit-link pm-asset-link"
                      onClick={() => onOpenAsset(pm.asset_id)}
                    >
                      {pm.asset_name}
                    </button>
                  ) : null}
                  {pm.asset_code ? (
                    <span className="hum-tag-id">{pm.asset_code}</span>
                  ) : null}
                </>
              ) : null,
            ],
            ["location", pm.location_name],
            [
              "due",
              beside || !nextPoint
                ? null
                : t("web.routes.nextDueNarrow", { date: nextPoint }),
            ],
          ]}
        >
          <div className="pm-actions">
            <SectionMenu scope=".pm-sheet" headings=".pm-body h2" />

            {mayEdit ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => pms.openSetup(pm.id)}
              >
                <Icon id="gear" size={14} />
                {t("web.pms.editPm")}
              </button>
            ) : null}
            {offer ? (
              <button
                ref={switchButton}
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setSwitching(offer)}
              >
                {pmSwitchLabel(offer)}
              </button>
            ) : null}
            {maySkip ? (
              <button
                ref={skipButton}
                type="button"
                className="hum-btn pm-ghost"
                onClick={() => pms.setSkipping(true)}
              >
                {t("web.pms.skipCycle")}
              </button>
            ) : null}
          </div>
        </PmRecordHead>
        <DetailNotes pms={pms} timeZone={timeZone} />
        <PmStateNotes
          view={view}
          timeZone={timeZone}
          onOpenWorkOrder={onOpenWorkOrder}
        />
        <PmIntervalProposal
          pms={pms}
          detail={detail}
          timeZone={timeZone}
          notify={notify}
          onOpenWorkOrder={onOpenWorkOrder}
        />
        {pm.meter_id ? (
          <PmMeterNoteView
            note={detail.meter_note}
            pm={pm.title}
            meter={pm.meter?.name ?? ""}
            unit={unit}
            timeZone={timeZone}
          />
        ) : null}
        <div className="pm-columns">
          <div className="pm-main">
            {detail.ai_drafted ? (
              <PmDraftSaved
                pms={pms}
                detail={detail}
                timeZone={timeZone}
                notify={notify}
              />
            ) : null}
            <section className="pm-section" aria-labelledby="pm-contents">
              <h2 id="pm-contents" className="hum-type-title-section">
                {t("web.pm-contents.contents")}
              </h2>
              <PmDetailCarries
                key={pms.siteId}
                id={pm.id}
                pms={pms}
                onEdit={
                  mayEdit
                    ? (row) => pms.openSetup(pm.id, undefined, row)
                    : undefined
                }
                checklist={pm.checklist ?? []}
                instructions={detail.instructions}
                parts={pm.parts ?? []}
              />
            </section>
            <section className="pm-section" aria-labelledby="pm-history">
              <h2 id="pm-history" className="hum-type-title-section">
                {t("web.pms.history")}
              </h2>
              {detail.outcomes.length === 0 ? (
                <div className="pm-section-empty">
                  <p>{t("web.pms.noHistoryTitle")}</p>
                  <p className="pm-muted">{t("web.pms.noHistoryBody")}</p>
                </div>
              ) : (
                <div className="pm-history">
                  <table className="pm-history-table">
                    <thead>
                      <tr>
                        <th scope="col">{t("web.pms.colDue")}</th>
                        <th scope="col">{t("web.pms.colOutcome")}</th>
                        <th scope="col">{t("web.pms.colHappened")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.outcomes.map((o) => (
                        <tr key={o.id}>
                          <td className="wo-mono-reading">
                            {pmPointsText(
                              o,
                              pointFormat(today, cycleUnit(o)),
                            ) ?? t("web.pms.notSet")}
                          </td>
                          <td>
                            <OutcomeBadge outcome={o} />
                          </td>
                          <td>
                            <WithOrderLink
                              text={cycleHappenedText(o, today, cycleUnit(o))}
                              code={o.work_order_code}
                              id={o.work_order_id}
                              onOpen={onOpenWorkOrder}
                            />
                            <Governed
                              className="pm-muted"
                              outcome={o}
                              today={today}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
          <div className="pm-side-column">
            <PmFigures>
              <PmFigure label={t("web.pms.cardNext")}>
                {due ? (
                  <PmNextDue
                    view={due}
                    today={today}
                    timeZone={timeZone}
                    openCode={detail.open?.code ?? null}
                    noPoint={nextText(view.next, today)}
                  />
                ) : (
                  <>
                    <p
                      className={
                        view.next.kind === "date"
                          ? "pm-readout-value"
                          : "pm-readout-words"
                      }
                    >
                      {nextText(view.next, today)}
                    </p>
                    {view.next.kind === "date" ? (
                      <p className="pm-meta">{pmEveryText(pm)}</p>
                    ) : null}
                  </>
                )}
              </PmFigure>
              <PmFigure label={t("web.pms.cardOpen")}>
                {detail.open ? (
                  <>
                    <PmOrderLine open={detail.open} onOpen={onOpenWorkOrder} />
                    {late ? <LateOpen /> : null}
                    {openText ? (
                      <p className={openLine}>
                        {openText.window
                          ? t("web.pms.openDue", {
                              date: openText.due,
                              range: openText.window,
                            })
                          : openText.due}
                      </p>
                    ) : view.open?.due_on ? (
                      <p className={openLine}>
                        {view.open.on_time_from && view.open.on_time_through
                          ? t("web.pms.openDue", {
                              date: pmDayText(view.open.due_on, today),
                              range: pmRangeText(
                                view.open.on_time_from,
                                view.open.on_time_through,
                              ),
                            })
                          : pmDayText(view.open.due_on, today)}
                      </p>
                    ) : null}
                    {openText?.caption ? (
                      <p className="pm-muted">{openText.caption}</p>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p className="pm-readout-words">
                      {t("web.pms.noOpenOrder")}
                    </p>
                    {due ? (
                      <PmOpensAt view={due} unit={unit} today={today} />
                    ) : null}
                  </>
                )}
              </PmFigure>
              <PmFigure label={t("web.pms.colLast")}>
                {failed ? (
                  <>
                    <p className="pm-readout-words">{failed.title}</p>
                    <p className="pm-meta">{failed.line}</p>
                  </>
                ) : view.last ? (
                  <>
                    <OutcomeBadge outcome={view.last} />
                    <p className="pm-meta">
                      {cycleHappenedText(
                        view.last,
                        today,
                        cycleUnit(view.last),
                      )}
                    </p>
                  </>
                ) : (
                  <p className="pm-readout-words">{t("web.pms.noOutcome")}</p>
                )}
                {view.last ? (
                  <Governed
                    className="pm-meta"
                    outcome={view.last}
                    today={today}
                  />
                ) : null}
              </PmFigure>
            </PmFigures>
            <aside className="pm-side" aria-labelledby="pm-settings">
              <h2 id="pm-settings" className="hum-type-title-section">
                {t("web.pms.settings")}
              </h2>
              {detail.version ? (
                <PmVersionRow
                  version={detail.version}
                  timeZone={timeZone}
                  onOpen={() => pms.openVersions(pm.id)}
                />
              ) : null}
              <SettingsReadout
                pm={pm}
                tolerance={toleranceText(view.tolerance)}
                today={today}
                pms={pms}
              />
            </aside>
          </div>
          {activity ? (
            <section
              className="pm-section pm-activity"
              aria-labelledby="pm-activity"
            >
              <h2 id="pm-activity" className="hum-type-title-section">
                {t("web.pms.activity")}
              </h2>
              <RecordActivity activity={activity} />
            </section>
          ) : null}
        </div>
      </div>
      {pms.afterSave ? (
        <PmAfterSave
          outcome={pms.afterSave}
          api={pms.api}
          siteId={pms.siteId}
          pmId={pm.id}
          online={pms.online}
          today={today}
          unit={unit}
          onApplied={(next) => {
            pms.detail.put(next);
            pms.list.reload();
            pms.setAfterSave(null);
            if (next.open?.code && next.version)
              notify(
                t("web.pm-contents.updated", {
                  code: next.open.code,
                  number: next.version.number,
                }),
              );
            heading.current?.focus();
          }}
          onRefreshed={(next) => pms.detail.put(next)}
          onSignedOut={pms.onSignedOut}
          onClose={() => {
            pms.setAfterSave(null);
            heading.current?.focus();
          }}
        />
      ) : null}
      {switching ? (
        <SwitchDialog
          move={switching}
          view={view}
          today={today}
          online={pms.online}
          send={(reason) =>
            switching === "off"
              ? pms.api.switchOff(pms.siteId, pm.id, reason)
              : pms.api.switchOn(pms.siteId, pm.id)
          }
          read={() => pms.api.detail(pms.siteId, pm.id)}
          onDone={(next) => {
            pms.detail.put(next);
            pms.list.reload();
            setSwitching(null);
            notify(switchedText(switching, next, today));
            heading.current?.focus();
          }}
          onRead={(now) => {
            pms.detail.put(now);
            pms.list.reload();
          }}
          onLeft={(answer) => {
            setSwitching(null);
            if (answer.kind === "signed_out") return pms.onSignedOut();
            if (answer.role) pms.deny("build");
            pms.detail.reload();
            heading.current?.focus();
          }}
          onOpenWorkOrder={onOpenWorkOrder}
          onClose={() => {
            setSwitching(null);
            (switchButton.current ?? heading.current)?.focus();
          }}
        />
      ) : null}
      {pms.skipping && target ? (
        <SkipDialog
          target={target}
          title={pm.meter_id ? pmSkipTitle(target, points) : null}
          today={today}
          online={pms.online}
          onClose={() => {
            pms.setSkipping(false);
            skipButton.current?.focus();
          }}
          onSkip={(body) => pms.api.skip(pms.siteId, pm.id, body)}
          onSkipped={(next) => {
            pms.detail.put(next);
            pms.list.reload();
            pms.setSkipping(false);
            notify(t("web.pms.skipped"));
            heading.current?.focus();
          }}
          onRefused={(failure) => {
            pms.setSkipping(false);
            if (failure === "signed_out") pms.onSignedOut();
            else pms.detail.reload();
          }}
        />
      ) : null}
    </section>
  );
}

/** A cycle's own meter's unit: its PM may have moved to another meter since. */
const cycleUnit = (outcome: PmOutcome) => outcome.meter_unit ?? "";

function Governed({
  className,
  outcome,
  today,
}: {
  className: string;
  outcome: PmOutcome;
  today: string;
}) {
  const text = pmGovernedText(outcome, pointFormat(today, cycleUnit(outcome)));
  return text ? <p className={className}>{text}</p> : null;
}

function SettingsReadout({
  pm,
  tolerance,
  today,
  pms,
}: {
  pm: PmRowData;
  tolerance: string;
  today: string;
  pms: Pms;
}) {
  const subType = pm.sub_type_id
    ? pms.lookups?.subTypes.find((s) => s.id === pm.sub_type_id)?.name
    : null;
  const crew = pm.default_crew_id
    ? pms.lookups?.crews.find((c) => c.id === pm.default_crew_id)?.name
    : null;
  const schedule: [string, ReactNode] = [
    t("web.pms.schedule"),
    pm.mode === "fixed" ? t("web.pms.mode.fixed") : t("web.pms.mode.floating"),
  ];
  const meterRows = meterSettingRows(pm, today);
  const triggerRows: [string, ReactNode, boolean?][] = meterRows
    ? [...meterRows, schedule]
    : pmHasTime(pm)
      ? [
          [t("web.pms.trigger"), t("web.pms.triggerTime")],
          [t("web.pms.interval"), daysText(pm.interval_days), true],
          schedule,
          [t("web.pms.startDate"), pmDayText(pm.start_on, today, true), true],
          [t("web.pms.leadTime"), daysText(pm.lead_days), true],
        ]
      : [schedule];
  const rows: [string, ReactNode, boolean?][] = [
    ...triggerRows,
    [t("web.pms.toleranceWindow"), tolerance],
    [t("web.pms.urgency"), urgencyLabels[pm.urgency]],
    [
      t("web.pms.estimatedHours"),
      pm.estimated_hours === null
        ? t("web.pms.notSet")
        : hoursText(pm.estimated_hours),
      pm.estimated_hours !== null,
    ],
  ];
  if (!pm.default_crew_id)
    rows.push([t("web.pms.defaultCrew"), t("web.pms.notSet")]);
  else if (crew) rows.push([t("web.pms.defaultCrew"), crew]);
  rows.push([t("web.pms.workType"), t("web.pms.workTypePreventive")]);
  if (subType) rows.push([t("web.pms.subType"), subType]);
  return (
    <dl className="pm-settings">
      {rows.map(([term, value, mono]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd className={mono ? "wo-mono-reading" : undefined}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PmSetup(props: PageProps & { id: string | null }) {
  const { id, pms } = props;
  const detail = id ? (pms.detail.saved?.value ?? null) : null;
  if (id && !detail)
    return (
      <section className="shell-sheet pm-sheet">
        <Crumbs pms={pms} current={t("web.pms.crumbSetup")} />
        <div className="pm-body">
          <DetailMissing pms={pms} heading={t("web.pms.setupEdit")} />
        </div>
      </section>
    );
  if (!id && pms.may.build)
    return (
      <PmDraftHost
        {...props}
        form={(entry, onDirty) => (
          <PmSetupForm {...props} base={null} entry={entry} onDirty={onDirty} />
        )}
      />
    );
  return <PmSetupForm {...props} base={detail} />;
}

function PmSetupForm({
  id,
  pms,
  pmMeters,
  siteName,
  timeZone,
  notify,
  onDirty,
  base: opened,
  entry,
}: PageProps & {
  id: string | null;
  base: PmDetail | null;
  /** New PM's `Draft with Hum`, when the person may draft. */
  entry?: PmSetupEntry;
}) {
  const heading = useHeading<HTMLHeadingElement>();
  const stillOpen = useStillOpen();
  const section = pms.screen.kind === "setup" ? pms.screen.section : undefined;
  useEffect(() => {
    if (!section) return;
    const target = document.getElementById(`pm-edit-${section}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [section]);
  const today = siteToday(new Date(), timeZone);
  /** The PM the draft is saved over: the one opened, or the current one after a refused save. */
  const [original, setOriginal] = useState(opened);
  const [start] = useState<PmDraft>(() =>
    opened
      ? pmDraftOf(opened.pm)
      : newPmDraft(
          today,
          pms.screen.kind === "setup" ? (pms.screen.asset ?? "") : "",
        ),
  );
  const [draft, setDraft] = useState(start);
  const [touched, setTouched] = useState<ReadonlySet<PmFormField>>(new Set());
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    kind: PmFailure;
    field?: string;
  } | null>(null);
  const [current, setCurrent] = useState<PmDetail | null>(null);
  const [currentBusy, setCurrentBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [previewTry, setPreviewTry] = useState(0);
  const [refusedContents, setRefusedContents] =
    useState<PmCarriesRefusal | null>(null);
  const [stopped, setStopped] = useState<PmCarriesRefusal | null>(null);
  // The keyed detail read counts instruction changes and says which one its
  // answer was asked for after, so no answer from before the latest one counts.
  const { change, confirmed } = pms.detail;
  const [openedAt] = useState(confirmed);
  const instructionsChanged = change !== openedAt;
  const waiting = confirmed !== change;
  const { snapshot: base, saveBase } =
    instructionsChanged && original && opened
      ? pmAfterInstructionChange(original, opened)
      : { snapshot: original, saveBase: original };
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);

  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const onForm = entry?.onForm;
  useEffect(() => onForm?.(draft), [onForm, draft]);

  const siteShare =
    pms.siteShare ??
    (base && base.pm.tolerance_share === null
      ? base.pm.effective_tolerance_share
      : undefined) ??
    PM_DEFAULT_SHARE;
  const { setAssetId } = pmMeters;
  useEffect(() => setAssetId(draft.asset_id), [draft.asset_id, setAssetId]);
  const meterList =
    pmMeters.assetId === draft.asset_id
      ? pmMeters.meters.list
      : { saved: undefined, failed: false };
  const meterSummaries = meterList.saved?.value;
  const trigger = draft.trigger ?? "time";
  const check = checkPmDraft(draft, {
    today,
    siteShare,
    meters: meterSummaries,
  });
  const meterBlock = pmMeterBlock({
    assetId: draft.asset_id,
    meterId: draft.meter_id ?? "",
    list: { saved: meterSummaries, failed: meterList.failed },
    online: pms.online,
    actions: pmMeters.meters.actions,
  });
  const chosenMeter = meterBlock.kind === "choose" ? meterBlock.chosen : null;
  const meterSetup = pmMeterSetup(
    draft,
    chosenMeter ?? undefined,
    meterSummaries,
  );
  const chosenSummary = meterSummaries?.find((m) => m.id === chosenMeter?.id);
  const meterInfo = chosenSummary
    ? pmMeterInfoOf(chosenSummary, new Date().toISOString())
    : base && base.pm.meter?.id === draft.meter_id
      ? base.pm.meter
      : null;
  const unit = chosenMeter?.unit ?? meterInfo?.unit ?? "";
  const refusedMeter = pmRefusedMeterField(failure);
  const fix = trigger === "time" ? null : pmFixSummary(check, trigger, tried);
  const assets = (pms.lookups?.assets ?? []).filter(
    (a) => a.state !== "retired" || a.id === draft.asset_id,
  );
  const asset = assets.find((a) => a.id === draft.asset_id);
  let preview: PmPreview;
  try {
    void previewTry;
    preview = pmPreview(draft, {
      today,
      siteShare,
      assetState: asset?.state,
      current: base?.pm,
      open: base?.open ?? null,
      lastDue: base?.outcomes[0]?.due_on ?? null,
      meter: meterInfo,
    });
  } catch {
    preview = { kind: "failed", code: "trigger_out_of_range" };
  }

  const set = <K extends keyof PmDraft>(key: K, value: PmDraft[K]) => {
    setDraft((was) => ({ ...was, [key]: value }));
    if (failure?.kind === "field" && failure.field === key) setFailure(null);
  };
  const touch = (field: PmFormField) =>
    setTouched((was) => (was.has(field) ? was : new Set(was).add(field)));
  const onDraft = (change: (was: PmDraft) => PmDraft) => {
    const next = change(draft);
    setDraft(next);
    const changed = (Object.keys(next) as (keyof PmDraft)[]).find(
      (key) => key === failure?.field && next[key] !== draft[key],
    );
    if (failure?.kind === "field" && changed) setFailure(null);
  };

  const errorOf = (field: PmField): string | null => {
    if (failure?.kind === "asset_retired" && field === "asset_id")
      return t("web.pms.assetRetiredSave");
    if (failure?.kind === "field" && failure.field === field) {
      const problem = check.problems[field];
      return problem
        ? problemText(field, problem, check.leadMax)
        : t("web.pms.problem.field");
    }
    const problem = check.problems[field];
    if (!problem) return null;
    // The lead limit shows as soon as it is broken; the rest after a try or a visit.
    if (problem === "lead_not_shorter" || tried || touched.has(field))
      return problemText(field, problem, check.leadMax);
    return null;
  };

  async function save(event: FormEvent) {
    // A dialog's own form inside the setup bubbles its submit here.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (busy || waiting) return;
    setTried(true);
    if (!check.ok) {
      const first = pmFirstProblem(check, trigger);
      if (first) document.getElementById(`pm-${first}`)?.focus();
      else if (check.contents) setStopped({ ...check.contents });
      return;
    }
    if (!pms.online) return;
    setBusy(true);
    setFailure(null);
    setRefusedContents(null);
    const result = await pms.api.save(
      pms.siteId,
      id,
      pmSaveBody(draft, {
        editTolerance: pms.may.editTolerance,
        current: saveBase?.pm,
      }),
    );
    setBusy(false);
    if (result.ok) {
      pms.list.reload();
      if (id) pms.detail.put(result.value);
      // "PM saved" names no PM, so it would speak for the one open now.
      if (!id)
        notify(
          t("web.pms.created", {
            code: result.value.pm.code ?? result.value.pm.title,
          }),
        );
      if (!stillOpen()) return;
      if (id) notify(t("web.pms.saved"));
      onDirty(false);
      afterSaved(result.value);
      return;
    }
    const kind = pmFailure(result.error);
    if (kind === "signed_out") {
      pms.onSignedOut();
      return;
    }
    if (!stillOpen()) return;
    const contents = pmContentsFailure(result.error);
    if (contents) {
      setRefusedContents(contents);
      setStopped(contents);
      return;
    }
    const field = "field" in result.error ? result.error.field : undefined;
    setFailure({ kind, field });
    if (kind === "field" && field)
      document.getElementById(`pm-${field}`)?.focus();
  }

  async function openCurrent() {
    if (!id || currentBusy) return;
    setCurrentBusy(true);
    const result = await pms.api.detail(pms.siteId, id);
    setCurrentBusy(false);
    if (result.ok && !stillOpen()) return;
    if (result.ok && !isRouteDetail(result.value)) {
      setCurrent(result.value);
      setOriginal(result.value);
      pms.detail.put(result.value);
      setFailure(null);
      return;
    }
    const kind = result.ok ? "failed" : pmFailure(result.error);
    if (kind === "signed_out") pms.onSignedOut();
    else setFailure({ kind });
  }

  function afterSaved(saved: PmAnswer) {
    const outcome = pmAfterSave(saved, { apply: pms.may.apply });
    pms.setAfterSave(
      outcome.kind === "none" ? null : { pmId: saved.pm.id, outcome },
    );
    pms.openPm(saved.pm.id);
  }

  async function close() {
    if (!id || !instructionsChanged) return pms.closeSetup();
    const result = await pms.api.detail(pms.siteId, id);
    if (!stillOpen()) return;
    if (!result.ok) return pms.closeSetup();
    pms.detail.put(result.value);
    pms.list.reload();
    afterSaved(result.value);
  }

  const cancel = () => (dirty ? setLeaving(true) : void close());
  const contentsProblem = refusedContents ?? (tried ? check.contents : null);
  const lookups = pms.lookups;
  const lookupsLoading = lookups === null && pms.online;

  const note =
    failure?.kind === "changed" ? (
      <div className="pm-form-note is-alert" role="alert">
        <Icon id="alert" size={16} />
        <div>
          <p className="pm-form-note-title">{t("web.pms.changedTitle")}</p>
          <p>{t("web.pms.changedBody")}</p>
        </div>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-busy={currentBusy || undefined}
          disabled={currentBusy || !pms.online}
          onClick={() => void openCurrent()}
        >
          {t("web.pms.openCurrent")}
        </button>
      </div>
    ) : failure?.kind === "access" ? (
      <div className="pm-form-note is-alert" role="alert">
        <Icon id="lock" size={16} />
        <div>
          <p className="pm-form-note-title">{t("web.pms.accessTitle")}</p>
          <p>{t("web.pms.accessBody")}</p>
        </div>
      </div>
    ) : failure?.kind === "failed" || failure?.kind === "cycle_changed" ? (
      <div className="pm-form-note is-alert" role="alert">
        <Icon id="alert" size={16} />
        <div>
          <p className="pm-form-note-title">{t("web.pms.saveFailedTitle")}</p>
          <p>{t("web.pms.saveFailedBody")}</p>
        </div>
      </div>
    ) : !pms.online || failure?.kind === "offline" ? (
      <OfflineNote
        className="pm-form-offline"
        body={`${t("web.pms.offlineSaveTitle")}. ${t("web.pm-contents.offlineDraftBody")}`}
      />
    ) : refusedContents ? (
      <div className="pm-form-note is-alert" role="alert">
        <Icon id="alert" size={16} />
        <p>{pmContentsProblemText(refusedContents)}</p>
      </div>
    ) : current ? (
      <div className="pm-form-note" role="status">
        <Icon id="info" size={16} />
        <p>{t("web.pms.currentShown")}</p>
      </div>
    ) : null;

  const mayBuild = pms.may.build;

  return (
    <section className="shell-sheet pm-sheet" hidden={entry?.hidden}>
      <Crumbs
        pms={pms}
        current={t("web.pms.crumbSetup")}
        onList={() => (dirty ? setLeaving(true) : pms.openList())}
      />
      <form
        className="pm-body pm-setup"
        noValidate
        onSubmit={(e) => void save(e)}
      >
        <div className="pm-setup-head">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {id ? t("web.pms.setupEdit") : t("web.pms.setupNew")}
          </h1>
          <p className="pm-list-site">{base ? base.pm.title : siteName}</p>
        </div>
        <div className="pm-setup-main">
          {entry?.note}
          {note}
          {fix ? <PmFixSummary count={fix.count} /> : null}
          <fieldset className="pm-card" disabled={busy || !mayBuild}>
            <legend className="hum-type-title-section">
              {t("web.pms.details")}
            </legend>
            <div className="pm-grid">
              <Row
                id="pm-title"
                label={t("web.pms.fieldTitle")}
                error={errorOf("title")}
              >
                {(control) => (
                  <input
                    {...control}
                    className="hum-input"
                    value={draft.title}
                    onChange={(e) => set("title", e.target.value)}
                    onBlur={() => touch("title")}
                  />
                )}
              </Row>
              <Row
                id="pm-asset_id"
                label={t("web.pms.fieldAsset")}
                help={
                  lookups?.assetsFailed
                    ? t("web.pms.assetsFailed")
                    : t("web.pms.fieldAssetHelp")
                }
                error={errorOf("asset_id")}
              >
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input"
                    value={draft.asset_id}
                    aria-busy={lookupsLoading || undefined}
                    onChange={(e) => set("asset_id", e.target.value)}
                    onBlur={() => touch("asset_id")}
                  >
                    <option value="">{t("web.pms.chooseAsset")}</option>
                    {[...assets]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {t("web.pms.assetOption", {
                            code: a.code,
                            name: a.name,
                          })}
                        </option>
                      ))}
                  </Select>
                )}
              </Row>
            </div>
            {lookups?.assetsFailed ? (
              <TryAgain onClick={pms.reloadLookups} />
            ) : null}
          </fieldset>
          <fieldset className="pm-card" disabled={busy || !mayBuild}>
            <legend className="hum-type-title-section">
              {t("web.pms.schedule")}
            </legend>
            <PmTriggerFields
              draft={draft}
              onDraft={onDraft}
              touch={touch}
              errorOf={errorOf}
              meterErrors={pmMeterErrors(meterSetup, { tried, touched })}
              refused={refusedMeter}
              setup={meterSetup}
              block={meterBlock}
              leadMax={check.leadMax}
              disabled={busy || !mayBuild}
              timeZone={timeZone}
              onAddMeter={() => pmMeters.meters.showTask({ kind: "add" })}
              onRetryMeters={pmMeters.meters.list.reload}
            />
            <RadioGroup
              label={t("web.pms.fieldMode")}
              value={draft.mode}
              onChange={(mode) =>
                set("mode", mode === "floating" ? "floating" : "fixed")
              }
              isDisabled={busy || !mayBuild}
              orientation="horizontal"
              optionsClassName="hum-choices is-pair"
            >
              {(["fixed", "floating"] as const).map((mode) => (
                <Choice
                  key={mode}
                  value={mode}
                  name={
                    mode === "fixed"
                      ? t("web.pms.mode.fixed")
                      : t("web.pms.mode.floating")
                  }
                  help={modeHelp(mode, trigger)}
                />
              ))}
            </RadioGroup>
            {pms.may.editTolerance ? (
              <div className="pm-grid">
                <Row
                  label={t("web.pms.fieldTolerance")}
                  help={
                    toleranceHelp(trigger, true) ??
                    t("web.pms.fieldToleranceHelp")
                  }
                >
                  {(control) => (
                    <Select
                      {...control}
                      className="hum-input"
                      value={draft.tolerance}
                      onChange={(e) =>
                        set(
                          "tolerance",
                          e.target.value === "pm" ? "pm" : "site",
                        )
                      }
                    >
                      <option value="site">
                        {t("web.pms.toleranceUseSite", {
                          percent: pmPercent(siteShare),
                        })}
                      </option>
                      <option value="pm">{t("web.pms.toleranceSetPm")}</option>
                    </Select>
                  )}
                </Row>
                {draft.tolerance === "pm" ? (
                  <Row
                    id="pm-tolerance_share"
                    label={t("web.pms.fieldTolerancePercent")}
                    error={errorOf("tolerance_share")}
                  >
                    {(control) => (
                      <input
                        {...control}
                        className="hum-input"
                        inputMode="decimal"
                        value={draft.tolerance_percent}
                        onChange={(e) =>
                          set("tolerance_percent", e.target.value)
                        }
                        onBlur={() => touch("tolerance_share")}
                      />
                    )}
                  </Row>
                ) : null}
              </div>
            ) : (
              <FieldValue
                label={t("web.pms.fieldTolerance")}
                help={
                  <>
                    {t("web.pms.toleranceReadoutHelp")}
                    {toleranceHelp(trigger, false) ? (
                      <>
                        <br />
                        {toleranceHelp(trigger, false)}
                      </>
                    ) : null}
                  </>
                }
              >
                {toleranceText({
                  share:
                    draft.tolerance === "pm" && base?.pm.tolerance_share != null
                      ? base.pm.tolerance_share
                      : siteShare,
                  source: draft.tolerance,
                  days: 0,
                })}
              </FieldValue>
            )}
            {preview.kind === "triggers" &&
            toleranceReadout(preview.tolerance, unit) ? (
              <p className="pm-readout-line">
                {toleranceReadout(preview.tolerance, unit)}
              </p>
            ) : null}
          </fieldset>
          <PmContents
            pms={pms}
            id={id}
            siteName={siteName}
            checklist={draft.checklist}
            parts={draft.parts}
            savedChecklist={base ? (base.pm.checklist ?? []) : null}
            problem={contentsProblem}
            stopped={stopped}
            disabled={busy || !mayBuild}
            notify={notify}
            onChecklist={(steps) => {
              set("checklist", steps);
              if (refusedContents?.field === "checklist")
                setRefusedContents(null);
            }}
            onParts={(parts) => {
              set("parts", parts);
              if (refusedContents?.field === "parts") setRefusedContents(null);
            }}
            onInstructionChanged={() => {
              pms.detail.invalidate();
              pms.list.reload();
            }}
            emptySteps={entry?.emptySteps}
          />
        </div>
        <div className="pm-setup-side">
          {entry?.side}
          <fieldset className="pm-card" disabled={busy || !mayBuild}>
            <legend className="hum-type-title-section">
              {t("web.pms.defaults")}
            </legend>
            {lookups?.workFailed ? (
              <p className="pm-form-inline-note">
                {t("web.pms.lookupsFailed")}{" "}
                <button
                  type="button"
                  className="audit-link"
                  onClick={pms.reloadLookups}
                >
                  {t("web.pms.previewRetry")}
                </button>
              </p>
            ) : null}
            <div className="pm-grid">
              <FieldValue label={t("web.pms.workType")}>
                {t("web.pms.workTypePreventive")}
              </FieldValue>
              <Row label={t("web.pms.fieldSubType")}>
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input"
                    value={draft.sub_type_id}
                    disabled={lookups?.workFailed}
                    onChange={(e) => set("sub_type_id", e.target.value)}
                  >
                    <option value="">{t("web.pms.none")}</option>
                    {(lookups?.subTypes ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Row>
              <Row
                id="pm-estimated_hours"
                label={t("web.pms.fieldHours")}
                error={errorOf("estimated_hours")}
              >
                {(control) => (
                  <input
                    {...control}
                    className="hum-input"
                    inputMode="decimal"
                    value={draft.estimated_hours}
                    onChange={(e) => set("estimated_hours", e.target.value)}
                    onBlur={() => touch("estimated_hours")}
                  />
                )}
              </Row>
              <Row label={t("web.pms.fieldCrew")}>
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input"
                    value={draft.default_crew_id}
                    disabled={lookups?.workFailed}
                    onChange={(e) => set("default_crew_id", e.target.value)}
                  >
                    <option value="">{t("web.pms.none")}</option>
                    {(lookups?.crews ?? [])
                      .filter(
                        (c) =>
                          c.archived_at === null ||
                          c.id === draft.default_crew_id,
                      )
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Row>
              <Row
                label={t("web.pms.fieldUrgency")}
                help={t("web.pms.fieldUrgencyHelp")}
              >
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input"
                    value={draft.urgency}
                    onChange={(e) =>
                      set(
                        "urgency",
                        urgencies.find((u) => u === e.target.value) ?? "normal",
                      )
                    }
                  >
                    {urgencies.map((u) => (
                      <option key={u} value={u}>
                        {urgencyLabels[u]}
                      </option>
                    ))}
                  </Select>
                )}
              </Row>
            </div>
          </fieldset>
          <PreviewCard
            preview={waiting ? null : preview}
            today={today}
            unit={unit}
            loading={
              waiting
                ? !pms.detail.failed && pms.online
                : pmShowsMeter(trigger) && meterBlock.kind === "loading"
            }
            onRetry={
              waiting ? pms.detail.reload : () => setPreviewTry((n) => n + 1)
            }
          />
          {!waiting && base?.version ? (
            <div className="pm-form-note" role="note">
              <Icon id="info" size={16} />
              <div>
                <p className="pm-form-note-title">
                  {t("web.pm-contents.currentVersion", {
                    number: base.version.number,
                  })}
                </p>
                <p>
                  {base.open
                    ? t("web.pm-contents.currentVersionOpen")
                    : t("web.pm-contents.currentVersionBody")}
                </p>
              </div>
            </div>
          ) : null}
          {current ? (
            <section
              className="pm-card pm-current"
              aria-labelledby="pm-current"
            >
              <h2 id="pm-current" className="hum-type-title-section">
                {t("web.pms.currentPm")}
              </h2>
              <SettingsReadout
                pm={current.pm}
                tolerance={toleranceText(pmDetailView(current).tolerance)}
                today={today}
                pms={pms}
              />
            </section>
          ) : null}
        </div>
        <div className="pm-setup-actions">
          {entry?.button}
          {mayBuild ? (
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={busy || undefined}
              disabled={
                busy ||
                waiting ||
                !pms.online ||
                failure?.kind === "access" ||
                pmMeterSaveBlocked(trigger, meterBlock)
              }
            >
              {busy ? t("web.pms.saving") : t("web.pms.savePm")}
            </button>
          ) : null}
          <button
            type="button"
            className="hum-btn pm-ghost"
            disabled={busy}
            onClick={cancel}
          >
            {t("web.pms.cancel")}
          </button>
        </div>
      </form>
      {asset ? (
        <PmAddMeter
          meters={pmMeters.meters}
          asset={asset}
          timeZone={timeZone}
          onAdded={(choice) => onDraft((was) => pmPickMeter(was, choice))}
        />
      ) : null}
      {leaving ? (
        <LeaveDialog
          intro={t("web.pms.leaveIntro")}
          onStay={() => setLeaving(false)}
          onLeave={() => {
            setLeaving(false);
            onDirty(false);
            void close();
          }}
        />
      ) : null}
    </section>
  );
}

function PreviewCard({
  preview,
  today,
  unit,
  loading,
  onRetry,
}: {
  preview: PmPreview | null;
  today: string;
  /** The picked meter's unit, for a meter or combined preview. */
  unit: string;
  loading: boolean;
  onRetry: () => void;
}) {
  return (
    <section className="pm-card pm-preview" aria-labelledby="pm-preview">
      <h2 id="pm-preview" className="hum-type-title-section">
        {t("web.pms.preview")}
      </h2>
      {loading ? (
        <PmPreviewLoading />
      ) : !preview || preview.kind === "failed" ? (
        <div className="pm-preview-failed" role="alert">
          <p>{t("web.pms.previewFailed")}</p>
          <TryAgain onClick={onRetry} label={t("web.pms.previewRetry")} />
        </div>
      ) : preview.kind === "triggers" ? (
        <PmTriggerPreviewBody preview={preview} unit={unit} today={today} />
      ) : preview.kind === "none" ? (
        preview.why ? (
          <PmPreviewWaiting why={preview.why} />
        ) : (
          <p className="pm-muted">{t("web.pms.previewEmpty")}</p>
        )
      ) : (
        <>
          <dl className="pm-settings">
            <div>
              <dt>{t("web.pms.previewFirstDue")}</dt>
              <dd className="wo-mono-reading">
                {pmDayText(preview.first.due_on, today, true)}
              </dd>
            </div>
            <div>
              <dt>{t("web.pms.previewOrder")}</dt>
              <dd className="wo-mono-reading">
                {preview.first.order_on
                  ? pmDayText(preview.first.order_on, today)
                  : t("web.pms.previewOrderNone")}
              </dd>
            </div>
            <div>
              <dt>{t("web.pms.previewWindow")}</dt>
              <dd className="wo-mono-reading">
                {pmRangeText(
                  preview.first.on_time_from,
                  preview.first.on_time_through,
                )}
              </dd>
            </div>
            <div>
              <dt>{t("web.pms.previewFollowing")}</dt>
              <dd
                className={
                  preview.following.kind === "date"
                    ? "wo-mono-reading"
                    : undefined
                }
              >
                {preview.following.kind === "date"
                  ? pmDayText(preview.following.due_on, today)
                  : t("web.pms.next.after_completion")}
              </dd>
            </div>
            {preview.current ? (
              <div>
                <dt>{t("web.pms.previewCurrent")}</dt>
                <dd
                  className={
                    preview.current.kind === "date"
                      ? "wo-mono-reading"
                      : undefined
                  }
                >
                  {preview.current.kind === "date"
                    ? pmDayText(preview.current.due_on, today)
                    : preview.current.kind === "after_open_order"
                      ? t("web.pms.previewAfterOpenOrder", {
                          date: pmDayText(preview.current.due_on, today),
                        })
                      : t("web.pms.next.after_completion")}
                </dd>
              </div>
            ) : null}
          </dl>
          <p className="pm-preview-note">{t("web.pms.previewNote")}</p>
        </>
      )}
    </section>
  );
}
