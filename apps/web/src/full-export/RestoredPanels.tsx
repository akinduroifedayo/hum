import { t } from "@hum/i18n/web";
import { useId } from "react";
import { SheetNote } from "../auth/Field.tsx";
import type { RestoredKind } from "../full-export-api.ts";
import {
  type RestoredView,
  toFinish,
  toFinishText,
} from "../restored-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { RestoredList } from "./useRestored.ts";

export type RestoredLinks = Partial<
  Record<RestoredKind, (() => void) | undefined>
>;

/** What came back, and one line for each thing left to settle where it lives. */
export function RestoredPanels({
  view,
  restored,
  open,
  online,
}: {
  view: RestoredView;
  restored: RestoredList;
  open: RestoredLinks;
  online: boolean;
}) {
  const id = useId();
  const { close, closing, closeFailed } = restored;
  return (
    <div className="settings-page">
      {online ? null : (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          body={t("web.restored.offline")}
        />
      )}
      <section
        className="form-panel fx-panel is-back"
        aria-labelledby={`${id}-back`}
      >
        <h2 id={`${id}-back`} className="fx-title">
          <Icon id="check-circle" size={20} />
          {view.back}
        </h2>
        <p className="fx-text">{view.finished}</p>
      </section>
      {view.groups.map(({ title, rows }) => (
        <section key={title} className="form-panel" aria-label={title}>
          <h2>{title}</h2>
          <ul className="fx-rows">
            {rows.map(({ kind, label, line }) => (
              <li key={kind} className="fx-row is-restored">
                <div className="fx-who">
                  <p>{label}</p>
                  <p className="ai-row-detail">{line}</p>
                </div>
                {open[kind] ? (
                  <button
                    type="button"
                    className="ai-text-button fx-link"
                    aria-label={t("web.restored.openRow", { name: label })}
                    onClick={open[kind]}
                  >
                    {t("web.restored.open")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="ai-row-detail">{t("web.restored.settles")}</p>
      {closeFailed && online ? (
        <p className="hum-field-error" role="alert">
          {t("web.restored.closeFailed")}
        </p>
      ) : null}
      <div className="fx-actions">
        {/* Not `disabled` while it closes, which would drop its focus. */}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online}
          aria-disabled={closing || undefined}
          aria-busy={closing}
          onClick={() => void close()}
        >
          {closing ? (
            <>
              <span className="hum-spinner" aria-hidden="true" />
              {t("web.restored.closing")}
            </>
          ) : (
            t("web.restored.close")
          )}
        </button>
      </div>
      <p className="sr-only" role="status">
        {toFinishText(toFinish(restored.list))}
      </p>
    </div>
  );
}
