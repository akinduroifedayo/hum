import {
  type AgentProposalField,
  type AgentProposalView,
  type CommentMention,
  creditedWords,
  type Priority,
  spokenText,
  type Urgency,
  type WorkOrderStatus,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
import { AgentName } from "../agents/ui";
import { WordsBy } from "../agents/WordsBy";
import { Segments } from "../asset-types/ui";
import { Field, Note } from "../auth/ui";
import { CommentWords } from "../comments/Thread";
import { ItemButton } from "../inbox/ItemButton";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { ChosenMark } from "../shell/SiteSheet";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { Panel, PanelRow, StatusLine } from "../work-orders/blocks";
import { StatusChip } from "../work-orders/StatusChip";
import { FieldLabel } from "../work-orders/step-blocks";
import { Choice, UrgencyList } from "../work-orders/WorkOrdersScreen";
import { CommentEdit } from "./CommentEdit";
import { blockCopy, createCopy, rejectCopy } from "./copy.ts";
import { MoveEdit } from "./MoveEdit";
import {
  blockFooter,
  blockHeader,
  confirmEndsAt,
  confirmLabel,
  confirmUntil,
  type EditControl as EditControlKind,
  type EditLists,
  type EditRaw,
  editControl,
  editingLine,
  editOptions,
  editProblem,
  editsOf,
  mayConfirmPick,
  mayEdit,
  moveBlock,
  needsUrgency,
  noSources,
  type PriorityRow,
  type ProposalPick,
  priorityRow,
  type RowView,
  rawOf,
  readingFlagNote,
  returnedNote,
  rowViews,
  shownRows,
  sourcesLine,
  staleNote,
  suggestsLine,
  tellsRow,
  typedControl,
  urgencyOption,
} from "./model.ts";
import { RejectSheet } from "./RejectSheet";

type Raw = Partial<Record<AgentProposalField, EditRaw>>;

/** The longest wait before looking at the clock again, and the shortest between two asks. */
const CLOCK_CHECK_MS = 60_000;

/**
 * Asks Hum how an edit stands once this phone's clock says its time is up.
 * That clock can be wrong, so it changes nothing here: Confirm stays until
 * Hum says the edit closed. While Hum says it still waits, it asks at most
 * once a minute, however often the clock crosses the deadline, and once more
 * after each reconnect.
 */
function useAskAtDeadline(
  endsAt: number | null,
  online: boolean,
  busy: boolean,
  ask: () => void,
) {
  const latest = useRef(ask);
  latest.current = ask;
  const look = useRef<(() => void) | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!online) return;
    return () => {
      if (rest.current) clearTimeout(rest.current);
      rest.current = null;
    };
  }, [online]);
  useEffect(() => {
    if (endsAt === null || !online || busy) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      if (rest.current) return;
      const left = endsAt - Date.now();
      if (left > 0) {
        timer = setTimeout(check, Math.min(left, CLOCK_CHECK_MS));
        return;
      }
      rest.current = setTimeout(() => {
        rest.current = null;
        look.current?.();
      }, CLOCK_CHECK_MS);
      latest.current();
    };
    look.current = check;
    check();
    // A phone's timers sleep with the app.
    const front = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      look.current = null;
      clearTimeout(timer);
      front.remove();
    };
  }, [endsAt, online, busy]);
}

/**
 * One outside agent's proposal (DESIGN *Outside agents › Phones*): who
 * proposes, what changes in one card, why, the sources, then three outlined
 * buttons. None is primary, and only `Reject` has red words.
 */
