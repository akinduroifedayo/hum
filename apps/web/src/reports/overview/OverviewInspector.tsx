// Adapted from BoardUI (settings panel) for Hum.
// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see ./BOARDUI-LICENSE
import { t } from "@hum/i18n/web";
import {
  MAX_REPORT_OVERVIEW_TITLE,
  openingReportOverviewSettings,
  type ReportOverviewBreakdown,
  type ReportOverviewHeight,
  type ReportOverviewSettings,
  type ReportOverviewStyle,
  reportOverviewBreakdowns,
} from "@hum/session";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Switch } from "@/switch.tsx";
import { lookIsNext } from "../../look.ts";
import { WeekSheet } from "../../planner/WeekSheet.tsx";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import {
  type OverviewProblem,
  overviewBreakdownName,
  overviewProblemText,
} from "./overview-copy.ts";
import { sameOverviewSettings } from "./overview-model.ts";

const SHORT = "(max-width: 1199px)";

function subscribeShort(onChange: () => void) {
  const media = window.matchMedia(SHORT);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const useShort = () =>
  useSyncExternalStore(
    subscribeShort,
    () => window.matchMedia(SHORT).matches,
    () => false,
  );

export interface OverviewInspectorProps {
  draft: ReportOverviewSettings;
  /** The draft differs from the saved layout. */
  changed: boolean;
  saving: boolean;
  problem: OverviewProblem | null;
  online: boolean;
  siteName: string;
  /** The site's Backlog limit; null without one. */
  limit: number | null;
  heading: RefObject<HTMLHeadingElement | null>;
  onDraft: (draft: ReportOverviewSettings) => void;
  onSave: () => void;
  onCancel: () => void;
  onOpenCustomReport?: () => void;
}

/** Beside the report when there is room for both, over it in a sheet when not. */
export function OverviewInspector(props: OverviewInspectorProps) {
  const title = useId();
  const form = useId();
  const short = useShort();
  const { changed, saving, online, onCancel } = props;
  const fields = <InspectorFields {...props} form={form} />;
  const actions = (
    <div className="rov-inspector-actions">
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={saving}
        onClick={onCancel}
      >
        {t("web.reports-overview.cancel")}
      </button>
      <button
        type="submit"
        form={form}
        className="hum-btn"
        disabled={!changed || saving || !online}
      >
        {saving
          ? t("web.reports-overview.saving")
          : t("web.reports-overview.save")}
      </button>
    </div>
  );
  if (short)
    return (
      <WeekSheet
        labelledBy={title}
        busy={saving}
        title={t("web.reports-overview.edit")}
        onClose={() => {
          if (!saving) onCancel();
        }}
        footer={actions}
      >
        {fields}
      </WeekSheet>
    );
  return (
    <InspectorAside {...props} title={title} actions={actions}>
      {fields}
    </InspectorAside>
  );
}

function InspectorAside({
  title,
  heading,
  saving,
  onCancel,
  actions,
  children,
}: Pick<OverviewInspectorProps, "heading" | "saving" | "onCancel"> & {
  title: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [heading]);
  useEffect(() => {
    const node = aside.current;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !saving)
        onCancel();
    };
    node?.addEventListener("keydown", onKey);
    return () => node?.removeEventListener("keydown", onKey);
  }, [onCancel, saving]);
  return (
    <aside
      className="rov-inspector wash-card"
      aria-labelledby={title}
      ref={aside}
    >
      <header className="rov-inspector-head">
        <h2
          className="hum-type-title-section"
          id={title}
          tabIndex={-1}
          ref={heading}
        >
          {t("web.reports-overview.edit")}
        </h2>
        <button
          type="button"
          className="site-form-close"
          disabled={saving}
          aria-label={t("web.reports-overview.cancelClose")}
          onClick={onCancel}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      {children}
      <footer>{actions}</footer>
    </aside>
  );
}

