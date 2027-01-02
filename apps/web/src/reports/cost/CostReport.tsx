import { t } from "@hum/i18n/session";
import { t as web } from "@hum/i18n/web";
import { backlogCopy, siteToday } from "@hum/session";
import {
  type CostLink,
  type CostNote,
  type CostOpen,
  type CostPageAnswer,
  type CostPageView,
  type CostPlace,
  type CostTarget,
  costCharges,
  costChoices,
  costOpenKey,
  costPage,
  costPageFile,
  isCostOpen,
} from "@hum/session/cost-page";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import type { AuditFile } from "../../audit-api.ts";
import { pmComplianceOfflineText } from "../../pm-compliance-copy.ts";
import { pmDayText } from "../../pms-model.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  LoadFailedPill,
  TryAgain,
} from "../../shell/States.tsx";
import { OverviewPeriodMenu } from "../overview/OverviewPeriodMenu.tsx";
import { overviewCsv } from "../overview/overview-file.ts";
import { Choice } from "../overview/ReportsOverview.tsx";
import { recordPlace, useRecordReturn } from "../record-place.ts";
import { ChargePanel } from "./CostCharges.tsx";
import { ChangeLists, SpendLists } from "./CostNarrow.tsx";
import {
  ChangeKey,
  ChangeTable,
  SpendChart,
  SpendTable,
  Waterfall,
} from "./CostWide.tsx";
import { changeColumns, spendColumns, stepColumns } from "./cost-layout.ts";
import type { CostReportRead } from "./useCostReport.ts";
import "./cost-report.css";

/** The page as a CSV file: what it says, then every charge. */
export function costFile(answer: CostPageAnswer, place: CostPlace): AuditFile {
  const { name, rows } = costPageFile(answer, place);
  return {
    blob: new Blob([overviewCsv(rows)], { type: "text/csv;charset=utf-8" }),
    name,
  };
}