export function ProposalBlock({
  view,
  timeZone,
  online,
  offlineSince,
  busy,
  lists,
  problem,
  note = null,
  onDeadline,
  onConfirm,
  onReject,
  onOpenWorkOrder,
}: {
  view: AgentProposalView;
  timeZone: string;
  online: boolean;
  /** When this phone last heard from Hum, for the offline sentence. */
  offlineSince: number | null;
  /** A decision on its way: the buttons wait. */
  busy: boolean;
  lists: EditLists;
  /** Why Hum refused the last confirm, until the next decision. */
  problem: string | null;
  /** A line under the fields: a merge's `WO-1042 keeps Priority 3.` */
  note?: string | null;
  /** By this phone's clock the time to confirm is up: ask Hum. */
  onDeadline?: () => void;
  onConfirm: (pick: ProposalPick) => void;
  /** True when the person has to look at the card again and reject from there. */
  onReject: (reason: string, seenDecision?: number) => Promise<boolean>;
  onOpenWorkOrder?: (id: string) => void;
}) {
  const { colors, platform, type } = useShell();
  const ios = platform === "ios";
  const [choices, setChoices] = useState<ProposalPick["choices"]>({});
  const [urgency, setUrgency] = useState<Urgency | null>(null);
  /** The level shown when the person picked the urgency. */
  const [seen, setSeen] = useState<Priority | null>(null);
  const pickUrgency = (u: Urgency) => {
    setUrgency(u);
    setSeen(urgencyOption(view, u)?.priority ?? null);
  };
  const [raw, setRaw] = useState<Raw | null>(null);
  /** Whom a comment's typed words mention. */
  const [mentions, setMentions] = useState<readonly CommentMention[]>([]);
  /** The reject form, for the card as it was when the form opened. */
  const [rejecting, setRejecting] = useState<{ seen?: number } | null>(null);
  const [reasonKept, setReasonKept] = useState("");
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const now = Date.now();
  const footer = blockFooter(view, { online, offlineSince, timeZone, now });
  const header = blockHeader(view, timeZone);
  const rows = rowViews(view, timeZone);
  const returned = returnedNote(view);
  const stale = staleNote(view, timeZone);
  const urgent = needsUrgency(view);
  const triage = view.kind === "triage";
  const editing = raw !== null && footer.kind === "buttons";
  const edits = editing ? editsOf(view, raw) : {};
  const pick: ProposalPick = {
    choices,
    edits: edits ?? {},
    urgency,
    ...(view.comment ? { mentions } : {}),
  };
  const ready = edits !== null && mayConfirmPick(view, pick);
  const block = moveBlock(view);
  const until = confirmUntil(view, timeZone);
  const shown = [...rows, tellsRow(view, pick)].filter((row) => row !== null);
  const confirm = () => {
    if (ready && !busy) onConfirm(pick);
  };
  const startEdit = () => {
    setRaw(rawOf(view));
    setMentions(view.comment?.mentions ?? []);
  };
  // What held Confirm has gone: said once, since the note leaves without a word.
  const held = useRef(block !== null);
  const holds = block !== null;
  const open = footer.kind === "buttons";
  useEffect(() => {
    if (held.current && !holds && open)
      AccessibilityInfo.announceForAccessibility(blockCopy.canConfirm);
    held.current = holds;
  }, [holds, open]);
  useAskAtDeadline(confirmEndsAt(view), online, busy, () => onDeadline?.());
  useLeaveForm(
    editing && JSON.stringify(raw) !== JSON.stringify(rawOf(view)),
    null,
  );
  const source = shownRows(view);
  const sources = sourcesLine(view.sources);
  const priority = urgent ? priorityRow(view, urgency, seen, timeZone) : null;
  const suggests = urgent ? suggestsLine(view) : null;
  const urgencyPart = urgent ? (
    <View style={styles.field}>
      <UrgencyList value={urgency} error={null} onChange={pickUrgency} />
      {suggests ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {suggests}
        </HumText>
      ) : null}
    </View>
  ) : null;

  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <AgentName kind={view.agent.kind} name={header.agent} />
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {header.meta}
        </HumText>
      </View>
      {header.revoked ? (
        <Note tone="neutral" icon="lock" body={header.revoked} />
      ) : null}
      {header.keyOff ? (
        <Note tone="neutral" icon="people" body={header.keyOff} />
      ) : null}
      {header.paused ? (
        <Note tone="neutral" icon="hold" body={header.paused} />
      ) : null}
      {stale ? <Note tone="amber" icon="alert" body={stale} /> : null}
      {block?.reason ? (
        <Note tone="amber" icon="alert" body={block.reason} />
      ) : null}
      {returned ? <Note tone="amber" icon="alert" body={returned} /> : null}
      {until ? <Note tone="neutral" icon="clock" body={until} /> : null}
      {view.reading ? (
        <ReadingFlag
          view={view}
          typed={typeof raw?.value === "string" ? raw.value : undefined}
        />
      ) : null}
      {triage ? null : urgencyPart}
      {shown.length > 0 || (priority && !triage) ? (
        <Panel>
          {shown.map((row) => {
            const from = source.find((r) => r.field === row.field);
            const control = editing && from ? editControl(from.field) : null;
            return (
              <FieldRow
                key={row.field}
                row={row}
                stale={stale !== null}
                choice={from && choices[from.field]}
                onChoice={(value) =>
                  setChoices((was) => ({ ...was, [row.field]: value }))
                }
                edit={
                  control === "comment" && raw && view.record ? (
                    <CommentEdit
                      workOrder={view.record}
                      label={row.label}
                      body={typeof raw.comment === "string" ? raw.comment : ""}
                      mentions={mentions}
                      problem={editProblem(
                        view,
                        "comment",
                        raw.comment ?? null,
                      )}
                      busy={busy}
                      onChange={(comment, named) => {
                        setRaw((was) => ({ ...(was ?? {}), comment }));
                        setMentions(named);
                      }}
                    />
                  ) : control && from && raw ? (
                    <EditControl
                      label={row.label}
                      control={control}
                      unit={view.reading?.meter.unit}
                      raw={raw[from.field] ?? null}
                      problem={editProblem(
                        view,
                        from.field,
                        raw[from.field] ?? null,
                      )}
                      options={editOptions(control, lists, from)}
                      busy={busy}
                      onChange={(value) =>
                        setRaw((was) => ({
                          ...(was ?? {}),
                          [row.field]: value,
                        }))
                      }
                    />
                  ) : null
                }
                edited={
                  control && from && raw
                    ? editingLine(view, from, edits?.[from.field])
                    : row.edited
                }
              />
            );
          })}
          {priority && !triage ? <PriorityLine priority={priority} /> : null}
        </Panel>
      ) : null}
      {editing && view.move ? (
        <MoveEdit view={view} raw={raw} busy={busy} onChange={setRaw} />
      ) : null}
      {triage ? urgencyPart : null}
      {priority && triage ? (
        <Panel>
          <PriorityLine priority={priority} />
        </Panel>
      ) : null}
      {note ? (
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textSecondary}
        >
          {note}
        </HumText>
      ) : null}
      <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {blockCopy.why}
        </HumText>{" "}
        {view.reason}
      </HumText>
      {sources ? (
        <Panel>
          <Press
            label={sources}
            state={{ expanded: sourcesOpen }}
            onPress={() => setSourcesOpen(!sourcesOpen)}
            style={[
              styles.row,
              { minHeight: phoneSizes.fact.tappable[platform] },
            ]}
            pressedStyle={{ backgroundColor: colors.surfaceElevated }}
          >
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
              style={styles.fill}
            >
              {sources}
            </HumText>
            <Icon
              name={sourcesOpen ? "chevron-down" : "chevron-right"}
              size={iconSize.small}
              color={colors.textSecondary}
            />
          </Press>
          {sourcesOpen
            ? view.sources.map((s) => {
                const opens = s.kind === "work_order" && onOpenWorkOrder;
                return (
                  <PanelRow
                    key={`${s.kind}:${s.id}`}
                    label={[s.code, creditedWords(s.title, s.title_by)]
                      .filter(Boolean)
                      .join(", ")}
                    onPress={opens ? () => onOpenWorkOrder(s.id) : undefined}
                  >
                    <Icon
                      name={s.kind === "document" ? "document-file" : "link"}
                      size={iconSize.standard}
                      color={colors.textSecondary}
                    />
                    {s.code ? <RecordTag code={s.code} /> : null}
                    <View style={styles.fill}>
                      <HumText
                        type="body-large"
                        text={type.fact}
                        color={colors.textPrimary}
                      >
                        {s.title}
                      </HumText>
                      <WordsBy by={s.title_by} />
                    </View>
                    {opens && ios ? (
                      <Icon
                        name="chevron-right"
                        size={iconSize.compact}
                        color={colors.textMuted}
                      />
                    ) : null}
                  </PanelRow>
                );
              })
            : null}
        </Panel>
      ) : null}
      {noSources(view) ? (
        <View style={styles.field}>
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
          >
            {blockCopy.noSources}
          </HumText>
          <Note
            tone="neutral"
            icon="info"
            body={
              view.may_decide ? blockCopy.noSupport : blockCopy.noSupportReader
            }
          />
        </View>
      ) : null}
      {footer.kind === "buttons" ? (
        <View style={styles.buttons}>
          {/* The note above gives the same reason, as it is now. */}
          {problem && (editing || !block?.reason) ? (
            <Note tone="amber" icon="alert" body={problem} />
          ) : null}
          {editing ? (
            <>
              <ItemButton
                label={blockCopy.saveAndConfirm}
                disabled={!ready}
                busy={busy}
                onPress={confirm}
              />
              <ItemButton
                label={blockCopy.cancel}
                disabled={busy}
                onPress={() => setRaw(null)}
              />
            </>
          ) : (
            <>
              <ItemButton
                label={confirmLabel(view)}
                locked={block !== null}
                disabled={!ready}
                busy={busy}
                onPress={confirm}
              />
              {mayEdit(view) ? (
                <ItemButton
                  label={blockCopy.edit}
                  disabled={busy || view.move?.targets.length === 0}
                  onPress={startEdit}
                />
              ) : null}
              <ItemButton
                label={triage ? rejectCopy.reject : blockCopy.reject}
                tone="danger"
                disabled={busy}
                onPress={() =>
                  setRejecting({ seen: view.comment?.decision_version })
                }
              />
            </>
          )}
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {!editing && block ? block.wait : blockCopy.marker}
          </HumText>
        </View>
      ) : (
        <View style={styles.lockLine}>
          {footer.kind === "waits" ? (
            <Icon
              name="lock"
              size={iconSize.standard}
              color={colors.textSecondary}
            />
          ) : null}
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
            style={styles.fill}
          >
            {footer.line}
          </HumText>
        </View>
      )}
      {/* Time running out doesn't take a reason being typed: Hum answers it. */}
      {rejecting &&
      (footer.kind === "buttons" ||
        view.closed_as === "comment_edit_window") ? (
        <RejectSheet
          agent={view.agent.name}
          initial={reasonKept}
          busy={busy}
          onClose={() => {
            setRejecting(null);
            setReasonKept("");
          }}
          onReject={(reason) => {
            setRejecting(null);
            setReasonKept("");
            void onReject(reason, rejecting.seen).then((again) => {
              if (again) setReasonKept(reason);
            });
          }}
        />
      ) : null}
    </View>
  );
}

