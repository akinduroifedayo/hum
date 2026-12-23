import {
  type AgentProposalField,
  type AgentProposalView,
  mayConfirm,
  type Priority,
  spokenText,
  type Urgency,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AgentName } from "../agents/ui";
import { Segments } from "../asset-types/ui";
import { Note, PrimaryButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { StepInput } from "../work-orders/step-blocks";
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
  editStart,
  editsOf,
  needsUrgency,
  noSources,
  type ProposalPick,
  priorityRow,
  type RowView,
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
 * One outside agent's proposal (DESIGN *The proposal block*): on a work
 * order under its header and status, and on a create's preview. Neutral,
 * never red or green; its buttons are secondaries, and none is primary.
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
  const { colors } = useShell();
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
  const rows = rowViews(view);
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
  const startEdit = () =>
    setRaw(
      Object.fromEntries(
        view.rows.flatMap((r) => {
          const control = editControl(r.field);
          return control ? [[r.field, editStart(control, r)]] : [];
        }),
      ),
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
        <HumText type="meta" color={colors.textSecondary}>
          {suggests}
        </HumText>
      ) : null}
    </View>
  ) : null;

  return (
    <>
      <View
        style={[
          styles.block,
          {
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.hairline,
          },
        ]}
      >
        <View style={styles.head}>
          <AgentName name={header.agent} type="body-large" wrap />
          <HumText type="meta" color={colors.textSecondary}>
            {before}
            <HumText type="meta" mono color={colors.textSecondary}>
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
        {triage ? null : urgencyPart}
        {rows.map((row, i) => {
          const from = source[i];
          const control = editing && from ? editControl(row.field) : null;
          return (
            <FieldRow
              key={row.field}
              row={row}
              stale={stale !== null}
              choice={choices[row.field]}
              onChoice={(value) =>
                setChoices((was) => ({ ...was, [row.field]: value }))
              }
              edit={
                control && from && raw ? (
                  <EditControl
                    label={row.label}
                    control={control}
                    raw={raw[row.field] ?? null}
                    options={editOptions(control, lists, from)}
                    onChange={(value) =>
                      setRaw((was) => ({ ...(was ?? {}), [row.field]: value }))
                    }
                  />
                ) : null
              }
              edited={
                control && from && raw
                  ? editingLine(view, from, edits?.[row.field])
                  : row.edited
              }
            />
          );
        })}
        {triage ? urgencyPart : null}
        {priority ? (
          <View style={styles.field}>
            <HumText type="body" color={colors.textSecondary}>
              {createCopy.priority}
            </HumText>
            <HumText
              type="body-large"
              mono={urgency !== null}
              color={colors.textPrimary}
              style={styles.strong}
            >
              {priority.value}
            </HumText>
            {priority.line ? (
              <HumText type="meta" color={colors.textSecondary}>
                {priority.line}
              </HumText>
            ) : null}
            {priority.changed ? (
              <>
                <Changed />
                <HumText type="meta" color={colors.amberText}>
                  {priority.changed}
                </HumText>
              </>
            ) : null}
          </View>
        ) : null}
        {note ? (
          <HumText type="body" color={colors.textSecondary}>
            {note}
          </HumText>
        ) : null}
        <View style={styles.field}>
          <HumText type="body" color={colors.textPrimary}>
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.strong}
            >
              {blockCopy.why}
            </HumText>{" "}
            {view.reason}
          </HumText>
          {sources ? (
            <Press
              label={sources}
              state={{ expanded: sourcesOpen }}
              onPress={() => setSourcesOpen(!sourcesOpen)}
              style={styles.sourcesRow}
            >
              <Icon name="link" size={16} color={colors.textSecondary} />
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.fill}
              >
                {sources}
              </HumText>
              <Icon
                name={sourcesOpen ? "chevron-down" : "chevron-right"}
                size={14}
                color={colors.textMuted}
              />
            </Press>
          ) : null}
          {sourcesOpen
            ? view.sources.map((s) => {
                const opens = s.kind === "work_order" && onOpenWorkOrder;
                const body = (
                  <>
                    <Icon
                      name={s.kind === "document" ? "document-file" : "link"}
                      size={16}
                      color={colors.textSecondary}
                    />
                    {s.code ? <RecordTag code={s.code} /> : null}
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      style={styles.fill}
                    >
                      {s.title}
                    </HumText>
                  </>
                );
                return opens ? (
                  <Press
                    key={`${s.kind}:${s.id}`}
                    label={[s.code, s.title].filter(Boolean).join(", ")}
                    onPress={() => onOpenWorkOrder(s.id)}
                    style={styles.sourcesRow}
                  >
                    {body}
                    <Icon
                      name="chevron-right"
                      size={14}
                      color={colors.textMuted}
                    />
                  </Press>
                ) : (
                  <View key={`${s.kind}:${s.id}`} style={styles.sourcesRow}>
                    {body}
                  </View>
                );
              })
            : null}
          {noSources(view) ? (
            <>
              <HumText type="body" color={colors.textSecondary}>
                {blockCopy.noSources}
              </HumText>
              <Note
                tone="neutral"
                icon="info"
                body={
                  view.may_decide
                    ? blockCopy.noSupport
                    : blockCopy.noSupportReader
                }
              />
            </>
          ) : null}
        </View>
        {footer.kind === "buttons" ? (
          <View style={styles.buttons}>
            {problem ? <Note tone="amber" icon="alert" body={problem} /> : null}
            {editing ? (
              <>
                <PrimaryButton
                  label={blockCopy.saveAndConfirm}
                  tone="secondary"
                  disabled={!ready}
                  loading={busy}
                  onPress={confirm}
                />
                <PrimaryButton
                  label={blockCopy.cancel}
                  tone="secondary"
                  disabled={busy}
                  onPress={() => setRaw(null)}
                />
              </>
            ) : (
              <>
                <PrimaryButton
                  label={confirmLabel(view)}
                  tone="secondary"
                  disabled={!ready || busy}
                  loading={busy}
                  onPress={confirm}
                />
                <PrimaryButton
                  label={blockCopy.edit}
                  tone="secondary"
                  disabled={busy}
                  onPress={startEdit}
                />
                <PrimaryButton
                  label={triage ? rejectCopy.reject : blockCopy.reject}
                  tone="secondary"
                  disabled={busy}
                  onPress={() => setRejecting(true)}
                />
              </>
            )}
            <HumText type="meta" color={colors.textSecondary}>
              {blockCopy.marker}
            </HumText>
          </View>
        ) : footer.kind === "waits" ? (
          <View style={styles.lockLine}>
            <Icon name="lock" size={16} color={colors.textSecondary} />
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.fill}
            >
              {footer.line}
            </HumText>
          </View>
        ) : footer.kind === "offline" ? null : (
          <HumText type="body" color={colors.textSecondary}>
            {footer.line}
          </HumText>
        )}
      </View>
      {footer.kind === "offline" ? (
        <HumText type="body" color={colors.textSecondary}>
          {footer.line}
        </HumText>
      ) : null}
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
    </>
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
    <View style={styles.changed}>
      <Icon name="alert" size={14} color={colors.amberText} />
      <HumText type="meta" color={colors.amberText} style={styles.strong}>
        {blockCopy.changed}
      </HumText>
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
  const { colors } = useShell();
  const caption = (text: string) =>
    stale ? (
      <HumText type="meta" color={colors.textSecondary}>
        {text}
      </HumText>
    ) : null;
  return (
    <View style={styles.field}>
      <View
        accessible={edit === null}
        accessibilityLabel={spokenText(row.spoken)}
        style={styles.values}
      >
        <HumText type="body" color={colors.textSecondary}>
          {row.label}
        </HumText>
        {row.words ? (
          <HumText type="meta" color={colors.textSecondary}>
            {row.words}
          </HumText>
        ) : null}
        {row.base !== null ? (
          <>
            {caption(blockCopy.basedOn)}
            <HumText type="body" mono={row.mono} color={colors.textSecondary}>
              {row.base}
            </HumText>
          </>
        ) : null}
        {row.now !== null ? (
          <>
            {caption(blockCopy.now)}
            <HumText
              type="body"
              mono={row.mono}
              color={colors.textMuted}
              style={styles.struck}
            >
              {row.now}
            </HumText>
          </>
        ) : null}
        {edit === null ? (
          <>
            {caption(blockCopy.proposed)}
            <HumText
              type="body-large"
              mono={row.mono}
              color={colors.textPrimary}
              style={styles.strong}
            >
              {row.proposed}
            </HumText>
          </>
        ) : null}
        {stale ? (
          row.changed ? (
            <Changed />
          ) : (
            <HumText type="meta" color={colors.textSecondary}>
              {blockCopy.notChanged}
            </HumText>
          )
        ) : null}
      </View>
      {edit}
      {edited ? (
        <HumText type="meta" color={colors.textSecondary}>
          {edited}
        </HumText>
      ) : null}
      {row.choice && edit === null ? (
        <View style={styles.field}>
          <HumText type="body" color={colors.textPrimary}>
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
    </View>
  );
}

function EditControl({
  label,
  control,
  raw,
  options,
  onChange,
}: {
  label: string;
  control: EditControlKind;
  raw: EditRaw;
  options: ReturnType<typeof editOptions>;
  onChange: (value: EditRaw) => void;
}) {
  if (Array.isArray(raw))
    return (
      <PeopleTicks
        label={label}
        picked={raw}
        options={options}
        onChange={onChange}
      />
    );
  if (typedControl(control))
    return (
      <StepInput
        label={label}
        value={raw ?? ""}
        multiline={control === "multiline"}
        keyboard={control === "hours" ? "decimal-pad" : undefined}
        onChange={onChange}
      />
    );
  return (
    <Choice<string | null>
      label={label}
      value={raw}
      options={options}
      onChange={onChange}
    />
  );
}

function PeopleTicks({
  label,
  picked,
  options,
  onChange,
}: {
  label: string;
  picked: string[];
  options: ReturnType<typeof editOptions>;
  onChange: (value: string[]) => void;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <View
        style={[
          styles.people,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        {options.map(({ value, label: name }, i) => {
          if (value === null) return null;
          const on = picked.includes(value);
          return (
            <View key={value}>
              {i > 0 ? (
                <View
                  style={[styles.divider, { backgroundColor: colors.hairline }]}
                />
              ) : null}
              <Press
                label={name}
                role="checkbox"
                state={{ checked: on }}
                onPress={() =>
                  onChange(
                    on
                      ? picked.filter((id) => id !== value)
                      : [...picked, value],
                  )
                }
                style={styles.person}
              >
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={styles.fill}
                >
                  {name}
                </HumText>
                {on ? (
                  <Icon name="check" size={18} color={colors.textPrimary} />
                ) : null}
              </Press>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  people: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.md },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  struck: { textDecorationLine: "line-through" },
  block: {
    borderWidth: 1,
    borderRadius: radius.action,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  head: { gap: spacing.unit },
  field: { gap: spacing.sm },
  values: { gap: spacing.unit / 2 },
  changed: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  sourcesRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  buttons: { gap: spacing.sm },
  lockLine: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
});