/** What maintenance cost at a site, where it went and what changed (#1730). */
export function CostReport({
  report,
  siteName,
  timeZone,
  views,
  onExport,
  onOpen,
}: {
  report: CostReportRead;
  siteName: string;
  timeZone: string;
  /** The switch to the other reports, under the title. */
  views: ReactNode;
  onExport: (file: AuditFile) => void;
  /** Opens the record a charge is on; without it nothing links to one. */
  onOpen?: ((to: CostTarget) => void) | undefined;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  const { shown, place, choose, back, online } = report;
  const [saving, setSaving] = useState(false);
  useRecordReturn(page, heading, back);

  if (!report.may)
    return (
      <main className="shell-sheet pmc-sheet is-washed">
        <header className="pmc-head">
          <div className="pmc-head-titles">
            <h1 className="hum-type-title-page">
              {t("session.cost-page.name")}
            </h1>
            {views}
          </div>
        </header>
        <EmptyView
          className="pm-empty"
          title={t("session.cost-page.accessTitle")}
          body={t("session.cost-page.accessBody")}
        />
      </main>
    );

  const today =
    shown?.value.current.range.today ?? siteToday(new Date(), timeZone);
  const choices = costChoices(shown?.value ?? null, place);
  // Dates Hum couldn't read must not stand over another period's figures.
  const figures = report.waiting && report.failed ? null : shown;
  return (
    <main
      className="shell-sheet pmc-sheet is-washed crp"
      aria-busy={report.loading}
      ref={page}
    >
      <header className="pmc-head rov-head">
        <div className="pmc-head-titles">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {t("session.cost-page.name")}
          </h1>
          <p className="pmc-facts">
            {web("web.reports-overview.facts", {
              site: siteName,
              date: pmDayText(today, undefined, true),
            })}
          </p>
          {views}
        </div>
        <div className="rov-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!figures || report.waiting || !online || saving}
            onClick={async () => {
              setSaving(true);
              const answer = await report.settle();
              setSaving(false);
              if (answer) onExport(costFile(answer, place));
            }}
          >
            <Icon id="download" size={16} />
            {web("web.reports-overview.export")}
          </button>
        </div>
      </header>
      <div className="pmc-body rov-main crp-body">
        <div className="rov-filters">
          <OverviewPeriodMenu
            period={place.period}
            dates={shown?.value.dates.current ?? null}
            today={today}
            onChoose={(period) => choose({ period, open: null })}
          />
          <Choice
            label={web("web.reports-overview.comparison")}
            value={place.compare ? "previous" : ""}
            onChange={(chosen) =>
              choose({ compare: chosen === "previous", earlier: false })
            }
          >
            <option value="previous">
              {web("web.reports-overview.comparePrevious")}
            </option>
            <option value="">
              {web("web.reports-overview.compareNothing")}
            </option>
          </Choice>
          <PlaceChoice
            label={t("session.cost-page.filterAsset")}
            every={t("session.cost-page.allAssets")}
            choices={choices.assets}
            chosen={place.asset}
            onChoose={(asset) => choose({ asset, open: null })}
          />
          <PlaceChoice
            label={t("session.cost-page.filterLocation")}
            every={t("session.cost-page.allLocations")}
            choices={choices.locations}
            chosen={place.location}
            onChoose={(location) => choose({ location, open: null })}
          />
          <ComparedDates answer={figures?.value ?? null} place={place} />
        </div>
        {shown && !online ? (
          <p className="pmc-offline" role="status">
            <Icon id="wifi-off" size={16} />
            {pmComplianceOfflineText(shown.at, timeZone)}
          </p>
        ) : null}
        {figures && online && report.failed ? (
          <div className="pmc-range-failed wash-card" role="alert">
            <LoadFailedPill />
            <p className="hum-type-row-title">
              {t("session.cost-page.loadFailed")}
            </p>
            <p className="hum-type-body">
              {t("session.cost-page.refreshFailed")}
            </p>
            <TryAgain onClick={report.retry} busy={report.loading} />
          </div>
        ) : null}
        {figures ? (
          <Statement
            answer={figures.value}
            place={place}
            choose={choose}
            drawnWidth={report.width}
            onOpen={
              onOpen
                ? (to, from) => {
                    back.current = recordPlace(page.current, from);
                    onOpen(to);
                  }
                : undefined
            }
          />
        ) : report.failed || !online ? (
          <LoadFailed
            className="wash-card pmc-failed"
            title={t("session.cost-page.loadFailed")}
            body={
              online
                ? t("session.cost-page.loadFailedBody")
                : backlogCopy.offlineNothing
            }
            offline={!online}
            onRetry={report.retry}
            busy={report.loading}
          />
        ) : (
          <CostLoading />
        )}
      </div>
    </main>
  );
}

function PlaceChoice({
  label,
  every,
  choices,
  chosen,
  onChoose,
}: {
  label: string;
  every: string;
  choices: readonly { id: string; name: string }[];
  chosen: string | null;
  onChoose: (id: string | null) => void;
}) {
  if (choices.length === 0) return null;
  return (
    <Choice
      label={label}
      value={chosen ?? ""}
      onChange={(id) => onChoose(id || null)}
    >
      <option value="">{every}</option>
      {choices.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </Choice>
  );
}

function ComparedDates({
  answer,
  place,
}: {
  answer: CostPageAnswer | null;
  place: CostPlace;
}) {
  if (!answer) return null;
  const { dates, compared } = costPage(answer, place).asked;
  return (
    <p className="rov-dates">
      {compared
        ? `${dates}. ${t("session.cost-page.comparedWith", { dates: compared })}`
        : dates}
    </p>
  );
}

/** The width of an element, measured before it is first drawn. */
function useMeasured(last: RefObject<number>) {
  const card = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(last.current);
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const measure = () => {
      last.current = el.clientWidth;
      setWidth(el.clientWidth);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [last]);
  return { card, width };
}

const isSet = (open: CostOpen) => !("key" in open);

function Statement({
  answer,
  place,
  choose,
  drawnWidth,
  onOpen,
}: {
  answer: CostPageAnswer;
  place: CostPlace;
  choose: CostReportRead["choose"];
  drawnWidth: RefObject<number>;
  onOpen: ((to: CostTarget, from: string) => void) | undefined;
}) {
  const { card, width } = useMeasured(drawnWidth);
  const { asset, location, open, earlier } = place;
  const view = useMemo(() => costPage(answer, place), [answer, place]);
  const charges = useMemo(
    () => (open ? costCharges(answer, { ...place, earlier }, open) : null),
    [answer, place, open, earlier],
  );
  const panelId = useId();
  const panelHead = useRef<HTMLHeadingElement>(null);
  const columns =
    place.view === "change" && view.moves
      ? changeColumns(view, width)
      : spendColumns(view, width);
  const steps =
    columns && place.view === "change" && view.moves
      ? stepColumns(view.moves.steps.length, columns)
      : null;
  const fits =
    columns !== null &&
    (place.view === "spend" || !view.moves || steps !== null);

  const toFocus = useRef<"panel" | (() => HTMLElement | undefined) | null>(
    null,
  );
  /** The words of the left-out link that was used, which outlast a swap. */
  const used = useRef<string | null>(null);
  useLayoutEffect(() => {
    const to = toFocus.current;
    toFocus.current = null;
    if (to === "panel") {
      panelHead.current?.scrollIntoView({ block: "nearest" });
      panelHead.current?.focus();
    } else to?.()?.focus();
    if (open?.by !== "left_out") used.current = null;
  }, [open, earlier]);
  /** The control that opened the charges: one link of several, for left out. */
  const opener = () => {
    if (!open) return;
    const all = card.current?.querySelectorAll<HTMLElement>(
      `[data-opens="${CSS.escape(costOpenKey(open))}"]`,
    );
    if (open.by !== "left_out") return all?.[0];
    const links = view.leftOut.flatMap(({ text, link }) =>
      link && "open" in link.to ? [{ text, earlier: link.to.earlier }] : [],
    );
    const at = [
      links.findIndex(({ text }) => text === used.current),
      links.findIndex((each) => each.earlier === charges?.earlier),
    ].find((n) => n >= 0);
    return all?.[at ?? 0];
  };

  const toggle = (next: CostOpen) =>
    choose(
      isCostOpen(open, next)
        ? { open: null, earlier: false }
        : { open: next, earlier: false },
    );
  const close = () => {
    if (!open) return;
    toFocus.current = opener;
    choose({ open: null, earlier: false });
  };
  const follow = (link: CostLink) => {
    const { to } = link;
    if ("record" in to) return onOpen?.(to, "");
    used.current =
      view.leftOut.find((note) => note.link === link)?.text ?? null;
    if (isCostOpen(open, to.open) && earlier === to.earlier) return close();
    toFocus.current = "panel";
    choose({ open: to.open, earlier: to.earlier });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open || event.defaultPrevented) return;
    event.stopPropagation();
    close();
  };
  const tabled = fits && place.view === "spend" && open && !isSet(open);
  // The table's columns are for its own dates.
  const inTable = tabled && !charges?.earlier;
  const panel =
    charges && !inTable ? (
      <ChargePanel
        // The same row at other dates is the same panel, so focus stays in it.
        key={open ? costOpenKey(open) : ""}
        id={panelId}
        charges={charges}
        heading={panelHead}
        by={open?.by ?? "all"}
        onOpen={onOpen}
        onClose={close}
        onDates={(to) => {
          // The charges go back into the table, and this control with them.
          if (tabled) toFocus.current = opener;
          choose({ earlier: to });
        }}
      />
    ) : null;
  const inList = open && !isSet(open) ? panel : null;
  const toggles = { open, onToggle: toggle };

  const headline = (
    <Headline
      view={view}
      open={open}
      earlier={charges?.earlier ?? false}
      onFollow={onOpen ? follow : undefined}
    />
  );
  const beside = (chart: ReactNode) => (
    <div
      className="crp-opening"
      style={{ gridTemplateColumns: `${columns?.[0] ?? 0}px auto` }}
    >
      {headline}
      {chart}
    </div>
  );
  const changed = place.view === "change";
  const foot = changed && view.moves ? view.moves.foot : view.foot;
  const nothing = view.empty !== null && view.show === null;
  /** A chart stands beside the headline; otherwise it comes first, alone. */
  const drawn = fits && (changed ? view.moves !== null : !nothing);
  const control = (
    <SegmentedControl
      aria-label={t("session.cost-page.view")}
      selectedKeys={[place.view]}
      onSelectionChange={onChoice((next: CostPlace["view"]) =>
        choose({ view: next }),
      )}
    >
      <SegmentedControlItem id="spend" fitLabel>
        {t("session.cost-page.spend")}
      </SegmentedControlItem>
      <SegmentedControlItem id="change" fitLabel>
        {t("session.cost-page.change")}
      </SegmentedControlItem>
    </SegmentedControl>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes what is open inside it
    <div
      className="crp-card"
      ref={card}
      data-narrow={!fits || undefined}
      onKeyDown={onKeyDown}
    >
      <div className="crp-head">
        <div>
          <h2>{view.title}</h2>
          <p>{view.posted}</p>
        </div>
        {fits && changed && view.moves ? (
          <ChangeKey more={view.moves.more} less={view.moves.less} />
        ) : null}
        {fits ? control : null}
      </div>
      {drawn ? null : headline}
      {fits ? null : <div className="crp-switch">{control}</div>}
      {changed ? (
        view.moves && view.compared ? (
          fits && columns && steps ? (
            <>
              <Waterfall
                head={beside}
                moves={view.moves}
                columns={steps}
                {...toggles}
              />
              {open?.by === "work_type" ? inList : null}
              <ChangeTable
                columns={columns}
                moves={view.moves}
                compared={view.compared}
                dates={view.dates}
                panel={open?.by === "asset" ? inList : null}
                {...toggles}
              />
            </>
          ) : (
            <ChangeLists moves={view.moves} panel={inList} {...toggles} />
          )
        ) : (
          <>
            <p className="crp-withheld-change">{view.withheld}</p>
            {inList}
          </>
        )
      ) : nothing ? (
        <p className="crp-withheld-change">{view.empty}</p>
      ) : fits && columns ? (
        <>
          {beside(<SpendChart view={view} open={open} columns={columns} />)}
          <SpendTable
            key={`${asset}:${location}`}
            view={view}
            charges={inTable ? charges : null}
            panel={inList}
            next={opener}
            columns={columns}
            onOpen={onOpen}
            {...toggles}
          />
        </>
      ) : (
        <SpendLists view={view} panel={inList} {...toggles} />
      )}
      <div className="crp-foot">
        {foot || fits ? <p>{foot}</p> : null}
        {view.show ? (
          <button
            type="button"
            className="crp-link is-strong"
            aria-expanded={open?.by === "all"}
            data-opens="all"
            onClick={() => toggle({ by: "all" })}
          >
            {view.show}
          </button>
        ) : null}
      </div>
      {open && isSet(open) ? panel : null}
    </div>
  );
}

function Headline({
  view,
  open,
  earlier,
  onFollow,
}: {
  view: CostPageView;
  open: CostOpen | null;
  /** The opened charges are the earlier period's. */
  earlier: boolean;
  onFollow: ((link: CostLink) => void) | undefined;
}) {
  const note = ({ text, link }: CostNote, missing: boolean) => (
    <p key={text} className={missing ? "crp-missing" : "crp-note"}>
      {missing ? <Icon id="warning" size={16} /> : null}
      <span>
        {text}{" "}
        {link && onFollow ? (
          <button
            type="button"
            className="crp-link"
            {...("open" in link.to && {
              "data-opens": costOpenKey(link.to.open),
              "aria-expanded":
                isCostOpen(open, link.to.open) && link.to.earlier === earlier,
            })}
            onClick={() => onFollow(link)}
          >
            {link.label}
          </button>
        ) : null}
      </span>
    </p>
  );
  return (
    <div className="crp-headline">
      <p
        className="crp-total"
        data-words={/\d/.test(view.total) ? undefined : true}
      >
        {view.total}
      </p>
      {view.change ? <p className="crp-change">{view.change}</p> : null}
      {view.missing.map((each) => note(each, true))}
      {view.leftOut.map((each) => note(each, false))}
    </div>
  );
}

/** The card at its final size, with nothing in it yet. */
function CostLoading() {
  return (
    <div
      className="crp-card is-loading"
      role="status"
      aria-label={t("session.cost-page.loading")}
    >
      <div className="crp-head">
        <span className="hum-skeleton" style={{ width: 180, height: 18 }} />
      </div>
      <div className="crp-skeleton-opening">
        <span className="hum-skeleton" style={{ width: 160, height: 44 }} />
        <span className="hum-skeleton" style={{ width: 220, height: 16 }} />
      </div>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <div key={key} className="crp-skeleton-row">
          <span className="hum-skeleton" style={{ width: "30%", height: 14 }} />
          <span className="hum-skeleton" style={{ width: 72, height: 14 }} />
        </div>
      ))}
    </div>
  );
}
