import { t } from "@hum/i18n/mobile";
import {
  auditDisplayFields,
  auditEntryTitle,
  auditNamedValue,
  auditProposedBy,
  auditSourceBy,
  auditSourceName,
  auditUnderGrant,
  commentActivity,
  creditedWords,
  humMarkTiles,
  type WordsBy as Program,
  spokenText,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import {
  type ComponentProps,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { OptionSheet, SearchEmpty } from "../asset-types/ui";
import { TypeIconSvg } from "../assets/picture";
import { TextButton } from "../auth/ui";
import { localOnly } from "../comments/local-only.ts";
import {
  PhoneCommentComposer,
  PhoneCommentRow,
  PhoneComments,
  type PhoneThread,
  usePhoneCommentControls,
  usePhoneComments,
} from "../comments/Thread";
import { stateTag } from "../locations/view.ts";
import { choiceLook } from "../primitives.ts";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, rowMark } from "../shell/layout.ts";
import { HumMark } from "../shell/mark";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { Banner, ScreenBar } from "../sites/ui";
import { Panel, PanelRow, StatusLine } from "../work-orders/blocks";
import { StepBones, StepButton } from "../work-orders/step-blocks";
import { SyncState, TimelineRow } from "../work-orders/Timeline";
import { type AuditApi, recordActivityApi } from "./api.ts";
import { activity as activityCopy, entry as entryCopy, trail } from "./copy.ts";
import type { LocalEdit } from "./local.ts";
import { type AuditScope, auditMemory } from "./memory.ts";
import {
  auditFieldHasBefore,
  clockText,
  entryMeta,
  entryMoment,
  entryWho,
  filterKey,
  type KindChip,
  kindChips,
  LONG_VALUE,
  type RecordPick,
  type RecordTable,
  recordActivityTotal,
  roleText,
  shownAt,
  shownFields,
  timeText,
  trailFooter,
  validKind,
} from "./model.ts";
import { type Pages, useAuditPages } from "./pages.ts";
import type { AuditEntryView, AuditField, AuditSource } from "./types.ts";

/**
 * What a screen needs to show audit entries at the open site. Built once in
 * `SignedIn`, so every Activity tab uses the same rules and memory.
 */
export interface AuditAccess {
  api: AuditApi;
  scope: AuditScope;
  siteName: string;
  timeZone: string;
  online: boolean;
  /** `See the audit trail on a record` at this site. */
  maySee: boolean;
  /** `humWrites` now: each write Hum answers loads every record's Activity again. */
  writes: number;
  /** Manager and Admin: `Open in audit trail` on a record. */
  onOpenTrail: ((record: RecordPick) => void) | null;
  /** Admin: an agent's `Open in audit trail`, filtered to the agent (#573). */
  onOpenAgentTrail?: ((agent: { id: string; name: string }) => void) | null;
  /** Opens the record through the shell, if it is available here. */
  openRecord?: (entry: AuditEntryView) => (() => void) | undefined;
  /** This phone's queued and refused changes to one record; a new function when they change. */
  localEdits: (table: RecordTable, id: string) => LocalEdit[];
  /** This phone made the record and Hum may not have it yet. */
  unsent?: (table: RecordTable, id: string) => boolean;
  /** Hum said a record isn't available: brings this phone up to date with it. */
  onGone?: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}

/** Skeletons wait 300ms, so a quick answer never flashes them (DESIGN.md #56). */
export function useDelayed(on: boolean, ms = 300): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return shown;
}

const recordIcons: Record<string, IconName> = {
  asset: "assets-tile",
  location: "pin",
  asset_type: "layers",
  site: "building",
  person: "people",
  equipment_flag: "alert",
  organisation: "sliders",
};

const sourceIcons: Record<Exclude<AuditSource, "Person" | "Hum">, IconName> = {
  Import: "upload",
  "Sensor feed": "waveform",
  Agent: "layers",
  Integration: "source-integration",
  "Automation rule": "source-automation",
};

const legacyCodeFields = new Set([
  // i18n-ignore: field name in older API responses
  "Code",
  // i18n-ignore: field name in older API responses
  "Serial number",
]);

/** `Made offline` and `Company-wide`: quiet words, never signal colours. */
export function Mark({ label, icon }: { label: string; icon?: IconName }) {
  const { colors } = useShell();
  return (
    <StatusLine
      size="row"
      icon={icon ?? "building"}
      label={label}
      color={colors.textSecondary}
    />
  );
}

export function Marks({ entry }: { entry: AuditEntryView }) {
  if (!entry.offline && !entry.companyWide) return null;
  return (
    <View style={styles.marks}>
      {entry.offline ? (
        <Mark label={entryCopy.madeOffline} icon="phone" />
      ) : null}
      {entry.companyWide ? <Mark label={entryCopy.companyWide} /> : null}
    </View>
  );
}

