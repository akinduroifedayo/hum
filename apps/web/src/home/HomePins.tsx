import { t } from "@hum/i18n/web";
import {
  addHomeTab,
  type Backlog,
  backlogPinCard,
  backlogRefreshedText,
  backlogReportCopy,
  costLeftOutText,
  daysBetween,
  type HomeChartColor,
  type HomeDefaultWidget,
  type HomeFilters,
  type HomeLayout,
  type HomeLayoutContent,
  type HomePinSize,
  type HomeScreenWidget,
  type HomeSection,
  type HomeView,
  homeChartColors,
  homeDensities,
  homeFilterFields,
  homeFolds,
  homePinPlace,
  homePinSizes,
  homeScreen,
  homeSpacings,
  hoursText,
  type Monitor,
  type MonitorPin,
  type MonitorPinCard,
  type MonitorSlot,
  monitorPinCard,
  monitorPinFollowsHome,
  movementMoney,
  moveOnHome,
  openSavedBacklogView,
  type PmComplianceViewSettings,
  type ReportFigure,
  type ReportProjection,
  type ReportResult,
  removeHomeSection,
  removeHomeTab,
  reportGroupLabel,
  reportMeasureLabel,
  resizeHomePin,
  setHomeWidget,
} from "@hum/session";
import { noFigureText } from "@hum/session/report-cost";
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { type AskedChart, pinOrigin } from "../ask/ask-model.ts";
import { createHomePinsApi } from "../home-pins-api.ts";
import { createHomeWidgetsApi } from "../home-widgets-api.ts";
import { ChartPreview } from "../reports/builder/ChartPreview.tsx";
import type { NewReport } from "../reports/library/report-library-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import "../reports/builder/report-builder.css";
import { PmFigure } from "./HomeBacklog.tsx";
import {
  HomeCard,
  type HomeContext,
  LinkButton,
  Quiet,
  SlotBody,
} from "./HomeParts.tsx";
import { WorkRow } from "./HomeRow.tsx";
import { dragHome, useHomeDrag } from "./home-drag.ts";
import type { HomeEditor } from "./home-editor.ts";
import { homeWidgetCopy, type PinReport, pinReport } from "./home-model.ts";
import { createHomeRead, createPmReads } from "./home-read.ts";
import {
  reportFromHomeWidget,
  type WidgetStart,
} from "./home-widget-author.ts";
import { PinInsight } from "./PinInsight.tsx";
import { useController, useStore } from "./useHome.ts";

export interface MonitorPinSlot {
  id: string;
  slot: MonitorSlot<MonitorPin>;
}

const spanOf = { small: "compact", medium: "wide", large: "full" } as const;
const MAX_GROUPS = 6;

const sizeText = (size: HomePinSize): string =>
  ({
    small: t("web.home.size.small"),
    medium: t("web.home.size.medium"),
    large: t("web.home.size.large"),
  })[size];

const colorText = (color: HomeChartColor): string =>
  ({
    iris: t("web.home.color.iris"),
    teal: t("web.home.color.teal"),
    rose: t("web.home.color.rose"),
  })[color];

function figureText(
  { value, stock_unit, other_currencies }: ReportFigure,
  unit: ReportProjection["unit"],
  result: ReportResult,
): string {
  if (value === null)
    return other_currencies && result.source === "maintenance_cost"
      ? noFigureText(result.cost.currency)
      : t("web.home.figure.none");
  switch (unit) {
    case "percent":
      return t("web.home.percent", { value });
    case "work_orders":
      return String(value);
    case "hours":
      return hoursText(value);
    case "money":
      return result.source === "maintenance_cost"
        ? movementMoney(result.cost.currency, value)
        : String(value);
    case "stock_units":
      return stock_unit ? `${value} ${stock_unit}` : String(value);
  }
}

type ChartCard = Extract<MonitorPinCard, { figures: ReportProjection }>;

