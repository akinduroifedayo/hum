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
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import { CameraView, useCameraPermissions } from "expo-camera";
import { NotificationFeedbackType, notificationAsync } from "expo-haptics";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  FlatList,
  Image,
  Keyboard,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { InfoRow, OptionSheet, PickRow, Section, Tag } from "../asset-types/ui";
import { assetCopy } from "../assets/copy.ts";
import { NameplatePanel, nameplateFieldReview } from "../assets/NameplatePanel";
import { type PlateForm, plateReducer } from "../assets/nameplate.ts";
import type { NameplateApi } from "../assets/nameplate-api.ts";
import {
  ChoiceField,
  Field,
  FieldFrame,
  FieldGroup,
  PlainField,
  PrimaryButton,
  SearchField,
  TextButton,
  useBackground,
} from "../auth/ui";
import type { PhoneLabelOutcome, PhoneScan } from "../labels/lookup.ts";
import { ScanScreen } from "../labels/ScanScreen";
import { locations as locationWords } from "../locations/copy.ts";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { ActionRow } from "../people/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { useBack } from "../shell/back-handler.ts";
import {
  FullScreenTask,
  Screen,
  SheetInsets,
  useBottomInset,
  useTopInset,
} from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useFormChanged, useLeaveForm } from "../sites/leave-form.ts";
import { BarIcon, PageTitle, ScreenBar } from "../sites/ui";
import {
  CardCell,
  ListRow,
  Notice,
  Panel,
  PanelRow,
} from "../work-orders/blocks";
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
  const { platform, reduceMotion } = useShell();
  const ios = platform === "ios";
  const ground = useBackground();
  const topInset = useTopInset();
  const [history, setHistory] = useState<Step[]>(() => initial(open));
  const step = history.at(-1) as Step;
  const go = (next: Step) => setHistory([...history, next]);
  const back = () =>
    history.length > 1 ? setHistory(history.slice(0, -1)) : onClose();
  const replace = (next: Step) => setHistory([...history.slice(0, -1), next]);
  const [changed, setChanged] = useState(false);
  const leaveForm = useLeaveForm(changed, null);
  const leave = () => leaveForm(back);
  useBack(leave);
  const flagById = (id: string) => data.flags.find((f) => f.id === id);

  const form = step.kind === "form" ? step : null;
  // Keep the prior page mounted under Edit so it keeps its own presentation.
  const page = form ? history.at(-2) : step;
  // Every other step has its name on the page: it can be a whole sentence.
  const title =
    page?.kind === "list"
      ? page.list === "handle"
        ? words.toHandle
        : words.yours
      : null;

  let body: ReactNode = null;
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
          onHandle={(kind) => go({ kind, id: flag.id })}
        />
      ) : null;
      break;
    }
    case "add": {
      const flag = flagById(page.id);
      body = flag ? (
        <AddForm
          data={data}
          flag={flag}
          types={types}
          onChanged={setChanged}
          onDone={back}
        />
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
        <DismissForm
          data={data}
          flag={flag}
          onChanged={setChanged}
          onDone={back}
        />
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
      onRequestClose={leave}
    >
      <View style={[styles.fill, { backgroundColor: ground }]}>
        <KeyboardRoom enabled={ios}>
          <SheetInsets top={ios ? spacing.sm : topInset}>
            <ScreenBar
              kind="sheet"
              title={title}
              leading={
                <BarIcon
                  label={history.length > 1 ? words.back : words.close}
                  icon={history.length > 1 ? "chevron-left" : "close"}
                  onPress={leave}
                />
              }
            />
            {body}
          </SheetInsets>
        </KeyboardRoom>
        {formSheet}
      </View>
    </Modal>
  );
}

/** One step's page under the bar, over its own pinned actions. */
function StepPage({
  bar = null,
  children,
}: {
  bar?: ReactNode;
  children: ReactNode;
}) {
  const bottomInset = useBottomInset();
  return (
    <PinnedBarScope bar={bar ? <PinnedActionBar>{bar}</PinnedActionBar> : null}>
      {(clearance) => (
        <ScrollView
          style={styles.fill}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: clearance ?? bottomInset + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      )}
    </PinnedBarScope>
  );
}

