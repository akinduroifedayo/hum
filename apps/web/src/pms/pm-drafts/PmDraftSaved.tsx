import { t } from "@hum/i18n/web";
import {
  type PmDraftPlanKey,
  pmDraftLabel,
  pmDraftPlanKeys,
  pmDraftReviewCopy,
  pmDraftValueText,
  pmPartLine,
  pmSavedProvenance,
} from "@hum/session";
import { useState } from "react";
import type { PmDetail } from "../../pms-api.ts";
import type { Pms } from "../usePms.ts";
import { type PmDraftsApi, pmDraftsApi } from "./pm-drafts-api.ts";
import { pmDraftFailure } from "./pm-drafts-model.ts";

/**
 * Where each field of a PM Hum drafted came from (DESIGN.md, AI PM drafts ›
 * The saved PM): plain rows with no AI chip or tint, and the procedures the
 * draft linked, which a builder can take off.
 */
export function PmDraftSaved({
  pms,
  detail,
  timeZone,
  notify,
  api = pmDraftsApi,
}: {
  pms: Pms;
  detail: PmDetail;
  timeZone: string;
  notify: (message: string) => void;
  api?: PmDraftsApi;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { pm, ai_drafted: marks } = detail;
  if (!marks) return null;
  const checklist = pm.checklist ?? [];
  const parts = pm.parts ?? [];
  const notes = pmSavedProvenance(marks, { checklist, parts }, timeZone);
  const mayUnlink = pms.may.build && pms.online;

  const planValue = (at: PmDraftPlanKey) =>
    pmDraftValueText(at, at === "mode" ? pm.mode : pm[at]);
  const plan = pmDraftPlanKeys.flatMap((at) => {
    const note = notes.plan[at];
    const value = planValue(at);
    return note && value ? [{ at, value, note }] : [];
  });
  const steps = checklist.flatMap((step, i) => {
    const note = notes.checklist[i];
    return note ? [{ key: `step-${i}`, text: step.title, note }] : [];
  });
  const kept = parts.flatMap((part, i) => {
    const note = notes.parts[i];
    return note ? [{ key: `part-${i}`, text: pmPartLine(part), note }] : [];
  });
  const linked = detail.linked_procedures.map((id) => ({
    id,
    title: detail.instructions.find((d) => d.document_id === id)?.title ?? null,
  }));

  async function unlink(documentId: string) {
    setBusy(documentId);
    setFailed(false);
    const result = await api.unlink(pms.siteId, pm.id, documentId);
    setBusy(null);
    if (result.ok) {
      pms.detail.put(result.value);
      notify(t("web.pm-drafts.unlinked"));
      return;
    }
    const answer = pmDraftFailure(result.error);
    if (answer.kind === "signed_out") return pms.onSignedOut();
    if (answer.kind === "refused" && answer.error.error === "role_refused")
      return pms.deny("build");
    setFailed(true);
  }

  return (
    <section className="pm-section pmd-saved" aria-labelledby="pmd-saved">
      <h2 id="pmd-saved" className="hum-type-title-section">
        {t("web.pm-drafts.savedTitle")}
      </h2>
      {notes.plate ? <p className="pm-muted">{notes.plate}</p> : null}
      {plan.length + steps.length + kept.length > 0 ? (
        <dl className="pm-settings pmd-saved-rows">
          {plan.map((row) => (
            <div key={row.at}>
              <dt>{pmDraftLabel(row.at)}</dt>
              <dd>
                {row.value}
                <span className="pmd-saved-note">{row.note}</span>
              </dd>
            </div>
          ))}
          {steps.map((row, i) => (
            <div key={row.key}>
              <dt>{t("web.pm-drafts.savedStep", { place: i + 1 })}</dt>
              <dd>
                {row.text}
                <span className="pmd-saved-note">{row.note}</span>
              </dd>
            </div>
          ))}
          {kept.map((row, i) => (
            <div key={row.key}>
              <dt>{t("web.pm-drafts.savedPart", { place: i + 1 })}</dt>
              <dd>
                {row.text}
                <span className="pmd-saved-note">{row.note}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {linked.length > 0 ? (
        <ul className="pmd-saved-procedures">
          {linked.map((p) => (
            <li key={p.id}>
              <div>
                <span className="pmd-strong">
                  {p.title ?? pmDraftReviewCopy.safety}
                </span>
                <span className="pmd-saved-note">{notes.procedure}</span>
              </div>
              {mayUnlink ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  aria-label={t("web.pm-drafts.unlinkName", {
                    title: p.title ?? pmDraftReviewCopy.safety,
                  })}
                  aria-busy={busy === p.id || undefined}
                  disabled={busy !== null}
                  onClick={() => void unlink(p.id)}
                >
                  {pmDraftReviewCopy.removeLink}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {failed ? (
        <p className="hum-field-error" role="alert">
          {t("web.pm-drafts.unlinkFailed")}
        </p>
      ) : null}
      <p className="pm-meta">{notes.foot}</p>
    </section>
  );
}