/** Says a reading would be flagged before anyone confirms it (DESIGN *Integrations and four more writes › Meter reading*). */
function ReadingFlag({
  view,
  typed,
}: {
  view: AgentProposalView;
  typed: string | undefined;
}) {
  // A flag for the first digits of a longer number would come and go.
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), 500);
    return () => clearTimeout(timer);
  }, [typed]);
  const flag = readingFlagNote(view, typed === undefined ? typed : settled);
  return flag ? <Note tone="amber" icon="warning" body={flag} /> : null;
}

/** The level that follows from the urgency a person picks; nobody types it. */
function PriorityLine({ priority }: { priority: PriorityRow }) {
  const { colors, type } = useShell();
  return (
    <PanelRow style={styles.fieldRow}>
      <HumText type="body-large" text={type.fact} color={colors.textSecondary}>
        {createCopy.priority}
      </HumText>
      <HumText
        type="body-large"
        text={type.rowTitle}
        tabular
        color={colors.textPrimary}
      >
        {priority.value}
      </HumText>
      {priority.line ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {priority.line}
        </HumText>
      ) : null}
      {priority.changed ? (
        <>
          <Changed />
          <HumText type="body" text={type.rowMeta} color={colors.amberText}>
            {priority.changed}
          </HumText>
        </>
      ) : null}
    </PanelRow>
  );
}