function Value({
  code,
  value,
  by,
  strong,
  full,
}: {
  code: boolean;
  value: string | null;
  by: Program | undefined;
  strong: boolean;
  full: boolean;
}) {
  const { colors, platform, type, fontScale } = useShell();
  const [open, setOpen] = useState(false);
  const text = full ? type.fact : undefined;
  if (value === null)
    return (
      <HumText
        type="body"
        text={text}
        color={colors.textMuted}
        style={[styles.fill, styles.italic]}
      >
        {entryCopy.empty}
      </HumText>
    );
  const long = value.length > LONG_VALUE;
  const figure = /^[\d,.\s]+$/.test(value);
  const mono = code;
  return (
    <View style={styles.fill}>
      <HumText
        type="body"
        text={text}
        mono={mono}
        tabular={figure && !mono}
        color={strong ? colors.textPrimary : colors.textSecondary}
        lines={open ? undefined : { normal: 3, large: "wrap" }}
        style={
          strong
            ? mono && platform === "android"
              ? styles.bold
              : styles.strong
            : null
        }
      >
        {value}
      </HumText>
      <WordsBy by={by} />
      {full && long && !open && fontScale < largeTextScale ? (
        <TextButton
          label={entryCopy.showFull}
          align="start"
          onPress={() => setOpen(true)}
        />
      ) : null}
    </View>
  );
}

/**
 * The Was/Now block: `Was` muted and regular, `Now` at 600, never red and
 * green. At large text the labels sit above their values. A clash names its
 * field over `Already in Hum` / `Entered`, stacked, at equal weight. A restore's
 * date sits under its field's own name instead.
 */
export function WasNow({
  field,
  label,
  full = false,
  showWas = true,
  clash = false,
  named = false,
}: {
  field: AuditField;
  /** The field's name over the block, when an entry changed several. */
  label?: boolean;
  /** On the entry's own screen, at the size of a fact. */
  full?: boolean;
  showWas?: boolean;
  clash?: boolean;
  /** The field's name stands in place of `Now`. */
  named?: boolean;
}) {
  const { colors, type, fontScale } = useShell();
  const code = field.format === "code" || legacyCodeFields.has(field.name);
  const large = clash || named || fontScale >= largeTextScale;
  const rowStyle = large ? styles.stacked : styles.wasRow;
  const text = full ? type.fact : undefined;
  const labelWidth = {
    width: large
      ? undefined
      : full
        ? 40 * fontScale
        : fontScale > 1.3
          ? 36
          : 32,
  };
  const mark = field.nameplate;
  const showBefore =
    showWas &&
    auditFieldHasBefore(field, clash) &&
    mark !== "confirmed" &&
    mark !== "also";
  const was = clash
    ? entryCopy.alreadyInHum
    : mark === "edited" || mark === "cleared"
      ? t("mobile.audit.ui.WasNow.was")
      : entryCopy.was;
  const now = named ? field.name : clash ? entryCopy.entered : entryCopy.now;
  const decision =
    mark === "confirmed"
      ? t("mobile.audit.ui.WasNow.decision")
      : mark === "edited"
        ? t("mobile.audit.ui.WasNow.edited")
        : mark === "cleared"
          ? t("mobile.audit.ui.WasNow.cleared")
          : mark === "typed"
            ? t("mobile.audit.ui.WasNow.decision.2")
            : null;
  const fieldLabel = decision ? `${field.name} · ${decision}` : field.name;
  const labelled = !named && (label || clash || mark);
  return (
    <View
      accessible
      accessibilityLabel={spokenText(
        [
          labelled ? fieldLabel : null,
          showBefore
            ? `${was} ${creditedWords(field.before ?? entryCopy.empty, field.before_by)}`
            : null,
          `${now} ${creditedWords(field.after ?? entryCopy.empty, field.after_by)}`,
        ]
          .filter(Boolean)
          .join(", "),
      )}
      style={styles.wasNow}
    >
      {labelled ? (
        <HumText
          type="meta"
          text={full ? type.rowMeta : undefined}
          color={colors.textSecondary}
          style={styles.strong}
        >
          {fieldLabel}
        </HumText>
      ) : null}
      {showBefore ? (
        <View style={rowStyle}>
          <HumText
            type="meta"
            text={text}
            color={colors.textMuted}
            style={labelWidth}
          >
            {was}
          </HumText>
          <Value
            code={code}
            value={field.before}
            by={field.before_by}
            strong={clash}
            full={full}
          />
        </View>
      ) : null}
      <View style={rowStyle}>
        <HumText
          type="meta"
          text={text}
          color={colors.textMuted}
          style={labelWidth}
        >
          {now}
        </HumText>
        <Value
          code={code}
          value={field.after}
          by={field.after_by}
          strong
          full={full}
        />
      </View>
    </View>
  );
}

/** A decided request on its asset (#764): the #706 change-entry icons. */
const requestIcons = {
  approved: "status-approved",
  merged: "link",
  rejected: "close",
} as const satisfies Record<string, IconName>;

const activityIcons: Record<string, IconName> = {
  "Field edits": "pencil",
  Fields: "pencil",
  Details: "pencil",
  "State and moves": "corner-down-right",
  Flags: "alert",
  Conflicts: "alert",
  "Roles and access": "people",
  "Defaults and drawing": "assets-tile",
  Archive: "archive",
};

const kindIcon = (entry: AuditEntryView): IconName =>
  entry.request
    ? requestIcons[entry.request.state]
    : entry.created
      ? "plus"
      : (activityIcons[entry.activityKind] ?? "history");

