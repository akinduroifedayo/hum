import { t } from "@hum/i18n/mobile";
import {
  type AssetState,
  type AssetType,
  assetStateLabels,
  attachChoices,
  creatableAssetStates,
  type FlagEdit,
  type FlagStatus,
  flagAddTypes,
  flagNameProblem,
  flagReasonProblem,
  type LabelRecord,
  mayChangeFlag,
  mayHandleFlag,
  type NameplateKey,
  type NewAssetRequest,
  nameplateFields,
  nameplateProblem,
  nameplateValue,
  readFieldDrafts,
  spokenText,
  suggestedParent,
  yourFlags,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { CameraView, useCameraPermissions } from "expo-camera";
import { NotificationFeedbackType, notificationAsync } from "expo-haptics";
import {
  Children,
  type ReactNode,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { assetCopy } from "../assets/copy.ts";
import { NameplatePanel, nameplateFieldReview } from "../assets/NameplatePanel";
import { type PlateForm, plateReducer } from "../assets/nameplate.ts";
import type { NameplateApi } from "../assets/nameplate-api.ts";
import { PrimaryButton, TextButton } from "../auth/ui";
import type { PhoneLabelOutcome, PhoneScan } from "../labels/lookup.ts";
import { ScanScreen } from "../labels/ScanScreen";
import { locations as locationWords } from "../locations/copy.ts";
import { switchLook } from "../primitives.ts";
import { useBack } from "../shell/back-handler.ts";
import {
  FullScreenTask,
  Screen,
  useBottomInset,
  useTopInset,
} from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { flagProblemText, flagCopy as words } from "./copy.ts";
import { pictureSizeFor, usablePhoto } from "./photo.ts";
import { locationFromScan, locationMatches } from "./scan.ts";
import type { FlagDraft, FlagNode, FlagResult } from "./store.ts";
import type { TipMemory } from "./tip.ts";

/** A place a flag can sit in, as the phone holds it. */
export interface FlagPlace {
  id: string;
  name: string;
  code: string | null;
  path: string;
}

export interface FlagAssetRef {
  id: string;
  name: string;
  code: string | null;
  asset_type_id: string | null;
  location_id: string;
  state: string;
}

/** What the flag screens read and write; everything goes through the phone store. */
export interface PhoneFlags {
  flags: readonly FlagNode[];
  mayFlag: boolean;
  mayHandle: boolean;
  personId: string;
  siteId: string;
  siteName: string;
  timeZone: string;
  places: readonly FlagPlace[];
  assets: readonly FlagAssetRef[];
  photoOf: (photoId: string) => string | null;
  online: boolean;
  raise: (draft: FlagDraft) => FlagResult;
  edit: (
    id: string,
    changes: Omit<FlagEdit, "photo_id">,
    photo?: string | null,
  ) => FlagResult;
  withdraw: (id: string) => FlagResult;
  dismiss: (id: string, reason: string) => FlagResult;
  attach: (id: string, assetId: string) => FlagResult;
  nameplate?: NameplateApi;
  addAsset: (
    id: string,
    asset: Omit<NewAssetRequest, "id">,
    keepPhoto: boolean,
  ) => { ok: true; id: string } | { ok: false; problem: string };
  attachAfterRefusal: (flag: FlagNode, assetId: string) => FlagResult;
  leave: (flag: FlagNode) => void;
  /** Reads a scanned code from this phone's saved records, with the open site as the form's site. */
  scanLabel: (text: string) => PhoneScan;
  /** Saved records for the scanner's `Type code`. */
  savedLabels: (query: string) => readonly SavedLabel[];
  /** Whether this person has seen the one-time flag tip on an asset page. */
  tip: TipMemory;
  /** Says the save happened on this phone (the shell's message card, with `View`). */
  onSaved: (saved: FlagSaved) => void;
}

export interface SavedLabel {
  site_id: string;
  record: LabelRecord;
}

/** A raised or edited flag, for the save message. */
export interface FlagSaved {
  id: string;
  title: string;
  offlineBody: string | null;
}

/** Where a new flag starts. */
export interface FlagStart {
  location_id: string | null;
  near_asset_id: string | null;
  name: string;
}

export type FlagsOpen =
  | { kind: "list"; list: "handle" | "yours" }
  /** `from: "yours"` opens it inside Your flags, so Back goes to the list. */
  | { kind: "detail"; id: string; from?: "yours" }
  | { kind: "raise"; start: FlagStart };

type Step =
  | { kind: "list"; list: "handle" | "yours"; all: boolean }
  | { kind: "detail"; id: string }
  | { kind: "form"; editing: FlagNode | null; start: FlagStart }
  | { kind: "add"; id: string }
  | { kind: "attach"; id: string }
  | { kind: "dismiss"; id: string };

const STATUS_ICON: Record<FlagStatus, IconName> = {
  waiting: "clock",
  added: "check",
  dismissed: "ban",
};

function when(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

function initial(open: FlagsOpen): Step[] {
  switch (open.kind) {
    case "list":
      return [{ kind: "list", list: open.list, all: false }];
    case "detail":
      return open.from === "yours"
        ? [
            { kind: "list", list: "yours", all: false },
            { kind: "detail", id: open.id },
          ]
        : [{ kind: "detail", id: open.id }];
    case "raise":
      return [{ kind: "form", editing: null, start: open.start }];
  }
}

/** Your flags, Flags to handle, a flag's detail and every flag form, full screen. */
export function FlagsScreen({
  data,
  open,
  types,
  onOpenAsset,
  onClose,
}: {
  data: PhoneFlags;
  open: FlagsOpen;
  /** The organisation's asset types on this phone, or null while unknown. */
  types: readonly AssetType[] | null;
  /** Leaves the flag screens for an asset's page (an added flag's link). */
  onOpenAsset: (id: string) => void;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const [history, setHistory] = useState<Step[]>(() => initial(open));
  const step = history.at(-1) as Step;
  const go = (next: Step) => setHistory([...history, next]);
  const back = () =>
    history.length > 1 ? setHistory(history.slice(0, -1)) : onClose();
  const replace = (next: Step) => setHistory([...history.slice(0, -1), next]);
  useBack(back);
  const flagById = (id: string) => data.flags.find((f) => f.id === id);

  const form = step.kind === "form" ? step : null;
  // Keep the prior page mounted under Edit so it keeps its own presentation.
  const page = form ? history.at(-2) : step;
  const title =
    page?.kind === "list"
      ? page.list === "handle"
        ? words.toHandle
        : words.yours
      : page?.kind === "add"
        ? words.addFromFlag
        : page?.kind === "attach"
          ? words.attach
          : page?.kind === "dismiss"
            ? words.dismissTitle
            : page?.kind === "detail"
              ? (flagById(page.id)?.name ?? "")
              : "";

  let body: ReactNode = null;
  let pinned: ReactNode = null;
  switch (page?.kind) {
    case "list":
      body = (
        <FlagList
          data={data}
          list={page.list}
          all={page.all}
          onToggleAll={() => replace({ ...page, all: !page.all })}
          onOpen={(id) => go({ kind: "detail", id })}
          onOpenAsset={onOpenAsset}
        />
      );
      break;
    case "detail": {
      const flag = flagById(page.id);
      body = flag ? (
        <FlagDetail
          data={data}
          flag={flag}
          onEdit={() =>
            go({
              kind: "form",
              editing: flag,
              start: {
                location_id: flag.location_id,
                near_asset_id: flag.near_asset_id,
                name: flag.name,
              },
            })
          }
          onOpenAsset={onOpenAsset}
        />
      ) : null;
      pinned =
        flag && data.mayHandle && mayHandleFlag(flag) && !flag.refusal ? (
          <>
            <PrimaryButton
              label={words.addFromFlag}
              onPress={() => go({ kind: "add", id: flag.id })}
            />
            <FooterAction
              label={words.attach}
              onPress={() => go({ kind: "attach", id: flag.id })}
            />
            <FooterAction
              label={words.dismissWithReason}
              onPress={() => go({ kind: "dismiss", id: flag.id })}
            />
          </>
        ) : null;
      break;
    }
    case "add": {
      const flag = flagById(page.id);
      body = flag ? (
        <AddForm data={data} flag={flag} types={types} onDone={back} />
      ) : null;
      break;
    }
    case "attach": {
      const flag = flagById(page.id);
      body = flag ? (
        <AttachForm data={data} flag={flag} types={types} onDone={back} />
      ) : null;
      break;
    }
    case "dismiss": {
      const flag = flagById(page.id);
      body = flag ? (
        <DismissForm data={data} flag={flag} onDone={back} />
      ) : null;
      break;
    }
  }

  const formSheet = form ? (
    <FlagForm
      data={data}
      editing={form.editing}
      start={form.start}
      onCancel={back}
      onDone={(saved) => {
        onClose();
        data.onSaved(saved);
      }}
    />
  ) : null;
  if (!page) return formSheet;
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={platform === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={back}
    >
      <View
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: platform === "ios" ? spacing.md : topInset,
          },
        ]}
      >
        <View style={styles.nav}>
          <Press
            label={history.length > 1 ? words.back : words.close}
            onPress={back}
            style={styles.navButton}
          >
            <Icon
              name={history.length > 1 ? "chevron-left" : "close"}
              size={22}
              color={colors.textPrimary}
            />
          </Press>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={[
              styles.navTitle,
              platform === "ios" && styles.navTitleCentred,
            ]}
            accessibilityRole="header"
          >
            {title}
          </HumText>
          {platform === "ios" ? <View style={styles.navButton} /> : null}
        </View>
        <PinnedBarScope
          bar={pinned ? <PinnedActionBar>{pinned}</PinnedActionBar> : null}
        >
          {(clearance) => (
            <ScrollView
              style={styles.fill}
              contentContainerStyle={[
                styles.body,
                { paddingBottom: clearance ?? bottomInset + spacing["3xl"] },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {body}
            </ScrollView>
          )}
        </PinnedBarScope>
        {formSheet}
      </View>
    </Modal>
  );
}

/** A full-width secondary text action under the pinned primary: `Dismiss with a reason`. */
function FooterAction({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[styles.footerAction, { minHeight: touchTarget[platform].size }]}
    >
      <HumText
        type="body"
        color={colors.textPrimary}
        style={styles.footerActionText}
      >
        {label}
      </HumText>
    </Press>
  );
}

function StatusPill({ status }: { status: FlagStatus }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline },
      ]}
    >
      <Icon name={STATUS_ICON[status]} size={14} color={colors.textPrimary} />
      <HumText type="meta" color={colors.textPrimary} style={styles.pillLabel}>
        {words.status[status]}
      </HumText>
    </View>
  );
}