/** Why a save didn't happen, over its button so it is never off the screen. */
function SaveProblem({ text }: { text: string | null }) {
  const { colors } = useShell();
  return text ? (
    <HumText
      type="body"
      color={colors.redlineText}
      accessibilityLiveRegion="polite"
    >
      {text}
    </HumText>
  ) : null;
}

/** Quiet words on a flag's page and forms. */
function Quiet({ children }: { children: string }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textSecondary}>
      {children}
    </HumText>
  );
}

function Status({ flag }: { flag: FlagNode }) {
  return (
    <Tag label={words.status[flag.status]} icon={STATUS_ICON[flag.status]} />
  );
}

function SyncMark({ flag }: { flag: FlagNode }) {
  return flag.sync === "synced" ? null : <RowPill pill={stateTag(flag.sync)} />;
}

/** Why a flag was dismissed, in the person's words, or who withdrew it. */
function reasonOf(flag: FlagNode): string {
  return flag.withdrawn
    ? words.withdrawnBy(flag.handled_by_name ?? "")
    : `“${flag.reason ?? ""}”`;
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
  const { colors, type } = useShell();
  const place = (id: string) =>
    data.places.find((p) => p.id === id)?.name ?? "";
  const row = (flag: FlagNode) => {
    const linked =
      list === "yours" && flag.status === "added"
        ? data.assets.find((asset) => asset.id === flag.asset_id)
        : undefined;
    const raised = when(flag.raised_at, data.timeZone);
    const line =
      list === "handle"
        ? words.handlerLine(
            place(flag.location_id),
            flag.raised_by_name,
            raised,
          )
        : words.rowLine(place(flag.location_id), raised);
    const reason = flag.status === "dismissed" ? reasonOf(flag) : null;
    return (
      <View key={flag.id}>
        <ListRow
          title={flag.name}
          titleLines="wrap"
          under={
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {line}
            </HumText>
          }
          state={<Status flag={flag} />}
          label={[
            flag.name,
            line,
            words.status[flag.status],
            reason,
            flag.sync === "synced" ? null : stateTag(flag.sync).label,
          ]
            .filter(Boolean)
            .join(", ")}
          onPress={() => onOpen(flag.id)}
        >
          {reason ? (
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {reason}
            </HumText>
          ) : null}
          <SyncMark flag={flag} />
        </ListRow>
        {linked ? <AddedAssetLink asset={linked} onOpen={onOpenAsset} /> : null}
      </View>
    );
  };
  if (list === "yours") {
    const { waiting, handled } = yourFlags(data.flags, data.personId);
    if (waiting.length + handled.length === 0)
      return (
        <StepPage>
          <Quiet>{words.emptyYours}</Quiet>
        </StepPage>
      );
    return (
      <StepPage>
        <Section flush title={words.waitingGroup(waiting.length)}>
          {(waiting as FlagNode[]).map(row)}
        </Section>
        <Section flush title={words.handledGroup(handled.length)}>
          {(handled as FlagNode[]).map(row)}
        </Section>
      </StepPage>
    );
  }
  const ordered = [...data.flags].sort((a, b) =>
    b.raised_at.localeCompare(a.raised_at),
  );
  const waiting = ordered.filter((flag) => flag.status === "waiting");
  const handled = all
    ? ordered.filter((flag) => flag.status !== "waiting")
    : [];
  // All done (#822): the quiet line under the bar; Show added and dismissed
  // flags is this screen's own row in a card under it, never a button or a
  // text link.
  if (waiting.length + handled.length === 0)
    return (
      <StepPage>
        <QuietLine text={words.emptyTitle} spaceAbove={screenMargin} />
        {all ? null : (
          <Section flush>
            <InfoRow label={words.showHandled} onPress={onToggleAll} />
          </Section>
        )}
      </StepPage>
    );
  return (
    <StepPage>
      <Section flush title={words.waitingGroup(waiting.length)}>
        {waiting.map(row)}
      </Section>
      {all ? (
        <Section flush title={words.handledGroup(handled.length)}>
          {handled.map(row)}
        </Section>
      ) : null}
      <TextButton
        label={all ? words.showWaiting : words.showHandled}
        onPress={onToggleAll}
        align="start"
      />
    </StepPage>
  );
}

