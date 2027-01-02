import { t } from "@hum/i18n/web";
import {
  type AgentProposalField,
  type AgentProposalKind,
  type AgentProposalReading,
  type AgentProposalRow,
  type AgentProposalSource,
  type AgentProposalView,
  type CommentMention,
  isWorkOrderStatus,
  keyRevokedLine,
  MAX_PROPOSAL_REASON_LENGTH,
  type Mentionable,
  type Priority,
  pausedLine,
  priorities,
  proposalFieldLabel,
  proposalMoveTargetLabel,
  proposalNeedsUrgency,
  proposedLine,
  siteClock,
  siteToday,
  triageDecisionOf,
  type Urgency,
  urgencies,
  urgencyLabels,
  type WorkOrder,
  type WorkOrdersView,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { DateField } from "@/date-field.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { TimeField } from "@/time-field.tsx";
import { proposalsCopy as copy } from "../agent-proposals-copy.ts";
import {
  blockMode,
  confirmEnabled,
  type Drafts,
  decisionText,
  draftsOf,
  editsOf,
  isEmptyValue,
  keyOffNote,
  mayEdit,
  mergeNote,
  moveBlock,
  moveNeedsReason,
  type ProposalPick,
  priorityChange,
  priorityFor,
  proposedReading,
  readingFlagNote,
  requestOn,
  settledNote,
  staleNote,
  type Typed,
  tableKind,
  tellsText,
  typedProblem,
  valueText,
} from "../agent-proposals-model.ts";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { MentionField } from "../comments/MentionField.tsx";
import { CommentText, readMentionable } from "../comments/Thread.tsx";
import { meterDate, noneConfirmed, readingText } from "../meters-copy.ts";
import { ProgramBadge } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { UnitInput } from "../shell/UnitInput.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeftCheck } from "../shell/useLeftCheck.ts";
import { useSender } from "../shell/useSender.ts";
import type { IconId } from "../shell-model.ts";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  planContractors,
  planPeople,
  shiftChoices,
} from "../work-orders-model.ts";
import { SaveProblem } from "./SheetParts.tsx";

/** How a decision went. `look`: the person decides again on the card as it is now. */
export type DecideAnswer = "done" | "unsaved" | "look";

/** What the C and E keys reach on the block that shows. */
export interface BlockKeys {
  confirm: () => void;
  edit: () => void;
}

const SOURCE_ICONS: Record<AgentProposalSource["kind"], IconId> = {
  work_order: "work-order",
  asset: "cube",
  location: "pin",
  document: "doc",
  request: "flag",
};

/** Reveal the warning and the buttons together. The pushed Inbox header
 * covers part of the scroller. The work order header sits outside it. */
function revealRetry(actions: HTMLElement) {
  // i18n-ignore: CSS selectors for the two proposal scroll containers.
  const pane = actions.closest(".inbox-sheet, .wo-body");
  const warning = actions.parentElement?.querySelector(".inbox-problem");
  const buttons = actions.querySelectorAll("button");
  const last = buttons[buttons.length - 1];
  if (!pane || !warning || !last) return;
  const bounds = pane.getBoundingClientRect();
  const header = pane.querySelector(".inbox-pushed-head");
  const top = header?.getBoundingClientRect().bottom ?? bounds.top;
  let start = warning.getBoundingClientRect().top;
  // The focus outline and its offset each take two pixels.
  let end = last.getBoundingClientRect().bottom + 4;
  if (end - start > bounds.bottom - top) {
    // On a shorter screen prioritize the focused retry and its warning.
    const retry = (
      actions.querySelector(":focus") ??
      buttons[0] ??
      last
    ).getBoundingClientRect();
    end = retry.bottom + 4;
    if (end - start > bounds.bottom - top) start = retry.top - 4;
  }
  if (start < top || end > bounds.bottom)
    pane.scrollTop += (start + end - top - bounds.bottom) / 2;
}

/**
 * One outside agent's proposal (DESIGN.md #554, *The proposal block*), the
 * same on the record, in the `Agent proposals` sheet and on a create's
 * preview. It holds the person's picks; the screen sends the decision.
 */
