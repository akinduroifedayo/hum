import {
  type DraftEdits,
  type DraftProposal,
  OTHER_KEY,
  type PickList,
  type PickLists,
  type ProposalField,
  pickLists,
} from "@hum/session";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Select } from "@/select.tsx";
import { closeOutCopy } from "../close-out-copy.ts";
import {
  type ProposalRow,
  type ProposalView,
  rowEditProblem,
  rowSeed,
  withRowEdit,
} from "../close-out-draft-model.ts";
import {
  addPartRow,
  type CloseOutDraft,
  changePartRow,
  choosePick,
  draftOfCloseOut,
  faultyParts,
  pickChoices,
  quantityWaits,
  removePartRow,
  toggleNoParts,
  typeOther,
  valuesOfDraft,
} from "../close-out-model.ts";
import type { ProposalEdits } from "../proposal-edits.ts";
import { focusProposalError } from "../proposal-press.ts";
import { Icon } from "../shell/Icon.tsx";
import { useUnsavedDraft } from "../unsaved-draft.ts";

const words = closeOutCopy.draft;

/** Bars of the static waveform the drafting state shows (no pulse). */
const WAVE = [6, 12, 9, 16, 11, 7, 14, 10, 5, 12, 8, 15, 9, 6];

/**
 * Hum's proposal from a spoken note (#165; DESIGN "AI proposal" and
 * "Close-out states for the build"): drafting, failed, or the offered rows
 * with Confirm all and Dismiss and type instead. `decide` is false for
 * someone who confirms in the technician's place (P12: read-only rows) or
 * only reads.
 */
export function CloseOutProposal({
  view,
  openRow,
  decide,
  lists,
  edits,
  onEdits,
  busy,
  online,
  onConfirmAll,
  onDismiss,
  onRetry,
}: {
  view: ProposalView;
  openRow: ProposalEdits["openRow"];
  decide: boolean;
  /** The site's lists for the work type; null while they load. */
  lists: PickLists | null;
  edits: DraftEdits;
  onEdits: (edits: DraftEdits) => void;
  busy: "confirm" | "dismiss" | "retry" | null;
  online: boolean;
  onConfirmAll: () => void;
  onDismiss: () => void;
  /** Try again, for the technician or a stand-in; undefined hides it. */
  onRetry?: () => void;
}) {
  const base = useId();
  const [original, setOriginal] = useState(false);
  const [editing, setEditing] = useState<ProposalField | null>(null);

  if (view.kind === "drafting")
    return (
      <div className="co-proposal" role="status" aria-busy="true">
        <p className="co-proposal-state">
          <span className="co-wave" aria-hidden="true">
            {WAVE.map((h, i) => (
              <span key={i} style={{ height: h }} />
            ))}
          </span>
          {view.line}
        </p>
        <ul className="co-proposal-rows" aria-hidden="true">
          {view.skeletons.map((field) => (
            <li key={field} className="co-proposal-row is-skeleton">
              <span className="hum-skeleton" style={{ width: 72 }} />
              <span className="hum-skeleton" style={{ width: "60%" }} />
            </li>
          ))}
        </ul>
      </div>
    );

  if (view.kind === "failed")
    return (
      <div className="co-proposal" role="status">
        <p className="co-proposal-state">{view.line}</p>
        {onRetry ? (
          <div className="co-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy !== null}
              aria-busy={busy === "retry" ? true : undefined}
              onClick={onRetry}
            >
              <Icon id="refresh" size={14} />
              {busy === "retry" ? words.trying : words.tryAgain}
            </button>
          </div>
        ) : null}
      </div>
    );

  const transcriptId = `${base}-transcript`;
  return (
    <section className="co-proposal" aria-labelledby={`${base}-head`}>
      <p className="co-proposal-head" id={`${base}-head`}>
        <span className="plate-chip">
          <span aria-hidden="true">{view.chip}</span>
          <span className="sr-only">{view.chipLabel}</span>
        </span>
        <span>{words.heading}</span>
      </p>
      {view.excerpt ? <p className="co-transcript">{view.excerpt}</p> : null}
      {view.language || view.more ? (
        <p className="co-muted co-proposal-meta">
          {view.language ? <span>{view.language}</span> : null}
          {view.more ? (
            <button
              type="button"
              className="co-goto"
              aria-expanded={original}
              aria-controls={transcriptId}
              onClick={() => setOriginal((was) => !was)}
            >
              {original ? words.hideOriginal : words.showOriginal}
            </button>
          ) : null}
        </p>
      ) : null}
      {original ? (
        <blockquote
          id={transcriptId}
          className="co-transcript co-transcript-full"
          aria-label={words.transcript}
        >
          {view.transcript}
        </blockquote>
      ) : null}
      <ul className="co-proposal-rows">
        {view.rows.map((row) =>
          editing === row.field && decide ? (
            <li key={row.field} className="co-proposal-row is-editing">
              <RowEditor
                busy={busy !== null}
                openRow={openRow}
                row={row}
                current={
                  row.field in edits ? edits[row.field] : view.offer[row.field]
                }
                lists={lists}
                onDone={(value) => {
                  onEdits(withRowEdit(edits, view.offer, row.field, value));
                  setEditing(null);
                }}
                onLeaveOut={() => {
                  onEdits({ ...edits, [row.field]: null });
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={row.field}>
              <RowLine
                row={row}
                editable={
                  decide &&
                  busy === null &&
                  (lists !== null || row.field === "follow_up")
                }
                onEdit={() => setEditing(row.field)}
              />
            </li>
          ),
        )}
      </ul>
      {decide ? (
        <>
          <div className="co-actions co-proposal-actions">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!online || busy !== null || editing !== null}
              aria-busy={busy === "confirm" ? true : undefined}
              onClick={onConfirmAll}
            >
              <Icon id="check" size={14} />
              {busy === "confirm" ? closeOutCopy.confirming : words.confirmAll}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy !== null}
              aria-busy={busy === "dismiss" ? true : undefined}
              {...openRow.guard.button(onDismiss)}
            >
              {busy === "dismiss" ? words.dismissing : words.dismiss}
            </button>
          </div>
          <p className="co-muted">{words.dismissHelp}</p>
        </>
      ) : null}
    </section>
  );
}

