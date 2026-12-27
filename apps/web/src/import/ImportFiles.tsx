import { t } from "@hum/i18n/web";
import type { ImportAttachments, ImportOutcome } from "@hum/session";
import { type ReactNode, useRef, useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { filesLines, importCopy as words } from "../import-copy.ts";
import {
  pickedFolder,
  pickedZips,
  type Supply,
  type SupplyState,
} from "../import-supply.ts";
import { ImportNote } from "./ImportParts.tsx";

/** Takes a folder or a zip of photos and documents, any time before the import. */
export function AddFiles({
  supply,
  online,
  label,
  small,
}: {
  supply: Supply;
  online: boolean;
  label: string;
  /** Beside the line it answers. */
  small?: boolean;
}) {
  const folder = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  const picker = {
    type: "file",
    multiple: true,
    className: "sr-only",
    tabIndex: -1,
    "aria-hidden": true,
  } as const;
  return (
    <>
      <input
        ref={folder}
        {...picker}
        webkitdirectory=""
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          supply.add(pickedFolder(files));
        }}
      />
      <input
        ref={zip}
        {...picker}
        accept=".zip,application/zip"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          supply.add(pickedZips(files));
        }}
      />
      <MenuTrigger>
        <button
          type="button"
          className={small ? "ai-text-button" : "hum-btn hum-btn--secondary"}
          disabled={!online}
        >
          {label}
        </button>
        <Menu aria-label={label}>
          <MenuItem onAction={() => folder.current?.click()}>
            {t("web.import.files.folder")}
          </MenuItem>
          <MenuItem onAction={() => zip.current?.click()}>
            {t("web.import.files.zip")}
          </MenuItem>
        </Menu>
      </MenuTrigger>
    </>
  );
}

/** How far the files have come, and what to do about those that weren't sent. */
export function SupplyStatus({
  supply,
  state,
  online,
}: {
  supply: Supply;
  state: SupplyState;
  online: boolean;
}) {
  const { total, sent, sending, failed, problem } = state;
  return (
    <>
      <p role="status">
        {sending
          ? words.filesSending(sent, total)
          : sent > 0
            ? words.filesSent(sent)
            : null}
      </p>
      {problem ? (
        <ImportNote
          title={words.filesNotSent(failed)}
          actions={
            <>
              <button
                type="button"
                className="ai-text-button"
                disabled={!online}
                onClick={supply.retry}
              >
                {t("web.import.files.retry")}
              </button>
              <button
                type="button"
                className="ai-text-button"
                onClick={supply.leaveOut}
              >
                {t("web.import.files.leaveOut")}
              </button>
            </>
          }
        >
          {words.filesProblem(problem)}
        </ImportNote>
      ) : null}
      {total > 0 ? (
        <button
          type="button"
          className="ai-text-button"
          onClick={supply.cancel}
        >
          {t("web.import.files.remove")}
        </button>
      ) : null}
    </>
  );
}

/** What came of the photos and documents: a count on each line, which opens its list. */
export function FilesPanel({
  found,
  outcomes,
  status,
  add,
}: {
  found: ImportAttachments | undefined;
  outcomes: readonly Pick<ImportOutcome, "name" | "source_id">[];
  status?: ReactNode;
  /** `Add them`, beside what is named and not supplied. */
  add?: ReactNode;
}) {
  const lines = found ? filesLines(found) : [];
  return (
    <section className="form-panel">
      <h2>{t("web.import.files.title")}</h2>
      {status}
      {lines.length > 0 ? (
        <ul className="import-dependents">
          {lines.map((line) => (
            <li key={line.key}>
              <FilesList line={line} outcomes={outcomes} />
              {line.key === "missing" ? add : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function FilesList({
  line: { title, note, items },
  outcomes,
}: {
  line: ReturnType<typeof filesLines>[number];
  outcomes: readonly Pick<ImportOutcome, "name" | "source_id">[];
}) {
  // A list can hold thousands, so it is drawn once it is opened.
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <strong>{title}</strong>
      </summary>
      {note ? <p>{note}</p> : null}
      {open ? (
        <ul>
          {items.map(({ outcome, file, why }, at) => {
            const record = outcome === null ? null : outcomes[outcome];
            return (
              <li key={`${at} ${file}`}>
                <span className="import-file">{file}</span>
                {[
                  record && [record.source_id, record.name].filter(Boolean),
                  why,
                ]
                  .flat()
                  .filter(Boolean)
                  .join(" · ")}
              </li>
            );
          })}
        </ul>
      ) : null}
    </details>
  );
}
