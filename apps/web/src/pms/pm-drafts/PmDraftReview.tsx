import { t } from "@hum/i18n/web";
import {
  type PmDraft,
  type PmDraftError,
  type PmDraftKey,
  type PmDraftView,
  pmDraftActionBody,
  pmDraftApproveBody,
  pmDraftApproving,
  pmDraftBanner,
  pmDraftErrorText,
  pmDraftFirstKey,
  pmDraftMayDecide,
  pmDraftPartRefusal,
  pmDraftReviewCopy,
  pmDraftSaveField,
  pmDraftSections,
  pmDraftSourcePlate,
  pmDraftSubtitle,
  pmPartChoiceCopy,
  unresolvedPmPartChoices,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import type { Failure } from "../../api-call.ts";
import type { PmDetail } from "../../pms-api.ts";
import { LeaveDialog } from "../../priority/PrioritySettingsPage.tsx";
import { Icon } from "../../shell/Icon.tsx";
import { OfflineNote } from "../../shell/States.tsx";
import type { Pms } from "../usePms.ts";
import { PmDraftPartChoice } from "./PmDraftPartChoice.tsx";
import { PmDraftRejectDialog } from "./PmDraftReject.tsx";
import {
  confirmId,
  focusLater,
  inputId,
  PmDraftRowView,
  undoId,
} from "./PmDraftRow.tsx";
import { PmDraftSafetyBlock } from "./PmDraftSafety.tsx";
import { SourcePlate, SourceSheet } from "./PmDraftSource.tsx";
import type { PmDraftsApi } from "./pm-drafts-api.ts";
import {
  pmDraftApproveForm,
  pmDraftFailure,
  pmDraftRefusal,
  pmDraftRefusedKey,
} from "./pm-drafts-model.ts";
import { useWidth } from "./use-width.ts";

type Busy = PmDraftKey | "approve" | null;

/**
 * The review laid over New PM (layout A): the draft on the left, the page
 * each field came from on the right, both from one view the server keeps.
 * Every decision goes to the server at once; approving saves the PM with the
 * form's own asset, start date, sub type and crew.
 */
export function PmDraftReview({
  pms,
  api,
  view,
  form,
  me,
  timeZone,
  notify,
  onView,
  onApproved,
  onRejected,
  onLeave,
}: {
  pms: Pms;
  api: PmDraftsApi;
  view: PmDraftView;
  form: PmDraft;
  me: string | null;
  timeZone: string;
  notify: (message: string) => void;
  onView: (view: PmDraftView) => void;
  onApproved: (saved: PmDetail) => void;
  onRejected: () => void;
  onLeave: () => void;
}) {
  const copy = pmDraftReviewCopy;
  const width = useWidth();
  const narrow = width === "narrow";
  const { online, siteId } = pms;
  const may = pmDraftMayDecide(view, online);
  const sections = pmDraftSections(view, { me, online });
  const banner = pmDraftBanner(view);
  const approving = pmDraftApproving(view);
  const unresolved = unresolvedPmPartChoices(view);
  const partMessage =
    unresolved.length > 0
      ? pmPartChoiceCopy.remaining(unresolved.length)
      : null;
  const filled = approving.filled && partMessage === null;
  const heading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState(() => pmDraftFirstKey(view));
  const [sheet, setSheet] = useState<PmDraftKey | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [errors, setErrors] = useState<
    Partial<Record<PmDraftKey, { message: string; invalidChoice?: number }>>
  >({});
  const [note, setNote] = useState<string | null>(null);
  const [procedureId, setProcedureId] = useState(view.procedure_id);
  const [rejecting, setRejecting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const plate = selected ? pmDraftSourcePlate(view, selected, me) : null;
  const sheetPlate = sheet ? pmDraftSourcePlate(view, sheet, me) : null;

  function select(at: PmDraftKey, opener: HTMLElement | null) {
    if (at !== selected) {
      setSelected(at);
      const next = pmDraftSourcePlate(view, at, me);
      if (next && width === "wide") setAnnounce(next.announce);
    }
    if (opener && width !== "wide") setSheet(at);
  }

  async function refused(
    failure: Failure<PmDraftError>,
    at: PmDraftKey | null,
  ) {
    const answer = pmDraftFailure(failure);
    if (answer.kind === "offline") return setNote(copy.offlineBody);
    if (answer.kind === "signed_out") return pms.onSignedOut();
    if (answer.kind === "failed") return setNote(t("web.pm-drafts.saveFailed"));
    const { error } = answer;
    const stale = pmDraftPartRefusal(error);
    if (error.error === "pm_draft_part_unlinked" || stale) {
      const fresh = await api.get(siteId, view.id);
      if (fresh.ok) onView(fresh.value);
      const pending = fresh.ok ? unresolvedPmPartChoices(fresh.value) : [];
      const key = at ?? pmDraftRefusedKey(view, error) ?? pending[0];
      if (key) {
        if (stale && (at !== null || !pending.includes(key)))
          setErrors((was) => ({
            ...was,
            [key]: {
              message: stale,
              invalidChoice: (was[key]?.invalidChoice ?? 0) + 1,
            },
          }));
        focusLater(inputId(key), undoId(key));
      } else setNote(stale ?? pmPartChoiceCopy.stale);
      return;
    }
    const text = pmDraftErrorText(error);
    switch (pmDraftRefusal(error)) {
      case "gone":
        if (error.error === "role_refused") pms.deny("build");
        if (text) notify(text);
        return onLeave();
      case "reload":
      case "decided": {
        setNote(text);
        const again = await api.get(siteId, view.id);
        if (again.ok) onView(again.value);
        return;
      }
      case "field": {
        const key = pmDraftRefusedKey(view, error) ?? at;
        if (!key) return setNote(t("web.pm-drafts.formRefused"));
        setErrors((was) => ({
          ...was,
          [key]: { message: t("web.pms.problem.field") },
        }));
        focusLater(inputId(key), undoId(key));
        return;
      }
      default:
        setNote(text ?? t("web.pm-drafts.saveFailed"));
    }
  }

  /** Answers whether the server took it. */
  async function send(
    at: PmDraftKey,
    body: Record<string, unknown>,
  ): Promise<boolean> {
    setBusy(at);
    setNote(null);
    const result = await api.decide(siteId, view.id, body);
    if (result.ok) {
      setErrors(({ [at]: _, ...rest }) => rest);
      onView(result.value);
      setBusy(null);
      return true;
    }
    await refused(result.error, at);
    setBusy(null);
    return false;
  }

  async function decide(
    at: PmDraftKey,
    decision: "confirm" | "clear" | "undo",
  ) {
    const taken = await send(at, pmDraftActionBody(view, at, decision));
    if (!taken) return;
    if (decision === "undo") focusLater(confirmId(at), inputId(at));
    else focusLater(undoId(at), inputId(at));
  }

  async function save(at: PmDraftKey, value: unknown): Promise<boolean> {
    const saving = pmDraftSaveField(view, at, value);
    if (saving.kind === "unchanged") return true;
    if (saving.kind === "invalid") {
      setErrors((was) => ({
        ...was,
        [at]: { message: t("web.pm-drafts.invalid") },
      }));
      return false;
    }
    return send(at, saving.body);
  }

  async function approve() {
    const first = unresolved[0] ?? approving.missing[0];
    if (first) {
      focusLater(inputId(first), undoId(first));
      return;
    }
    setBusy("approve");
    setNote(null);
    const result = await api.approve(
      siteId,
      view.id,
      pmDraftApproveBody(
        { ...view, procedure_id: procedureId },
        pmDraftApproveForm(form, pms.may.editTolerance),
      ),
    );
    if (result.ok) return onApproved(result.value);
    await refused(result.error, null);
    setBusy(null);
  }

  // Offline the buttons stay, switched off, until the connection returns.
  const shownActions = view.state === "ready" && view.may_decide;
  const actions = shownActions ? (
    <div className="pmd-actions">
      <div className="pmd-buttons">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!may || busy !== null}
          onClick={() => setRejecting(true)}
        >
          {copy.reject}
        </button>
        <button
          type="button"
          className={`hum-btn ${filled ? "hum-btn--primary" : "hum-btn--secondary"}`}
          aria-busy={busy === "approve" || undefined}
          disabled={!may || busy !== null}
          onClick={() => void approve()}
        >
          {filled || narrow ? null : <Icon id="check" size={16} />}
          {busy === "approve" ? t("web.pm-drafts.approving") : copy.approve}
        </button>
      </div>
      <div className="pmd-approving">
        <p aria-live="polite">{partMessage ?? approving.line}</p>
        {!partMessage && approving.missingLine ? (
          <p className="at-error">{approving.missingLine}</p>
        ) : null}
      </div>
    </div>
  ) : null;

  return (
    <section className={`shell-sheet pm-sheet pmd-review is-${width}`}>
      <header className="sheet-head pm-head">
        <ol className="sheet-crumbs is-chevron at-crumbs pm-crumbs">
          <li>
            <button
              type="button"
              className="at-crumb"
              onClick={() => setLeaving(true)}
            >
              {t("web.pms.title")}
            </button>
          </li>
          <li aria-current="page">{copy.backToForm}</li>
        </ol>
      </header>
      <div className="pm-body pmd-body">
        <div className="pmd-head">
          <div className="pmd-head-text">
            <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
              {narrow ? copy.reviewTitleShort : copy.reviewTitle}
            </h1>
            <p className="pm-list-site">{pmDraftSubtitle(view, narrow)}</p>
          </div>
          {narrow ? null : actions}
        </div>
        {note ? (
          <div className="pm-form-note is-alert" role="alert">
            <Icon id="alert" size={16} />
            <p>{note}</p>
          </div>
        ) : null}
        {online ? null : (
          <OfflineNote className="pmd-offline" body={copy.offlineBody} />
        )}
        <section
          className="plate-banner pmd-banner"
          aria-labelledby="pmd-banner"
        >
          <div>
            <p id="pmd-banner" className="plate-banner-title pmd-banner-title">
              <span className="plate-chip">{banner.chip}</span>
              {narrow ? banner.titleShort : banner.title}
            </p>
            {narrow ? null : <p>{banner.body}</p>}
          </div>
          <p className="pmd-muted">
            {narrow ? banner.countsShort : banner.counts}
          </p>
        </section>
        <div className="pmd-layout">
          <section
            className="pmd-draft"
            aria-label={t("web.pm-drafts.regionDraft")}
          >
            {sections.map((section) => (
              <div key={section.id} className="pmd-group">
                {section.rows.length > 0 ? (
                  <section
                    className="pm-card pmd-section"
                    aria-labelledby={`pmd-${section.id}`}
                  >
                    <header className="pmd-section-head">
                      <h2
                        id={`pmd-${section.id}`}
                        className="hum-type-title-section"
                      >
                        {section.title}
                      </h2>
                      {section.note ? (
                        <p className="pmd-muted">{section.note}</p>
                      ) : null}
                    </header>
                    {section.rows.map((row) => (
                      <PmDraftRowView
                        key={row.key}
                        row={row}
                        width={width}
                        selected={row.key === selected}
                        busy={busy !== null}
                        error={errors[row.key]?.message ?? null}
                        partControl={
                          row.key.startsWith("parts.") && row.value !== null ? (
                            <PmDraftPartChoice
                              key={JSON.stringify([
                                siteId,
                                row.value,
                                view.part_matches?.[row.key],
                                errors[row.key]?.invalidChoice,
                              ])}
                              row={row}
                              view={view}
                              pms={pms}
                              may={may}
                              busy={busy !== null}
                              onConfirm={(value) =>
                                send(row.key, {
                                  ...pmDraftActionBody(
                                    view,
                                    row.key,
                                    "confirm",
                                  ),
                                  decision: "edit",
                                  value,
                                })
                              }
                            />
                          ) : undefined
                        }
                        onSelect={select}
                        onDecide={(at, decision) => void decide(at, decision)}
                        onSave={save}
                      />
                    ))}
                  </section>
                ) : null}
                {section.id === "schedule" ? (
                  <PmDraftSafetyBlock
                    view={view}
                    procedureId={procedureId}
                    timeZone={timeZone}
                    width={width}
                    may={may}
                    pms={pms}
                    notify={notify}
                    onProcedure={setProcedureId}
                  />
                ) : null}
              </div>
            ))}
          </section>
          {width === "wide" && plate ? (
            <aside
              className="pm-card pmd-aside"
              aria-label={t("web.pm-drafts.regionSource")}
            >
              <SourcePlate
                plate={plate}
                view={view}
                pms={pms}
                notify={notify}
                titleId="pmd-plate-title"
              />
            </aside>
          ) : null}
        </div>
        {narrow && actions ? <div className="pmd-foot">{actions}</div> : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {sheet && sheetPlate && width !== "wide" ? (
        <SourceSheet
          plate={sheetPlate}
          view={view}
          pms={pms}
          width={width}
          notify={notify}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {rejecting ? (
        <PmDraftRejectDialog
          pms={pms}
          api={api}
          view={view}
          onClose={() => setRejecting(false)}
          onRejected={() => {
            setRejecting(false);
            onRejected();
          }}
          onRefused={(failure) => {
            setRejecting(false);
            void refused(failure, null);
          }}
        />
      ) : null}
      {leaving ? (
        <LeaveDialog
          intro={t("web.pms.leaveIntro")}
          onStay={() => setLeaving(false)}
          onLeave={() => {
            setLeaving(false);
            onLeave();
          }}
        />
      ) : null}
    </section>
  );
}