function AddedAssetLink({
  asset,
  onOpen,
}: {
  asset: FlagAssetRef;
  onOpen: (id: string) => void;
}) {
  const { colors, platform, type } = useShell();
  const label = words.addedAs(
    [asset.code, asset.name].filter(Boolean).join(" "),
  );
  return (
    <Press
      label={label}
      role="link"
      onPress={() => onOpen(asset.id)}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={[styles.link, { minHeight: phoneSizes.fact.tappable[platform] }]}
    >
      <HumText
        type="body-large"
        text={type.fact}
        color={colors.link}
        style={styles.fill}
      >
        {label}
      </HumText>
      <Icon name="chevron-right" size={iconSize.compact} color={colors.link} />
    </Press>
  );
}

function FlagDetail({
  data,
  flag,
  onEdit,
  onOpenAsset,
  onHandle,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  onEdit: () => void;
  onOpenAsset: (id: string) => void;
  onHandle: (kind: "add" | "attach" | "dismiss") => void;
}) {
  const { colors } = useShell();
  const place = data.places.find((p) => p.id === flag.location_id);
  const near = data.assets.find((a) => a.id === flag.near_asset_id);
  const linked = data.assets.find((a) => a.id === flag.asset_id);
  const photo = flag.photo_id ? data.photoOf(flag.photo_id) : null;
  const mine = flag.raised_by === data.personId;
  const image = photo ? { uri: `data:image/jpeg;base64,${photo}` } : null;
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
  const mayAct = data.mayHandle && mayHandleFlag(flag) && !refusal;
  return (
    <StepPage
      bar={
        mayAct ? (
          <>
            <PrimaryButton
              label={words.addFromFlag}
              onPress={() => onHandle("add")}
            />
            <ActionButton
              tone="secondary"
              label={words.attach}
              onPress={() => onHandle("attach")}
            />
            <ActionButton
              tone="secondary"
              label={words.dismissWithReason}
              onPress={() => onHandle("dismiss")}
            />
          </>
        ) : null
      }
    >
      {refusal ? (
        <View accessibilityRole="alert">
          <Notice
            icon="alert"
            color={colors.redlineText}
            chip={words.needsReview}
            title={words.refusedTitle}
            body={
              refusal.reason === "not_allowed"
                ? words.refusedNotAllowed
                : words.refusedBody(
                    flag.handled_by_name ?? "",
                    words.refusedWhat(flag.status),
                    flag.handled_at ? when(flag.handled_at, data.timeZone) : "",
                  )
            }
            action={
              <View style={styles.refusal}>
                {refusedAsset ? (
                  <Fact
                    value={[refusedAsset.code, refusedAsset.name]
                      .filter(Boolean)
                      .join(" ")}
                    sub={words.refusedAssetStays}
                  />
                ) : null}
                {refusedAsset &&
                flag.status === "dismissed" &&
                !flag.withdrawn ? (
                  <PrimaryButton
                    label={words.attachThis(refusedAsset.code)}
                    onPress={() =>
                      data.attachAfterRefusal(flag, refusedAsset.id)
                    }
                  />
                ) : null}
                <TextButton
                  label={words.leaveIt}
                  onPress={() => data.leave(flag)}
                />
              </View>
            }
          />
        </View>
      ) : null}
      <View style={styles.name}>
        <PageTitle>{flag.name}</PageTitle>
        <View style={styles.states}>
          <Status flag={flag} />
          <SyncMark flag={flag} />
        </View>
      </View>
      {image && !mine ? (
        <Image
          source={image}
          style={styles.photo}
          accessibilityLabel={spokenText(words.photoAlt(flag.name))}
        />
      ) : null}
      <Quiet>
        {mine
          ? words.youFlagged(when(flag.raised_at, data.timeZone))
          : words.handlerLine(
              place?.name ?? "",
              flag.raised_by_name,
              when(flag.raised_at, data.timeZone),
            )}
      </Quiet>
      {flag.status === "added" && linked ? (
        <Panel>
          <AddedAssetLink asset={linked} onOpen={onOpenAsset} />
        </Panel>
      ) : null}
      {flag.status === "dismissed" ? (
        <Panel>
          <PanelRow>
            <Fact
              label={words.whyDismissed}
              value={reasonOf(flag)}
              sub={[
                flag.handled_by_name,
                flag.handled_role,
                flag.handled_at ? when(flag.handled_at, data.timeZone) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          </PanelRow>
        </Panel>
      ) : null}
      <Section
        flush
        title={
          mine ? words.whatYouSent : words.whatRaiserSent(flag.raised_by_name)
        }
      >
        <PanelRow>
          <Fact
            label={words.location}
            value={place?.name ?? ""}
            sub={place?.path}
          />
        </PanelRow>
        {near ? (
          <PanelRow>
            <Fact
              label={words.nearDetail}
              value={[near.code, near.name].filter(Boolean).join(" ")}
            />
          </PanelRow>
        ) : null}
        {image && mine ? (
          <PanelRow>
            <Image
              source={image}
              style={[styles.photo, styles.sentPhoto]}
              accessibilityLabel={spokenText(words.photoAlt(flag.name))}
            />
          </PanelRow>
        ) : null}
        {flag.note ? (
          <PanelRow>
            <Fact label={words.noteDetail} value={flag.note} />
          </PanelRow>
        ) : null}
      </Section>
      {flag.status === "dismissed" ? <Quiet>{words.kept}</Quiet> : null}
      {mayChangeFlag(flag, data.personId) ? (
        <Section flush foot={words.changeHint}>
          <ActionRow icon="pencil" label={words.editFlag} onPress={onEdit} />
          <ActionRow
            icon="history"
            label={words.withdrawFlag}
            onPress={withdraw}
          />
        </Section>
      ) : null}
    </StepPage>
  );
}

/** What was sent, its name over it: a person's own words can be long. */
function Fact({
  label,
  value,
  sub,
}: {
  label?: string;
  value: string;
  sub?: string;
}) {
  const { colors, type } = useShell();
  return (
    <View accessible style={styles.fill}>
      {label ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {label}
        </HumText>
      ) : null}
      <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
        {value}
      </HumText>
      {sub ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {sub}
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
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  return (
    <>
      <ChoiceField
        label={label}
        value={chosen?.label ?? ""}
        help={[chosen?.sub, help].filter(Boolean).join("\n") || undefined}
        onPress={() => {
          onInspect?.();
          Keyboard.dismiss();
          setOpen(true);
        }}
      />
      {open ? (
        <OptionSheet
          title={label}
          options={options.map((o) => ({
            id: o.value ?? "",
            label: o.label,
            detail: o.sub,
          }))}
          selected={value ?? ""}
          onPick={(id) => {
            setOpen(false);
            const picked = options.find((o) => (o.value ?? "") === id);
            if (picked) onChange(picked.value);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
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
  const { colors, platform, reduceMotion } = useShell();
  const ios = platform === "ios";
  const ground = useBackground();
  const topInset = useTopInset();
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
  const [openedAt] = useState({ name, location, near, note });
  const changed =
    name !== openedAt.name ||
    location !== openedAt.location ||
    near !== openedAt.near ||
    note !== openedAt.note ||
    photo !== undefined;
  const leaveForm = useLeaveForm(changed, editing?.name ?? null);
  const cancel = () => leaveForm(onCancel);
  useBack(cancel);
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
    <FieldGroup>
      <Quiet>
        {editing ? words.editIntro : words.formIntro(data.siteName)}
      </Quiet>
      <Field
        label={words.name}
        help={words.nameHelp}
        error={
          tried && nameProblem
            ? flagProblemText(`name_${nameProblem}`)
            : undefined
        }
        value={name}
        onChangeText={setName}
        wraps="always"
      />
      <View style={styles.location}>
        <ChoiceField
          label={words.location}
          value={place?.name ?? words.whereIsIt}
          help={place ? whereLine(place, data.siteName) : undefined}
          onPress={() => {
            Keyboard.dismiss();
            setPickingLocation(true);
          }}
        />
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
      </View>
      {nearAsset ? (
        <Choice
          label={words.near}
          help={words.nearFooter(nearAsset.name)}
          value={near}
          options={[
            { value: null, label: words.nearNone },
            {
              value: nearAsset.id,
              label: [nearAsset.code, nearAsset.name].filter(Boolean).join(" "),
            },
          ]}
          onChange={setNear}
        />
      ) : null}
      <FieldFrame label={words.photo} named={false}>
        {shownPhoto ? (
          <View style={styles.photoField}>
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
      </FieldFrame>
      <Field label={words.note} value={note} onChangeText={setNote} multiline />
      <Quiet>{words.footnote}</Quiet>
    </FieldGroup>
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
      onRequestClose={cancel}
    >
      <View
        accessibilityViewIsModal
        style={[styles.fill, { backgroundColor: ground }]}
      >
        <KeyboardRoom enabled={ios}>
          <SheetInsets top={ios ? spacing.sm : topInset}>
            <ScreenBar
              kind="sheet"
              title={editing ? words.editTitle : words.formTitle}
              dismiss={{
                cancel: words.cancel,
                close: words.close,
                onPress: cancel,
              }}
            />
            <StepPage
              bar={
                <>
                  <SaveProblem text={problem} />
                  <PrimaryButton
                    label={editing ? words.saveChanges : words.submit}
                    onPress={save}
                  />
                </>
              }
            >
              {fields}
            </StepPage>
          </SheetInsets>
          {overlays}
        </KeyboardRoom>
      </View>
    </Modal>
  );
}

/** What tells two places of the same name apart: the code, then where it is. */
function whereLine(place: FlagPlace, siteName: string) {
  return [place.code, place.path || siteName].filter(Boolean).join(" · ");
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
  const { platform, reduceMotion } = useShell();
  const ios = platform === "ios";
  const ground = useBackground();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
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
        <SheetInsets top={ios ? spacing.sm : topInset}>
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
              <PinnedActionBar>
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
                contentContainerStyle={{
                  padding: screenMargin,
                  paddingBottom: clearance ?? bottomInset + spacing["3xl"],
                }}
                data={places}
                keyExtractor={(place) => place.id}
                renderItem={({ item: place, index }) => {
                  const where = whereLine(place, siteName);
                  return (
                    <CardCell
                      first={index === 0}
                      last={index === places.length - 1}
                    >
                      <PickRow
                        label={`${place.name}, ${where}`}
                        title={place.name}
                        detail={where}
                        chosen={place.id === selected}
                        onPress={() => setSelected(place.id)}
                      />
                    </CardCell>
                  );
                }}
              />
            )}
          </PinnedBarScope>
        </SheetInsets>
      </View>
    </Modal>
  );
}

function AddForm({
  data,
  flag,
  types,
  onChanged,
  onDone,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  types: readonly AssetType[] | null;
  onChanged: (changed: boolean) => void;
  onDone: () => void;
}) {
  const { colors, type: text } = useShell();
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
  const [openedAt] = useState({
    name,
    draft: plate.draft,
    location,
    parent,
    keepPhoto,
  });
  useFormChanged(
    name !== openedAt.name ||
      JSON.stringify(plate.draft) !== JSON.stringify(openedAt.draft) ||
      state !== "in_service" ||
      location !== openedAt.location ||
      parent !== openedAt.parent ||
      keepPhoto !== openedAt.keepPhoto,
    onChanged,
  );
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
    <StepPage
      bar={
        <>
          <SaveProblem text={problem} />
          <PrimaryButton
            label={
              marked
                ? t("mobile.flags.FlagsScreen.AddForm.label")
                : words.addAsset
            }
            disabled={pending}
            onPress={add}
          />
        </>
      }
    >
      <PageTitle>{words.addFromFlag}</PageTitle>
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
      <Quiet>
        {words.addSummary(
          flag.note,
          flag.raised_by_name,
          when(flag.raised_at, data.timeZone),
        )}
      </Quiet>
      <FieldGroup>
        <Field
          label={words.name}
          value={name}
          onChangeText={setName}
          wraps="always"
        />
        <PlainField
          label={assetCopy.code}
          value={locationWords.codeLater}
          help={words.codeNext}
        />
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
            <Field
              key={field}
              label={marker.label}
              help={marker.help}
              highlighted={marker.n !== undefined && marker.n === selected}
              onFocus={() => setSelected(marker.n)}
              value={value}
              onChangeText={(next) =>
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
                    label: t(
                      "mobile.flags.FlagsScreen.AddForm.options.label.2",
                    ),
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
            <Field
              key={field.id}
              label={marker.label}
              help={marker.help}
              highlighted={marker.n !== undefined && marker.n === selected}
              onFocus={() => setSelected(marker.n)}
              value={value}
              onChangeText={update}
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
          help={words.wherePut(flag.raised_by_name)}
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
        <Choice
          label={words.parent}
          help={parent ? words.parentFromFlag : undefined}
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
        {flag.photo_id ? (
          <Panel>
            <PanelRow>
              <HumText
                type="body-large"
                text={text.fact}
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
            </PanelRow>
          </Panel>
        ) : null}
      </FieldGroup>
      <Quiet>{words.addNote}</Quiet>
      <Quiet>{words.addFooter(flag.raised_by_name)}</Quiet>
    </StepPage>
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
      <PickRow
        key={a.id}
        label={[a.name, [a.code, detail].filter(Boolean).join(" · ")]
          .filter(Boolean)
          .join(", ")}
        title={a.name}
        code={a.code ?? undefined}
        detail={detail || undefined}
        chosen={chosen === a.id}
        onPress={() => setChosen(a.id)}
      />
    );
  };
  const search = words.attachSearch(data.siteName);
  return (
    <StepPage
      bar={
        <>
          <SaveProblem text={problem} />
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
        </>
      }
    >
      <PageTitle>{words.attach}</PageTitle>
      <FieldFrame label={search}>
        <SearchField
          label={search}
          placeholder={t("mobile.option.find")}
          value={query}
          onChangeText={setQuery}
        />
      </FieldFrame>
      {here.length > 0 ? (
        <Section
          flush
          title={words.attachHere(
            place?.name ?? "",
            flag.raised_by_name,
            here.length,
          )}
        >
          {here.map((a) => row(a))}
        </Section>
      ) : null}
      {query.trim() !== "" && elsewhere.length > 0 ? (
        <Section
          flush
          title={words.attachElsewhere(data.siteName, elsewhere.length)}
        >
          {elsewhere.map((a) => {
            const place = data.places.find((p) => p.id === a.location_id);
            return row(
              a,
              place
                ? [place.path, place.name].filter(Boolean).join(" › ")
                : undefined,
            );
          })}
        </Section>
      ) : null}
      {here.length + elsewhere.length === 0 ? (
        <Quiet>{words.attachNone}</Quiet>
      ) : null}
      <Quiet>{words.attachNote}</Quiet>
    </StepPage>
  );
}

function DismissForm({
  data,
  flag,
  onChanged,
  onDone,
}: {
  data: PhoneFlags;
  flag: FlagNode;
  onChanged: (changed: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  useFormChanged(reason !== "", onChanged);
  const [tried, setTried] = useState(false);
  const reasonProblem = flagReasonProblem(reason);
  return (
    <StepPage
      bar={
        <PrimaryButton
          label={words.dismissFlag}
          onPress={() => {
            setTried(true);
            if (reasonProblem) return;
            const result = data.dismiss(flag.id, reason);
            if (result.ok) onDone();
          }}
        />
      }
    >
      <PageTitle>{words.dismissTitle}</PageTitle>
      <Quiet>{words.dismissBody(flag.raised_by_name)}</Quiet>
      <Field
        label={words.reason}
        value={reason}
        onChangeText={setReason}
        multiline
        placeholder={words.reasonPlaceholder}
        error={
          tried && reasonProblem
            ? flagProblemText(`reason_${reasonProblem}`, flag.raised_by_name)
            : undefined
        }
      />
    </StepPage>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: screenMargin, gap: spacing.lg },
  name: { gap: spacing.sm },
  states: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.unit,
  },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  refusal: { gap: spacing.sm, paddingTop: spacing.md },
  photo: { width: "100%", height: 200, borderRadius: phoneSizes.card.radius },
  sentPhoto: { flex: 1, borderRadius: radius.md },
  thumb: { width: 72, height: 54, borderRadius: radius.sm },
  photoField: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  location: { gap: spacing.unit },
});
