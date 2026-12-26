import { t } from "@hum/i18n/web";
import {
  type ImportBatchName,
  type ImportReport,
  type ImportUndo,
  importFileNames,
  importKinds,
} from "@hum/session";
import { type FormEvent, useEffect, useState } from "react";
import { Modal, Primary } from "../asset-types/TypeDialogs.tsx";
import type { ImportApi } from "../import-api.ts";
import { importCopy as words } from "../import-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { ImportNote, KeptList, RefreshUndo } from "./ImportParts.tsx";

type Asking = Extract<ImportUndo, { state: "ready" | "blocked" }>;

/** `Undo Import 1` on its report, and the dialog it opens (#1478). */
export function UndoImport({
  siteId,
  siteName,
  report,
  api,
  online,
  onOpen,
  onLost,
  onDone,
}: {
  siteId: string;
  siteName: string;
  report: ImportReport;
  api: ImportApi;
  online: boolean;
  /** Opens an import's report again as it is now. */
  onOpen: (batch: ImportBatchName) => void;
  onLost: (error: string) => void;
  onDone: (report: ImportReport) => void;
}) {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<
    "changed" | "lost" | "checkFailed" | "unavailable" | null
  >(null);
  const { kind, undo_first: first } = report;
  const mixed = report.sources?.some(
    (s) => s.mapping && s.mapping.kind !== kind,
  );
  const files = importFileNames(report);
  const name = words.batch(report.number);
  // Only the undo plan tells us whether a refresh predates a restore.
  // Check again on click so confirmation always uses a fresh digest.
  const probe = !report.undone && !first && report.counts.refreshed > 0;
  const [checking, setChecking] = useState(probe);
  useEffect(() => {
    if (!checking || !probe || !online) return;
    let current = true;
    void api.undoPlan(siteId, report.id).then((result) => {
      if (!current) return;
      setChecking(false);
      if (!result.ok) setNote("checkFailed");
      else if (result.value.state === "unavailable") setNote("unavailable");
    });
    return () => {
      current = false;
    };
  }, [api, checking, online, probe, report.id, siteId]);
  if (report.undone) return null;
  if (note === "unavailable")
    return <p role="status">{t("web.import.undo.afterRestore", { name })}</p>;
  if (probe && note === "checkFailed")
    return (
      <>
        <p role="alert" className="hum-field-error">
          {t("web.import.undo.checkFailed", { name })}
        </p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online}
          onClick={() => {
            setNote(null);
            setChecking(true);
          }}
        >
          {statesCopy.tryAgain}
        </button>
      </>
    );
  if (checking)
    return (
      <p role="status">
        {online ? t("web.import.undo.checking") : statesCopy.noConnection}
      </p>
    );

  const show = (undo: ImportUndo) => {
    if (undo.state === "ready" || undo.state === "blocked") setAsking(undo);
    else if (undo.state === "unavailable") {
      setAsking(null);
      setNote("unavailable");
    } else onOpen(report);
  };
  const failed = (error: string, note: "lost" | "checkFailed") => {
    setNote(note);
    onLost(error);
  };
  const check = async () => {
    setNote(null);
    setBusy(true);
    const result = await api.undoPlan(siteId, report.id);
    setBusy(false);
    if (result.ok) show(result.value);
    else failed(result.error.error, "checkFailed");
  };
  const close = () => {
    setAsking(null);
    setNote(null);
  };
  const undo = async (event: FormEvent) => {
    event.preventDefault();
    if (asking?.state !== "ready" || busy) return;
    setNote(null);
    setBusy(true);
    const result = await api.undo(siteId, report.id, asking.digest);
    setBusy(false);
    if (result.ok) onDone(result.value);
    else if (result.error.error === "undo_changed") {
      setNote("changed");
      show(result.error.undo);
    } else failed(result.error.error, "lost");
  };

  return (
    <>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-busy={(busy && !asking) || undefined}
        disabled={first !== null || !online || busy}
        onClick={() => void check()}
      >
        {busy && !asking
          ? t("web.import.undo.checking")
          : t("web.import.undo.action", { name })}
      </button>
      {first ? (
        <button
          type="button"
          className="ai-text-button"
          onClick={() => onOpen(first)}
        >
          {t("web.import.undo.first", { name: words.batch(first.number) })}
        </button>
      ) : null}
      {note === "checkFailed" ? (
        <p className="hum-field-error" role="alert">
          {t("web.import.undo.checkFailed", { name })}
        </p>
      ) : null}
      {asking?.state === "ready" ? (
        <Modal
          width={520}
          title={t("web.import.undo.title", { name })}
          intro={
            files.length > 1
              ? t("web.import.undo.fromFiles", {
                  n: words.number(files.length),
                })
              : t("web.import.dialogIntro", { file: report.file_name })
          }
          busy={busy}
          onClose={close}
          onSubmit={undo}
          body={
            <div className="import-dialog">
              {note === "changed" ? (
                <ImportNote title={t("web.import.changed", { site: siteName })}>
                  {t("web.import.undo.changedBody")}
                </ImportNote>
              ) : null}
              {importKinds.map((k) => {
                const n =
                  asking.by_kind?.[k] ?? (k === kind ? asking.removed : 0);
                return n > 0 ? <p key={k}>{words.undoGoes(k, n)}</p> : null;
              })}
              {asking.refreshes ? (
                <RefreshUndo refreshes={asking.refreshes} />
              ) : null}
              {asking.kept.retired > 0 ? (
                <p>{words.undoStays("retired", asking.kept.retired)}</p>
              ) : null}
              {asking.kept.linked > (asking.by_kind?.kept_locations ?? 0) ? (
                <p>
                  {words.undoStays(
                    "linked",
                    asking.kept.linked - (asking.by_kind?.kept_locations ?? 0),
                  )}
                </p>
              ) : null}
              {asking.by_kind?.kept_locations ? (
                <p>
                  {t("web.import.undo.locationsStay", {
                    count: asking.by_kind.kept_locations,
                    n: words.number(asking.by_kind.kept_locations),
                  })}
                </p>
              ) : null}
              {asking.kept.retired > 0 ? (
                <p>
                  {t(
                    asking.refreshes
                      ? "web.import.undo.hiddenRetired"
                      : "web.import.undo.hidden",
                  )}
                </p>
              ) : null}
              {note === "lost" ? (
                <p className="hum-field-error" role="alert">
                  {t("web.import.undo.lost")}
                </p>
              ) : null}
            </div>
          }
          note={
            !online
              ? statesCopy.noConnection
              : busy
                ? t("web.import.undo.note")
                : ""
          }
          actions={
            <>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={close}
              >
                {t("web.import.undo.keep")}
              </button>
              <Primary
                destructive
                busy={busy}
                online={online}
                label={t("web.import.undo.action", { name })}
                busyLabel={t("web.import.undo.undoing")}
              />
            </>
          }
        />
      ) : null}
      {asking?.state === "blocked" ? (
        <Modal
          width={520}
          title={t("web.import.undo.blocked", { name })}
          intro={t(
            report.counts.refreshed > 0
              ? "web.import.undo.depends"
              : "web.import.undo.blockedIntro",
          )}
          busy={false}
          onClose={close}
          onSubmit={close}
          body={
            <div className="import-dialog">
              <ul className="import-dependents">
                {asking.dependents.map((group) => {
                  const { made, on } = words.dependents(
                    mixed ? "mixed" : kind,
                    group,
                  );
                  const more = group.count - group.records.length;
                  const hidden = group.records.flatMap(({ kept, ...record }) =>
                    kept ? { ...record, reason: kept } : [],
                  );
                  return (
                    <li key={group.kind}>
                      <details>
                        <summary>
                          <strong>{made}</strong> <span>{on}</span>
                        </summary>
                        <ul>
                          {group.records.map(({ id, code, name, kept }) =>
                            kept ? null : (
                              <li key={id}>
                                {code ? (
                                  <span className="import-file">{code}</span>
                                ) : null}
                                {name}
                              </li>
                            ),
                          )}
                          {hidden.length > 0 ? (
                            <li>
                              {t("web.import.undo.kept", { site: siteName })}
                              <KeptList kept={hidden} />
                            </li>
                          ) : null}
                          {more > 0 ? (
                            <li>{words.moreDependents(more)}</li>
                          ) : null}
                        </ul>
                      </details>
                    </li>
                  );
                })}
              </ul>
              <p>
                {t(`web.import.undo.fix.${mixed ? "mixedUnchanged" : kind}`)}
              </p>
            </div>
          }
          note=""
          actions={
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={close}
            >
              {t("web.import.undo.close")}
            </button>
          }
        />
      ) : null}
    </>
  );
}
