import { t } from "@hum/i18n/web";
import { type ImportBatch, importTotal } from "@hum/session";
import { type RefObject, useRef, useState } from "react";
import { importCopy as words } from "../import-copy.ts";
import type { OpenFiles } from "../import-model.ts";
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
  siteName,
  problems,
  reading,
  past,
  online,
  heading,
  when,
  onFiles,
  onOpen,
  onRetry,
}: {
  siteName: string;
  /** What each file Hum couldn't take said, in the order they were chosen. */
  problems: OpenFiles["issues"];
  reading: string | null;
  past: Past;
  online: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  when: (iso: string) => string;
  onFiles: (files: readonly File[]) => void;
  onOpen: (batch: ImportBatch) => void;
  onRetry: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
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
          {problems.map(({ file, text }, index) => (
            // Two files can have one name, so the place in the list tells them apart.
            <ImportNote
              key={index}
              title={t("web.import.refusedFile", { file })}
            >
              {text}
            </ImportNote>
          ))}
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
              if (online && !reading) onFiles([...event.dataTransfer.files]);
            }}
          >
            <Icon id="source-import" size={24} />
            <h2>
              {reading
                ? t("web.import.reading", { file: reading })
                : t("web.import.dropFiles")}
            </h2>
            <p>{t("web.import.filesBody")}</p>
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
                onFiles(files);
              }}
            />
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              aria-busy={reading !== null || undefined}
              disabled={!online || reading !== null}
              onClick={() => picker.current?.click()}
            >
              {t("web.import.chooseFiles")}
            </button>
          </section>
        </div>
        <div className="import-start-side">
          <section className="form-panel">
            <h2>{t("web.import.nothingSent")}</h2>
            <p>{t("web.import.localRead")}</p>
          </section>
          <section className="form-panel">
            <h2>{t("web.import.order")}</h2>
            <p>{t("web.import.dependencies")}</p>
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
        </div>
      </div>
    </div>
  );
}
