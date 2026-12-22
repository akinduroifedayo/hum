import { t } from "@hum/i18n/web";
import type { ReportContent, SavedReport } from "@hum/session";
import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CloseButton } from "@/close-button.tsx";
import { pageHeading, restoreFocus } from "../../focus-return.ts";
import { useModalDialog } from "../../modal-dialog.ts";
import "./report-builder.css";
import { PreviewNotice, SaveNotice } from "./AuthorNotices.tsx";
import { editChart, findChart, restoreChart } from "./builder-edits.ts";
import {
  ChartTitleField,
  CompareSwitch,
  GroupField,
  HeightField,
  QuickViewField,
} from "./ChartSettings.tsx";
import type { OpenReportAuthor } from "./useReportAuthor.ts";

const BESIDE = "(min-width: 1200px)";

const subscribeBeside = (changed: () => void) => {
  const query = window.matchMedia(BESIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
const isBeside = () => window.matchMedia(BESIDE).matches;

const commitTyping = () => {
  const { activeElement } = document;
  if (activeElement instanceof HTMLElement) activeElement.blur();
};

interface FrameProps {
  title: string;
  onCancel: () => void;
  children: ReactNode;
}

function PanelHead({
  id,
  title,
  headingRef,
  onCancel,
}: {
  id: string;
  title: string;
  headingRef: (node: HTMLElement | null) => void;
  onCancel: () => void;
}) {
  return (
    <header className="rb-inspector-head">
      <h2 ref={headingRef} id={id} tabIndex={-1}>
        {title}
      </h2>
      <CloseButton
        aria-label={t("web.report-builder.inspector.close")}
        onPress={onCancel}
      />
    </header>
  );
}

function BesidePanel({ title, onCancel, children }: FrameProps) {
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const node = panel.current;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !node?.contains(active))
      opener.current = active;
    heading.current?.focus({ preventScroll: true });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      cancel.current();
    };
    node?.addEventListener("keydown", onEscape);
    return () => {
      node?.removeEventListener("keydown", onEscape);
      restoreFocus(opener.current, document, () => pageHeading());
    };
  }, []);
  return (
    <aside ref={panel} className="rb-inspector" aria-labelledby={id}>
      <PanelHead
        id={id}
        title={title}
        headingRef={(node) => {
          heading.current = node;
        }}
        onCancel={onCancel}
      />
      {children}
    </aside>
  );
}

/** The builder's settings as a modal panel at the right edge. */
export function OverPanel({ title, onCancel, children }: FrameProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLElement | null>(null);
  const openNow = useModalDialog(ref);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <dialog
      ref={ref}
      className="rb-inspector is-over"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing
        )
          return;
        event.preventDefault();
        onCancel();
      }}
    >
      <PanelHead
        id={id}
        title={title}
        headingRef={(node) => {
          heading.current = node;
          openNow(node);
        }}
        onCancel={onCancel}
      />
      {children}
    </dialog>
  );
}

/**
 * The quick settings of one chart, beside the report it changes. The report's
 * own screen holds the session (`useReportAuthor`) and draws its charts from
 * it, so each change shows there at once. Save publishes. Cancel puts back what
 * was there when this opened. Below 1200px it is a modal panel.
 */
export function ReportInspector({
  open,
  chart: id,
  newId = () => crypto.randomUUID(),
  onClose,
  onSaved,
  onOpenBuilder,
}: {
  open: OpenReportAuthor;
  chart: string;
  newId?: () => string;
  /** After Cancel, or once the changes are saved. */
  onClose: () => void;
  onSaved?: (report: SavedReport) => void;
  /** Opens the same draft in the full builder. */
  onOpenBuilder?: () => void;
}) {
  const beside = useSyncExternalStore(subscribeBeside, isBeside, () => true);
  const { author, now, edit } = open;
  const content = now.draft.edits.present;
  const [before] = useState<{ content: ReportContent; own: boolean }>({
    content,
    own: now.recovered && now.changed,
  });
  const [closing, setClosing] = useState(false);
  const chart = findChart(content, id);
  const shared = content.definition.dates ?? null;
  const disabled = now.publishing || closing || now.closed;
  const onChart = editChart(edit, id);

  const cancel = async () => {
    if (closing || now.publishing) return;
    commitTyping();
    if (before.own) edit(() => before.content);
    else if (author.current().changed) {
      setClosing(true);
      await author.discard();
      setClosing(false);
      if (author.current().problem) return;
    }
    onClose();
  };
  const save = async () => {
    const report = await author.publish();
    if (!report) return;
    onSaved?.(report);
    onClose();
  };

  const Frame = beside ? BesidePanel : OverPanel;
  return (
    <Frame
      title={t("web.report-builder.inspector.title")}
      onCancel={() => void cancel()}
    >
      <div className="rb-inspector-fields">
        {now.closed ? (
          <p className="rb-notice is-problem" role="alert">
            {t("web.report-builder.closed.body")}
          </p>
        ) : (
          <>
            {before.own ? (
              <p className="rb-notice" role="status">
                {t("web.report-builder.inspector.recovered")}
              </p>
            ) : null}
            <SaveNotice {...open} />
            <PreviewNotice {...open} />
          </>
        )}
        {chart ? (
          <>
            <ChartTitleField
              chart={chart}
              disabled={disabled}
              onChart={onChart}
            />
            <QuickViewField
              chart={chart}
              disabled={disabled}
              onChart={onChart}
            />
            <HeightField
              content={content}
              chart={id}
              disabled={disabled}
              edit={edit}
              newId={newId}
            />
            <div className="rb-switches">
              <CompareSwitch
                chart={chart}
                shared={shared}
                disabled={disabled}
                onChart={onChart}
              />
            </div>
            <GroupField chart={chart} disabled={disabled} onChart={onChart} />
            <div className="rb-actions">
              <button
                type="button"
                className="rb-text-btn"
                disabled={disabled}
                onClick={() => onChart(restoreChart)}
              >
                {t("web.report-builder.restore")}
              </button>
              {onOpenBuilder ? (
                <button
                  type="button"
                  className="rb-text-btn"
                  onClick={onOpenBuilder}
                >
                  {t("web.report-builder.inspector.more")}
                </button>
              ) : null}
            </div>
          </>
        ) : now.closed ? null : (
          <p className="rb-note">{t("web.report-builder.inspector.gone")}</p>
        )}
      </div>
      <footer className="rb-inspector-foot">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={now.publishing || closing}
          onClick={() => void cancel()}
        >
          {t("web.report-builder.cancel")}
        </button>
        <button
          type="button"
          className="hum-btn"
          disabled={disabled || !now.changed || now.incomplete !== null}
          aria-busy={now.publishing || undefined}
          onClick={() => void save()}
        >
          {now.publishing
            ? t("web.report-builder.status.publishing")
            : t("web.report-builder.inspector.save")}
        </button>
      </footer>
    </Frame>
  );
}