function RowLine({
  row,
  editable,
  onEdit,
}: {
  row: ProposalRow;
  editable: boolean;
  onEdit: () => void;
}) {
  const content = (
    <>
      <span className="co-proposal-label">{row.label}</span>
      <span
        className={`co-proposal-value${row.state === "left_out" ? " co-muted" : ""}`}
      >
        {row.value}
      </span>
      <span className="co-proposal-mark">
        {row.state === "ai" ? (
          <span className="co-ai-mark">
            <span aria-hidden="true">{words.mark}</span>
            <span className="sr-only">{words.markLabel}</span>
          </span>
        ) : (
          <span className="co-muted">
            {row.state === "edited" ? words.edited : words.leftOut}
          </span>
        )}
      </span>
    </>
  );
  return editable ? (
    <button
      type="button"
      className="co-proposal-row is-button"
      aria-label={`${words.edit(row.label)}: ${row.value}`}
      onClick={onEdit}
    >
      {content}
      <Icon id="pencil" size={14} />
    </button>
  ) : (
    <div className="co-proposal-row">{content}</div>
  );
}

function RowEditor({
  busy,
  openRow,
  row,
  current,
  lists,
  onDone,
  onLeaveOut,
  onCancel,
}: {
  busy: boolean;
  row: ProposalRow;
  openRow: ProposalEdits["openRow"];
  current: DraftProposal[ProposalField] | undefined;
  lists: PickLists | null;
  onDone: (value: DraftProposal[ProposalField]) => void;
  onLeaveOut: () => void;
  onCancel: () => void;
}) {
  const base = useId();
  const next = useRef(1);
  const newId = () => `${base}-part-${next.current++}`;
  const field = row.field;
  const [title, setTitle] = useState(
    field === "follow_up"
      ? ((current as { title: string } | null)?.title ?? "")
      : "",
  );
  const [working, setWorking] = useState<CloseOutDraft>(() =>
    draftOfCloseOut(
      field === "follow_up" ? null : rowSeed(field, current),
      newId,
    ),
  );
  const editor = useRef<HTMLDivElement>(null);
  const listError = useRef<HTMLParagraphElement>(null);
  const faultyPart = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const id = `${base}-value`;
  const errorId = `${base}-error`;

  const value = () =>
    field === "follow_up"
      ? { title }
      : field === "parts_used"
        ? valuesOfDraft(working).parts_used
        : valuesOfDraft(working)[field];

  const [opened] = useState(() => JSON.stringify(value()));
  useUnsavedDraft(
    "close-out",
    quantityWaits(working) || JSON.stringify(value()) !== opened,
  );

  const check = () => {
    const issue =
      field === "parts_used" && lists ? faultyParts(working, lists) : null;
    return {
      issue,
      problem: issue?.message ?? rowEditProblem(field, value(), lists),
    };
  };
  const { issue, problem } = attempt ? check() : { issue: null, problem: null };
  const fault = issue?.kind === "field" ? issue : null;
  const overLimit = issue?.kind === "limit";
  if (attempt && !problem) setAttempt(0);

  // Every blocked press, even with unchanged typing, gets focus after the
  // status menu closes. A parts list can be taller than the viewport.
  useLayoutEffect(() => {
    if (!attempt) return;
    requestAnimationFrame(() => {
      const message = listError.current;
      if (message) {
        focusProposalError(message);
        return;
      }
      const root = editor.current;
      if (!root) return;
      const input = root.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (!input) return;
      const part = faultyPart.current;
      const label = part
        ? part.querySelector("input")
        : root.querySelector("label");
      focusProposalError(
        input,
        label ?? input,
        root.querySelector<HTMLElement>(".co-error") ?? input,
        part ?? root,
      );
    });
  }, [attempt]);

  const done = () => {
    if (check().problem) {
      openRow.guard.block();
      setAttempt((n) => n + 1);
      return false;
    }
    onDone(value());
    return true;
  };

  // Complete uses this render's Done, including its validation and error.
  useLayoutEffect(() => {
    openRow.current = done;
    return () => {
      openRow.current = null;
    };
  });

  const isPick = (pickLists as readonly string[]).includes(field);
  const which = field as PickList;
  const other = isPick && working[which]?.key === OTHER_KEY;
  const faulty = (is: boolean) =>
    problem && !overLimit && is
      ? { "aria-invalid": true, "aria-describedby": errorId }
      : undefined;
  const error = problem ? (
    <p
      id={errorId}
      className="co-error"
      ref={overLimit ? listError : null}
      tabIndex={overLimit ? -1 : undefined}
    >
      {problem}
    </p>
  ) : null;
  return (
    <div ref={editor} className="co-row-editor">
      <label htmlFor={id} className="hum-label">
        {field === "follow_up" ? words.followUpTitle : row.label}
      </label>
      {field === "follow_up" ? (
        <input
          id={id}
          type="text"
          className="hum-input co-other"
          value={title}
          // biome-ignore lint/a11y/noAutofocus: the row the person chose to edit
          autoFocus
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? errorId : undefined}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
      ) : isPick && lists ? (
        <>
          <Select
            id={id}
            className="hum-input co-select"
            value={working[which]?.key ?? ""}
            autoFocus
            {...faulty(!other)}
            onChange={(e) => {
              setWorking(
                choosePick(working, which, e.target.value, lists[which]),
              );
            }}
          >
            <option value="">{closeOutCopy.choose}</option>
            {pickChoices(lists[which], which, working[which]).map((o) => (
              <option key={o.key} value={o.key}>
                {o.name}
              </option>
            ))}
          </Select>
          {working[which]?.key === OTHER_KEY ? (
            <input
              type="text"
              className="hum-input co-other"
              {...faulty(other)}
              aria-label={closeOutCopy.otherLabel(row.label)}
              placeholder={closeOutCopy.otherPlaceholder}
              value={working[which]?.text ?? ""}
              onChange={(e) => {
                setWorking(typeOther(working, which, e.target.value));
              }}
            />
          ) : null}
        </>
      ) : (
        <div
          className="co-parts"
          {...faulty(!working.parts.length)}
          id={id}
          tabIndex={-1}
        >
          {working.parts.map((part, i) => (
            <div
              key={part.id}
              className="co-part-row"
              ref={fault?.id === part.id ? faultyPart : null}
            >
              <div className="co-part-name">
                <Icon id="part" size={16} />
                <input
                  type="text"
                  className="hum-input"
                  {...faulty(
                    fault
                      ? fault.id === part.id && fault.field === "name"
                      : i === 0,
                  )}
                  aria-label={closeOutCopy.partNameLabel(i + 1)}
                  placeholder={closeOutCopy.partName}
                  value={part.name}
                  onChange={(e) => {
                    setWorking(
                      changePartRow(working, part.id, { name: e.target.value }),
                    );
                  }}
                />
              </div>
              <input
                type="text"
                inputMode="decimal"
                className="hum-input co-quantity wo-mono"
                {...faulty(fault?.id === part.id && fault.field === "quantity")}
                aria-label={closeOutCopy.quantityLabel(i + 1)}
                value={part.quantity}
                onChange={(e) => {
                  setWorking(
                    changePartRow(working, part.id, {
                      quantity: e.target.value,
                    }),
                  );
                }}
              />
              <button
                type="button"
                className="co-icon-button"
                aria-label={closeOutCopy.removePart(part.name, i + 1)}
                {...openRow.guard.button(() =>
                  setWorking(removePartRow(working, part.id)),
                )}
              >
                <Icon id="close" size={16} />
              </button>
              {fault?.id === part.id && error}
            </div>
          ))}
          <div className="co-part-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setWorking(addPartRow(working, newId()))}
            >
              <Icon id="plus" size={14} />
              {closeOutCopy.addPart}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary co-toggle"
              aria-pressed={working.noParts}
              disabled={busy}
              {...openRow.guard.button(() =>
                setWorking(toggleNoParts(working)),
              )}
            >
              {working.noParts ? <Icon id="check" size={14} /> : null}
              {closeOutCopy.noPartsUsed}
            </button>
          </div>
        </div>
      )}
      {!fault && error}
      <div className="co-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={done}
        >
          {words.done}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          {...openRow.guard.button(onLeaveOut)}
        >
          {words.leaveOut}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          {...openRow.guard.button(onCancel)}
        >
          {words.cancel}
        </button>
      </div>
    </div>
  );
}
