import { t } from "@hum/i18n/web";
import {
  type ImportBatchName,
  type ImportReport,
  type ImportUndo,
  importKeptReasons,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import { Modal, Primary } from "../asset-types/TypeDialogs.tsx";
import type { ImportApi } from "../import-api.ts";
import { importCopy as words } from "../import-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { ImportNote, KeptList } from "./ImportParts.tsx";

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
  const [note, setNote] = useState<"changed" | "lost" | "checkFailed" | null>(
    null,
  );
  const { kind, undo_first: first } = report;
  const name = words.batch(report.number);
  if (report.undone) return null;
  if (report.restored) return <p>{t("web.import.undo.restored", { name })}</p>;

  const show = (undo: ImportUndo) => {
    if (undo.state === "ready" || undo.state === "blocked") setAsking(undo);
    else {
      setAsking(null);
      onOpen(report);
    }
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
          intro={t("web.import.dialogIntro", { file: report.file_name })}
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
              {asking.removed > 0 ? (
                <p>{words.undoGoes(kind, asking.removed)}</p>
              ) : null}
              {importKeptReasons.map((reason) =>
                asking.kept[reason] > 0 ? (
                  <p key={reason}>
                    {words.undoStays(reason, asking.kept[reason])}
                  </p>
                ) : null,
              )}
              {asking.kept.retired > 0 ? (
                <p>{t("web.import.undo.hidden")}</p>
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
          intro={t("web.import.undo.blockedIntro")}
          busy={false}
          onClose={close}
          onSubmit={close}
          body={
            <div className="import-dialog">
              <ul className="import-dependents">
                {asking.dependents.map((group) => {
                  const { made, on } = words.dependents(kind, group);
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
              <p>{t(`web.import.undo.fix.${kind}`)}</p>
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
