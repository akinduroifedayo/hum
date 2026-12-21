import { t } from "@hum/i18n/web";
import { type RouteProgress, routeDoneOf } from "@hum/session";
import { useState } from "react";
import { type OrderWalk, stepAnchor } from "../checklist-model.ts";
import { Icon } from "../shell/Icon.tsx";

export function RouteWalk({
  walk,
  location,
  progress,
}: {
  walk: OrderWalk;
  location: string;
  progress: RouteProgress;
}) {
  const [expanded, setExpanded] = useState(false);
  const { done, of } = routeDoneOf(progress);
  const states = {
    done: t("web.routes.walkDone"),
    skipped: t("web.routes.walkSkipped"),
    to_do: t("web.routes.walkPending"),
    left_out: t("web.routes.walkLeftOut"),
  };
  const shown = expanded ? [...walk] : [...walk].slice(0, 4);
  return (
    <section className="wo-walk" aria-label={t("web.routes.checkpoints")}>
      <div className="wo-walk-head">
        <Icon id="route" size={18} />
        <strong>{location}</strong>
        <span>{t("web.routes.doneOf", { done, total: of })}</span>
        {progress.skipped > 0 && (
          <span>
            {t("web.routes.closeOutSkipped", { count: progress.skipped })}
          </span>
        )}
        {progress.left_out > 0 && (
          <span>
            {t("web.routes.closeOutLeftOut", { count: progress.left_out })}
          </span>
        )}
      </div>
      <ol>
        {shown.map(([id, stop]) => {
          const { stepId, status } = stop;
          const name = stop.name ?? t("web.routes.unnamedAsset");
          const label = (
            <>
              <span className="wo-walk-number wo-mono">{stop.position}</span>
              <span className="wo-walk-caption">
                <strong>{name}</strong>
                <span className="hum-type-meta">
                  {[stop.code, states[status]].filter(Boolean).join(" · ")}
                </span>
              </span>
            </>
          );
          return (
            <li key={id} data-status={status}>
              {stepId ? (
                <button
                  type="button"
                  title={t("web.routes.walkStep", { asset: name })}
                  onClick={() => {
                    const target = document.getElementById(stepAnchor(stepId));
                    target?.focus({ preventScroll: true });
                    target?.scrollIntoView({ block: "center" });
                  }}
                >
                  {label}
                  <Icon id="arrow-down" size={14} />
                </button>
              ) : (
                <div>{label}</div>
              )}
            </li>
          );
        })}
      </ol>
      {walk.size > 4 && (
        <button
          type="button"
          className="wo-link"
          aria-expanded={expanded}
          onClick={() => setExpanded((on) => !on)}
        >
          {expanded
            ? t("web.routes.walkLess")
            : t("web.routes.walkAll", { count: walk.size })}
        </button>
      )}
    </section>
  );
}