export function ProposalBlock({
  view,
  online,
  offlineSince,
  timeZone,
  busy,
  problem,
  options,
  orders,
  keys,
  onNeedOptions,
  onConfirm,
  onReject,
  onOpenSource,
  canOpen = () => true,
}: {
  view: AgentProposalView;
  online: boolean;
  /** The time of the last good read, for the offline banner. */
  offlineSince: string;
  timeZone: string;
  busy: boolean;
  /** Why the last confirm wasn't saved. */
  problem?: string | null;
  /** The site's sub-types, shifts, crews and people, for Edit. */
  options: WorkOrdersView | null;
  /** The site's work orders, when the screen has them: a merge target's priority. */
  orders?: readonly Pick<WorkOrder, "id" | "priority">[] | undefined;
  keys?: Ref<BlockKeys>;
  onNeedOptions?: () => void;
  onConfirm: (pick: ProposalPick) => Promise<boolean>;
  onReject: (reason: string, seenDecision?: number) => Promise<DecideAnswer>;
  onOpenSource: (source: AgentProposalSource) => void;
  /** Sources this screen has no page for show as plain rows. */
  canOpen?: (source: AgentProposalSource) => boolean;
}) {
  const [choices, setChoices] = useState<ProposalPick["choices"]>({});
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [mentions, setMentions] = useState<CommentMention[]>([]);
  const [urgency, setUrgency] = useState<Urgency | null>(null);
  /** The proposal as it was when the person picked the urgency. */
  const [pickedOn, setPickedOn] = useState(view);
  /** The reject form, for the card as it was when the form opened. */
  const [rejecting, setRejecting] = useState<{
    seen: number | undefined;
  } | null>(null);
  const [reasonKept, setReasonKept] = useState("");
  const { sending, sends } = useSender(busy);
  const mode = blockMode(view, online, timeZone);
  const pick: ProposalPick = {
    choices,
    drafts,
    urgency,
    ...(view.comment ? { mentions } : {}),
  };
  const kind = tableKind(view);
  const deciding = mode.kind === "decide";
  const block = moveBlock(view.move);
  const mayConfirm = deciding && !busy && confirmEnabled(view, online, pick);
  const decision = triageDecisionOf(view);
  const needsUrgency = proposalNeedsUrgency(view.kind, decision);
  const rows = view.rows.filter(
    (r) =>
      !(view.kind === "create" && r.field === "priority") &&
      r.field !== "merge_into",
  );
  const merging = decision === "merge";
  const note = mergeNote(view, orders ?? options?.work_orders);
  const needOptions = useRef(onNeedOptions);
  needOptions.current = onNeedOptions;
  const hasOrders = orders !== undefined;
  useEffect(() => {
    if (merging && !hasOrders) needOptions.current?.();
  }, [merging, hasOrders]);
  const label = (field: AgentProposalField) =>
    proposalFieldLabel(field, view.kind);
  const shown = (row: AgentProposalRow, value: AgentProposalRow["now"]) =>
    row.field === "status" && isWorkOrderStatus(value?.value) ? (
      <StatusPill status={value.value} />
    ) : row.field === "reason_key" && value?.value ? (
      (view.move?.reasons.find((r) => r.key === value.value)?.name ??
      String(value.value))
    ) : row.field === "decision" ? (
      (decisionText(view) ?? "")
    ) : (
      valueText(row.field, value)
    );
  const spoken = (
    text: ReturnType<typeof shown>,
    named: readonly CommentMention[] | null,
  ) =>
    view.comment && typeof text === "string" ? (
      <CommentText body={text} mentions={named ?? []} />
    ) : (
      text
    );
  const tells = tellsText(view, pick);
  const until = mode.kind === "closed" ? null : view.comment?.confirm_until;

  const confirm = () => {
    if (!mayConfirm) return;
    void onConfirm(pick).then((done) => {
      if (done) setDrafts(null);
    });
  };
  const edit = () => {
    if (!deciding || busy || drafts || !mayEdit(view)) return;
    if (!view.move) onNeedOptions?.();
    const initial = draftsOf(view);
    if (
      view.move &&
      (!isWorkOrderStatus(initial.status) ||
        !view.move.targets.includes(initial.status))
    )
      initial.status = "";
    setDrafts(initial);
    setMentions(view.comment?.mentions ?? []);
  };
  useImperativeHandle(keys, () => ({ confirm, edit }));
  // A proposal nobody can reject any more has no reject form: the line under
  // it, which says who decided or who can, takes the form's place and focus.
  const over = mode.kind !== "decide" && mode.kind !== "offline";
  const commentProblem = view.comment && problem;
  const actions = useRef<HTMLElement>(null);
  const revealed = useRef(false);
  useLayoutEffect(() => {
    if (!commentProblem) revealed.current = false;
    // Wait for Reject to close, but don't scroll again on a later Cancel.
    else if (!rejecting && !revealed.current && actions.current) {
      revealed.current = true;
      revealRetry(actions.current);
    }
  }, [commentProblem, rejecting]);
  const lineRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!rejecting || !over) return;
    setRejecting(null);
    // After the dialog has closed and tried to hand focus back.
    requestAnimationFrame(() => lineRef.current?.focus());
  }, [rejecting, over]);
  const editing = drafts !== null;
  useEffect(() => {
    if (!editing || rejecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setDrafts(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, rejecting, busy]);

  const stale = staleNote(view, timeZone);
  const at = (iso: string) => siteClock(iso, timeZone);
  const keyOff = keyOffNote(view, new Date());
  const draftOf = (field: AgentProposalField) => drafts?.[field];
  const setDraft = (field: AgentProposalField, typed: Typed) =>
    setDrafts((was) => (was ? { ...was, [field]: typed } : was));
  const proposedCell = (row: AgentProposalRow) => {
    const typed = view.move ? undefined : draftOf(row.field);
    const edited = (
      <span className="ap-small">
        {view.comment
          ? copy.editedComment
          : copy.editedNote(
              view.agent.name,
              valueText(row.field, row.proposed),
            )}
      </span>
    );
    if (typed === undefined) {
      const value = (
        <span className="ap-proposed">
          {spoken(
            shown(row, row.saved ?? row.proposed),
            view.comment?.mentions ?? null,
          )}
        </span>
      );
      const under =
        row.field === "decision" && note ? (
          <span className="ap-small">{note}</span>
        ) : row.field === "title" && decision === "approve" ? (
          <span className="ap-small">{copy.agentsWords(view.agent.name)}</span>
        ) : null;
      return row.outcome === "edited" || under ? (
        <span className="ap-edit">
          {value}
          {row.outcome === "edited" ? edited : under}
        </span>
      ) : (
        value
      );
    }
    const changed =
      editsOf(view, { [row.field]: typed })[row.field] !== undefined;
    return (
      <span className="ap-edit">
        {row.field === "comment" && view.record ? (
          <CommentControl
            order={view.record}
            label={label(row.field)}
            body={String(typed)}
            mentions={mentions}
            busy={busy}
            onChange={(body, named) => {
              setDraft(row.field, body);
              setMentions(named);
            }}
          />
        ) : (
          <FieldControl
            kind={view.kind}
            field={row.field}
            label={label(row.field)}
            typed={typed}
            drafts={drafts ?? {}}
            options={options}
            today={siteToday(new Date(), timeZone)}
            busy={busy}
            onChange={(next) => setDraft(row.field, next)}
          />
        )}
        {changed ? edited : null}
      </span>
    );
  };

  const on = requestOn(view);
  const moved = priorityChange(pickedOn, view, urgency, timeZone);
  const priority = priorityFor(view, urgency);
  const confirmLabel =
    kind === "stale" || needsUrgency ? copy.confirmChoices : copy.confirm;

  return (
    <section
      className="ap-block"
      aria-labelledby={`ap-${view.id}`}
      data-proposal={view.id}
    >
      <header className="ap-head">
        <ProgramBadge kind={view.agent.kind} />
        <span className="ap-agent" id={`ap-${view.id}`}>
          {view.agent.name}
        </span>
        <span className="ap-meta">
          {proposedLine(view.agent, at(view.created_at))}
        </span>
      </header>

      {view.agent.key_revoked_at ? (
        <p className="inbox-note ap-note">
          <Icon id="key" size={16} />
          <span>
            {keyRevokedLine(
              view.agent.name,
              at(view.agent.key_revoked_at),
              view.may_decide,
            )}
          </span>
        </p>
      ) : null}
      {keyOff ? (
        <p className="inbox-note ap-note">
          <Icon id="person" size={16} />
          <span>{keyOff}</span>
        </p>
      ) : null}
      {view.agent.read_only ? (
        <p className="inbox-note ap-note">
          <Icon id="hold" size={16} />
          <span>
            {pausedLine(
              view.agent.name,
              view.agent.read_only,
              at(view.agent.read_only.at),
              view.may_decide,
            )}
          </span>
        </p>
      ) : null}
      {block ? (
        <p className="inbox-note is-amber">
          <Icon id="alert" size={16} />
          <span>{block.reason}</span>
        </p>
      ) : null}
      {deciding && stale ? (
        <p className="inbox-note is-amber">
          <Icon id="alert" size={16} />
          <span>{stale}</span>
        </p>
      ) : null}

      {until ? (
        <p className="inbox-note ap-note">
          <Icon id="clock" size={16} />
          <span>{copy.confirmUntil(at(until))}</span>
        </p>
      ) : null}

      {needsUrgency && view.urgency ? (
        <div className="ap-urgency">
          <span className="ap-label" id={`ap-urgency-${view.id}`}>
            {copy.urgency}
          </span>
          <div className="ap-urgency-pick">
            {deciding ? (
              <SegmentedControl
                className="ap-segments"
                aria-labelledby={`ap-urgency-${view.id}`}
                selectedKeys={urgency ? [urgency] : []}
                isDisabled={busy}
                onSelectionChange={onChoice<Urgency>((u) => {
                  setUrgency(u);
                  setPickedOn(view);
                })}
              >
                {urgencies.map((u) => (
                  <SegmentedControlItem key={u} id={u}>
                    {urgencyLabels[u]}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            ) : null}
            {view.urgency.suggested ? (
              <span className="ap-small">
                {copy.suggests(
                  view.agent.name,
                  urgencyLabels[view.urgency.suggested],
                )}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {deciding && view.returned_as ? (
        <p className="inbox-note is-amber">
          <Icon id="alert" size={16} />
          <span>{copy.returned[view.returned_as]}</span>
        </p>
      ) : null}

      {view.reading ? (
        <ReadingTable
          view={view}
          reading={view.reading}
          typed={draftOf("value")}
          timeZone={timeZone}
          busy={busy}
          onChange={(next) => setDraft("value", next)}
        />
      ) : (
        <div className={`ap-table is-${kind}`}>
          <div className="ap-tr is-head">
            <span>{copy.field}</span>
            {kind === "stale" ? <span>{copy.basedOn}</span> : null}
            {kind === "create" ? null : <span>{copy.now}</span>}
            {kind === "plain" ? <span aria-hidden="true" /> : null}
            <span>{copy.proposed}</span>
          </div>
          {on ? (
            <div className="ap-tr-group">
              <div className="ap-tr">
                <span className="ap-field">{copy.on}</span>
                <span className="ap-proposed">{on}</span>
              </div>
            </div>
          ) : null}
          {rows.map((row) => (
            <div key={row.field} className="ap-tr-group">
              <div className={`ap-tr${row.changed_since ? " is-changed" : ""}`}>
                <span className="ap-field">{label(row.field)}</span>
                {kind === "stale" ? (
                  <span>
                    {row.field === "status" ? cellLabel(copy.basedOn) : null}
                    {shown(row, row.base)}
                  </span>
                ) : null}
                {kind === "create" ? null : (
                  <span className="ap-now-cell">
                    {row.field === "status" ? cellLabel(copy.now) : null}
                    {kind === "stale" ? (
                      <>
                        <span
                          className={
                            row.changed_since ? "ap-changed" : undefined
                          }
                        >
                          {shown(row, row.now)}
                        </span>
                        {row.changed_since ? (
                          <span className="ap-changed-word">
                            <Icon id="alert" size={14} />
                            {copy.changed}
                          </span>
                        ) : (
                          <span className="ap-small">{settledNote(row)}</span>
                        )}
                      </>
                    ) : (
                      <NowValue
                        text={spoken(
                          shown(row, row.now),
                          view.comment?.now_mentions ?? null,
                        )}
                        empty={isEmptyValue(row.now)}
                      />
                    )}
                  </span>
                )}
                {kind === "plain" ? (
                  <span className="ap-arrow" aria-hidden="true">
                    <Icon id="arrow-up" size={14} />
                  </span>
                ) : null}
                <span>
                  {row.field === "status" ? cellLabel(copy.proposed) : null}
                  {proposedCell(row)}
                </span>
              </div>
              {deciding &&
              !view.move &&
              row.changed_since &&
              draftOf(row.field) === undefined ? (
                <div className="ap-keep">
                  <span
                    className="ap-small"
                    id={`ap-keep-${view.id}-${row.field}`}
                  >
                    {copy.keepFor(label(row.field))}
                  </span>
                  <SegmentedControl
                    className="ap-segments"
                    aria-labelledby={`ap-keep-${view.id}-${row.field}`}
                    selectedKeys={
                      choices[row.field] ? [choices[row.field] as string] : []
                    }
                    isDisabled={busy}
                    onSelectionChange={onChoice<"now" | "proposed">((c) =>
                      setChoices((was) => ({ ...was, [row.field]: c })),
                    )}
                  >
                    <SegmentedControlItem id="now">
                      {copy.keepNow(valueText(row.field, row.now))}
                    </SegmentedControlItem>
                    <SegmentedControlItem id="proposed">
                      {copy.keepProposed(valueText(row.field, row.proposed))}
                    </SegmentedControlItem>
                  </SegmentedControl>
                </div>
              ) : null}
            </div>
          ))}
          {tells ? (
            <div className="ap-tr">
              <span className="ap-field">{copy.tells}</span>
              <span className="ap-tells">{tells}</span>
            </div>
          ) : null}
          {needsUrgency ? (
            <div className={`ap-tr${moved ? " is-changed" : ""}`}>
              <span className="ap-field">{proposalFieldLabel("priority")}</span>
              <span className="ap-priority">
                {priority === null ? (
                  <span className="ap-small">{copy.setFromUrgency}</span>
                ) : (
                  <>
                    <span className="ap-proposed">
                      {words.priority(priority)}
                      {moved ? (
                        <span className="ap-changed-word">
                          <Icon id="alert" size={14} />
                          {copy.changed}
                        </span>
                      ) : null}
                    </span>
                    <span className="ap-small">
                      {moved ?? copy.prioritySaved}
                    </span>
                  </>
                )}
              </span>
            </div>
          ) : null}
        </div>
      )}

      <div className="ap-why">
        <p>
          <strong>{copy.why}</strong> {view.reason}
        </p>
        {view.sources.length > 0 ? (
          <ul className="ap-sources">
            {view.sources.map((s) => (
              <li key={`${s.kind}-${s.id}`}>
                {canOpen(s) ? (
                  <button
                    type="button"
                    className="ap-source"
                    onClick={() => onOpenSource(s)}
                  >
                    <SourceLine source={s} />
                    <Icon id="chevron-right" size={14} />
                  </button>
                ) : (
                  <span className="ap-source">
                    <SourceLine source={s} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : view.cited ? null : (
          <>
            <p className="ap-small">{copy.noSources}</p>
            <p className="inbox-note ap-note">
              <Icon id="information" size={16} />
              <span>
                {view.may_decide ? copy.noSupport : copy.noSupportReader}
              </span>
            </p>
          </>
        )}
      </div>

      {view.move && drafts ? (
        <div className="ap-edit">
          <label>
            {label("status")}
            <Select
              className="hum-input at-input"
              value={String(drafts.status ?? "")}
              disabled={busy}
              onChange={(e) => setDrafts({ status: e.target.value })}
            >
              <option value="">{t("web.statusMove.choose")}</option>
              {view.move.targets.map((to) => (
                <option key={to} value={to}>
                  {proposalMoveTargetLabel(view, to)}
                </option>
              ))}
            </Select>
          </label>
          {drafts.status === "on_hold" ? (
            <>
              <label>
                {label("reason_key")}
                <Select
                  className="hum-input at-input"
                  value={String(drafts.reason_key ?? "")}
                  disabled={busy}
                  onChange={(e) => setDraft("reason_key", e.target.value)}
                >
                  <option value="">{t("web.statusMove.pick")}</option>
                  {view.move.reasons
                    .filter((r) => r.active)
                    .map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.name}
                      </option>
                    ))}
                </Select>
              </label>
              <label>
                {label("note")}
                <input
                  className="hum-input at-input"
                  disabled={busy}
                  value={drafts.note ?? ""}
                  onChange={(e) => setDraft("note", e.target.value)}
                />
              </label>
            </>
          ) : moveNeedsReason(view, drafts.status) ? (
            <label>
              {label("move_reason")}
              <input
                className="hum-input at-input"
                disabled={busy}
                value={drafts.move_reason ?? ""}
                onChange={(e) => setDraft("move_reason", e.target.value)}
              />
            </label>
          ) : null}
        </div>
      ) : null}
      <SaveProblem
        text={(rejecting && !over) || mode.kind === "offline" ? null : problem}
      />
      {mode.kind === "decide" ? (
        <footer ref={actions} className="ap-foot">
          {drafts ? (
            <>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!mayConfirm}
                aria-busy={sending || undefined}
                onClick={(event) => {
                  sends(event.currentTarget);
                  confirm();
                }}
              >
                {copy.saveAndConfirm}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={() => setDrafts(null)}
              >
                {copy.cancel}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!mayConfirm}
                aria-busy={sending || undefined}
                onClick={(event) => {
                  sends(event.currentTarget);
                  confirm();
                }}
              >
                {confirmLabel}
              </button>
              {mayEdit(view) ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || view.move?.targets.length === 0}
                  onClick={edit}
                >
                  {copy.edit}
                </button>
              ) : null}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={() =>
                  setRejecting({ seen: view.comment?.decision_version })
                }
              >
                {view.kind === "triage" ? copy.rejectProposal : copy.reject}
              </button>
            </>
          )}
          <span className="ap-small ap-marker">
            <Icon id="information" size={14} />
            {!drafts && block ? block.wait : copy.nothingSaved}
          </span>
        </footer>
      ) : mode.kind === "offline" ? (
        <p className="inbox-note ap-note" role="status">
          <Icon id="wifi-off" size={16} />
          <span>{copy.offline(offlineSince)}</span>
        </p>
      ) : (
        <p ref={lineRef} className="ap-line" role="status" tabIndex={-1}>
          {mode.kind === "waits" ? <Icon id="lock" size={14} /> : null}
          <span>{mode.line}</span>
        </p>
      )}
      {rejecting && !over ? (
        <RejectProposalDialog
          agent={view.agent.name}
          initial={reasonKept}
          unsaved={
            mode.kind === "offline" ? copy.offline(offlineSince) : problem
          }
          onClose={() => {
            setRejecting(null);
            setReasonKept("");
          }}
          onReject={async (reason) => {
            const answer = await onReject(reason, rejecting.seen);
            if (answer === "look") {
              setReasonKept(reason);
              setRejecting(null);
            }
            return answer === "done";
          }}
        />
      ) : null}
    </section>
  );
}

function SourceLine({ source }: { source: AgentProposalSource }) {
  return (
    <>
      <Icon id={SOURCE_ICONS[source.kind]} size={14} />
      {source.code ? (
        <span className="hum-tag-id is-tray">{source.code}</span>
      ) : null}
      <span className="ap-source-title">{source.title}</span>
      <WordsBy by={source.title_by} />
    </>
  );
}

const MONO_INPUTS: readonly AgentProposalField[] = [
  "estimated_hours",
  "code",
  "serial_number",
];

function cellLabel(label: string) {
  return <span className="ap-cell-label">{label}</span>;
}

/** A meter reading (#1472): the meter, its newest reading, and the one proposed. */
function ReadingTable({
  view,
  reading,
  typed,
  timeZone,
  busy,
  onChange,
}: {
  view: AgentProposalView;
  reading: AgentProposalReading;
  typed: Typed | undefined;
  timeZone: string;
  busy: boolean;
  onChange: (typed: Typed) => void;
}) {
  const { meter, last, changed } = reading;
  const read = proposedReading(view);
  // Never held back while typing: it must match what Save and confirm sends.
  const flag = readingFlagNote(view, typed);
  const { error, leave } = useLeftCheck(
    typed === undefined ? null : typedProblem("value", typed),
  );
  const errorId = useId();
  const edited =
    typed === undefined
      ? read.saved !== read.value
      : editsOf(view, { value: typed }).value !== undefined;
  return (
    <div className="ap-reading-rows">
      <div className="ap-table is-reading">
        <div className="ap-tr is-head" aria-hidden="true">
          <span>{copy.meter}</span>
          <span>{copy.lastReading}</span>
          <span />
          <span>{copy.newReading}</span>
        </div>
        <div className="ap-tr">
          <span className="ap-reading">
            {cellLabel(copy.meter)}
            <span>{meter.name}</span>
          </span>
          <span className="ap-reading">
            {cellLabel(copy.lastReading)}
            <span className={changed ? "ap-changed" : undefined}>
              {last ? readingText(last.value, meter.unit) : noneConfirmed(true)}
              {changed ? (
                <span className="ap-changed-word">
                  <Icon id="alert" size={14} />
                  {copy.changed}
                </span>
              ) : null}
            </span>
            {last ? (
              <span className="ap-small">{meterDate(last.at, timeZone)}</span>
            ) : null}
          </span>
          <span className="ap-arrow" aria-hidden="true">
            <Icon id="arrow-up" size={14} />
          </span>
          <span className="ap-reading">
            {cellLabel(copy.newReading)}
            {typed === undefined ? (
              <span className="ap-proposed">
                {readingText(read.saved, meter.unit)}
              </span>
            ) : (
              <>
                <UnitInput
                  aria-label={copy.newReading}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  inputMode="decimal"
                  unit={meter.unit}
                  value={String(typed)}
                  disabled={busy}
                  onChange={(e) => onChange(e.target.value)}
                  onBlur={leave}
                />
                {error ? (
                  <span id={errorId} className="hum-field-error" role="alert">
                    {error}
                  </span>
                ) : null}
              </>
            )}
            <span className="ap-small">{meterDate(read.at, timeZone)}</span>
            {edited ? (
              <span className="ap-small">
                {copy.editedNote(
                  view.agent.name,
                  readingText(read.value, meter.unit),
                )}
              </span>
            ) : null}
          </span>
        </div>
      </div>
      <div aria-live="polite">
        {flag ? (
          <p className="inbox-note is-amber">
            <Icon id="warning" size={16} />
            <span>{flag}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** What a field holds now: struck, or plain words when it holds nothing. */
function NowValue({ text, empty }: { text: ReactNode; empty: boolean }) {
  return empty ? (
    <span className="ap-was">{text}</span>
  ) : (
    <s className="ap-was">{text}</s>
  );
}

/** A new comment's words while a person edits them: they mention people as in any comment (#1473). */
function CommentControl({
  order,
  label,
  body,
  mentions,
  busy,
  onChange,
}: {
  order: { id: string; code: string };
  label: string;
  body: string;
  mentions: CommentMention[];
  busy: boolean;
  onChange: (body: string, mentions: CommentMention[]) => void;
}) {
  const { error, leave } = useLeftCheck(typedProblem("comment", body));
  const errorId = useId();
  const [mentionable, setMentionable] = useState<Mentionable[]>([]);
  useEffect(() => {
    let here = true;
    void readMentionable(order.id).then((read) => {
      if (here) setMentionable(read);
    });
    return () => {
      here = false;
    };
  }, [order.id]);
  return (
    <>
      <MentionField
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="hum-input at-input asset-reason ap-text"
        body={body}
        mentions={mentions}
        mentionable={mentionable}
        canRead={t("web.comments.canRead", { record: order.code })}
        disabled={busy}
        onChange={onChange}
        onBlur={leave}
      />
      {error ? (
        <span id={errorId} className="hum-field-error" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}

/** A proposed value as the field's own control, while editing in place. */
function FieldControl({
  kind,
  field,
  label,
  typed,
  drafts,
  options,
  today,
  busy,
  onChange,
}: {
  kind: AgentProposalKind;
  field: AgentProposalField;
  label: string;
  typed: Typed;
  drafts: Drafts;
  options: WorkOrdersView | null;
  today: string;
  busy: boolean;
  onChange: (typed: Typed) => void;
}) {
  // Its button is off while a value is wrong, so leaving the field says why.
  const { error, leave } = useLeftCheck(typedProblem(field, typed, kind));
  const errorId = useId();
  const text = Array.isArray(typed) ? "" : typed;
  const control = {
    "aria-label": label,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    value: text,
    disabled: busy,
  };
  const problem = error ? (
    <span id={errorId} className="hum-field-error" role="alert">
      {error}
    </span>
  ) : null;
  const select = (
    choices: readonly { id: string; name: string }[],
    empty: string | null,
  ) => (
    <Select
      aria-label={label}
      className="hum-input at-input"
      value={text}
      disabled={busy || options === null}
      onChange={(e) => onChange(e.target.value)}
    >
      {empty !== null ? <option value="">{empty}</option> : null}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </Select>
  );
  switch (field) {
    case "title":
    case "name":
    case "code":
    case "make":
    case "model":
    case "serial_number":
    case "estimated_hours":
      return (
        <>
          <input
            {...control}
            className={`hum-input at-input${MONO_INPUTS.includes(field) ? " wo-mono" : ""}`}
            onChange={(e) => onChange(e.target.value)}
            onBlur={leave}
          />
          {problem}
        </>
      );
    case "scheduled_day":
    case "installed_on":
      return (
        <DateField
          {...control}
          today={today}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "scheduled_start_time":
      return (
        <TimeField {...control} onChange={(e) => onChange(e.target.value)} />
      );
    case "description":
    case "requester_reason":
      return (
        <>
          <textarea
            {...control}
            className="hum-input at-input asset-reason ap-text"
            onChange={(e) => onChange(e.target.value)}
            onBlur={leave}
          />
          {problem}
        </>
      );
    case "work_type":
      return select(
        workTypes.map((w) => ({ id: w, name: workTypeLabels[w] })),
        null,
      );
    case "priority":
      return select(
        priorities.map((p: Priority) => ({
          id: String(p),
          name: words.priority(p),
        })),
        null,
      );
    case "sub_type_id": {
      const type = drafts.work_type;
      return select(
        (options?.sub_types ?? []).filter(
          (s) => typeof type !== "string" || s.work_type === type,
        ),
        words.none,
      );
    }
    case "scheduled_shift_id": {
      const day =
        typeof drafts.scheduled_day === "string" ? drafts.scheduled_day : "";
      const { working, off } = shiftChoices(options?.shifts ?? [], day || null);
      return select([...working, ...off], words.notSet);
    }
    case "crew_id":
      return select(
        (options?.crews ?? []).filter(
          (c) => c.archived_at === null || c.id === text,
        ),
        words.noCrew,
      );
    case "lead_id":
      return select(
        planPeople(options?.people ?? [], {
          lead_id: text || null,
          assignee_ids: [],
        }),
        words.noLead,
      );
    case "assignee_ids": {
      const picked = Array.isArray(typed) ? typed : [];
      const onIt = { lead_id: null, assignee_ids: picked };
      const people = [
        ...planPeople(options?.people ?? [], onIt),
        ...planContractors(options?.people ?? [], onIt),
      ];
      return (
        <fieldset className="wo-plan-people ap-people">
          <legend className="sr-only">{label}</legend>
          {people.map((p) => (
            <Checkbox
              key={p.id}
              className="wo-plan-person"
              isSelected={picked.includes(p.id)}
              isDisabled={busy}
              onChange={() =>
                onChange(
                  picked.includes(p.id)
                    ? picked.filter((id) => id !== p.id)
                    : [...picked, p.id],
                )
              }
            >
              {p.name}
            </Checkbox>
          ))}
        </fieldset>
      );
    }
  }
}

/** `Reject Plant Copilot’s proposal?`: a reason is required; the agent gets it back. */
function RejectProposalDialog({
  agent,
  initial,
  unsaved,
  onClose,
  onReject,
}: {
  agent: string;
  /** The reason typed before, when Hum asked for another look at the card. */
  initial: string;
  unsaved: string | null | undefined;
  onClose: () => void;
  onReject: (reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const count = [...reason.trim()].length;
  const tooLong = count > MAX_PROPOSAL_REASON_LENGTH;
  const { problems, leave, askAll } = useFieldCheck({
    reason: tooLong ? copy.rejectTooLong : undefined,
  });
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (askAll() || count === 0) return;
    setBusy(true);
    setFailed(false);
    const done = await onReject(reason.trim());
    setBusy(false);
    if (done) onClose();
    else setFailed(true);
  };
  return (
    <Modal
      width={480}
      title={copy.rejectTitle(agent)}
      intro=""
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <>
          <Row label={copy.rejectReason(agent)} error={problems.reason}>
            {(control) => (
              <>
                <textarea
                  {...control}
                  className="hum-input at-input asset-reason ap-text"
                  // biome-ignore lint/a11y/noAutofocus: Reject opens a native modal for this required field.
                  autoFocus
                  maxLength={MAX_PROPOSAL_REASON_LENGTH * 2}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                  onBlur={(e) => leave("reason", e, reason)}
                />
                {count >= MAX_PROPOSAL_REASON_LENGTH - 50 ? (
                  <p className="review-reason-count">
                    {copy.reasonCount(count, MAX_PROPOSAL_REASON_LENGTH)}
                  </p>
                ) : null}
              </>
            )}
          </Row>
          <SaveProblem text={failed ? unsaved : null} />
        </>
      }
      note={null}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {copy.keepProposal}
          </button>
          <button
            type="submit"
            className="hum-btn"
            disabled={busy || count === 0}
            aria-busy={busy || undefined}
          >
            {copy.rejectProposal}
          </button>
        </>
      }
    />
  );
}