function Changed() {
  const { colors } = useShell();
  return (
    <StatusLine
      icon="alert"
      label={blockCopy.changed}
      color={colors.amberText}
      size="row"
    />
  );
}

/** `Scheduled → In progress` on one line, or stacked where it doesn't fit. */
function StatusMove({
  from,
  to,
}: {
  from: WorkOrderStatus;
  to: WorkOrderStatus;
}) {
  const { colors, fontScale, type } = useShell();
  return (
    <View style={fontScale >= largeTextScale ? styles.stacked : styles.move}>
      <StatusChip status={from} />
      <View style={styles.moveTo}>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          →
        </HumText>
        <StatusChip status={to} />
      </View>
    </View>
  );
}

/** One field, stacked: label, `Now` struck through, then `Proposed` on its own line. */
function FieldRow({
  row,
  stale,
  choice,
  onChoice,
  edit,
  edited,
}: {
  row: RowView;
  stale: boolean;
  choice: "now" | "proposed" | undefined;
  onChoice: (value: "now" | "proposed") => void;
  edit: ReactNode;
  edited: string | null;
}) {
  const { colors, type } = useShell();
  const small = (text: string) => (
    <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
      {text}
    </HumText>
  );
  const { move, comment } = row;
  if (move && !stale)
    return (
      <PanelRow style={styles.fieldRow}>
        <View
          accessible
          accessibilityLabel={spokenText(row.spoken)}
          style={styles.values}
        >
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
          >
            {row.label}
          </HumText>
          <StatusMove from={move.from} to={move.to} />
        </View>
        {edited ? small(edited) : null}
      </PanelRow>
    );
  return (
    <PanelRow style={styles.fieldRow}>
      <View
        accessible={edit === null}
        accessibilityLabel={spokenText(row.spoken)}
        style={styles.values}
      >
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textSecondary}
        >
          {row.label}
        </HumText>
        {row.words ? small(row.words) : null}
        {row.base !== null ? (
          <>
            {stale ? small(blockCopy.basedOn) : null}
            {move?.base ? (
              <StatusChip status={move.base} />
            ) : (
              <HumText
                type="body-large"
                text={type.fact}
                tabular
                color={colors.textSecondary}
              >
                {row.base}
              </HumText>
            )}
          </>
        ) : null}
        {row.now !== null ? (
          <>
            {stale || comment ? small(blockCopy.now) : null}
            {comment ? (
              <CommentWords body={row.now} mentions={comment.now} />
            ) : move ? (
              <StatusChip status={move.from} />
            ) : (
              <HumText
                type="body-large"
                text={type.fact}
                tabular
                color={colors.textSecondary}
                style={styles.struck}
              >
                {row.now}
              </HumText>
            )}
          </>
        ) : null}
        {edit === null ? (
          <>
            {stale || (comment && row.now !== null)
              ? small(blockCopy.proposed)
              : null}
            {comment ? (
              <CommentWords body={row.proposed} mentions={comment.proposed} />
            ) : move ? (
              <StatusChip status={move.to} />
            ) : (
              <HumText
                type="body-large"
                text={row.quiet ? type.fact : type.rowTitle}
                tabular
                color={row.quiet ? colors.textSecondary : colors.textPrimary}
              >
                {row.proposed}
              </HumText>
            )}
          </>
        ) : null}
        {row.when ? small(row.when) : null}
        {row.changed ? <Changed /> : null}
        {row.settled ? small(row.settled) : null}
      </View>
      {edit}
      {edited ? small(edited) : null}
      {row.choice && edit === null ? (
        <View style={styles.field}>
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textPrimary}
          >
            {row.choice.title}
          </HumText>
          <Segments<"now" | "proposed" | "">
            label={row.choice.title}
            stackLarge
            value={choice ?? ""}
            choices={[
              { value: "now", label: row.choice.now },
              { value: "proposed", label: row.choice.proposed },
            ]}
            onChange={(value) => {
              if (value !== "") onChoice(value);
            }}
          />
        </View>
      ) : null}
    </PanelRow>
  );
}

