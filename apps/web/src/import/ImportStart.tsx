import { t } from "@hum/i18n/web";
import { type ImportBatch, importTotal } from "@hum/session";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { importCopy as words } from "../import-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote, SkeletonLines } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { ImportNote } from "./ImportParts.tsx";

export type Past =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; batches: ImportBatch[] };

/** Where an import starts: the file, what is sent to anyone, and the imports before it. */
export function ImportStart({
  sent,
  asks = false,
  saved,
  siteName,
  problem,
  reading,
  past,
  online,
  heading,
  when,
  onFiles,
  onOpen,
  onRetry,
  files,
}: {
  /** What goes to the AI, in place of "Nothing is sent". */
  sent?: ReactNode;
  /** `sent` says something goes to the AI. */
  asks?: boolean;
  saved: ReactNode;
  siteName: string;
  problem: { file: string; text: string } | null;
  reading: string | null;
  past: Past;
  online: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  when: (iso: string) => string;
  /** `told` when the page said what it sends before the person began to choose. */
  onFiles: (files: readonly File[], told: boolean) => void;
  onOpen: (batch: ImportBatch) => void;
  onRetry: () => void;
  /** `Add photos and documents`, and how far they have come. */
  files: ReactNode;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const told = useRef(false);
  const [over, setOver] = useState(false);
  return (
    <div className="sites-body ai-body">
      <div className="sites-title">
        <h1 ref={heading} tabIndex={-1} className="hum-type-title-page">
          {t("web.import.title")}
        </h1>
        <p className="hum-type-body">
          {t("web.import.scope", { site: siteName })}
        </p>
      </div>
      <div className="settings-page is-wide import-start">
        <div className="import-start-file">
          {online ? null : <OfflineNote body={t("web.import.filesOffline")} />}
          {problem ? (
            <ImportNote
              title={t("web.import.refusedFile", { file: problem.file })}
            >
              {problem.text}
            </ImportNote>
          ) : null}
          {asks ? <div className="import-start-side">{sent}</div> : null}
          <section
            className={`import-drop${over ? " is-over" : ""}`}
            aria-label={t("web.import.dropFiles")}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              if (online && !reading)
                onFiles([...event.dataTransfer.files], asks);
            }}
          >
            <Icon id="source-import" size={24} />
            <h2>
              {reading
                ? t("web.import.reading", { file: reading })
                : t("web.import.dropFiles")}
            </h2>
            <p>{t("web.import.filesAllKinds")}</p>
            <input
              ref={picker}
              type="file"
              multiple
              accept=".csv,.xlsx,.xls,text/csv"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                onFiles(files, told.current && asks);
              }}
            />
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              aria-busy={reading !== null || undefined}
              disabled={!online || reading !== null}
              onClick={() => {
                told.current = asks;
                picker.current?.click();
              }}
            >
              {t("web.import.chooseFiles")}
            </button>
          </section>
          {files}
        </div>
        <div className="import-start-side">
          {asks
            ? null
            : (sent ?? (
                <section className="form-panel">
                  <h2>{t("web.import.nothingSent")}</h2>
                  <p>{t("web.import.localRead")}</p>
                </section>
              ))}
          <section className="form-panel">
            <h2>{t("web.import.order")}</h2>
            <p>{t("web.import.linkedRecords")}</p>
          </section>
          <section
            className="form-panel"
            aria-busy={past.kind === "loading" || undefined}
          >
            <h2>{t("web.import.past")}</h2>
            {past.kind === "loading" ? (
              <SkeletonLines rows={3} label={t("web.import.past")} />
            ) : past.kind === "failed" ? (
              <LoadFailed
                title={t("web.import.pastFailed")}
                body={
                  online ? statesCopy.serverBody : t("web.import.pastOffline")
                }
                offline={!online}
                onRetry={onRetry}
              />
            ) : past.batches.length === 0 ? (
              <p>{t("web.import.none")}</p>
            ) : (
              <ul className="import-past">
                {past.batches.map((batch) => (
                  <li key={batch.id}>
                    <button
                      type="button"
                      className="ai-text-button"
                      onClick={() => onOpen(batch)}
                    >
                      {words.batch(batch.number)}
                    </button>
                    <span className="import-file">
                      {batch.sources
                        ? [...new Set(batch.sources.map((s) => s.name))].join(
                            ", ",
                          )
                        : batch.file_name}
                    </span>
                    <span>
                      {words.sum(batch.counts, importTotal(batch.counts))}
                    </span>
                    {batch.undone ? (
                      <span>
                        {t("web.import.undo.by", {
                          who: batch.undone.by,
                          when: when(batch.undone.at),
                        })}
                      </span>
                    ) : null}
                    <span className="import-by">
                      {[
                        ...new Set(
                          batch.sources?.flatMap((s) =>
                            s.mapping ? [s.mapping.kind] : [],
                          ) ?? [batch.kind],
                        ),
                      ]
                        .map((k) => t(`web.import.kind.${k}`))
                        .join(", ")}{" "}
                      ·{" "}
                      {t("web.import.by", {
                        who: batch.created_by,
                        when: when(batch.created_at),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {saved}
        </div>
      </div>
    </div>
  );
}
