import { t } from "@hum/i18n/mobile";
import {
  auditDisplayFields,
  auditEntryTitle,
  auditProposedBy,
  auditSourceName,
  auditUnderGrant,
  commentActivity,
  humMarkTiles,
  spokenText,
} from "@hum/session";
import { nextPhoneSizes, radius, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Modal,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { TypeIconSvg } from "../assets/picture";
import {
  PhoneCommentComposer,
  PhoneCommentRow,
  type PhoneThread,
  usePhoneCommentControls,
  usePhoneComments,
} from "../comments/Thread";
import { stateTag } from "../locations/view.ts";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumMark } from "../shell/mark";
import { toneColors } from "../shell/parts";
import type { Tone } from "../shell/sync.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner, ScreenBar } from "../sites/ui";
import { Panel, StatusLine } from "../work-orders/next/kit";
import { SyncState, TimelineRow } from "../work-orders/next/steps-activity";
import { StepBones, StepButton } from "../work-orders/next/steps-kit";
import type { AuditApi } from "./api.ts";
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
};

const legacyCodeFields = new Set([
  // i18n-ignore: field name in older API responses
  "Code",
  // i18n-ignore: field name in older API responses
  "Serial number",
]);

/** `Made offline` and `Company-wide`: neutral chips, never signal colours. */
export function Mark({ label, icon }: { label: string; icon?: IconName }) {
  const { colors, scheme, look } = useShell();
  const dark = scheme === "dark";
  if (look === "next")
    return (
      <StatusLine
        size="row"
        icon={icon ?? "building"}
        label={label}
        color={colors.textSecondary}
      />
    );
  return (
    <View
      style={[
        styles.mark,
        {
          backgroundColor: dark ? colors.surfaceElevated : colors.surfaceSubtle,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      {icon ? (
        <Icon name={icon} size={10} color={colors.textSecondary} />
      ) : null}
      <HumText type="meta" color={colors.textSecondary} maxScale={1.5}>
        {label}
      </HumText>
    </View>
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
  strong,
  full,
}: {
  code: boolean;
  value: string | null;
  strong: boolean;
  full: boolean;
}) {
  const { colors, platform, fontScale, look } = useShell();
  const [open, setOpen] = useState(false);
  if (value === null)
    return (
      <HumText
        type="body"
        color={colors.textMuted}
        style={[styles.fill, styles.italic]}
      >
        {entryCopy.empty}
      </HumText>
    );
  const long = value.length > LONG_VALUE;
  const figure = /^[\d,.\s]+$/.test(value);
  const mono = code || (figure && look !== "next");
  return (
    <View style={styles.fill}>
      <HumText
        type="body"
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
      {full && long && !open && fontScale < largeTextScale ? (
        <Press
          label={entryCopy.showFull}
          onPress={() => setOpen(true)}
          style={styles.inlineAction}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.medium}>
            {entryCopy.showFull}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

/**
 * The Was/Now block: `Was` muted and regular, `Now` at 600, never red and
 * green. At large text the labels sit above their values. A clash names its
 * field over `Already in Hum` / `Entered`, stacked, at equal weight.
 */
export function WasNow({
  field,
  label,
  full = false,
  showWas = true,
  clash = false,
}: {
  field: AuditField;
  /** The field's name over the block, when an entry changed several. */
  label?: boolean;
  full?: boolean;
  showWas?: boolean;
  clash?: boolean;
}) {
  const { colors, fontScale } = useShell();
  const code = field.format === "code" || legacyCodeFields.has(field.name);
  const large = clash || fontScale >= largeTextScale;
  const rowStyle = large ? styles.stacked : styles.wasRow;
  const labelWidth = { width: large ? undefined : fontScale > 1.3 ? 36 : 32 };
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
  const now = clash ? entryCopy.entered : entryCopy.now;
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
  return (
    <View
      accessible
      accessibilityLabel={spokenText(
        [
          label || clash || mark ? fieldLabel : null,
          showBefore ? `${was} ${field.before ?? entryCopy.empty}` : null,
          `${now} ${field.after ?? entryCopy.empty}`,
        ]
          .filter(Boolean)
          .join(", "),
      )}
      style={styles.wasNow}
    >
      {label || clash || mark ? (
        <HumText type="meta" color={colors.textSecondary} style={styles.strong}>
          {fieldLabel}
        </HumText>
      ) : null}
      {showBefore ? (
        <View style={rowStyle}>
          <HumText type="meta" color={colors.textMuted} style={labelWidth}>
            {was}
          </HumText>
          <Value code={code} value={field.before} strong={clash} full={full} />
        </View>
      ) : null}
      <View style={rowStyle}>
        <HumText type="meta" color={colors.textMuted} style={labelWidth}>
          {now}
        </HumText>
        <Value code={code} value={field.after} strong full={full} />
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

function KindTile({
  entry,
  activity = false,
}: {
  entry: AuditEntryView;
  activity?: boolean;
}) {
  const { colors, scheme } = useShell();
  const tray =
    scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle;
  if (entry.source !== "Person")
    return (
      <View
        style={[
          styles.sourceTile,
          { backgroundColor: tray, borderColor: colors.hairline },
        ]}
      >
        {entry.source === "Hum" ? (
          <HumMark
            height={humMarkTiles.source.mark}
            color={colors.textPrimary}
          />
        ) : (
          <Icon
            name={sourceIcons[entry.source]}
            size={18}
            color={colors.textPrimary}
          />
        )}
      </View>
    );
  return (
    <View style={[styles.kindTile, { backgroundColor: tray }]}>
      <Icon
        name={
          activity ? kindIcon(entry) : (recordIcons[entry.table] ?? "history")
        }
        size={16}
        color={colors.textSecondary}
      />
    </View>
  );
}

/**
 * One entry, the same anatomy in Activity and the site trail: tile, change
 * name with any marks, the record (site trail only), `<Name>, <Role> ·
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
  const { colors, look } = useShell();
  const meta = entryMeta(entry, now, timeZone);
  const fields = auditDisplayFields(entry);
  const { shown, more } = shownFields(fields);
  const several = fields.length > 1;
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
    showRecord ? record : null,
    meta,
    entry.ai?.line,
    proposedBy,
    underGrant,
    ...fields.map((field) => {
      const before = auditFieldHasBefore(field, entry.clash === true)
        ? `${entry.clash ? entryCopy.alreadyInHum : entryCopy.was} ${field.before ?? entryCopy.empty}, `
        : "";
      const after = entry.clash ? entryCopy.entered : entryCopy.now;
      return `${field.name}: ${before}${after} ${field.after ?? entryCopy.empty}`;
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
  if (look === "next" && !showRecord)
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
      <KindTile entry={entry} activity={!showRecord} />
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
        <View style={styles.titleRow}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={[styles.strong, styles.shrink]}
          >
            {auditEntryTitle(entry, showRecord)}
          </HumText>
          <Marks entry={entry} />
        </View>
        <View style={styles.metaRow}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
            style={styles.shrink}
          >
            {entryWho(entry)}
          </HumText>
          <HumText
            type="meta"
            mono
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
    <Press label={label} onPress={onPress} style={styles.entry}>
      {body}
    </Press>
  );
}

/** 72pt/dp placeholders keeping the row's lanes: tile and two bars. */
export function EntrySkeleton({ rows = 3 }: { rows?: number }) {
  const { colors, scheme } = useShell();
  const fill = scheme === "dark" ? colors.surfaceElevated : colors.hairline;
  return (
    <View
      accessible
      accessibilityLabel={spokenText(trail.loadingOlder)}
      accessibilityState={{ busy: true }}
    >
      {Array.from({ length: rows }, (_, i) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity
          key={i}
          style={styles.skeleton}
        >
          <View style={[styles.boneTile, { backgroundColor: fill }]} />
          <View style={styles.entryText}>
            <View
              style={[
                styles.bone,
                { width: `${50 + ((i * 19) % 30)}%`, backgroundColor: fill },
              ]}
            />
            <View
              style={[styles.bone, styles.boneShort, { backgroundColor: fill }]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function Pill({ label, tone }: { label: string; tone: Tone }) {
  const { colors, platform } = useShell();
  const c = toneColors(colors, tone);
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: c.bg,
          borderRadius: platform === "ios" ? radius.sm : radius.pill,
        },
      ]}
    >
      <HumText type="meta" color={c.text} style={styles.strong}>
        {label}
      </HumText>
    </View>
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
  const { colors, scheme, look } = useShell();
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
  if (look === "next")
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
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surface,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <View style={styles.titleRow}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={[styles.strong, styles.shrink]}
        >
          {edit.title}
        </HumText>
        <Pill {...stateTag(edit.state)} />
      </View>
      <HumText type="body" color={colors.textSecondary}>
        {time}
      </HumText>
      {values}
      <HumText type="body" color={colors.textSecondary}>
        {refused ? edit.refusal : activityCopy.queuedNote}
      </HumText>
      {refused ? (
        <Press
          label={activityCopy.review}
          onPress={review}
          style={[styles.secondary, { borderColor: colors.hairlineStrong }]}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {activityCopy.review}
          </HumText>
        </Press>
      ) : null}
    </View>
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
  const { colors, fontScale, look } = useShell();
  // The chips scroll to the screen's edges.
  const bleed = look === "next" && styles.bleed;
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
              detail: c.count.toLocaleString("en-US"),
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
            label={activityCopy.chip(chip.label, chip.count)}
            count={chip.count}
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

/** A 32pt/dp filter chip; the chosen one wears the selection ring. */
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
  /** With `count` or `detail`: the name in body text, then the mono part. */
  name?: string;
  count?: number;
  /** A mono amount after the name, like an asset's cost total. */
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
  const { colors, scheme, platform, look } = useShell();
  const next = look === "next";
  const ink = next && chosen ? colors.focus : colors.textPrimary;
  const nameLead = `${name} `;
  return (
    <View
      style={[
        styles.chip,
        wrap && styles.shrink,
        {
          backgroundColor: chosen
            ? scheme === "dark"
              ? colors.surfaceElevated
              : colors.surfaceSubtle
            : colors.surface,
          borderColor: chosen ? colors.textPrimary : colors.hairlineStrong,
        },
        next && {
          borderRadius:
            platform === "ios"
              ? radius.pill
              : nextPhoneSizes.check.buttonRadius,
          backgroundColor: chosen ? colors.focusBg : colors.surface,
          borderColor: chosen ? colors.focus : colors.controlLine,
        },
      ]}
    >
      <Press
        label={label}
        role={radio ? "radio" : "button"}
        state={radio ? { checked: chosen } : { selected: chosen }}
        onPress={onPress}
        hitSlop={spacing.sm}
        style={[
          styles.chipBody,
          wrap && styles.shrink,
          next && { minHeight: nextPhoneSizes.target[platform] },
        ]}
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
              mono={!next}
              tabular={next}
              color={next && chosen ? ink : colors.textSecondary}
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
  const thread = usePhoneComments(
    recordId &&
      (table === "work_order" || table === "asset" || table === "request")
      ? { table, id: recordId }
      : null,
  );
  const filter = useMemo(
    () => ({ table, record: recordId, ...(kind ? { activity: kind } : {}) }),
    [table, recordId, kind],
  );
  // No record yet (a site level) asks nothing: an empty record would be the whole site.
  const scope = access?.maySee && recordId !== "" ? access.scope : null;
  const pages = useAuditPages(
    {
      api: access?.api ?? noApi,
      scope,
      online: access?.online ?? false,
      onLost: access?.onLost ?? (() => {}),
    },
    filter,
    access?.writes ?? 0,
  );
  const allKey = filterKey({ table, record: recordId });
  const cachedAll = scope ? auditMemory.read(scope, allKey) : null;
  const all = recordActivityTotal(pages.trail, kind !== null, cachedAll);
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
    all:
      all === null && !thread ? null : (all ?? 0) + (thread?.views.length ?? 0),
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
  noteOf,
}: {
  activity: RecordActivity;
  access: AuditAccess | null;
  /** The record's name, for the empty kind sentence and the trail link. */
  name: string;
  code?: string | null;
  noteOf?: (entry: AuditEntryView) => string | null;
}) {
  const { colors, look } = useShell();
  const next = look === "next";
  const act = next ? colors.link : colors.textPrimary;
  const now = new Date();
  const [open, setOpen] = useState<AuditEntryView | null>(null);
  const { trail: t, load, older, local, kind, thread } = activity;
  const controls = usePhoneCommentControls(thread?.ref.id);
  const zone = access?.timeZone ?? thread?.zone ?? "UTC";
  const online = access?.online ?? false;
  const showSkeleton = useDelayed(
    t === null && load === "asking" && kind !== "Comments",
  );
  const chips = kindChips(
    activity.table,
    {
      ...(t?.activityCounts ?? {}),
      ...(thread ? { Comments: thread.views.length } : {}),
    },
    activity.all ?? 0,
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
            style={next && styles.nextCarried}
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
    <View style={styles.panel}>
      {chips.length > 1 && (t || thread) ? (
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
          {next ? <Panel>{edits}</Panel> : edits}
        </View>
      ) : null}
      {kind !== "Comments" && local.length > 0 && t ? (
        <HumText
          type="meta"
          color={colors.textSecondary}
          accessibilityRole="header"
          style={[styles.strong, styles.inHum, next && styles.flush]}
        >
          {activityCopy.inHum(clockText(t.loadedAt, zone))}
        </HumText>
      ) : null}
      {kind !== "Comments" && t === null && access && !thread ? (
        load === "asking" ? (
          showSkeleton ? (
            next ? (
              <StepBones label={trail.loadingOlder} rows={3} />
            ) : (
              <EntrySkeleton rows={3} />
            )
          ) : null
        ) : (
          <View style={[styles.note, next && styles.flush]}>
            <HumText type="body" color={colors.textSecondary}>
              {load === "failed" ? trail.errorBody : activityCopy.noCache}
            </HumText>
            {load === "failed" && online ? (
              <Press
                label={trail.tryAgain}
                onPress={activity.retry}
                style={styles.inlineAction}
              >
                <HumText type="body" color={act} style={styles.strong}>
                  {trail.tryAgain}
                </HumText>
              </Press>
            ) : null}
          </View>
        )
      ) : null}
      {merged.length === 0 && kind !== null && (t || kind === "Comments") ? (
        <EmptyKind
          kind={kind}
          name={name}
          onShowAll={() => activity.setKind(null)}
        />
      ) : null}
      {next && merged.length > 0 ? <Panel>{lines}</Panel> : lines}
      {footer && footer !== "end" ? (
        <TrailFooter
          footer={footer}
          total={t?.total ?? 0}
          onRetry={activity.retry}
        />
      ) : null}
      {access?.onOpenTrail && online ? (
        <Press
          label={activityCopy.openTrail}
          onPress={() =>
            access.onOpenTrail?.({
              id: activity.recordId,
              table: activity.table,
              label: [code, name].filter(Boolean).join(" "),
            })
          }
          style={[styles.inlineAction, styles.openTrail, next && styles.flush]}
        >
          <Icon name="history" size={18} color={act} />
          <HumText type="body" color={act} style={styles.strong}>
            {activityCopy.openTrail}
          </HumText>
        </Press>
      ) : null}
      {open && access ? (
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

function EmptyKind({
  kind,
  name,
  onShowAll,
}: {
  kind: string;
  name: string;
  onShowAll: () => void;
}) {
  const { colors, scheme, look } = useShell();
  return (
    <View style={styles.emptyKind}>
      <View
        style={[
          styles.emptyTile,
          {
            backgroundColor:
              scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          },
        ]}
      >
        <Icon name="sliders" size={18} color={colors.textSecondary} />
      </View>
      <HumText
        type="body-large"
        color={colors.textPrimary}
        accessibilityRole="header"
        style={[styles.strong, styles.centre]}
      >
        {activityCopy.noKindTitle}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.centre}>
        {activityCopy.noKind(kind, name)}
      </HumText>
      {look === "next" ? (
        <StepButton label={activityCopy.showAll} onPress={onShowAll} />
      ) : (
        <Press
          label={activityCopy.showAll}
          onPress={onShowAll}
          style={[styles.secondary, { borderColor: colors.hairlineStrong }]}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {activityCopy.showAll}
          </HumText>
        </Press>
      )}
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
  const { colors, look } = useShell();
  const act = look === "next" ? colors.link : colors.textPrimary;
  if (footer === "loading")
    return look === "next" ? (
      <StepBones label={trail.loadingOlder} rows={3} />
    ) : (
      <EntrySkeleton rows={3} />
    );
  if (footer === "more") return null;
  if (footer === "failed")
    return (
      <View
        style={[styles.footerRow, look === "next" && styles.flush]}
        accessibilityLiveRegion="polite"
      >
        <HumText type="body" color={colors.textSecondary} style={styles.fill}>
          {trail.olderFailed}
        </HumText>
        <Press
          label={trail.tryAgain}
          onPress={onRetry}
          style={styles.inlineAction}
        >
          <HumText type="body" color={act} style={styles.strong}>
            {trail.tryAgain}
          </HumText>
        </Press>
      </View>
    );
  return (
    <View style={styles.endNote}>
      <HumText type="body" color={colors.textSecondary} style={styles.centre}>
        {footer === "offline" ? trail.olderOffline : trail.end(total)}
      </HumText>
      {footer === "end" && onLookFurther ? (
        <Press
          label={trail.lookFurther}
          onPress={onLookFurther}
          style={styles.inlineAction}
        >
          <HumText type="body" color={act} style={styles.strong}>
            {trail.lookFurther}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

function DetailBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.detailBlock}>
      <HumText
        type="meta"
        color={colors.textMuted}
        accessibilityRole="header"
        style={styles.strong}
      >
        {title}
      </HumText>
      {children}
    </View>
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
  const { colors, platform, scheme, reduceMotion, look } = useShell();
  const next = look === "next";
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const role = roleText(entry);
  useBack(onBack);
  const background =
    next || ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const openRecord = onOpen
    ? () => {
        onBack();
        onOpen();
      }
    : null;
  const openLabel = entryCopy.open(entry.name);
  const proposedBy = auditProposedBy(entry);
  const underGrant = auditUnderGrant(entry);
  const codeLead = `${entry.code} `;
  const quoted = entryCopy.quoted(entry.reason ?? "");
  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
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
          {entry.source === "Person" ? (
            <DetailBlock title={entryCopy.who}>
              <HumText type="body-large" color={colors.textPrimary}>
                {entry.actorName}
              </HumText>
              {role ? (
                <HumText type="body" color={colors.textSecondary}>
                  {entry.companyRole
                    ? role
                    : entryCopy.roleThen(role, siteName)}
                </HumText>
              ) : null}
              {entry.actorEmail ? (
                <HumText type="body" color={colors.textSecondary}>
                  {entry.actorEmail}
                </HumText>
              ) : null}
            </DetailBlock>
          ) : (
            <DetailBlock title={entryCopy.source}>
              <View style={styles.detailSource}>
                <KindTile entry={entry} />
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={styles.shrink}
                >
                  {entry.source === "Hum"
                    ? auditSourceName(entry.source)
                    : [auditSourceName(entry.source), entry.actorName]
                        .filter(Boolean)
                        .join(" · ")}
                </HumText>
              </View>
            </DetailBlock>
          )}
          <DetailBlock title={entryCopy.when}>
            <HumText type="body-large" color={colors.textPrimary}>
              {entryMoment(shownAt(entry), timeZone)}
            </HumText>
            {entry.offline ? (
              <HumText type="body" color={colors.textSecondary}>
                {entryCopy.received(entryMoment(entry.receivedAt, timeZone))}
              </HumText>
            ) : null}
            {entry.clockAhead ? (
              <HumText type="body" color={colors.textSecondary}>
                {entryCopy.clockAhead}
              </HumText>
            ) : null}
          </DetailBlock>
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
          {auditDisplayFields(entry).length > 0 ? (
            <View style={styles.detailBlock}>
              {auditDisplayFields(entry).map((f, i, fields) => (
                <Fragment key={f.name}>
                  {f.nameplate === "also" &&
                  fields[i - 1]?.nameplate !== "also" ? (
                    <HumText type="meta" color={colors.textSecondary}>
                      {t("mobile.audit.ui.EntryScreen")}
                    </HumText>
                  ) : null}
                  <WasNow field={f} label full clash={entry.clash} />
                </Fragment>
              ))}
            </View>
          ) : null}
          {entry.reason ? (
            <DetailBlock title={entryCopy.reason}>
              <HumText type="body" color={colors.textPrimary}>
                {quoted}
              </HumText>
            </DetailBlock>
          ) : null}
          {openRecord && next ? (
            <StepButton label={openLabel} onPress={openRecord} />
          ) : null}
          {openRecord && !next ? (
            <Press
              label={openLabel}
              onPress={openRecord}
              style={[
                styles.secondary,
                styles.openRecord,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText
                type="body"
                color={colors.textPrimary}
                lines={{ normal: 1, large: "wrap" }}
                style={[styles.strong, styles.centre]}
              >
                {openLabel}
              </HumText>
            </Press>
          ) : null}
          <View
            style={[
              styles.lockNote,
              { borderTopColor: colors.hairline },
              next && { borderTopWidth: 1 },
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

const ROW = Math.max(touchTarget.ios.size, touchTarget.android.size);

const styles = StyleSheet.create({
  // In the new look the record's page already sets Activity in from its edges.
  flush: { paddingHorizontal: 0 },
  bleed: { marginHorizontal: -spacing.lg },
  nextCarried: {
    paddingHorizontal: nextPhoneSizes.panel.padding,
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
  mark: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 18,
    paddingHorizontal: spacing.unit + 2,
    borderRadius: radius.xs,
    borderWidth: 1,
  },
  marks: { flexDirection: "row", flexWrap: "wrap", gap: spacing.unit },
  wasNow: { gap: 2 },
  wasRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  stacked: { gap: 2 },
  kindTile: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  sourceTile: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    borderWidth: 1,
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
  skeleton: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  boneTile: { width: 36, height: 36, borderRadius: radius.md },
  bone: { height: 12, borderRadius: radius.xs },
  boneShort: { width: "35%", marginTop: spacing.sm },
  pill: { paddingHorizontal: spacing.sm, paddingVertical: 2 },
  card: {
    marginHorizontal: spacing.lg,
    padding: spacing.md,
    gap: spacing.unit,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondary: {
    alignSelf: "flex-start",
    minHeight: ROW,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    marginTop: spacing.unit,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  group: { gap: spacing.sm, paddingTop: spacing.md },
  inHum: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  chipRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  chip: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
  },
  chipBody: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.md,
  },
  chipClear: {
    minHeight: 32,
    justifyContent: "center",
    paddingRight: spacing.sm,
  },
  note: { gap: spacing.sm, padding: spacing.lg },
  inlineAction: {
    minHeight: ROW,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  openTrail: { paddingHorizontal: spacing.lg },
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
  emptyKind: {
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing["2xl"],
    paddingVertical: spacing["2xl"],
  },
  emptyTile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  detail: { gap: spacing.lg, padding: spacing.lg },
  detailBlock: { gap: spacing.unit },
  detailSource: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  openRecord: { alignSelf: "stretch", paddingVertical: spacing.sm },
  lockNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