function EditControl({
  label,
  control,
  unit,
  raw,
  problem,
  options,
  busy,
  onChange,
}: {
  label: string;
  control: EditControlKind;
  /** A reading's unit. */
  unit: string | undefined;
  raw: EditRaw;
  /** What blocks the typed value, said once the person leaves the field. */
  problem: string | null;
  options: ReturnType<typeof editOptions>;
  /** The decision is on its way with these values: they wait too. */
  busy: boolean;
  onChange: (value: EditRaw) => void;
}) {
  const [left, setLeft] = useState(false);
  if (Array.isArray(raw))
    return (
      <PeopleTicks
        label={label}
        picked={raw}
        options={options}
        busy={busy}
        onChange={onChange}
      />
    );
  if (typedControl(control))
    return (
      <Field
        label={label}
        value={raw ?? ""}
        multiline={control === "multiline"}
        unit={control === "reading" ? unit : undefined}
        error={left && problem ? problem : undefined}
        keyboardType={
          control === "hours" || control === "reading"
            ? "decimal-pad"
            : undefined
        }
        editable={!busy}
        onBlur={() => setLeft(true)}
        onChangeText={onChange}
      />
    );
  return (
    <Choice<string | null>
      label={label}
      value={raw}
      options={options}
      disabled={busy}
      onChange={onChange}
    />
  );
}