function targetDays(
  target: NonNullable<ReportProjection["target"]>,
  result: ReportResult,
): number | null {
  if ("days" in target) return target.days;
  return "scaled" in target && result.source === "maintenance_cost"
    ? daysBetween(result.cost.range.from, result.cost.range.to) + 1
    : null;
}

function ChartTarget({ card: { figures, result } }: { card: ChartCard }) {
  const { target, total, unit } = figures;
  if (!target) return null;
  if (target.state === "whole_site_only")
    return <p className="home-sub">{backlogReportCopy.targetSubset}</p>;
  if (target.state === "no_target_set")
    return <p className="home-limit">{t("web.home.target.none")}</p>;
  const applied = "applied" in target ? target.applied : target.scaled;
  const value = figureText({ ...total, value: applied }, unit, result);
  const days = targetDays(target, result);
  const limit =
    "applied" in target && target.direction === "at_least"
      ? t("web.home.target.atLeast", { value })
      : days === null
        ? t("web.home.target.atMost", { value })
        : t("web.home.target.atMostDays", { value, count: days });
  switch (target.state) {
    case "no_data":
      return <p className="home-limit">{limit}</p>;
    case "on_target":
      return (
        <p className="home-limit" data-tone="clear">
          <Icon id="check-circle" size={16} />
          {t("web.home.target.met", { target: limit })}
        </p>
      );
    case "off_target":
      return (
        <p className="home-limit">
          <Icon id="warning" size={16} />
          {t("web.home.target.missed", { target: limit })}
        </p>
      );
  }
}

/** What a cost figure leaves out, which nothing else on the card says. */
function LeftOut({ card: { figures, result } }: { card: ChartCard }) {
  if (result.source !== "maintenance_cost") return null;
  return costLeftOutText(figures).map((note) => (
    <p key={note} className="home-sub">
      {note}
    </p>
  ));
}