function SyncNote({ flag }: { flag: FlagNode }) {
  const { colors } = useShell();
  if (flag.sync === "synced") return null;
  const text =
    flag.sync === "needs_review"
      ? t("mobile.flags.FlagsScreen.SyncNote.text")
      : flag.sync === "saved_on_device"
        ? t("mobile.flags.FlagsScreen.SyncNote.text.2")
        : flag.sync === "uploading"
          ? t("mobile.flags.FlagsScreen.SyncNote.text.3")
          : t("mobile.flags.FlagsScreen.SyncNote.text.4");
  const color =
    flag.sync === "needs_review" ? colors.redlineText : colors.amberText;
  return (
    <HumText type="body" color={color}>
      {text}
    </HumText>
  );
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  const { colors } = useShell();
  const rows = Children.toArray(children);
  return (
    <View style={styles.group}>
      {title === undefined ? null : (
        <HumText
          accessibilityRole="header"
          type="row-title"
          color={colors.textPrimary}
          style={{ letterSpacing: -0.2 }}
        >
          {title}
        </HumText>
      )}
      {rows.length > 0 ? (
        <View
          style={[
            styles.groupBox,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {withDividers(rows)}
        </View>
      ) : null}
    </View>
  );
}

function InsetDivider() {
  const { colors } = useShell();
  return (
    <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
  );
}

function withDividers(children: ReactNode) {
  return Children.map(children, (child, index) => (
    <>
      {index > 0 ? <InsetDivider /> : null}
      {child}
    </>
  ));
}

function FlagList({
  data,
  list,
  all,
  onToggleAll,
  onOpen,
  onOpenAsset,
}: {
  data: PhoneFlags;
  list: "handle" | "yours";
  all: boolean;
  onToggleAll: () => void;
  onOpen: (id: string) => void;
  onOpenAsset: (id: string) => void;
}) {
  const { colors } = useShell();
  const place = (id: string) =>
    data.places.find((p) => p.id === id)?.name ?? "";
  const row = (flag: FlagNode) => {
    const linked =
      list === "yours" && flag.status === "added"
        ? data.assets.find((asset) => asset.id === flag.asset_id)
        : undefined;
    return (
      <View key={flag.id}>
        <Press
          label={flag.name}
          onPress={() => onOpen(flag.id)}
          style={styles.row}
        >
          <View style={styles.fill}>
            <HumText type="body-large" color={colors.textPrimary}>
              {flag.name}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {list === "handle"
                ? words.handlerLine(
                    place(flag.location_id),
                    flag.raised_by_name,
                    when(flag.raised_at, data.timeZone),
                  )
                : words.rowLine(
                    place(flag.location_id),
                    when(flag.raised_at, data.timeZone),
                  )}
            </HumText>
            {flag.status === "dismissed" ? (
              <HumText type="body" color={colors.textSecondary}>
                {flag.withdrawn
                  ? words.withdrawnBy(flag.handled_by_name ?? "")
                  : `“${flag.reason ?? ""}”`}
              </HumText>
            ) : null}
            <SyncNote flag={flag} />
          </View>
          <StatusPill status={flag.status} />
        </Press>
        {linked ? (
          <AddedAssetLink asset={linked} onOpen={onOpenAsset} inList />
        ) : null}
      </View>
    );
  };
  if (list === "yours") {
    const { waiting, handled } = yourFlags(data.flags, data.personId);
    if (waiting.length + handled.length === 0)
      return (
        <HumText type="body" color={colors.textSecondary}>
          {words.emptyYours}
        </HumText>
      );
    return (
      <>
        <Group title={words.waitingGroup(waiting.length)}>
          {(waiting as FlagNode[]).map(row)}
        </Group>
        <Group title={words.handledGroup(handled.length)}>
          {(handled as FlagNode[]).map(row)}
        </Group>
      </>
    );
  }
  const ordered = [...data.flags].sort((a, b) =>
    b.raised_at.localeCompare(a.raised_at),
  );
  const waiting = ordered.filter((flag) => flag.status === "waiting");
  const handled = all
    ? ordered.filter((flag) => flag.status !== "waiting")
    : [];
  const toggle = all ? words.showWaiting : words.showHandled;
  // All done (#822): the quiet line under the bar; Show added and dismissed
  // flags is this screen's own row in an inset group under it, never a
  // card, button or text link.
  if (waiting.length + handled.length === 0)
    return (
      <>
        <QuietLine text={words.emptyTitle} spaceAbove={screenMargin} />
        {all ? null : (
          <Group>
            <Press
              label={words.showHandled}
              onPress={onToggleAll}
              style={styles.row}
            >
              <HumText
                type="row-title"
                color={colors.textPrimary}
                style={styles.fill}
              >
                {words.showHandled}
              </HumText>
              <Icon
                name="chevron-right"
                size={14}
                color={colors.textSecondary}
              />
            </Press>
          </Group>
        )}
      </>
    );
  return (
    <>
      <Group title={words.waitingGroup(waiting.length)}>
        {waiting.map(row)}
      </Group>
      {all ? (
        <Group title={words.handledGroup(handled.length)}>
          {handled.map(row)}
        </Group>
      ) : null}
      <TextButton label={toggle} onPress={onToggleAll} align="start" />
    </>
  );
}

function AddedAssetLink({
  asset,
  onOpen,
  inList = false,
}: {
  asset: FlagAssetRef;
  onOpen: (id: string) => void;
  inList?: boolean;
}) {
  const { colors } = useShell();
  const label = words.addedAs(
    [asset.code, asset.name].filter(Boolean).join(" "),
  );
  return (
    <Press
      label={label}
      role="link"
      onPress={() => onOpen(asset.id)}
      style={[styles.link, inList && styles.rowAssetLink]}
    >
      <HumText type="body-large" color={colors.textPrimary} style={styles.fill}>
        {label}
      </HumText>
      <Icon name="chevron-right" size={14} color={colors.textPrimary} />
    </Press>
  );
}

function FlagDetail({
  data,
  flag,
  onEdit,
  onOpenAsset,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  onEdit: () => void;
  onOpenAsset: (id: string) => void;
}) {
  const { colors } = useShell();
  const place = data.places.find((p) => p.id === flag.location_id);
  const near = data.assets.find((a) => a.id === flag.near_asset_id);
  const linked = data.assets.find((a) => a.id === flag.asset_id);
  const photo = flag.photo_id ? data.photoOf(flag.photo_id) : null;
  const mine = flag.raised_by === data.personId;
  const photoPreview = photo ? (
    <Image
      source={{ uri: `data:image/jpeg;base64,${photo}` }}
      style={styles.photo}
      accessibilityLabel={spokenText(words.photoAlt(flag.name))}
    />
  ) : null;
  const refusal = flag.refusal;
  const refusedAsset =
    refusal?.command?.kind === "add"
      ? data.assets.find(
          (a) =>
            refusal.command?.kind === "add" &&
            a.id === refusal.command.asset_id,
        )
      : undefined;
  const withdraw = () =>
    Alert.alert(words.withdrawTitle, words.withdrawBody, [
      { text: words.cancel, style: "cancel" },
      {
        text: words.withdraw,
        onPress: () => {
          const result = data.withdraw(flag.id);
          if (!result.ok) Alert.alert(flagProblemText(result.problem));
        },
      },
    ]);
  return (
    <View style={styles.stack}>
      {refusal ? (
        <View
          style={[
            styles.card,
            { borderColor: colors.redline, backgroundColor: colors.surface },
          ]}
          accessibilityRole="alert"
        >
          <HumText type="body" color={colors.redlineText}>
            {words.needsReview}
          </HumText>
          <HumText type="body-large" color={colors.textPrimary}>
            {words.refusedTitle}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {refusal.reason === "not_allowed"
              ? words.refusedNotAllowed
              : words.refusedBody(
                  flag.handled_by_name ?? "",
                  words.refusedWhat(flag.status),
                  flag.handled_at ? when(flag.handled_at, data.timeZone) : "",
                )}
          </HumText>
          {refusedAsset ? (
            <View
              style={[styles.card, { backgroundColor: colors.surfaceSubtle }]}
            >
              <HumText type="body" color={colors.textPrimary}>
                {[refusedAsset.code, refusedAsset.name]
                  .filter(Boolean)
                  .join(" ")}
              </HumText>
              <HumText type="body" color={colors.textSecondary}>
                {words.refusedAssetStays}
              </HumText>
            </View>
          ) : null}
          {refusedAsset && flag.status === "dismissed" && !flag.withdrawn ? (
            <PrimaryButton
              label={words.attachThis(refusedAsset.code)}
              onPress={() => data.attachAfterRefusal(flag, refusedAsset.id)}
            />
          ) : null}
          <TextButton label={words.leaveIt} onPress={() => data.leave(flag)} />
        </View>
      ) : null}
      {mine ? null : photoPreview}
      <View style={styles.inline}>
        <StatusPill status={flag.status} />
        <SyncNote flag={flag} />
      </View>
      <HumText type="title-section" color={colors.textPrimary}>
        {flag.name}
      </HumText>
      {mine ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.youFlagged(when(flag.raised_at, data.timeZone))}
        </HumText>
      ) : (
        <HumText type="body" color={colors.textSecondary}>
          {words.handlerLine(
            place?.name ?? "",
            flag.raised_by_name,
            when(flag.raised_at, data.timeZone),
          )}
        </HumText>
      )}
      {flag.status === "added" && linked ? (
        <AddedAssetLink asset={linked} onOpen={onOpenAsset} />
      ) : null}
      {flag.status === "dismissed" ? (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          <HumText type="body" color={colors.textSecondary}>
            {words.whyDismissed}
          </HumText>
          <HumText type="body-large" color={colors.textPrimary}>
            {flag.withdrawn
              ? words.withdrawnBy(flag.handled_by_name ?? "")
              : `“${flag.reason ?? ""}”`}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {[
              flag.handled_by_name,
              flag.handled_role,
              flag.handled_at ? when(flag.handled_at, data.timeZone) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </HumText>
        </View>
      ) : null}
      <Group
        title={
          mine ? words.whatYouSent : words.whatRaiserSent(flag.raised_by_name)
        }
      >
        <Fact
          label={words.location}
          value={place?.name ?? ""}
          sub={place?.path}
        />
        {near ? (
          <Fact
            label={words.nearDetail}
            value={[near.code, near.name].filter(Boolean).join(" ")}
          />
        ) : null}
        {mine && photoPreview ? (
          <View style={styles.sentPhoto}>{photoPreview}</View>
        ) : null}
        {flag.note ? <Fact label={words.noteDetail} value={flag.note} /> : null}
      </Group>
      {flag.status === "dismissed" ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.kept}
        </HumText>
      ) : null}
      {mayChangeFlag(flag, data.personId) ? (
        <Group title={words.changeHint}>
          <Press label={words.editFlag} onPress={onEdit} style={styles.row}>
            <Icon name="pencil" size={18} color={colors.textPrimary} />
            <HumText type="body-large" color={colors.textPrimary}>
              {words.editFlag}
            </HumText>
          </Press>
          <Press
            label={words.withdrawFlag}
            onPress={withdraw}
            style={styles.row}
          >
            <Icon name="history" size={18} color={colors.textPrimary} />
            <HumText type="body-large" color={colors.textPrimary}>
              {words.withdrawFlag}
            </HumText>
          </Press>
        </Group>
      ) : null}
    </View>
  );
}

