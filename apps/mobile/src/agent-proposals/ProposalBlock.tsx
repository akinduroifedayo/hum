import {
  type AgentProposalField,
  type AgentProposalView,
  creditedWords,
  mayConfirm,
  type Priority,
  spokenText,
  type Urgency,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AgentName } from "../agents/ui";
import { WordsBy } from "../agents/WordsBy";
import { Segments } from "../asset-types/ui";
import { Field, Note } from "../auth/ui";
import { ItemButton } from "../inbox/ItemButton";
import { Icon } from "../shell/icons";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { Panel, PanelRow, StatusLine } from "../work-orders/blocks";
import { FieldLabel } from "../work-orders/step-blocks";
import { Choice, UrgencyList } from "../work-orders/WorkOrdersScreen";
import { blockCopy, createCopy, rejectCopy } from "./copy.ts";
import {
  blockFooter,
  blockHeader,
  confirmLabel,
  type EditControl as EditControlKind,
  type EditLists,
  type EditRaw,
  editControl,
  editingLine,
  editOptions,
  editProblem,
  editStart,
  editsOf,
  needsUrgency,
  noSources,
  type PriorityRow,
  type ProposalPick,
  priorityRow,
  type RowView,
  readingFlagNote,
  returnedNote,
  rowViews,
  shownRows,
  sourcesLine,
  staleNote,
  suggestsLine,
  typedControl,
  urgencyOption,
} from "./model.ts";
import { RejectSheet } from "./RejectSheet";

type Raw = Partial<Record<AgentProposalField, EditRaw>>;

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
  onConfirm: (pick: ProposalPick) => void;
  onReject: (reason: string) => void;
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
  const [rejecting, setRejecting] = useState(false);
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
  const pick: ProposalPick = { choices, edits: edits ?? {}, urgency };
  const ready =
    edits !== null &&
    mayConfirm(view, { ...pick, urgency: urgency ?? undefined });
  const confirm = () => {
    if (ready && !busy) onConfirm(pick);
  };
  const started = (): Raw =>
    Object.fromEntries(
      view.rows.flatMap((r) => {
        const control = editControl(r.field);
        return control ? [[r.field, editStart(control, r)]] : [];
      }),
    );
  const startEdit = () => setRaw(started());
  useLeaveForm(
    editing && JSON.stringify(raw) !== JSON.stringify(started()),
    null,
  );
  const source = shownRows(view);
  const [before, after] = splitOnce(header.meta, header.time);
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
          {before}
          <HumText
            type="body"
            text={type.rowMeta}
            mono
            color={colors.textSecondary}
          >
            {header.time}
          </HumText>
          {after}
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
      {returned ? <Note tone="amber" icon="alert" body={returned} /> : null}
      {view.reading ? (
        <ReadingFlag
          view={view}
          typed={typeof raw?.value === "string" ? raw.value : undefined}
        />
      ) : null}
      {triage ? null : urgencyPart}
      <Panel>
        {rows.map((row) => {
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
                control && from && raw ? (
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
                      setRaw((was) => ({ ...(was ?? {}), [row.field]: value }))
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
        {priority && !triage ? (
          <PriorityLine priority={priority} picked={urgency !== null} />
        ) : null}
      </Panel>
      {triage ? urgencyPart : null}
      {priority && triage ? (
        <Panel>
          <PriorityLine priority={priority} picked={urgency !== null} />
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
          {problem ? <Note tone="amber" icon="alert" body={problem} /> : null}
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
                disabled={!ready}
                busy={busy}
                onPress={confirm}
              />
              <ItemButton
                label={blockCopy.edit}
                disabled={busy}
                onPress={startEdit}
              />
              <ItemButton
                label={triage ? rejectCopy.reject : blockCopy.reject}
                tone="danger"
                disabled={busy}
                onPress={() => setRejecting(true)}
              />
            </>
          )}
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {blockCopy.marker}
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
      {rejecting && footer.kind === "buttons" ? (
        <RejectSheet
          agent={view.agent.name}
          busy={busy}
          onClose={() => setRejecting(false)}
          onReject={(reason) => {
            setRejecting(false);
            onReject(reason);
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
function PriorityLine({
  priority,
  picked,
}: {
  priority: PriorityRow;
  picked: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <PanelRow style={styles.fieldRow}>
      <HumText type="body-large" text={type.fact} color={colors.textSecondary}>
        {createCopy.priority}
      </HumText>
      <HumText
        type="body-large"
        text={type.rowTitle}
        mono={picked}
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

function splitOnce(text: string, part: string): [string, string] {
  const at = part ? text.indexOf(part) : -1;
  return at < 0
    ? [text, ""]
    : [text.slice(0, at), text.slice(at + part.length)];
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
            <HumText
              type="body-large"
              text={type.fact}
              mono={row.mono}
              color={colors.textSecondary}
            >
              {row.base}
            </HumText>
          </>
        ) : null}
        {row.now !== null ? (
          <>
            {stale ? small(blockCopy.now) : null}
            <HumText
              type="body-large"
              text={type.fact}
              mono={row.mono}
              color={colors.textSecondary}
              style={styles.struck}
            >
              {row.now}
            </HumText>
          </>
        ) : null}
        {edit === null ? (
          <>
            {stale ? small(blockCopy.proposed) : null}
            <HumText
              type="body-large"
              text={row.quiet ? type.fact : type.rowTitle}
              mono={row.mono}
              color={row.quiet ? colors.textSecondary : colors.textPrimary}
            >
              {row.proposed}
            </HumText>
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
              {on ? (
                <Icon
                  name="check"
                  size={iconSize.standard}
                  color={colors.textPrimary}
                />
              ) : null}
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
