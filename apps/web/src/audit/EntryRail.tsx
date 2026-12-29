import {
  auditEntryTitle,
  auditSourceBy,
  auditSourceName,
  auditUnderGrant,
  creditedWords,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { type ReactNode, useRef } from "react";
import { markMotion } from "@/menu.tsx";
import type { AuditEntryView } from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  isPerson,
  momentText,
  recordCodeClass,
  recordIcon,
  roleText,
  shownTime,
} from "../audit-model.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import { AuditFields, Marks, ProposedBy, SourceTile } from "./AuditEntry.tsx";
import { cyclePanelFocus } from "./panel-focus.ts";

function EntryOverlay({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
  return (
    <dialog
      ref={(node) => {
        ref.current = node;
        markMotion(node);
      }}
      className="shell-rail audit-rail is-overlay"
      aria-label={words.entry}
      onKeyDown={cyclePanelFocus}
      onCancel={onClose}
    >
      {children}
    </dialog>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.[0] ?? ""}${parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : ""}`.toUpperCase();
}

/**
 * The selected entry (260px rail; a 340px overlay under 1280). Read-only:
 * there is no edit, delete or undo anywhere.
 */
export function EntryRail({
  entry,
  siteName,
  timeZone,
  showEmail,
  overlay,
  onOpen,
  onClose,
}: {
  entry: AuditEntryView;
  siteName: string;
  timeZone: string;
  showEmail: boolean;
  overlay: boolean;
  /** Opens the record; absent when this person can't open it here. */
  onOpen?: () => void;
  onClose: () => void;
}) {
  const role = roleText(entry);
  const sourceBy = auditSourceBy(entry);
  const underGrant = auditUnderGrant(entry);
  const openLabel = words.open(
    entry.code || creditedWords(entry.name, entry.name_by),
  );
  const target = entry.code
    ? `${openLabel} · ${creditedWords(entry.name, entry.name_by)}`
    : openLabel;
  const content = (
    <>
      <div className="rail-head audit-rail-head">
        <h2 className="audit-rail-heading">{words.entry}</h2>
        <button
          type="button"
          className="hum-btn hum-btn--secondary tray-close"
          aria-label={words.closeEntry}
          onClick={onClose}
        >
          <Icon id="close" size={iconSize.small} />
        </button>
      </div>
      <div className="rail-body audit-rail-body">
        <p className="audit-rail-title">{auditEntryTitle(entry)}</p>
        <Marks entry={entry} />
        <p className="audit-rail-record">
          <Icon id={recordIcon(entry.table)} size={14} />
          {entry.code ? (
            <span className={recordCodeClass(entry)}>{entry.code}</span>
          ) : null}
          <span>
            {entry.name} <WordsBy by={entry.name_by} />
          </span>
        </p>
        {isPerson(entry) ? (
          <section className="audit-rail-section">
            <h3>{words.who}</h3>
            <div className="audit-rail-person">
              <span className="audit-avatar" aria-hidden="true">
                {initials(entry.actorName)}
              </span>
              <div>
                <p className="audit-rail-strong">{entry.actorName}</p>
                {role ? (
                  <p className="audit-rail-sub">
                    {entry.companyRole ? role : words.roleThen(role, siteName)}
                  </p>
                ) : null}
                {showEmail && entry.actorEmail ? (
                  <p className="audit-rail-sub">{entry.actorEmail}</p>
                ) : null}
              </div>
            </div>
          </section>
        ) : (
          <section className="audit-rail-section">
            <h3>{words.source}</h3>
            <div className="audit-rail-person">
              <SourceTile source={entry.source} />
              <div>
                <p className="audit-rail-strong">
                  {auditSourceName(entry.source)}
                </p>
                {entry.source === "Hum" ? null : (
                  <p className="audit-rail-sub">{entry.actorName}</p>
                )}
                {sourceBy ? <p className="audit-rail-sub">{sourceBy}</p> : null}
              </div>
            </div>
          </section>
        )}
        <section className="audit-rail-section">
          <h3>{words.when}</h3>
          <p className="audit-rail-strong">
            {momentText(shownTime(entry), timeZone)}
          </p>
          {entry.offline ? (
            <p className="audit-rail-sub">
              {words.receivedBy(momentText(entry.receivedAt, timeZone))}
            </p>
          ) : null}
          {entry.clockAhead ? (
            <p className="audit-rail-sub">{words.clockAhead}</p>
          ) : null}
        </section>
        {entry.ai?.line ? (
          <p className="audit-reason">{entry.ai.line}</p>
        ) : null}
        <ProposedBy entry={entry} />
        {underGrant ? <p className="audit-reason">{underGrant}</p> : null}
        <AuditFields entry={entry} />
        {entry.reason ? (
          <section className="audit-rail-section">
            <h3>{words.reason}</h3>
            <p className="audit-reason">“{entry.reason}”</p>
          </section>
        ) : null}
      </div>
      <div className="audit-rail-foot">
        {onOpen ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onOpen}
            aria-label={target}
            title={target}
          >
            <span className="audit-open-label">{openLabel}</span>
          </button>
        ) : null}
        <p className="audit-lock">
          <Icon id="lock" size={14} />
          {words.locked}
        </p>
      </div>
    </>
  );
  return overlay ? (
    <EntryOverlay onClose={onClose}>{content}</EntryOverlay>
  ) : (
    <aside
      ref={markMotion}
      className="shell-rail audit-rail lift"
      aria-label={words.entry}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {content}
    </aside>
  );
}