/** What an entry is about, or what made it, in the row's mark place. */
function KindMark({
  entry,
  activity = false,
}: {
  entry: AuditEntryView;
  activity?: boolean;
}) {
  const { colors, type, fontScale } = useShell();
  const by = entry.source;
  return (
    <View
      style={[
        styles.kindMark,
        { minHeight: type.rowTitle.lineHeight * fontScale },
      ]}
    >
      {by === "Hum" ? (
        <HumMark height={humMarkTiles.source.mark} color={colors.textPrimary} />
      ) : by === "Person" ? (
        <Icon
          name={
            activity ? kindIcon(entry) : (recordIcons[entry.table] ?? "history")
          }
          size={iconSize.prominent}
          color={colors.textSecondary}
        />
      ) : (
        <Icon
          name={sourceIcons[by]}
          size={iconSize.prominent}
          color={colors.textPrimary}
        />
      )}
    </View>
  );
}

/**
 * One entry, the same anatomy in Activity and the site trail: its mark, the
 * change with any marks, the record (site trail only), `<Name>, <Role> ·
 * <time>`, the Was/Now block and the reason in quotes.
 */
export function EntryRow({
  entry,
  timeZone,
  now,
  showRecord,
  query,
  note = null,
  onPress,
}: {
  entry: AuditEntryView;
  timeZone: string;
  now: Date;
  showRecord: boolean;
  /** The search, whose record match is set at 600. */
  query?: string;
  /** A muted line the record adds under the entry, such as `Hum gave Priority 2`. */
  note?: string | null;
  onPress: () => void;
}) {
  const { colors, type } = useShell();
  const meta = entryMeta(entry, now, timeZone);
  const fields = auditDisplayFields(entry);
  const { shown, more } = shownFields(fields);
  const several = fields.length > 1;
  const named = auditNamedValue(entry);
  const proposedBy = auditProposedBy(entry);
  const underGrant = auditUnderGrant(entry);
  const record = [entry.code, entry.name].filter(Boolean).join(" ");
  const codeLead = `${entry.code} `;
  const quoted = entryCopy.quoted(entry.reason ?? "");
  const match =
    query !== undefined &&
    query.trim().length >= 2 &&
    record.toLowerCase().includes(query.trim().toLowerCase());
  const label = [
    auditEntryTitle(entry, showRecord),
    entry.offline ? entryCopy.madeOffline : null,
    entry.companyWide ? entryCopy.companyWide : null,
    showRecord ? creditedWords(record, entry.name_by) : null,
    meta,
    entry.ai?.line,
    proposedBy,
    underGrant,
    ...fields.map((field) => {
      if (named) return `${field.name} ${field.after ?? entryCopy.empty}`;
      const before = auditFieldHasBefore(field, entry.clash === true)
        ? `${entry.clash ? entryCopy.alreadyInHum : entryCopy.was} ${creditedWords(field.before ?? entryCopy.empty, field.before_by)}, `
        : "";
      const after = entry.clash ? entryCopy.entered : entryCopy.now;
      return `${field.name}: ${before}${after} ${creditedWords(field.after ?? entryCopy.empty, field.after_by)}`;
    }),
    entry.reason ? quoted : null,
    note,
  ]
    .filter(Boolean)
    .join(", ");
  const details = (
    <>
      {entry.ai ? (
        <HumText type="body" color={colors.textSecondary}>
          {entry.ai.line}
        </HumText>
      ) : null}
      {proposedBy ? (
        <HumText type="body" color={colors.textSecondary}>
          {proposedBy}
        </HumText>
      ) : null}
      {underGrant ? (
        <HumText type="body" color={colors.textSecondary}>
          {underGrant}
        </HumText>
      ) : null}
      {shown.map((field) => (
        <WasNow
          key={field.name}
          field={field}
          label={several}
          clash={entry.clash}
          named={named}
        />
      ))}
      {more ? (
        <HumText type="meta" color={colors.textSecondary}>
          {entryCopy.moreFields(more.count, more.first)}
        </HumText>
      ) : null}
      {entry.reason ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          lines={{ normal: 3, large: "wrap" }}
        >
          {quoted}
        </HumText>
      ) : null}
      {note ? (
        <HumText type="meta" color={colors.textMuted}>
          {note}
        </HumText>
      ) : null}
    </>
  );
  const time = timeText(shownAt(entry), now, timeZone);
  if (!showRecord)
    return (
      <TimelineRow
        mark={
          entry.source === "Hum" ? (
            <HumMark
              height={humMarkTiles.source.mark}
              color={colors.textSecondary}
            />
          ) : undefined
        }
        icon={
          entry.source === "Person"
            ? kindIcon(entry)
            : entry.source === "Hum"
              ? undefined
              : sourceIcons[entry.source]
        }
        title={auditEntryTitle(entry, showRecord)}
        time={time}
        spoken={label}
        onPress={entry.request ? undefined : onPress}
      >
        <HumText type="meta" color={colors.textSecondary}>
          {entryWho(entry)}
        </HumText>
        <Marks entry={entry} />
        {details}
      </TimelineRow>
    );
  const body = (
    <>
      <KindMark entry={entry} activity={!showRecord} />
      <View style={styles.entryText}>
        {showRecord ? (
          <HumText
            type="meta"
            color={match ? colors.focus : colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
            style={match ? styles.strong : null}
          >
            {entry.code ? (
              <HumText type="meta" mono color={colors.textSecondary}>
                {codeLead}
              </HumText>
            ) : null}
            {entry.name}
          </HumText>
        ) : null}
        {showRecord ? <WordsBy by={entry.name_by} /> : null}
        <View style={styles.titleRow}>
          <HumText
            type="body-large"
            text={type.checkTitle}
            color={colors.textPrimary}
            style={styles.shrink}
          >
            {auditEntryTitle(entry, showRecord)}
          </HumText>
          <Marks entry={entry} />
        </View>
        <View style={styles.metaRow}>
          <HumText
            type="meta"
            text={type.rowMeta}
            color={colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
            style={styles.shrink}
          >
            {entryWho(entry)}
          </HumText>
          <HumText
            type="meta"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
            lines={{ normal: 1, large: 1 }}
            style={styles.time}
          >
            {time}
          </HumText>
        </View>
        {details}
      </View>
    </>
  );
  // A decided request (#764) is plain text on phones: no button, no focus
  // stop and no entry sheet, since the phone has no page for it.
  if (entry.request) return <View style={styles.entry}>{body}</View>;
  return (
    <Press
      label={label}
      onPress={onPress}
      style={styles.entry}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {body}
    </Press>
  );
}

/** A change this phone made, before Hum has it, tagged with its sync state as the header words it. */
export function LocalEditCard({
  edit,
  timeZone,
  now,
}: {
  edit: LocalEdit;
  timeZone: string;
  now: Date;
}) {
  const { colors } = useShell();
  const refused = edit.state === "needs_review";
  const time = timeText(edit.madeAt, now, timeZone);
  const review = () =>
    Alert.alert(activityCopy.review, activityCopy.reviewLater);
  const values = edit.fields.map((f) => (
    <WasNow
      key={f.label}
      field={{ name: f.label, before: null, after: f.now }}
      label={edit.fields.length > 1}
      showWas={false}
    />
  ));
  return (
    <TimelineRow icon="phone" title={edit.title} time={time}>
      <SyncState {...stateTag(edit.state)} />
      {values}
      <HumText type="body" color={colors.textSecondary}>
        {refused ? edit.refusal : activityCopy.queuedNote}
      </HumText>
      {refused ? (
        <StepButton label={activityCopy.review} onPress={review} />
      ) : null}
    </TimelineRow>
  );
}

/**
 * The kind filter: a sideways chip row (`All 86` first, the selected one
 * kept in view); at large text, one `Kind: All` chip opening a sheet.
 */
export function KindFilter({
  chips,
  value,
  onChange,
}: {
  chips: readonly KindChip[];
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const { colors, fontScale } = useShell();
  // The chips scroll to the screen's edges, past the page's side margins.
  const bleed = styles.bleed;
  const [picking, setPicking] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const spots = useRef(new Map<string, number>());
  const selected = chips.find((c) => c.value === value) ?? chips[0];
  useEffect(() => {
    const x = spots.current.get(value ?? "");
    if (x !== undefined)
      scroller.current?.scrollTo({ x: Math.max(0, x - spacing.lg) });
  }, [value]);
  if (!selected) return null;
  if (fontScale >= largeTextScale) {
    const menu = activityCopy.kindMenu(selected.label);
    return (
      <View style={[styles.chipRow, bleed]}>
        <Chip
          label={menu.spoken}
          shown={menu.shown}
          wrap
          chosen={value !== null}
          onPress={() => setPicking(true)}
          menu
        />
        {picking ? (
          <OptionSheet
            title={activityCopy.kinds}
            options={chips.map((c) => ({
              id: c.value ?? "",
              label: c.label,
              detail: c.count?.toLocaleString("en-US"),
            }))}
            selected={value ?? ""}
            onPick={(id) => {
              setPicking(false);
              onChange(id === "" ? null : id);
            }}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </View>
    );
  }
  return (
    <ScrollView
      ref={scroller}
      style={bleed}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={spokenText(activityCopy.kinds)}
      contentContainerStyle={styles.chipRow}
    >
      {chips.map((chip) => (
        <View
          key={chip.value ?? "all"}
          onLayout={(e) =>
            spots.current.set(chip.value ?? "", e.nativeEvent.layout.x)
          }
        >
          <Chip
            label={
              chip.count === null
                ? chip.label
                : activityCopy.chip(chip.label, chip.count)
            }
            count={chip.count ?? undefined}
            name={chip.label}
            chosen={chip.value === value}
            radio
            onPress={() => onChange(chip.value)}
          />
        </View>
      ))}
      <View style={{ width: spacing.sm, backgroundColor: colors.canvas }} />
    </ScrollView>
  );
}

/** A filter chip: 44pt or 48dp high, outlined in blue while it is in use. */
export function Chip({
  label,
  shown,
  wrap = false,
  name,
  count,
  chosen,
  radio = false,
  menu = false,
  icon,
  drawing,
  detail,
  onClear,
  onPress,
}: {
  label: string;
  /** Words drawn in place of `label`, which stays the spoken name. */
  shown?: string;
  /** The words wrap between words from large text, and the chip keeps to its row (#931). */
  wrap?: boolean;
  /** With `count` or `detail`: the name, then the figure in quiet text. */
  name?: string;
  count?: number;
  /** An amount after the name, like an asset's cost total. */
  detail?: string;
  chosen: boolean;
  radio?: boolean;
  menu?: boolean;
  icon?: IconName;
  /** An asset type's drawing at 16pt/dp, as on the web cost scope chips. */
  drawing?: string | null;
  onClear?: () => void;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const ink = chosen ? colors.link : colors.textPrimary;
  const nameLead = `${name} `;
  return (
    <View
      style={[
        styles.chip,
        wrap && styles.shrink,
        choiceLook(colors, chosen, { x: 2, y: 2 }),
        { minHeight: phoneSizes.target[platform] },
      ]}
    >
      <Press
        label={label}
        role={radio ? "radio" : "button"}
        state={radio ? { checked: chosen } : { selected: chosen }}
        onPress={onPress}
        hitSlop={spacing.sm}
        style={[styles.chipBody, wrap && styles.shrink]}
      >
        {icon ? <Icon name={icon} size={14} color={ink} /> : null}
        {drawing ? (
          <TypeIconSvg
            drawing={drawing}
            size={16}
            color={colors.textSecondary}
          />
        ) : null}
        {name !== undefined && (count !== undefined || detail !== undefined) ? (
          <HumText
            type="body"
            color={ink}
            // Chips never wrap; at large text the kinds become one menu.
            lines={{ normal: 1, large: 1 }}
          >
            <HumText
              type="body"
              color={ink}
              style={chosen ? styles.strong : styles.medium}
            >
              {nameLead}
            </HumText>
            <HumText
              type="body"
              tabular
              color={chosen ? ink : colors.textSecondary}
            >
              {count !== undefined ? count.toLocaleString("en-US") : detail}
            </HumText>
          </HumText>
        ) : (
          <HumText
            type="body"
            color={ink}
            // Chips keep one line; at large text the kinds become one menu,
            // whose words wrap.
            lines={{ normal: 1, large: wrap ? "wrap" : 1 }}
            style={[
              chosen ? styles.strong : styles.medium,
              wrap && styles.shrink,
            ]}
          >
            {shown ?? label}
          </HumText>
        )}
        {menu && !onClear ? (
          <Icon name="chevron-down" size={14} color={colors.textSecondary} />
        ) : null}
      </Press>
      {onClear ? (
        <Press
          label={t("mobile.audit.ui.Chip.label", { label })}
          onPress={onClear}
          hitSlop={spacing.sm}
          style={styles.chipClear}
        >
          <Icon name="close" size={14} color={colors.textSecondary} />
        </Press>
      ) : null}
    </View>
  );
}

/** A record's Activity, loaded from Hum's trail and remembered for no connection. */
export interface RecordActivity extends Pages {
  thread: PhoneThread | null;
  table: RecordTable;
  recordId: string;
  kind: string | null;
  /** `All` and the tab's count: every entry on the record, once Hum has said. */
  all: number | null;
  /** How many of each kind, from what Hum last said about the record. */
  counts: Record<string, number> | null;
  local: LocalEdit[];
  setKind: (kind: string | null) => void;
}

/**
 * One record's Activity. It loads again whenever Hum answers a write
 * (`access.writes`) and reads this phone's own edits again with `localEdits`,
 * so a screen passes nothing more.
 */
export function useRecordActivity(
  access: AuditAccess | null,
  table: RecordTable,
  recordId: string,
): RecordActivity {
  const [kind, setKind] = useState<string | null>(null);
  const comments = usePhoneComments(
    recordId &&
      (table === "work_order" || table === "asset" || table === "request")
      ? { table, id: recordId }
      : null,
  );
  const store = useContext(PhoneComments)?.store;
  const filter = useMemo(
    () => ({ table, record: recordId, ...(kind ? { activity: kind } : {}) }),
    [table, recordId, kind],
  );
  // No record yet (a site level) asks nothing: an empty record would be the whole site.
  const scope = access?.maySee && recordId !== "" ? access.scope : null;
  const pages = useAuditPages(
    {
      api: recordActivityApi(access?.api ?? noApi),
      scope,
      online: access?.online ?? false,
      onLost: access?.onLost ?? (() => {}),
      record: {
        unsent: () => access?.unsent?.(table, recordId) ?? false,
        onGone: access?.onGone,
        marks: store,
      },
    },
    filter,
    access?.writes ?? 0,
  );
  // What Hum had goes with the record; what this phone hasn't sent stays.
  const thread =
    pages.gone && comments && !comments.gone
      ? { ...comments, ...localOnly(comments), people: [], gone: true }
      : comments;
  const allKey = filterKey({ table, record: recordId });
  const cachedAll =
    scope && !pages.gone ? auditMemory.read(scope, allKey) : null;
  const all = recordActivityTotal(
    pages.trail,
    kind !== null,
    cachedAll,
    thread?.views.length,
  );
  const localEdits = access?.localEdits;
  const local = useMemo(
    () => (localEdits ? localEdits(table, recordId) : []),
    [localEdits, table, recordId],
  );
  return {
    ...pages,
    thread,
    table,
    recordId,
    kind,
    all,
    counts: (pages.trail ?? cachedAll)?.activityCounts ?? null,
    local,
    setKind: (next) => setKind(validKind(table, next)),
  };
}

const unreachable = async () => ({ kind: "unreachable" as const });
/** Stands in when there is no access: nothing is ever asked. */
const noApi: AuditApi = {
  page: unreachable,
  startExport: unreachable,
  latestExport: unreachable,
  download: unreachable,
};

/** The tab label: `Activity · N` once Hum has said how many. */
export function activityTabLabel(a: RecordActivity): string {
  return a.all === null ? activityCopy.activity : activityCopy.count(a.all);
}

/**
 * A record's Activity tab (Foundation rule 13): the kind chips, this phone's
 * own unsent and refused changes on top, then Hum's entries newest first,
 * loading older pages by themselves.
 */
export function ActivityPanel({
  activity,
  access,
  name,
  code,
  flush = false,
  noteOf,
}: {
  activity: RecordActivity;
  access: AuditAccess | null;
  /** The record's name, for the empty kind sentence and the trail link. */
  name: string;
  code?: string | null;
  /** The page around it already keeps the side margins. */
  flush?: boolean;
  noteOf?: (entry: AuditEntryView) => string | null;
}) {
  const { colors } = useShell();
  const now = new Date();
  const [open, setOpen] = useState<AuditEntryView | null>(null);
  const { trail: t, load, gone, older, local, thread } = activity;
  // No Kind to choose while the record is gone, so none hides what waits here.
  const kind = gone ? null : activity.kind;
  const controls = usePhoneCommentControls(thread?.ref.id);
  const zone = access?.timeZone ?? thread?.zone ?? "UTC";
  const online = access?.online ?? false;
  useEffect(() => {
    if (gone) setOpen(null);
  }, [gone]);
  const showSkeleton = useDelayed(
    t === null && load === "asking" && kind !== "Comments",
  );
  const chips = kindChips(
    activity.table,
    activity.counts,
    activity.all,
    thread?.views.length,
  );
  const stale = t !== null && (load === "unreachable" || load === "failed");
  const footer =
    t && kind !== "Comments" ? trailFooter(t, older, online) : null;
  const merged = commentActivity(
    kind === "Comments" ? [] : (t?.entries ?? []),
    thread && (kind === null || kind === "Comments") ? thread.views : [],
    (entry) => (entry.clockAhead ? entry.receivedAt : entry.madeAt),
  );
  const commentRow = (comment: PhoneThread["views"][number]) =>
    thread ? (
      <PhoneCommentRow
        key={comment.id}
        thread={thread}
        comment={comment}
        controls={controls}
      />
    ) : null;

  const edits = local.map((edit) => (
    <LocalEditCard key={edit.id} edit={edit} timeZone={zone} now={now} />
  ));
  const lines = merged.map((line) => {
    if (line.kind === "comment") return commentRow(line.comment);
    if (line.kind === "carried")
      return (
        <View key={line.comments[0]?.id}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.carried}
          >
            {line.label}
          </HumText>
          {line.comments.map(commentRow)}
        </View>
      );
    const e = line.entry;
    return (
      <EntryRow
        key={e.id}
        entry={e}
        timeZone={zone}
        now={now}
        showRecord={false}
        note={noteOf?.(e) ?? null}
        onPress={() => setOpen(e)}
      />
    );
  });

  return (
    <View style={[styles.panel, flush ? null : styles.inset]}>
      {chips.length > 1 && (t || thread) && !gone ? (
        <KindFilter chips={chips} value={kind} onChange={activity.setKind} />
      ) : null}
      {thread ? (
        <PhoneCommentComposer
          thread={thread}
          controls={controls}
          label={code ?? name}
        />
      ) : null}
      {stale && kind !== "Comments" ? (
        <Banner
          icon={load === "unreachable" ? "no-connection" : "alert"}
          lead={
            load === "unreachable" ? trail.offlineLead : trail.refreshFailed
          }
          body={trail.showingLoaded(clockText(t.loadedAt, zone))}
          inset
          action={
            online
              ? { label: trail.tryAgain, onPress: activity.retry }
              : undefined
          }
        />
      ) : null}
      {kind !== "Comments" && local.length > 0 ? (
        <View style={styles.group}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            accessibilityRole="header"
            style={styles.strong}
          >
            {activityCopy.onPhone}
          </HumText>
          <Panel>{edits}</Panel>
        </View>
      ) : null}
      {kind !== "Comments" && local.length > 0 && t ? (
        <HumText
          type="meta"
          color={colors.textSecondary}
          accessibilityRole="header"
          style={[styles.strong, styles.inHum, styles.flush]}
        >
          {activityCopy.inHum(clockText(t.loadedAt, zone))}
        </HumText>
      ) : null}
      {kind !== "Comments" && t === null && access?.maySee ? (
        load === "asking" && !gone ? (
          showSkeleton && !thread ? (
            <StepBones label={trail.loadingOlder} rows={3} />
          ) : null
        ) : (
          <View style={[styles.note, styles.flush]}>
            <HumText type="body" color={colors.textSecondary}>
              {gone
                ? trail.gone
                : load === "failed"
                  ? trail.errorBody
                  : activity.all === null
                    ? activityCopy.noCache
                    : trail.offlineNothing}
            </HumText>
            {(load === "failed" || gone) && online ? (
              <TextButton
                label={trail.tryAgain}
                align="start"
                onPress={activity.retry}
              />
            ) : null}
          </View>
        )
      ) : null}
      {merged.length === 0 && kind !== null && (t || kind === "Comments") ? (
        <SearchEmpty
          title={activityCopy.noKindTitle}
          body={activityCopy.noKind(kind, name)}
          reset={{
            label: activityCopy.showAll,
            onPress: () => activity.setKind(null),
          }}
        />
      ) : null}
      {merged.length > 0 ? <Panel>{lines}</Panel> : lines}
      {footer && footer !== "end" ? (
        <TrailFooter
          footer={footer}
          total={t?.total ?? 0}
          onRetry={activity.retry}
        />
      ) : null}
      {access?.onOpenTrail && online && !gone ? (
        <TextButton
          label={activityCopy.openTrail}
          icon="history"
          align="start"
          onPress={() =>
            access.onOpenTrail?.({
              id: activity.recordId,
              table: activity.table,
              label: [code, name].filter(Boolean).join(" "),
            })
          }
        />
      ) : null}
      {open && access && !gone ? (
        <EntryScreen
          entry={open}
          siteName={access.siteName}
          timeZone={zone}
          onOpen={
            open.table === activity.table && open.recordId === activity.recordId
              ? () => setOpen(null)
              : access.openRecord?.(open)
          }
          backLabel={activityCopy.activity}
          onBack={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

/** Loading older, couldn't, no connection, or the end of the list. */
export function TrailFooter({
  footer,
  total,
  onRetry,
  onLookFurther,
}: {
  footer: ReturnType<typeof trailFooter>;
  total: number;
  onRetry: () => void;
  onLookFurther?: () => void;
}) {
  const { colors } = useShell();
  if (footer === "loading")
    return <StepBones label={trail.loadingOlder} rows={3} />;
  if (footer === "more") return null;
  if (footer === "failed")
    return (
      <View
        style={[styles.footerRow, styles.flush]}
        accessibilityLiveRegion="polite"
      >
        <HumText type="body" color={colors.textSecondary} style={styles.fill}>
          {trail.olderFailed}
        </HumText>
        <TextButton label={trail.tryAgain} align="row" onPress={onRetry} />
      </View>
    );
  return (
    <View style={styles.endNote}>
      <HumText type="body" color={colors.textSecondary} style={styles.centre}>
        {footer === "offline" ? trail.olderOffline : trail.end(total)}
      </HumText>
      {footer === "end" && onLookFurther ? (
        <TextButton label={trail.lookFurther} onPress={onLookFurther} />
      ) : null}
    </View>
  );
}

/** One fact of an entry: its name in quiet words, then what it says. */
function EntryFact({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  return (
    <PanelRow>
      <View style={styles.fact}>
        {title ? (
          <HumText
            type="meta"
            text={type.rowMeta}
            color={colors.textSecondary}
            accessibilityRole="header"
            style={styles.strong}
          >
            {title}
          </HumText>
        ) : null}
        {children}
      </View>
    </PanelRow>
  );
}

/** What a fact says, or with `quiet` the line under it. */
function FactText({
  quiet = false,
  style,
  children,
}: {
  quiet?: boolean;
  style?: ComponentProps<typeof HumText>["style"];
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body"
      text={quiet ? type.rowMeta : type.fact}
      color={quiet ? colors.textSecondary : colors.textPrimary}
      style={style}
    >
      {children}
    </HumText>
  );
}

/**
 * The pushed `Entry` screen: who with the role they held then, when with the
 * site's zone, the Was/Now block and the reason. Nothing on it edits, deletes
 * or undoes.
 */
export function EntryScreen({
  entry,
  siteName,
  timeZone,
  onOpen,
  backLabel,
  onBack,
}: {
  entry: AuditEntryView;
  siteName: string;
  timeZone: string;
  onOpen?: () => void;
  /** The screen it opened from: the audit trail or a record's Activity. */
  backLabel: string;
  onBack: () => void;
}) {
  const { colors, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  const role = roleText(entry);
  useBack(onBack);
  const background = colors.canvas;
  const openRecord = onOpen
    ? () => {
        onBack();
        onOpen();
      }
    : null;
  const openLabel = entryCopy.open(creditedWords(entry.name, entry.name_by));
  const proposedBy = auditProposedBy(entry);
  const underGrant = auditUnderGrant(entry);
  const sourceBy = auditSourceBy(entry);
  const codeLead = `${entry.code} `;
  const quoted = entryCopy.quoted(entry.reason ?? "");
  return (
    <Modal
      visible
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={onBack}
    >
      <View style={[styles.fill, { backgroundColor: background }]}>
        <ScreenBar
          kind="screen"
          title={entryCopy.title}
          back={{ label: backLabel, onPress: onBack }}
        />
        <ScrollView
          contentContainerStyle={[
            styles.detail,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
        >
          <View style={styles.entryHead}>
            <HumText
              type="title-section"
              color={colors.textPrimary}
              accessibilityRole="header"
              style={styles.strong}
            >
              {auditEntryTitle(entry)}
            </HumText>
            <Marks entry={entry} />
            <HumText type="body" color={colors.textPrimary}>
              {entry.code ? (
                <HumText type="body" mono color={colors.textSecondary}>
                  {codeLead}
                </HumText>
              ) : null}
              {entry.name}
            </HumText>
            <WordsBy by={entry.name_by} />
          </View>
          <Panel>
            {entry.source === "Person" ? (
              <EntryFact title={entryCopy.who}>
                <FactText>{entry.actorName}</FactText>
                {role ? (
                  <FactText quiet>
                    {entry.companyRole
                      ? role
                      : entryCopy.roleThen(role, siteName)}
                  </FactText>
                ) : null}
                {entry.actorEmail ? (
                  <FactText quiet>{entry.actorEmail}</FactText>
                ) : null}
              </EntryFact>
            ) : (
              <EntryFact title={entryCopy.source}>
                <View style={styles.factSource}>
                  <KindMark entry={entry} />
                  <FactText style={styles.shrink}>
                    {entry.source === "Hum"
                      ? auditSourceName(entry.source)
                      : [auditSourceName(entry.source), entry.actorName]
                          .filter(Boolean)
                          .join(" · ")}
                  </FactText>
                </View>
                {sourceBy ? <FactText quiet>{sourceBy}</FactText> : null}
              </EntryFact>
            )}
            <EntryFact title={entryCopy.when}>
              <FactText>{entryMoment(shownAt(entry), timeZone)}</FactText>
              {entry.offline ? (
                <FactText quiet>
                  {entryCopy.received(entryMoment(entry.receivedAt, timeZone))}
                </FactText>
              ) : null}
              {entry.clockAhead ? (
                <FactText quiet>{entryCopy.clockAhead}</FactText>
              ) : null}
            </EntryFact>
            {[entry.ai?.line, proposedBy, underGrant]
              .filter((line) => line)
              .map((line) => (
                <EntryFact key={line}>
                  <FactText>{line}</FactText>
                </EntryFact>
              ))}
            {auditDisplayFields(entry).map((f, i, fields) => (
              <EntryFact key={f.name}>
                {f.nameplate === "also" &&
                fields[i - 1]?.nameplate !== "also" ? (
                  <FactText quiet>{t("mobile.audit.ui.EntryScreen")}</FactText>
                ) : null}
                <WasNow
                  field={f}
                  label
                  full
                  clash={entry.clash}
                  named={auditNamedValue(entry)}
                />
              </EntryFact>
            ))}
            {entry.reason ? (
              <EntryFact title={entryCopy.reason}>
                <FactText>{quoted}</FactText>
              </EntryFact>
            ) : null}
          </Panel>
          {openRecord ? (
            <StepButton label={openLabel} onPress={openRecord} />
          ) : null}

          <View
            style={[
              styles.lockNote,
              { borderTopColor: colors.hairline },
              { borderTopWidth: 1 },
            ]}
            accessible
            accessibilityLabel={spokenText(entryCopy.lock)}
          >
            <Icon name="lock" size={16} color={colors.textMuted} />
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.fill}
            >
              {entryCopy.lock}
            </HumText>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Lines inside Activity start where its cards do.
  flush: { paddingHorizontal: 0 },
  bleed: { marginHorizontal: -spacing.lg },
  carried: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingTop: spacing.md,
  },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  bold: { fontWeight: "bold" },
  medium: { fontWeight: "500" },
  italic: { fontStyle: "italic" },
  panel: { paddingBottom: spacing.lg },
  inset: { paddingHorizontal: spacing.lg },
  marks: { flexDirection: "row", flexWrap: "wrap", gap: spacing.unit },
  wasNow: { gap: 2 },
  wasRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  stacked: { gap: 2 },
  kindMark: {
    width: rowMark,
    alignItems: "center",
    justifyContent: "center",
  },
  entry: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  entryText: { flex: 1, gap: 2 },
  metaRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  time: { flexShrink: 0, marginLeft: "auto" },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  group: { gap: spacing.sm, paddingTop: spacing.md },
  inHum: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  chipRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  chip: { flexDirection: "row" },
  chipBody: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.md,
  },
  chipClear: { justifyContent: "center", paddingRight: spacing.sm },
  note: { gap: spacing.sm, padding: spacing.lg },
  footerRow: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  endNote: {
    alignItems: "center",
    gap: spacing.unit,
    padding: spacing.lg,
  },
  detail: { gap: spacing.lg, padding: spacing.lg },
  entryHead: { gap: spacing.unit },
  fact: { flex: 1, gap: 2 },
  factSource: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lockNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
  },
});