function InspectorFields({
  form,
  draft,
  changed,
  saving,
  problem,
  online,
  siteName,
  limit,
  onDraft,
  onSave,
  onOpenCustomReport,
}: OverviewInspectorProps & { form: string }) {
  const id = useId();
  const set = (next: Partial<ReportOverviewSettings>) =>
    onDraft({ ...draft, ...next });
  // The new look draws a saved area as the line it is, and keeps it saved
  // until someone picks another type.
  const plain = lookIsNext();
  const style = plain && draft.style === "area" ? "line" : draft.style;
  return (
    <form
      className="rov-fields"
      id={form}
      inert={saving}
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && online && !saving) onSave();
      }}
    >
      <p className="rov-scope">
        {t("web.reports-overview.layoutScope", { site: siteName })}
      </p>
      <div className="hum-field">
        <label className="hum-label" htmlFor={`${id}-title`}>
          {t("web.reports-overview.chartTitle")}
        </label>
        <input
          id={`${id}-title`}
          className="hum-input"
          maxLength={MAX_REPORT_OVERVIEW_TITLE}
          placeholder={t("web.reports-overview.trend")}
          value={draft.title}
          onChange={(event) =>
            set({ title: event.target.value.replace(/\p{Cc}/gu, " ") })
          }
        />
      </div>
      <div className="hum-field">
        <span className="hum-label" id={`${id}-style`}>
          {t("web.reports-overview.chartType")}
        </span>
        <SegmentedControl
          aria-labelledby={`${id}-style`}
          selectedKeys={[style]}
          onSelectionChange={onChoice((picked: ReportOverviewStyle) => {
            if (!plain || picked !== style) set({ style: picked });
          })}
        >
          {plain ? null : (
            <SegmentedControlItem id="area">
              {t("web.reports-overview.styleArea")}
            </SegmentedControlItem>
          )}
          <SegmentedControlItem id="line">
            {t("web.reports-overview.styleLine")}
          </SegmentedControlItem>
          <SegmentedControlItem id="bars">
            {t("web.reports-overview.styleBars")}
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div className="hum-field">
        <span className="hum-label" id={`${id}-height`}>
          {t("web.reports-overview.chartHeight")}
        </span>
        <SegmentedControl
          aria-labelledby={`${id}-height`}
          selectedKeys={[draft.height]}
          onSelectionChange={onChoice((height: ReportOverviewHeight) =>
            set({ height }),
          )}
        >
          <SegmentedControlItem id="standard">
            {t("web.reports-overview.heightStandard")}
          </SegmentedControlItem>
          <SegmentedControlItem id="tall">
            {t("web.reports-overview.heightTall")}
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div>
        <Switch
          labelPlacement="start"
          isSelected={draft.compare}
          onChange={(compare) => set({ compare })}
        >
          {t("web.reports-overview.compare")}
        </Switch>
        <Switch
          labelPlacement="start"
          isSelected={draft.limit && limit !== null}
          isDisabled={limit === null}
          onChange={(shown) => set({ limit: shown })}
        >
          {limit === null
            ? t("web.reports-overview.showNoLimit")
            : t("web.reports-overview.showLimit", { limit })}
        </Switch>
      </div>
      <div className="hum-field">
        <label className="hum-label" htmlFor={`${id}-by`}>
          {t("web.reports-overview.breakdown")}
        </label>
        <span className="rov-select">
          <select
            id={`${id}-by`}
            className="hum-input"
            value={draft.by}
            onChange={(event) =>
              set({ by: event.target.value as ReportOverviewBreakdown })
            }
          >
            {reportOverviewBreakdowns.map((by) => (
              <option key={by} value={by}>
                {overviewBreakdownName(by)}
              </option>
            ))}
          </select>
          <Icon id="chevron-down" size={16} />
        </span>
      </div>
      <button
        type="button"
        className="rov-text"
        disabled={sameOverviewSettings(draft, openingReportOverviewSettings)}
        onClick={() => onDraft(openingReportOverviewSettings)}
      >
        {t("web.reports-overview.restore")}
      </button>
      {onOpenCustomReport ? (
        <button type="button" className="rov-text" onClick={onOpenCustomReport}>
          {t("web.reports-overview.customReport")}
        </button>
      ) : null}
      <p className="rov-scope" role="status">
        {changed ? t("web.reports-overview.unsaved") : null}
        {changed && !online
          ? ` ${t("web.reports-overview.saveOffline")}`
          : null}
      </p>
      {problem ? (
        <p className="hum-field-error" role="alert">
          {overviewProblemText(problem)}
        </p>
      ) : null}
    </form>
  );
}