function Fact({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.row}>
      <View style={styles.fill}>
        <HumText type="body" color={colors.textSecondary}>
          {label}
        </HumText>
        <HumText type="body-large" color={colors.textPrimary}>
          {value}
        </HumText>
        {sub ? (
          <HumText type="body" color={colors.textSecondary}>
            {sub}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

function Input({
  label,
  help,
  error,
  value,
  onChange,
  onFocus,
  highlighted,
  multiline,
  placeholder,
  search,
}: {
  label: string;
  help?: string;
  error?: string | null;
  value: string;
  onChange: (text: string) => void;
  onFocus?: () => void;
  highlighted?: boolean;
  multiline?: boolean;
  placeholder?: string;
  search?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <TextInput
        accessibilityLabel={spokenText(label)}
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        multiline={multiline}
        autoCorrect={search ? false : undefined}
        spellCheck={search ? false : undefined}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.focus}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.textPrimary,
            backgroundColor: colors.surface,
            borderColor: error
              ? colors.redline
              : highlighted
                ? colors.textPrimary
                : colors.hairline,
          },
        ]}
      />
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : help ? (
        <HumText type="body" color={colors.textSecondary}>
          {help}
        </HumText>
      ) : null}
    </View>
  );
}

function Choice<T extends string | null>({
  label,
  help,
  onInspect,
  value,
  options,
  onChange,
}: {
  label: string;
  help?: string;
  onInspect?: () => void;
  value: T;
  options: readonly { value: T; label: string; sub?: string }[];
  onChange: (value: T) => void;
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <Press
        label={`${label}: ${chosen?.label ?? ""}`}
        hint={help}
        onPress={() => {
          onInspect?.();
          setOpen(!open);
        }}
        style={[
          styles.input,
          styles.inline,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        <View style={styles.fill}>
          <HumText type="body-large" color={colors.textPrimary}>
            {chosen?.label ?? ""}
          </HumText>
          {chosen?.sub ? (
            <HumText type="body" color={colors.textSecondary}>
              {chosen.sub}
            </HumText>
          ) : null}
        </View>
        <Icon name="chevron-up-down" size={18} color={colors.textSecondary} />
      </Press>
      {help ? (
        <HumText type="body" color={colors.textSecondary}>
          {help}
        </HumText>
      ) : null}
      {open ? (
        <View
          style={[
            styles.groupBox,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {withDividers(
            options.map((o) => (
              <Press
                key={o.value ?? "none"}
                label={o.label}
                state={{ selected: o.value === value }}
                onPress={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                style={styles.row}
              >
                <View style={styles.fill}>
                  <HumText type="body-large" color={colors.textPrimary}>
                    {o.label}
                  </HumText>
                  {o.sub ? (
                    <HumText type="body" color={colors.textSecondary}>
                      {o.sub}
                    </HumText>
                  ) : null}
                </View>
                {o.value === value ? (
                  <Icon name="check" size={16} color={colors.textPrimary} />
                ) : null}
              </Press>
            )),
          )}
        </View>
      ) : null}
    </View>
  );
}

function Camera({
  onTaken,
  onClose,
}: {
  onTaken: (jpeg: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const [permission, requestPermission] = useCameraPermissions();
  const [size, setSize] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState(false);
  const camera = useRef<CameraView>(null);
  const take = async () => {
    const picture = await camera.current
      ?.takePictureAsync({ base64: true, quality: 0.5, exif: false })
      .catch(() => undefined);
    const jpeg = usablePhoto(picture?.base64);
    if (jpeg) onTaken(jpeg);
    else setProblem(true);
  };
  return (
    <FullScreenTask onRequestClose={onClose}>
      <Screen style={[styles.fill, { backgroundColor: colors.canvas }]}>
        {permission?.granted ? (
          <CameraView
            ref={camera}
            style={styles.fill}
            facing="back"
            pictureSize={size}
            onCameraReady={async () => {
              const sizes = await camera.current
                ?.getAvailablePictureSizesAsync()
                .catch(() => []);
              setSize(pictureSizeFor(sizes ?? []));
            }}
          />
        ) : (
          <View style={[styles.fill, styles.body]}>
            <HumText type="body" color={colors.textSecondary}>
              {words.cameraDenied}
            </HumText>
            <PrimaryButton
              label={
                permission?.canAskAgain === false
                  ? words.openSettings
                  : words.takePhoto
              }
              onPress={() =>
                permission?.canAskAgain === false
                  ? void Linking.openSettings()
                  : void requestPermission()
              }
            />
          </View>
        )}
        <View
          style={[styles.body, { paddingBottom: bottomInset + spacing.lg }]}
        >
          {problem ? (
            <HumText type="body" color={colors.redlineText}>
              {flagProblemText("photo_too_long")}
            </HumText>
          ) : null}
          {permission?.granted ? (
            <PrimaryButton label={words.shoot} onPress={() => void take()} />
          ) : null}
          <TextButton label={words.cancel} onPress={onClose} />
        </View>
      </Screen>
    </FullScreenTask>
  );
}

function FlagForm({
  data,
  editing,
  start,
  onCancel,
  onDone,
}: {
  data: PhoneFlags;
  editing: FlagNode | null;
  start: FlagStart;
  onCancel: () => void;
  onDone: (saved: FlagSaved) => void;
}) {
  const { colors, platform, scheme, reduceMotion } = useShell();
  const ios = platform === "ios";
  const ground = ios && scheme === "dark" ? colors.surface : colors.canvas;
  const [name, setName] = useState(editing?.name ?? start.name);
  const [location, setLocation] = useState(
    editing?.location_id ?? start.location_id ?? data.places[0]?.id ?? "",
  );
  const [near, setNear] = useState(
    editing?.near_asset_id ?? start.near_asset_id,
  );
  const [note, setNote] = useState(editing?.note ?? "");
  // A new photo, null to remove it, undefined to keep the flag's own.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [camera, setCamera] = useState(false);
  const [pickingLocation, setPickingLocation] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nameProblem = flagNameProblem(name);
  const place = data.places.find((entry) => entry.id === location);
  const shownPhoto =
    photo === undefined
      ? editing?.photo_id
        ? data.photoOf(editing.photo_id)
        : null
      : photo;
  const nearAsset = data.assets.find(
    (a) => a.id === (start.near_asset_id ?? editing?.near_asset_id),
  );
  const chooseLocation = (id: string) => {
    setLocation(id);
    if (near && data.assets.find((a) => a.id === near)?.location_id !== id)
      setNear(null);
  };
  const scanMissed = () => {
    const text = words.scanNotLocation(data.siteName);
    setScanning(false);
    setScanNote(text);
    AccessibilityInfo.announceForAccessibility(text);
  };
  const resolveScan = (text: string): Promise<PhoneLabelOutcome> => {
    const scan = data.scanLabel(text);
    if (
      scan.outcome === "open" &&
      locationFromScan(scan, data.places).kind === "fill"
    )
      return Promise.resolve(scan);
    // The scanner closes now, so its own result sheets never show here:
    // anything but this site's location label is one plain message.
    scanMissed();
    return new Promise<PhoneLabelOutcome>(() => {});
  };
  const save = () => {
    setTried(true);
    if (nameProblem || !location) return;
    const draft = {
      name,
      location_id: location,
      near_asset_id: near,
      note: note.trim() === "" ? null : note,
    };
    const result = editing
      ? data.edit(editing.id, draft, photo)
      : data.raise({ ...draft, photo: photo ?? null });
    if (!result.ok) {
      setProblem(flagProblemText(result.problem));
      return;
    }
    void notificationAsync(NotificationFeedbackType.Success).catch(() => {});
    onDone({
      id: result.id,
      title: editing ? words.edited : words.savedTitle,
      offlineBody: editing ? null : words.savedOffline,
    });
  };
  const fields = (
    <>
      <HumText type="body" color={colors.textSecondary}>
        {editing ? words.editIntro : words.formIntro(data.siteName)}
      </HumText>
      <Input
        label={words.name}
        help={words.nameHelp}
        error={
          tried && nameProblem ? flagProblemText(`name_${nameProblem}`) : null
        }
        value={name}
        onChange={setName}
      />
      <View style={styles.field}>
        <HumText type="body" color={colors.textSecondary}>
          {words.location}
        </HumText>
        <Press
          label={
            place
              ? `${words.location}: ${placeLabel(place, data.siteName)}`
              : words.location
          }
          onPress={() => {
            Keyboard.dismiss();
            setPickingLocation(true);
          }}
          style={[
            styles.input,
            styles.inline,
            {
              backgroundColor: colors.surface,
              borderColor: colors.hairline,
            },
          ]}
        >
          {place ? (
            <PlaceDetails place={place} siteName={data.siteName} />
          ) : (
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {words.whereIsIt}
            </HumText>
          )}
          <Icon name="chevron-right" size={18} color={colors.textSecondary} />
        </Press>
      </View>
      <TextButton
        label={words.scanLocation}
        onPress={() => {
          setScanNote(null);
          setScanning(true);
        }}
        align="start"
      />
      {scanNote ? (
        <HumText
          type="body"
          color={colors.textPrimary}
          accessibilityLiveRegion="polite"
        >
          {scanNote}
        </HumText>
      ) : null}
      {nearAsset ? (
        <>
          <Choice
            label={words.near}
            value={near}
            options={[
              { value: null, label: words.nearNone },
              {
                value: nearAsset.id,
                label: [nearAsset.code, nearAsset.name]
                  .filter(Boolean)
                  .join(" "),
              },
            ]}
            onChange={setNear}
          />
          <HumText type="body" color={colors.textSecondary}>
            {words.nearFooter(nearAsset.name)}
          </HumText>
        </>
      ) : null}
      <View style={styles.field}>
        <HumText type="body" color={colors.textSecondary}>
          {words.photo}
        </HumText>
        {shownPhoto ? (
          <View style={styles.inline}>
            <Image
              source={{ uri: `data:image/jpeg;base64,${shownPhoto}` }}
              style={styles.thumb}
              accessibilityLabel={spokenText(words.photoAlt(name))}
            />
            <TextButton label={words.retake} onPress={() => setCamera(true)} />
            <TextButton
              label={words.removePhoto}
              onPress={() => setPhoto(null)}
            />
          </View>
        ) : (
          <TextButton
            label={words.takePhoto}
            onPress={() => setCamera(true)}
            align="start"
          />
        )}
      </View>
      <Input label={words.note} value={note} onChange={setNote} multiline />
      {problem ? (
        <HumText type="body" color={colors.redlineText}>
          {problem}
        </HumText>
      ) : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.footnote}
      </HumText>
    </>
  );
  const overlays = (
    <>
      {pickingLocation ? (
        <FlagLocationPicker
          places={data.places}
          siteName={data.siteName}
          location={location}
          onCancel={() => setPickingLocation(false)}
          onChoose={(id) => {
            setPickingLocation(false);
            setScanNote(null);
            chooseLocation(id);
          }}
        />
      ) : null}
      {camera ? (
        <Camera
          onTaken={(jpeg) => {
            setPhoto(jpeg);
            setCamera(false);
          }}
          onClose={() => setCamera(false)}
        />
      ) : null}
      {scanning ? (
        <ScanScreen
          siteName={data.siteName}
          resolve={resolveScan}
          matches={(query) =>
            locationMatches(data.savedLabels(query), data.siteId, data.places)
          }
          decide={(found) => ({ outcome: "open", record: found.record })}
          nameOfSite={() => data.siteName}
          opening={null}
          onClearOpening={() => {}}
          onOpen={(record) => {
            if (
              locationFromScan({ outcome: "open", record }, data.places)
                .kind !== "fill"
            ) {
              scanMissed();
              return;
            }
            chooseLocation(record.id);
            setScanning(false);
          }}
          onSwitch={scanMissed}
          onClose={() => setScanning(false)}
        />
      ) : null}
    </>
  );
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView
        accessibilityViewIsModal
        behavior={ios ? "padding" : undefined}
        style={[styles.fill, { backgroundColor: ground }]}
      >
        <ScreenBar
          kind="sheet"
          title={editing ? words.editTitle : words.formTitle}
          dismiss={{
            cancel: words.cancel,
            close: words.close,
            onPress: onCancel,
          }}
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar background={ground}>
              <PrimaryButton
                label={editing ? words.saveChanges : words.submit}
                onPress={save}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              style={styles.fill}
              contentContainerStyle={[
                styles.body,
                clearance === null ? null : { paddingBottom: clearance },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {fields}
            </ScrollView>
          )}
        </PinnedBarScope>
        {overlays}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function placeLabel(place: FlagPlace, siteName: string) {
  return [place.name, place.path || siteName, place.code]
    .filter(Boolean)
    .join(" · ");
}

function PlaceDetails({
  place,
  siteName,
}: {
  place: FlagPlace;
  siteName: string;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.fill}>
      <HumText type="body-large" color={colors.textPrimary}>
        {place.name}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {place.path || siteName}
      </HumText>
      {place.code ? (
        <HumText type="meta" color={colors.textSecondary} mono>
          {place.code}
        </HumText>
      ) : null}
    </View>
  );
}

function FlagLocationPicker({
  places,
  siteName,
  location,
  onCancel,
  onChoose,
}: {
  places: readonly FlagPlace[];
  siteName: string;
  location: string;
  onCancel: () => void;
  onChoose: (id: string) => void;
}) {
  const { colors, platform, scheme, reduceMotion } = useShell();
  const ios = platform === "ios";
  const ground = ios && scheme === "dark" ? colors.surface : colors.canvas;
  const [selected, setSelected] = useState(location);
  const picked = places.find((place) => place.id === selected);
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={onCancel}
    >
      <View
        accessibilityViewIsModal
        style={[styles.fill, { backgroundColor: ground }]}
      >
        <ScreenBar
          kind="sheet"
          title={words.whereIsIt}
          dismiss={{
            cancel: words.cancel,
            close: words.close,
            onPress: onCancel,
          }}
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar background={ground}>
              <PrimaryButton
                label={words.useLocation(picked?.name)}
                disabled={!picked}
                onPress={() => {
                  if (picked) onChoose(picked.id);
                }}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <FlatList
              style={styles.fill}
              contentContainerStyle={[
                styles.pickerList,
                clearance === null ? null : { paddingBottom: clearance },
              ]}
              data={places}
              keyExtractor={(place) => place.id}
              ItemSeparatorComponent={InsetDivider}
              renderItem={({ item: place }) => (
                <Press
                  label={placeLabel(place, siteName)}
                  role="radio"
                  state={{ checked: place.id === selected }}
                  onPress={() => setSelected(place.id)}
                  style={[styles.row, { backgroundColor: colors.surface }]}
                >
                  <PlaceDetails place={place} siteName={siteName} />
                  {place.id === selected ? (
                    <Icon name="check" size={18} color={colors.textPrimary} />
                  ) : null}
                </Press>
              )}
            />
          )}
        </PinnedBarScope>
      </View>
    </Modal>
  );
}

function AddForm({
  data,
  flag,
  types,
  onDone,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  types: readonly AssetType[] | null;
  onDone: () => void;
}) {
  const { colors } = useShell();
  const [name, setName] = useState(flag.name);
  const photo = flag.photo_id ? data.photoOf(flag.photo_id) : null;
  const uri = photo ? `data:image/jpeg;base64,${photo}` : null;
  const [plate, dispatchPlate] = useReducer(
    plateReducer,
    uri,
    (source): PlateForm => ({
      draft: {
        typeId: "",
        nameplate: { make: "", model: "", serial_number: "", installed_on: "" },
        fields: {},
      },
      photo: source ? { uri: source, width: 0, height: 0 } : null,
      read: { kind: "idle" },
    }),
  );
  const sequence = useRef(0);
  useEffect(() => {
    sequence.current += 1;
    if (!uri) {
      dispatchPlate({ kind: "remove" });
      return;
    }
    dispatchPlate({ kind: "photo", photo: { uri, width: 0, height: 0 } });
    let live = true;
    void Image.getSize(uri)
      .then(({ width, height }) => {
        if (live) dispatchPlate({ kind: "size", width, height });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [uri]);
  const [selected, setSelected] = useState<number>();
  useEffect(() => {
    if (!data.online) {
      sequence.current += 1;
      dispatchPlate({ kind: "stop" });
    }
  }, [data.online]);
  useEffect(
    () => () => {
      sequence.current += 1;
    },
    [],
  );
  const typeId = plate.draft.typeId || null;
  const type = types?.find((row) => row.id === typeId);
  const review = plate.read.kind === "review" ? plate.read : null;
  const marked = review ? Object.keys(review.filled).length : 0;
  const pending = plate.read.kind === "reading";
  const stop = () => {
    sequence.current += 1;
    dispatchPlate({ kind: "stop" });
  };
  const read = async () => {
    if (!data.online || !data.nameplate || !plate.photo || pending) return;
    const request = ++sequence.current;
    dispatchPlate({ kind: "start", request });
    const availability = await data.nameplate.availability();
    if (request !== sequence.current) return;
    if (availability.kind !== "ok" || !availability.value) {
      dispatchPlate({
        kind: "finish",
        request,
        status: availability.kind === "ok" ? "off" : "failed",
      });
      return;
    }
    const result = await data.nameplate.readFromFlag(flag.id);
    if (request !== sequence.current) return;
    if (result.kind === "ok")
      dispatchPlate({
        kind: "answer",
        request,
        reading: result.value,
        types: types ?? [],
      });
    else
      dispatchPlate({
        kind: "finish",
        request,
        status:
          result.kind === "refused" && result.error === "ai_off"
            ? "off"
            : "failed",
      });
  };
  const [state, setState] = useState<AssetState>("in_service");
  const [location, setLocation] = useState(flag.location_id);
  const [parent, setParent] = useState<string | null>(
    suggestedParent(flag, flag.location_id, data.assets),
  );
  const [keepPhoto, setKeepPhoto] = useState(flag.photo_id !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const parents = data.assets.filter(
    (a) => a.location_id === location && a.state !== "retired",
  );
  const add = () => {
    if (flagNameProblem(name)) {
      setProblem(flagProblemText("name_blank"));
      return;
    }
    if (pending) return;
    const fields = type ? readFieldDrafts(type, plate.draft.fields, {}) : null;
    if (fields && Object.keys(fields.problems).length) {
      const invalid = type?.fields.find((field) => fields.problems[field.id]);
      setProblem(
        invalid
          ? t("mobile.flags.FlagsScreen.AddForm.add", { name: invalid.name })
          : t("mobile.flags.FlagsScreen.AddForm.add.2"),
      );
      return;
    }
    for (const key of nameplateFields) {
      if (nameplateProblem(key, plate.draft.nameplate[key])) {
        setProblem(key === "installed_on" ? assetCopy.date : assetCopy.long);
        return;
      }
    }
    const result = data.addAsset(
      flag.id,
      {
        name: name.trim(),
        location_id: location,
        parent_id: parent,
        asset_type_id: typeId,
        state,
        make: nameplateValue(plate.draft.nameplate.make),
        model: nameplateValue(plate.draft.nameplate.model),
        serial_number: nameplateValue(plate.draft.nameplate.serial_number),
        installed_on: nameplateValue(plate.draft.nameplate.installed_on),
        field_values: fields?.values ?? {},
        ...(review
          ? {
              nameplate: {
                reading_id: review.readingId,
                cleared: review.cleared,
              },
            }
          : {}),
      },
      keepPhoto,
    );
    if (result.ok) onDone();
    else setProblem(flagProblemText(result.problem as never));
  };
  return (
    <View style={styles.stack}>
      {plate.photo ? (
        <NameplatePanel
          fixedPhoto
          form={plate}
          offline={!data.online}
          selected={selected}
          onSelect={setSelected}
          onRead={() => void read()}
          onPhoto={() => {}}
          onRemove={() => {}}
          onStop={stop}
          onClear={() => {
            setSelected(undefined);
            dispatchPlate({ kind: "clear" });
          }}
        />
      ) : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.addSummary(
          flag.note,
          flag.raised_by_name,
          when(flag.raised_at, data.timeZone),
        )}
      </HumText>
      <Input label={words.name} value={name} onChange={setName} />
      <View style={styles.field}>
        <HumText type="body" color={colors.textSecondary}>
          {assetCopy.code}
        </HumText>
        <HumText type="body-large" color={colors.textPrimary}>
          {locationWords.codeLater}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {words.codeNext}
        </HumText>
      </View>
      {types ? (
        <Choice
          label={
            nameplateFieldReview(
              plate,
              "asset_type",
              assetCopy.type,
              typeId ?? "",
              (value) => types.find((row) => row.id === value)?.name ?? value,
            ).label
          }
          value={typeId}
          options={[
            { value: null, label: assetCopy.noType },
            ...flagAddTypes(types).map((t) => ({
              value: t.id as string | null,
              label: t.name,
            })),
          ]}
          onChange={(id) =>
            dispatchPlate({
              kind: "edit",
              key: "asset_type",
              update: (draft) => ({
                ...draft,
                typeId: id ?? "",
                fields: {},
              }),
            })
          }
        />
      ) : null}
      {nameplateFields.map((field) => {
        const key = field === "installed_on" ? undefined : field;
        const label = {
          make: t("mobile.flags.FlagsScreen.AddForm.label.make"),
          model: t("mobile.flags.FlagsScreen.AddForm.label.model"),
          serial_number: t(
            "mobile.flags.FlagsScreen.AddForm.label.serial_number",
          ),
          installed_on: t(
            "mobile.flags.FlagsScreen.AddForm.label.installed_on",
          ),
        }[field];
        const value = plate.draft.nameplate[field];
        const marker = key
          ? nameplateFieldReview(plate, key, label, value, (text) => text)
          : { label };
        return (
          <Input
            key={field}
            label={marker.label}
            help={marker.help}
            highlighted={marker.n !== undefined && marker.n === selected}
            onFocus={() => setSelected(marker.n)}
            value={value}
            onChange={(next) =>
              dispatchPlate({
                kind: "edit",
                ...(key ? { key } : {}),
                update: (draft) => ({
                  ...draft,
                  nameplate: { ...draft.nameplate, [field]: next },
                }),
              })
            }
          />
        );
      })}
      {type?.fields.map((field) => {
        const key: NameplateKey = `field:${field.id}`;
        const value = plate.draft.fields[field.id] ?? "";
        const options =
          field.kind === "boolean"
            ? [
                {
                  id: "true",
                  label: t("mobile.flags.FlagsScreen.AddForm.options.label"),
                },
                {
                  id: "false",
                  label: t("mobile.flags.FlagsScreen.AddForm.options.label.2"),
                },
              ]
            : field.options?.filter((option) => !option.removed);
        const marker = nameplateFieldReview(
          plate,
          key,
          field.name,
          value,
          (text) =>
            options?.find((option) => option.id === text)?.label ?? text,
        );
        const update = (next: string) => {
          setSelected(marker.n);
          dispatchPlate({
            kind: "edit",
            key,
            update: (draft) => ({
              ...draft,
              fields: { ...draft.fields, [field.id]: next },
            }),
          });
        };
        return options ? (
          <Choice
            key={field.id}
            label={marker.label}
            help={marker.help}
            onInspect={() => setSelected(marker.n)}
            value={value}
            options={[
              { value: "", label: assetCopy.none },
              ...options.map((option) => ({
                value: option.id,
                label: option.label,
              })),
            ]}
            onChange={update}
          />
        ) : (
          <Input
            key={field.id}
            label={marker.label}
            help={marker.help}
            highlighted={marker.n !== undefined && marker.n === selected}
            onFocus={() => setSelected(marker.n)}
            value={value}
            onChange={update}
          />
        );
      })}
      <Choice
        label={assetCopy.state}
        value={state}
        options={creatableAssetStates.map((id) => ({
          value: id,
          label: assetStateLabels[id],
        }))}
        onChange={setState}
      />
      <Choice
        label={words.location}
        value={location}
        options={data.places.map((p) => ({
          value: p.id,
          label: [p.code, p.name].filter(Boolean).join(" "),
          sub: p.path,
        }))}
        onChange={(id) => {
          setLocation(id);
          setParent(suggestedParent(flag, id, data.assets));
        }}
      />
      <HumText type="body" color={colors.textSecondary}>
        {words.wherePut(flag.raised_by_name)}
      </HumText>
      <Choice
        label={words.parent}
        value={parent}
        options={[
          { value: null, label: words.parentNone },
          ...parents.map((a) => ({
            value: a.id as string | null,
            label: [a.code, a.name].filter(Boolean).join(" "),
          })),
        ]}
        onChange={setParent}
      />
      {parent ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.parentFromFlag}
        </HumText>
      ) : null}
      {flag.photo_id ? (
        <View style={styles.inline}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.fill}
          >
            {words.keepPhoto}
          </HumText>
          <Switch
            value={keepPhoto}
            onValueChange={setKeepPhoto}
            accessibilityLabel={spokenText(words.keepPhoto)}
            {...switchLook(colors)}
          />
        </View>
      ) : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.addNote}
      </HumText>
      {problem ? (
        <HumText type="body" color={colors.redlineText}>
          {problem}
        </HumText>
      ) : null}
      <PrimaryButton
        label={
          marked ? t("mobile.flags.FlagsScreen.AddForm.label") : words.addAsset
        }
        disabled={pending}
        onPress={add}
      />
      <HumText type="body" color={colors.textSecondary}>
        {words.addFooter(flag.raised_by_name)}
      </HumText>
    </View>
  );
}

function AttachForm({
  data,
  flag,
  types,
  onDone,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  types: readonly AssetType[] | null;
  onDone: () => void;
}) {
  const { colors } = useShell();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const place = data.places.find((p) => p.id === flag.location_id);
  const { here, elsewhere } = attachChoices(
    data.assets,
    flag.location_id,
    query,
  );
  const picked = data.assets.find((a) => a.id === chosen);
  const origins = new Map<string, FlagNode>();
  for (const origin of data.flags) {
    if (origin.added_new && origin.asset_id)
      origins.set(origin.asset_id, origin);
  }
  const row = (a: FlagAssetRef, path?: string) => {
    const origin = origins.get(a.id);
    const type = types?.find((t) => t.id === a.asset_type_id);
    const selected = chosen === a.id;
    const title = [a.code, a.name].filter(Boolean).join(" ");
    const detail = [
      type?.name,
      path,
      origin?.handled_at &&
        words.attachedAssetOrigin(
          origin.raised_by_name,
          when(origin.handled_at, data.timeZone),
        ),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <Press
        key={a.id}
        label={detail ? `${title}, ${detail}` : title}
        state={{ selected }}
        onPress={() => setChosen(a.id)}
        style={[
          styles.row,
          styles.attachSelection,
          { borderColor: selected ? colors.textPrimary : "transparent" },
        ]}
      >
        <View style={styles.fill}>
          <HumText type="body-large" color={colors.textPrimary}>
            {title}
          </HumText>
          {detail ? (
            <HumText type="body" color={colors.textSecondary}>
              {detail}
            </HumText>
          ) : null}
        </View>
        <View style={styles.checkLane}>
          {selected ? (
            <Icon name="check" size={16} color={colors.textPrimary} />
          ) : null}
        </View>
      </Press>
    );
  };
  return (
    <View style={styles.stack}>
      <Input
        label={words.attachSearch(data.siteName)}
        value={query}
        onChange={setQuery}
        search
      />
      {here.length > 0 ? (
        <Group
          title={words.attachHere(
            place?.name ?? "",
            flag.raised_by_name,
            here.length,
          )}
        >
          {here.map((a) => row(a))}
        </Group>
      ) : null}
      {query.trim() !== "" && elsewhere.length > 0 ? (
        <Group title={words.attachElsewhere(data.siteName, elsewhere.length)}>
          {elsewhere.map((a) => {
            const place = data.places.find((p) => p.id === a.location_id);
            return row(
              a,
              place
                ? [place.path, place.name].filter(Boolean).join(" › ")
                : undefined,
            );
          })}
        </Group>
      ) : null}
      {here.length + elsewhere.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.attachNone}
        </HumText>
      ) : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.attachNote}
      </HumText>
      {problem ? (
        <HumText type="body" color={colors.redlineText}>
          {problem}
        </HumText>
      ) : null}
      <PrimaryButton
        label={words.attachTo(picked?.code ?? null)}
        disabled={!chosen}
        onPress={() => {
          if (!chosen) return;
          const result = data.attach(flag.id, chosen);
          if (result.ok) onDone();
          else setProblem(flagProblemText(result.problem));
        }}
      />
    </View>
  );
}

function DismissForm({
  data,
  flag,
  onDone,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  onDone: () => void;
}) {
  const { colors } = useShell();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const reasonProblem = flagReasonProblem(reason);
  return (
    <View style={styles.stack}>
      <HumText type="body" color={colors.textSecondary}>
        {words.dismissBody(flag.raised_by_name)}
      </HumText>
      <Input
        label={words.reason}
        value={reason}
        onChange={setReason}
        multiline
        placeholder={words.reasonPlaceholder}
        error={
          tried && reasonProblem
            ? flagProblemText(`reason_${reasonProblem}`, flag.raised_by_name)
            : null
        }
      />
      <PrimaryButton
        label={words.dismissFlag}
        onPress={() => {
          setTried(true);
          if (reasonProblem) return;
          const result = data.dismiss(flag.id, reason);
          if (result.ok) onDone();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: screenMargin,
    paddingBottom: spacing.sm,
  },
  navButton: { minWidth: 44, minHeight: 44, justifyContent: "center" },
  footerAction: {
    alignSelf: "stretch",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  footerActionText: { fontWeight: "500", textAlign: "center" },
  navTitle: { flex: 1 },
  navTitleCentred: { textAlign: "center" },
  body: { padding: screenMargin, gap: spacing.lg },
  stack: { gap: spacing.md },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
  },
  group: { gap: spacing.sm },
  groupBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  attachSelection: { borderRadius: radius.md, borderWidth: 2 },
  checkLane: { width: 24, alignItems: "center" },
  rowAssetLink: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 22,
    paddingHorizontal: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.status,
  },
  pillLabel: { fontWeight: "600" },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  photo: { width: "100%", height: 200, borderRadius: radius.md },
  sentPhoto: { paddingHorizontal: spacing.md },
  thumb: { width: 72, height: 54, borderRadius: radius.sm },
  field: { gap: spacing.unit },
  input: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    fontSize: 17,
  },
  multiline: { minHeight: 88, textAlignVertical: "top" },
  pickerList: { paddingHorizontal: screenMargin, paddingVertical: spacing.sm },
});