function ChartFigures({ card, size }: { card: ChartCard; size: HomePinSize }) {
  const { figures, result, chart } = card;
  const groups = figures.groups.slice(
    0,
    size === "small" ? MAX_GROUPS / 2 : MAX_GROUPS,
  );
  const most = Math.max(1, ...groups.map(({ value }) => value ?? 0));
  return (
    <>
      <p className="home-figure">
        <strong>{figureText(figures.total, figures.unit, result)}</strong>
        <span>{reportMeasureLabel(chart.measure)}</span>
      </p>
      <ChartTarget card={card} />
      <LeftOut card={card} />
      {result.source === "unavailable" ? (
        <Quiet>{t("web.home.pins.noHistory")}</Quiet>
      ) : null}
      {figures.scope === "subset" ? (
        <p className="home-sub">{t("web.home.pins.partOfSite")}</p>
      ) : null}
      {groups.length > 0 ? (
        <ul className="home-chart">
          {groups.map((group) => (
            <li key={group.key ?? "none"}>
              <span>
                {reportGroupLabel(chart.group, group.key, group.label) ??
                  t("web.home.breakdown.noGroup")}
              </span>
              <span
                className="home-chart-bar"
                aria-hidden="true"
                style={
                  { "--home-bar": (group.value ?? 0) / most } as CSSProperties
                }
              />
              <span>{figureText(group, figures.unit, result)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {figures.groups.length > groups.length ? (
        <p className="home-sub">
          {t("web.home.pins.moreGroups", {
            count: figures.groups.length - groups.length,
          })}
        </p>
      ) : null}
    </>
  );
}

function BacklogFigures({
  card,
  size,
  context,
}: {
  card: Extract<MonitorPinCard, { measures: [string, string] }>;
  size: HomePinSize;
  context: HomeContext;
}) {
  const { report, measures, targets, targetNote } = card;
  const { openOrder } = context;
  return (
    <>
      <p className="home-figure">
        <strong>{measures[0]}</strong>
        <span>{measures[1]}</span>
      </p>
      {targets.map((line) => (
        <p
          key={line.measure}
          className="home-limit"
          data-tone={line.tone ?? undefined}
        >
          {line.tone === "amber" ? <Icon id="warning" size={16} /> : null}
          {[line.label, line.target, line.state].filter(Boolean).join(" · ")}
        </p>
      ))}
      {targetNote ? <p className="home-sub">{targetNote}</p> : null}
      {size === "small" ? null : (
        <ul className="home-rows">
          {report.orders.slice(0, 4).map((order) => (
            <WorkRow
              key={order.id}
              order={order}
              onOpen={openOrder && (() => openOrder(order.id))}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function CardBody({
  card,
  size,
  context,
}: {
  card: MonitorPinCard;
  size: HomePinSize;
  context: HomeContext;
}) {
  if (card.state === "source_removed" || card.state === "unavailable")
    return <Quiet>{t("web.home.pins.gone")}</Quiet>;
  if (card.state === "unread")
    return <Quiet>{t("web.home.pins.unread")}</Quiet>;
  if ("answer" in card) return <PmFigure answer={card.answer} />;
  return "figures" in card ? (
    <ChartFigures card={card} size={size} />
  ) : (
    <BacklogFigures card={card} size={size} context={context} />
  );
}

/** A person's own chart, drawn with every option the report builder gives it. */
function WidgetFigures({
  card,
  timeZone,
}: {
  card: ChartCard;
  timeZone: string;
}) {
  const { figures, result, chart, name } = card;
  const measure = reportMeasureLabel(chart.measure);
  return (
    <>
      {measure === name ? null : <p className="home-sub">{measure}</p>}
      <ChartPreview result={result} name={name} timeZone={timeZone} />
      {chart.calculation ? null : <ChartTarget card={card} />}
      {figures.scope === "subset" ? (
        <p className="home-sub">{t("web.home.pins.partOfSite")}</p>
      ) : null}
    </>
  );
}

const nameOf = (slot: MonitorSlot<MonitorPin>): string => {
  const card = slot.value && monitorPinCard(slot.value.data);
  return card && "name" in card ? card.name : t("web.home.pins.unnamed");
};

interface PinFollow {
  follows: boolean;
  set: (follow: boolean) => Promise<{ ok: boolean }>;
}

/** Whether the pin takes Home's filters now, and how to change that. Null where none fit it. */
function followOf(
  { id, slot }: MonitorPinSlot,
  siteId: string,
): PinFollow | null {
  const data = slot.value?.data;
  if (!data) return null;
  const fieldsIn = (filters: object) =>
    homeFilterFields.filter((field) => Object.hasOwn(filters, field));
  const rules = (fields: ReturnType<typeof fieldsIn>, follow: boolean) =>
    Object.fromEntries(
      fields.map((field) => [field, follow ? { from: "home" as const } : null]),
    );
  const follows = monitorPinFollowsHome(data);
  if ("widget" in data) {
    const { revision, chart } = data.widget;
    const fields = fieldsIn(chart.filters);
    return fields.length === 0
      ? null
      : {
          follows,
          set: (follow) =>
            createHomeWidgetsApi().save(siteId, id, {
              revision,
              chart,
              home: follow ? fields : [],
            }),
        };
  }
  if ("report_pin" in data) {
    if (data.report_pin.state !== "available") return null;
    const fields = fieldsIn(data.report_pin.chart.filters);
    return fields.length === 0
      ? null
      : {
          follows,
          set: (follow) =>
            createHomePinsApi().setReportPinFilters(
              siteId,
              id,
              rules(fields, follow),
            ),
        };
  }
  if (data.pin.state !== "available") return null;
  const fields = fieldsIn(data.pin.settings.filters);
  return fields.length === 0
    ? null
    : {
        follows,
        set: (follow) =>
          createHomePinsApi().setFilters(siteId, id, rules(fields, follow)),
      };
}

export function PinCard({
  widget,
  monitor,
  context,
  onOpenReport,
  onEditWidget,
  onStartReport,
  explains = false,
  onAsk,
}: {
  widget: HomeScreenWidget<MonitorPinSlot>;
  monitor: Monitor;
  context: HomeContext;
  /** Offers Explain, and Ask Hum with `onAsk`. Off while the layout is edited. */
  explains?: boolean;
  onAsk?: ((asked: AskedChart) => void) | undefined;
  onOpenReport?: ((report: PinReport) => void) | undefined;
  onEditWidget?: ((start: WidgetStart, home: HomeFilters) => void) | undefined;
  onStartReport?: ((report: NewReport) => void) | undefined;
}) {
  const { pin, size, title, color } = widget;
  const { id, slot } = pin;
  const [failed, setFailed] = useState(false);
  const name = title ?? nameOf(slot);
  const follow = followOf(pin, context.siteId);
  const card = slot.value && monitorPinCard(slot.value.data);
  const report = slot.value && pinReport(slot.value.data);
  const own =
    slot.value && "widget" in slot.value.data ? slot.value.data : null;
  const gone =
    card?.state === "source_removed" || card?.state === "unavailable";
  const change = async (run: () => Promise<{ ok: boolean }>) => {
    const { ok } = await run();
    setFailed(!ok);
    if (ok) await monitor.retry("pins");
    if (ok) await monitor.retryPin(id);
  };
  return (
    <div className="home-pin" data-color={color}>
      <HomeCard
        title={name}
        span="full"
        actions={
          follow || own ? (
            <div className="home-actions">
              {follow ? (
                <Checkbox
                  isSelected={follow.follows}
                  isDisabled={!context.online}
                  onChange={(follows) => void change(() => follow.set(follows))}
                >
                  {t("web.home.filters.follow")}
                </Checkbox>
              ) : null}
              {own && onEditWidget ? (
                <button
                  type="button"
                  className="home-link"
                  aria-label={t("web.home.widget.editName", { name })}
                  disabled={!context.online}
                  onClick={() => onEditWidget(own.widget, own.home)}
                >
                  {t("web.home.widget.edit")}
                </button>
              ) : null}
              {own && onEditWidget ? (
                <button
                  type="button"
                  className="home-link"
                  aria-label={t("web.home.widget.duplicateName", { name })}
                  disabled={!context.online}
                  onClick={() =>
                    onEditWidget(
                      homeWidgetCopy(own.widget, crypto.randomUUID()),
                      own.home,
                    )
                  }
                >
                  {t("web.home.widget.duplicate")}
                </button>
              ) : null}
              {own && onStartReport ? (
                <button
                  type="button"
                  className="home-link"
                  aria-label={t("web.home.widget.copyName", { name })}
                  disabled={!context.online}
                  onClick={() =>
                    onStartReport(
                      reportFromHomeWidget(own.widget, own.home, () =>
                        crypto.randomUUID(),
                      ),
                    )
                  }
                >
                  {t("web.home.widget.copy")}
                </button>
              ) : null}
            </div>
          ) : null
        }
      >
        <SlotBody
          slot={slot}
          name={name}
          context={context}
          links={
            <>
              {explains && slot.value && card ? (
                <PinInsight
                  card={card}
                  asOf={slot.value.as_of}
                  name={name}
                  origin={pinOrigin(id, slot.value.data, title)}
                  context={context}
                  onAsk={onAsk}
                  onRefused={() => void monitor.retryPin(id)}
                />
              ) : null}
              {report && onOpenReport ? (
                <LinkButton onClick={() => onOpenReport(report)}>
                  {t("web.home.pins.report")}
                </LinkButton>
              ) : null}
            </>
          }
          onRefresh={() => void monitor.retryPin(id)}
        >
          {(data) => {
            const shown = monitorPinCard(data);
            return "widget" in data && "figures" in shown ? (
              <WidgetFigures card={shown} timeZone={context.timeZone} />
            ) : (
              <CardBody card={shown} size={size} context={context} />
            );
          }}
        </SlotBody>
        {gone ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!context.online}
            onClick={() =>
              void change(() => createHomePinsApi().remove(context.siteId, id))
            }
          >
            {t("web.home.pins.remove")}
          </button>
        ) : null}
        {failed ? (
          <p className="home-problem" role="alert">
            {t("web.home.pins.changeFailed")}
          </p>
        ) : null}
      </HomeCard>
    </div>
  );
}

function PinTools({
  widget,
  content,
  onTake,
  onChange,
  onSay,
}: {
  widget: HomeScreenWidget<MonitorPinSlot>;
  content: HomeLayoutContent;
  onTake: (event: PointerEvent) => void;
  onChange: (edit: (content: HomeLayoutContent) => HomeLayoutContent) => void;
  onSay: (words: string) => void;
}) {
  const { pin, size, title, color } = widget;
  const own = nameOf(pin.slot);
  const name = title ?? own;
  const place = homePinPlace(content, pin.id);
  const [draft, setDraft] = useState(title ?? "");
  useEffect(() => setDraft(title ?? ""), [title]);
  if (!place) return null;
  const { sections } = content.design;
  const move = (to: "earlier" | "later") => {
    if (!place.moves.some((each) => each.to === to)) return;
    onChange((now) => moveOnHome(now, pin.id, { to }));
    onSay(
      t("web.home.edit.moved", {
        name,
        position: place.position + (to === "earlier" ? -1 : 1),
        count: place.count,
      }),
    );
  };
  const look = (change: Parameters<typeof setHomeWidget>[2]) =>
    onChange((now) => ({
      ...now,
      design: setHomeWidget(now.design, pin.id, change),
    }));
  const rename = () => {
    const next = draft.trim() || null;
    if (next !== title) look({ title: next });
  };
  return (
    <fieldset className="home-tools">
      <legend className="sr-only">{t("web.home.edit.tools", { name })}</legend>
      <span
        className="home-handle"
        aria-hidden="true"
        title={t("web.home.edit.drag")}
        onPointerDown={onTake}
      >
        <Icon id="grip" size={18} />
      </span>
      {(["earlier", "later"] as const).map((to) => (
        <button
          key={to}
          type="button"
          className="home-icon"
          data-home-move={`${pin.id}:${to}`}
          aria-disabled={
            !place.moves.some((each) => each.to === to) || undefined
          }
          aria-label={
            to === "earlier"
              ? t("web.home.edit.earlier", { name })
              : t("web.home.edit.later", { name })
          }
          onClick={() => move(to)}
        >
          <Icon id={to === "earlier" ? "arrow-up" : "arrow-down"} size={16} />
        </button>
      ))}
      <SegmentedControl
        aria-label={t("web.home.edit.size", { name })}
        selectedKeys={[size]}
        onSelectionChange={onChoice((next: HomePinSize) => {
          onChange((now) => ({
            ...now,
            placements: resizeHomePin(now.placements, pin.id, next),
          }));
          onSay(t("web.home.edit.resized", { name, size: sizeText(next) }));
        })}
      >
        {homePinSizes.map((each) => (
          <SegmentedControlItem key={each} id={each} fitLabel>
            {sizeText(each)}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <label className="home-inline">
        <span>{t("web.home.edit.title")}</span>
        <input
          className="hum-input"
          value={draft}
          placeholder={own}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => {
            if (event.key === "Enter") rename();
          }}
        />
      </label>
      <label className="home-inline">
        <span>{t("web.home.edit.color")}</span>
        <Select
          className="hum-input"
          value={color}
          onChange={(event) => {
            const next = homeChartColors.find(
              (each) => each === event.target.value,
            );
            if (next) look({ color: next });
          }}
        >
          {homeChartColors.map((each) => (
            <option key={each} value={each}>
              {colorText(each)}
            </option>
          ))}
        </Select>
      </label>
      {sections.length > 0 ? (
        <label className="home-inline">
          <span>{t("web.home.edit.section")}</span>
          <Select
            className="hum-input"
            value={place.section_id ?? ""}
            onChange={(event) =>
              onChange((now) =>
                moveOnHome(now, pin.id, {
                  to: "section",
                  section_id: event.target.value || null,
                }),
              )
            }
          >
            <option value="">{t("web.home.edit.top")}</option>
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.heading ?? t("web.home.edit.unnamedSection")}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
    </fieldset>
  );
}

function TextSetting({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    const next = draft.trim();
    if (!next) setDraft(value);
    else if (next !== value) onSave(next);
  };
  return (
    <label className="home-inline">
      <span>{label}</span>
      <input
        className="hum-input"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
        }}
      />
    </label>
  );
}

const foldText = (fold: HomeSection["fold"]): string =>
  ({
    fixed: t("web.home.edit.foldFixed"),
    open: t("web.home.edit.foldOpen"),
    closed: t("web.home.edit.foldClosed"),
  })[fold];

/** Spacing, density, tabs and sections of the layout being edited. */
function DesignTools({
  content,
  tabId,
  onChange,
}: {
  content: HomeLayoutContent;
  tabId: string | null;
  onChange: (edit: (content: HomeLayoutContent) => HomeLayoutContent) => void;
}) {
  const { design } = content;
  const redesign = (
    edit: (now: HomeLayoutContent["design"]) => HomeLayoutContent["design"],
  ) => onChange((now) => ({ ...now, design: edit(now.design) }));
  const setSection = (id: string, change: Partial<HomeSection>) =>
    redesign((now) => ({
      ...now,
      sections: now.sections.map((each) =>
        each.id === id ? { ...each, ...change } : each,
      ),
    }));
  return (
    <div className="home-design">
      <label className="home-inline">
        <span>{t("web.home.edit.spacing")}</span>
        <Select
          className="hum-input"
          value={design.spacing}
          onChange={(event) => {
            const spacing = homeSpacings.find(
              (each) => each === event.target.value,
            );
            if (spacing) redesign((now) => ({ ...now, spacing }));
          }}
        >
          <option value="standard">{t("web.home.edit.standard")}</option>
          <option value="compact">{t("web.home.edit.compact")}</option>
        </Select>
      </label>
      <label className="home-inline">
        <span>{t("web.home.edit.density")}</span>
        <Select
          className="hum-input"
          value={design.density}
          onChange={(event) => {
            const density = homeDensities.find(
              (each) => each === event.target.value,
            );
            if (density) redesign((now) => ({ ...now, density }));
          }}
        >
          <option value="standard">{t("web.home.edit.standard")}</option>
          <option value="compact">{t("web.home.edit.compact")}</option>
        </Select>
      </label>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={() =>
          redesign((now) =>
            addHomeTab(now, {
              id: crypto.randomUUID(),
              name: t("web.home.edit.newTab", { count: now.tabs.length + 1 }),
            }),
          )
        }
      >
        <Icon id="plus" size={14} />
        {t("web.home.edit.addTab")}
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={() =>
          redesign((now) => ({
            ...now,
            sections: [
              ...now.sections,
              {
                id: crypto.randomUUID(),
                tab_id: tabId ?? now.tabs[0]?.id ?? null,
                heading: t("web.home.edit.newSection", {
                  count: now.sections.length + 1,
                }),
                fold: "fixed",
              },
            ],
          }))
        }
      >
        <Icon id="plus" size={14} />
        {t("web.home.edit.addSection")}
      </button>
      {design.tabs.map((tab) => (
        <div key={tab.id} className="home-setting">
          <TextSetting
            label={t("web.home.edit.tabName")}
            value={tab.name}
            onSave={(name) =>
              redesign((now) => ({
                ...now,
                tabs: now.tabs.map((each) =>
                  each.id === tab.id ? { ...each, name } : each,
                ),
              }))
            }
          />
          <button
            type="button"
            className="home-icon"
            aria-label={t("web.home.edit.removeTab", { name: tab.name })}
            onClick={() => redesign((now) => removeHomeTab(now, tab.id))}
          >
            <Icon id="close" size={14} />
          </button>
        </div>
      ))}
      {design.sections.map((section) => {
        const heading = section.heading ?? t("web.home.edit.unnamedSection");
        return (
          <div key={section.id} className="home-setting">
            <TextSetting
              label={t("web.home.edit.sectionName")}
              value={heading}
              onSave={(next) => setSection(section.id, { heading: next })}
            />
            <label className="home-inline">
              <span>{t("web.home.edit.fold")}</span>
              <Select
                className="hum-input"
                value={section.fold}
                onChange={(event) => {
                  const fold = homeFolds.find(
                    (each) => each === event.target.value,
                  );
                  if (fold) setSection(section.id, { heading, fold });
                }}
              >
                {homeFolds.map((each) => (
                  <option key={each} value={each}>
                    {foldText(each)}
                  </option>
                ))}
              </Select>
            </label>
            <button
              type="button"
              className="home-icon"
              aria-label={t("web.home.edit.removeSection", { name: heading })}
              onClick={() =>
                redesign((now) => removeHomeSection(now, section.id))
              }
            >
              <Icon id="close" size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The person's own widgets in the layout on show, or its preview while editing. */
export function PinBoard({
  editor,
  layout,
  editing,
  view,
  onView,
  monitor,
  pins,
  context,
  onReports,
  onOpenReport,
  onEditWidget,
  onStartReport,
  onAsk,
}: {
  editor: HomeEditor;
  layout: HomeLayout;
  editing: HomeLayoutContent | null;
  view: HomeView;
  onView: (view: HomeView) => void;
  monitor: Monitor;
  pins: readonly MonitorPinSlot[];
  context: HomeContext;
  onReports: (() => void) | undefined;
  onOpenReport: ((report: PinReport) => void) | undefined;
  /** Opens the widget panel on a widget, or on an unsaved copy of one. */
  onEditWidget: ((start: WidgetStart, home: HomeFilters) => void) | undefined;
  /** Opens a copy of a standalone widget as a new report. */
  onStartReport: ((report: NewReport) => void) | undefined;
  /** Asks Ask Hum about a pin's jobs. Given only while the site's AI is on. */
  onAsk?: ((asked: AskedChart) => void) | undefined;
}) {
  const [said, setSaid] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const { drag, take, board } = useHomeDrag(root, (path) =>
    editor.change((now) => dragHome(now, path)),
  );
  const focused = useRef<string | null>(null);
  const placements = editing?.placements;
  // Moving a card in the page drops focus, so it goes back to the button pressed.
  useLayoutEffect(() => {
    if (!placements || !focused.current) return;
    root.current
      ?.querySelector<HTMLElement>(`[data-home-move="${focused.current}"]`)
      ?.focus();
    focused.current = null;
  }, [placements]);

  const arranged = editing && drag ? dragHome(editing, drag) : editing;
  const screen = homeScreen(pins, { ...layout, ...arranged }, view);
  if (!screen) return null;
  const { design } = editing ?? layout;
  if (pins.length === 0 && !editing) return null;

  const cardOf = (widget: HomeScreenWidget<MonitorPinSlot>): ReactNode => {
    const { id } = widget.pin;
    const card = (
      <PinCard
        widget={widget}
        monitor={monitor}
        context={context}
        onOpenReport={onOpenReport}
        onEditWidget={editing ? undefined : onEditWidget}
        onStartReport={editing ? undefined : onStartReport}
        explains={!editing}
        onAsk={onAsk}
      />
    );
    if (!editing)
      return (
        <div key={id} className="home-widget" data-span={spanOf[widget.size]}>
          {card}
        </div>
      );
    return (
      // The move buttons do everything dragging does.
      <li
        key={id}
        className="home-widget"
        data-span={spanOf[widget.size]}
        data-home-widget={id}
        data-dragging={drag?.id === id || undefined}
      >
        <div className="home-widget-frame">
          <PinTools
            widget={widget}
            content={editing}
            onTake={(event) => take(event, id)}
            onChange={(edit) => {
              const { activeElement } = document;
              focused.current =
                activeElement instanceof HTMLElement
                  ? (activeElement.dataset.homeMove ?? null)
                  : null;
              editor.change(edit);
            }}
            onSay={setSaid}
          />
          <div inert>{card}</div>
        </div>
      </li>
    );
  };

  return (
    <div
      ref={root}
      className="home-board"
      data-spacing={design.spacing}
      data-density={design.density}
      data-editing={editing ? true : undefined}
      data-moving={drag ? true : undefined}
      {...board}
    >
      <p className="sr-only" role="status">
        {said}
      </p>
      {editing ? (
        <DesignTools
          content={editing}
          tabId={screen.tab_id}
          onChange={editor.change}
        />
      ) : null}
      {screen.tabs.length > 0 ? (
        <nav className="home-tabs" aria-label={t("web.home.tabs")}>
          {screen.tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={tab.id === screen.tab_id ? "true" : undefined}
              onClick={() => onView({ ...view, tab_id: tab.id })}
            >
              {tab.name}
            </button>
          ))}
        </nav>
      ) : null}
      {pins.length === 0 ? (
        <div className="home-failed">
          <p>{t("web.home.edit.empty")}</p>
          {onReports ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onReports}
            >
              {t("web.home.edit.openReports")}
            </button>
          ) : null}
        </div>
      ) : null}
      {screen.groups.map(({ section, folded, widgets }) => {
        const hidden = folded && !editing;
        const Grid = editing ? "ul" : "div";
        return (
          <div key={section?.id ?? "top"} className="home-group">
            {section?.heading ? (
              <h2>
                {section.fold === "fixed" || editing ? (
                  section.heading
                ) : (
                  <button
                    type="button"
                    aria-expanded={!folded}
                    onClick={() =>
                      onView({
                        ...view,
                        folded: { ...view.folded, [section.id]: !folded },
                      })
                    }
                  >
                    <Icon
                      id={folded ? "chevron-right" : "chevron-down"}
                      size={16}
                    />
                    {section.heading}
                  </button>
                )}
              </h2>
            ) : null}
            {hidden ? null : (
              <Grid className="home-grid">{widgets.map(cardOf)}</Grid>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DefaultPm({
  name,
  settings,
  context,
}: {
  name: string;
  settings: PmComplianceViewSettings;
  context: HomeContext;
}) {
  const store = useController(() =>
    createHomeRead(createPmReads(context.siteId, settings)),
  );
  const slot = useStore(store, () => store?.current() ?? null);
  if (!store || !slot) return null;
  return (
    <SlotBody
      slot={slot}
      name={name}
      context={context}
      onRefresh={() => void store.refresh()}
    >
      {(answer) => <PmFigure answer={answer} />}
    </SlotBody>
  );
}

/** A published layout with this reader's own figures. */
export function DefaultBoard({
  widgets,
  backlog,
  context,
}: {
  widgets: readonly HomeDefaultWidget[];
  backlog: Backlog | null;
  context: HomeContext;
}) {
  return (
    <div className="home-grid">
      {widgets.map((widget, place) => {
        const { name, size } = widget;
        const card =
          widget.kind === "backlog" && backlog
            ? backlogPinCard(
                {
                  id: name,
                  kind: "backlog",
                  view_id: name,
                  link: "copy",
                  state: "available",
                  name,
                  settings: openSavedBacklogView(widget),
                },
                backlog,
              )
            : null;
        return (
          // A published layout's widgets have no id; their order is fixed.
          <div
            key={`${place}:${name}`}
            className="home-widget"
            data-span={spanOf[size]}
          >
            <HomeCard title={name} span="full">
              {widget.kind === "pm_compliance" ? (
                <DefaultPm
                  name={name}
                  settings={widget.settings}
                  context={context}
                />
              ) : card && backlog ? (
                <>
                  <CardBody card={card} size={size} context={context} />
                  <p className="home-sub">
                    {backlogRefreshedText(backlog, context.timeZone)}
                  </p>
                </>
              ) : (
                <SkeletonLines label={t("web.home.loading", { name })} />
              )}
            </HomeCard>
          </div>
        );
      })}
    </div>
  );
}