function PeopleTicks({
  label,
  picked,
  options,
  busy,
  onChange,
}: {
  label: string;
  picked: string[];
  options: ReturnType<typeof editOptions>;
  busy: boolean;
  onChange: (value: string[]) => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <View style={styles.field}>
      <FieldLabel>{label}</FieldLabel>
      <Panel>
        {options.map(({ value, label: name }) => {
          if (value === null) return null;
          const on = picked.includes(value);
          return (
            <Press
              key={value}
              label={name}
              role="checkbox"
              state={{ checked: on, disabled: busy }}
              onPress={
                busy
                  ? undefined
                  : () =>
                      onChange(
                        on
                          ? picked.filter((id) => id !== value)
                          : [...picked, value],
                      )
              }
              style={[
                styles.row,
                { minHeight: phoneSizes.fact.tappable[platform] },
              ]}
              pressedStyle={{ backgroundColor: colors.surfaceElevated }}
            >
              <HumText
                type="body-large"
                text={type.fact}
                color={colors.textPrimary}
                style={styles.fill}
              >
                {name}
              </HumText>
              <ChosenMark chosen={on} many />
            </Press>
          );
        })}
      </Panel>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  struck: { textDecorationLine: "line-through" },
  block: { gap: spacing.lg },
  head: { gap: spacing.unit },
  field: { gap: spacing.sm },
  fieldRow: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.sm,
  },
  values: { gap: spacing.unit },
  move: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  stacked: { gap: spacing.unit },
  moveTo: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  buttons: { gap: spacing.sm },
  lockLine: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
});
