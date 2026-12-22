import { t } from "@hum/i18n/mobile";
import {
  filterRequests,
  type LabelRef,
  requestDescriptionProblem,
  type SiteRequest,
  siteRequestOf,
  spokenText,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type DeviceStore,
  pruneVerifiedFiles,
  type RefusedChange,
} from "@hum/sync/device";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { Image, ScrollView, StyleSheet, TextInput, View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import { Segments, WideButton } from "../asset-types/ui";
import { noSite } from "../auth/copy.ts";
import { TextButton } from "../auth/ui";
import { PhoneRequesterMessages } from "../comments/Thread";
import { flagCopy } from "../flags/copy.ts";
import { inboxCopy } from "../inbox/copy.ts";
import { RowPill } from "../locations/LocationRow";
import { type Pill, recordPill, stateTag } from "../locations/view.ts";
import { useBack } from "../shell/back-handler.ts";
import { tabLabels } from "../shell/copy.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import {
  barShowsTitle,
  fabSize,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { PhotoCamera } from "../work-orders/Attachments";
import { workOrderCopy } from "../work-orders/copy.ts";
import { deleteFile } from "../work-orders/media-files.ts";
import type { RequestFilterControl } from "./filter.ts";
import { shownLinkedStatus } from "./linked.ts";
import { discardQueuedRequest, type QueuedRequest } from "./offline.ts";
import {
  placeOf,
  type RequestPlace,
  requestLabels,
  requestPlace,
} from "./place.ts";

const words = {
  title: t("mobile.requests.mine.title"),
  empty: t("mobile.requests.mine.empty"),
  thisLabel: t("mobile.requests.mine.thisLabel"),
  unread: t("mobile.requests.mine.unread"),
  labelPaused: t("mobile.requests.mine.labelPaused"),
  labelRefused: t("mobile.requests.mine.labelRefused"),
  edit: t("mobile.requests.mine.edit"),
  description: t("mobile.requests.mine.description"),
  entered: t("mobile.requests.mine.entered"),
  current: t("mobile.requests.mine.current"),
  badText: t("mobile.requests.mine.badText"),
  unavailable: t("mobile.requests.mine.unavailable"),
  photoLimit: (count: number, limit: number) =>
    t("mobile.requests.mine.photoLimit", { count, limit }),
  waiting: t("mobile.requests.mine.waiting"),
  decided: {
    approved: t("mobile.requests.mine.decidedApproved"),
    merged: t("mobile.requests.mine.decidedMerged"),
    rejected: t("mobile.requests.mine.decidedRejected"),
  },
  canClose: t("mobile.requests.mine.canClose"),
  newRequest: t("mobile.requests.mine.newRequest"),
  state: {
    sent: t("mobile.requests.mine.sent"),
    approved: t("mobile.requests.mine.approved"),
    merged: t("mobile.requests.mine.merged"),
    rejected: t("mobile.requests.mine.rejected"),
  },
};

/** The Requests tab's title for a Requester (#857). */
export const myRequestsTitle = words.title;

export function ownRequests(
  store: DeviceStore,
  siteId: string,
  personId: string,
): SiteRequest[] {
  return store
    .confirmedRecords("request")
    .flatMap((row) => {
      const request = siteRequestOf(row.data);
      return row.site_id === siteId &&
        !row.data.deleted_at &&
        request?.created_by === personId
        ? [request]
        : [];
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function belongs(refused: RefusedChange, requestId: string): boolean {
  const { change } = refused;
  return (
    (change.table === "request" && change.record_id === requestId) ||
    (change.table === "media" && change.fields.request_id === requestId)
  );
}

interface SiteRequests {
  siteId: string;
  requests: readonly SiteRequest[];
  unread: ReadonlySet<string>;
  onRead: (requestId: string) => void;
  onRequest: (ref: LabelRef) => void;
  canEdit: boolean;
  /** May read site records here, for a linked status (`shownLinkedStatus`). */
  readsSite: boolean;
  photoLimit: number | null;
  onPhoto: (requestId: string, uri: string) => Promise<string | null>;
}

export type PhoneMyRequests = {
  store: DeviceStore;
  queued: readonly QueuedRequest[];
  onWrite: () => void;
} & (SiteRequests | { siteId: null });

export function MyRequestsEntry({
  unread,
  onOpen,
}: {
  unread: boolean;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={unread ? [words.title, words.unread].join(". ") : words.title}
      onPress={onOpen}
      style={[
        styles.row,
        styles.entry,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: colors.surface,
          borderColor: colors.hairline,
        },
      ]}
    >
      <HumText type="body-large" color={colors.textPrimary} style={styles.fill}>
        {words.title}
      </HumText>
      {unread ? <UnreadDot /> : null}
      <Icon name="chevron-right" color={colors.textMuted} />
    </Press>
  );
}

/** `All | Unread · 2`, on a Requester's Home and My requests. */
export function RequestFilterSegments({
  filter,
}: {
  filter: RequestFilterControl;
}) {
  return (
    <Segments
      label={t("mobile.requests.mine.filterLabel")}
      choices={[
        { value: "all", label: t("mobile.requests.mine.filterAll") },
        {
          value: "unread",
          label: t("mobile.requests.mine.filterUnread", {
            count: filter.unread.size,
          }),
        },
      ]}
      value={filter.value}
      onChange={filter.onChange}
      stackLarge
    />
  );
}

/** My requests as the Requests tab's root (#857), not a page over Home. */
export interface RequestsRoot {
  /** The shell's pinned bar, drawn while the list shows. */
  bar: ReactNode;
  /** The tab's root title, at the top of the list. */
  title: ReactNode;
  /** Room the tab bar and messages take at the bottom. */
  bottom: number;
  /** The request open on the tab, kept by the shell (it drops the wash). */
  opened: string | null;
  onOpened: (id: string | null) => void;
  /** Whether the list has left its top (the extended `Request` FAB condenses). */
  onScrolled?: (scrolled: boolean) => void;
}

export function MyRequests({
  data,
  initial,
  onClose,
  scanFab,
  root,
  ask,
  filter,
}: {
  data: PhoneMyRequests;
  ask?: AskParts | null;
  filter?: RequestFilterControl | undefined;
  /** The request a Today row opened the page on (#861): Back from it leaves. */
  initial?: string;
  /** Leaves the page; a tab root has nothing to leave to. */
  onClose?: () => void;
  scanFab?: ReactNode;
  root?: RequestsRoot;
}) {
  const { colors, platform, fontScale } = useShell();
  const bottom = useBottomInset();
  const { store, queued, siteId } = data;
  const [ownOpened, setOwnOpened] = useState<string | null>(initial ?? null);
  const opened = root ? root.opened : ownOpened;
  const setOpened = root ? root.onOpened : setOwnOpened;
  const labels = siteId === null ? null : requestLabels(store, siteId);
  const rows = [
    ...(data.siteId === null || !labels
      ? []
      : data.requests.map((request) => ({
          kind: "confirmed" as const,
          request,
          source: data,
          time: request.created_at,
          place: requestPlace(labels, request),
        }))),
    ...queued.map((request) => ({
      kind: "queued" as const,
      request,
      time: request.madeAt,
      place:
        request.refusal || request.formerSite || !labels
          ? null
          : placeOf(labels, request.label.id),
    })),
  ].sort((a, b) => b.time.localeCompare(a.time));
  const active = rows.find(({ request }) => request.id === opened);
  const shown = filter
    ? filterRequests(
        rows.map((row) => ({ id: row.request.id, row })),
        filter.value,
        filter.unread,
        opened,
      ).map(({ row }) => row)
    : rows;
  const titleInBody = platform === "ios" || !barShowsTitle(platform, fontScale);
  const leaves = active !== undefined && active.request.id === initial;
  const back = () => (active && !leaves ? setOpened(null) : onClose?.());
  useBack(back, !root || active !== undefined);

  return (
    <View style={[styles.fill, !root && { backgroundColor: colors.canvas }]}>
      {root && !active ? (
        root.bar
      ) : (
        <>
          <ScreenBar
            kind="screen"
            title={
              titleInBody
                ? null
                : active
                  ? (active.place?.name ?? words.thisLabel)
                  : words.title
            }
            back={{
              label:
                active && !leaves
                  ? words.title
                  : siteId === null
                    ? noSite.title
                    : tabLabels.home,
              onPress: back,
            }}
            trailing={ask?.trigger(true)}
          />
          {ask?.strip}
        </>
      )}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={active ? styles.hidden : styles.fill}
        onScroll={
          root?.onScrolled
            ? (e) => root.onScrolled?.(e.nativeEvent.contentOffset.y > 0)
            : undefined
        }
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.body,
          root && styles.rootBody,
          {
            paddingBottom: root
              ? root.bottom + spacing["3xl"]
              : bottom + (scanFab ? fabSize + 2 * spacing.lg : spacing["3xl"]),
          },
        ]}
      >
        {root ? (
          root.title
        ) : titleInBody ? (
          <HumText
            type="title-page"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.listTitle}
          >
            {words.title}
          </HumText>
        ) : null}
        {filter ? (
          <View style={styles.filter}>
            <RequestFilterSegments filter={filter} />
          </View>
        ) : null}
        {shown.length === 0 ? (
          <HumText
            type="body"
            color={colors.textSecondary}
            accessibilityLiveRegion="polite"
          >
            {filter?.value === "unread"
              ? t("mobile.requests.mine.noUnread")
              : words.empty}
          </HumText>
        ) : (
          <LocalList
            rows={shown}
            key={siteId}
            name={words.title}
            text={(row) => [row.request.description, row.place?.name].join(" ")}
          >
            {(visible) =>
              visible.map((row) => (
                <RequestRow
                  key={row.request.id}
                  description={row.request.description}
                  state={row.kind === "confirmed" ? row.request.state : null}
                  place={row.place}
                  sync={
                    row.kind === "queued"
                      ? row.request.sync
                      : store.recordSyncState("request", row.request.id)
                  }
                  unread={
                    row.kind === "confirmed" &&
                    row.source.unread.has(row.request.id)
                  }
                  onOpen={() => {
                    if (row.kind === "confirmed")
                      row.source.onRead(row.request.id);
                    setOpened(row.request.id);
                  }}
                />
              ))
            }
          </LocalList>
        )}
      </ScrollView>
      {active ? (
        <ScrollView
          key={active.request.id}
          style={styles.fill}
          contentContainerStyle={[
            styles.body,
            styles.list,
            { paddingBottom: (root ? root.bottom : bottom) + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {active.kind === "confirmed" ? (
            <RequestPage
              {...active.source}
              request={active.request}
              place={active.place}
            />
          ) : (
            <QueuedRequestPage
              store={store}
              request={active.request}
              place={active.place}
              onDiscard={() => {
                // A photo still being sent stops the discard (#606): the page
                // stays open with the report and its photo.
                if (discardQueuedRequest(store, active.request)) {
                  void pruneVerifiedFiles(store, deleteFile);
                  setOpened(null);
                }
                data.onWrite();
              }}
            />
          )}
        </ScrollView>
      ) : (
        scanFab
      )}
    </View>
  );
}

// Rejected is a neutral decision, so it names its own icon (Inbox's too).
function decisionIcon(state: SiteRequest["state"] | null) {
  return state === "rejected" ? ("ban" as const) : undefined;
}

function decisionPill(state: SiteRequest["state"]): Pill {
  return {
    label: words.state[state],
    tone:
      state === "approved" ? "clear" : state === "rejected" ? "slate" : "focus",
    reason: null,
  };
}

function RequestRow({
  description,
  state,
  place,
  sync,
  unread,
  onOpen,
}: {
  description: string;
  state: SiteRequest["state"] | null;
  place: RequestPlace | null;
  sync: ReturnType<DeviceStore["recordSyncState"]>;
  unread: boolean;
  onOpen: () => void;
}) {
  const { colors, fontScale } = useShell();
  const name = place?.name ?? words.thisLabel;
  const decision = state ? decisionPill(state) : null;
  const status = recordPill(
    sync && sync !== "synced" ? { ...stateTag(sync), reason: null } : null,
  );
  const large = fontScale >= largeTextScale;
  return (
    <Press
      label={[
        name,
        place?.code,
        description,
        decision?.label,
        status.label,
        unread ? words.unread : null,
      ]
        .filter(Boolean)
        .join(". ")}
      onPress={onOpen}
      style={[
        styles.row,
        large && styles.stacked,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={large ? styles.rowText : [styles.fill, styles.rowText]}>
        <View
          style={{
            flexDirection: "row",
            gap: 6,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          {place?.code ? <LabelCode code={place.code} /> : null}
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={{ flexShrink: 1 }}
            lines={{ normal: 2, large: "wrap" }}
          >
            {name}
          </HumText>
        </View>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={{ fontWeight: unread ? "600" : "500" }}
          lines={{ normal: 3, large: "wrap" }}
        >
          {description}
        </HumText>
      </View>
      <View style={[styles.trailing, large && styles.trailingLarge]}>
        {decision ? (
          <View style={styles.decision}>
            {unread ? <UnreadDot /> : null}
            <RowPill pill={decision} icon={decisionIcon(state)} />
          </View>
        ) : null}
        <RowPill pill={status} />
      </View>
    </Press>
  );
}

function QueuedRequestPage({
  store,
  request,
  place,
  onDiscard,
}: {
  store: DeviceStore;
  request: QueuedRequest;
  place: RequestPlace | null;
  onDiscard: () => void;
}) {
  const { colors } = useShell();
  const { copyPaths, refusal, sync } = request;
  const paths =
    copyPaths ??
    store
      .mediaOn("request", request.id)
      .flatMap(({ path }) => (path ? [path] : []));
  const status = recordPill(
    sync === "synced" ? null : { ...stateTag(sync), reason: null },
  );
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {place?.name ?? words.thisLabel}
      </HumText>
      {place?.code ? <LabelCode code={place.code} /> : null}
      <View style={styles.trailingLarge}>
        <RowPill pill={status} />
      </View>
      {refusal ? (
        <HumText type="body" color={colors.textPrimary}>
          {refusal.detail === "request_paused"
            ? words.labelPaused
            : words.labelRefused}
        </HumText>
      ) : null}
      {copyPaths ? (
        <HumText type="body" color={colors.textPrimary}>
          {t(
            copyPaths.length
              ? "mobile.requests.report.photosKept"
              : "mobile.requests.report.wordsKept",
          )}
        </HumText>
      ) : null}
      <HumText selectable type="body" color={colors.textPrimary}>
        {request.description}
      </HumText>
      <View style={styles.photos}>
        {paths.map((path) => (
          <Image
            key={path}
            accessibilityLabel={spokenText(workOrderCopy.aPhoto)}
            source={{ uri: path }}
            style={styles.thumbnail}
          />
        ))}
      </View>
      {refusal || copyPaths ? (
        <WideButton tone="text" label={inboxCopy.discard} onPress={onDiscard} />
      ) : null}
    </View>
  );
}

export function UnreadDot() {
  const { colors } = useShell();
  return (
    <View
      importantForAccessibility="no"
      style={[styles.unreadDot, { backgroundColor: colors.textPrimary }]}
    />
  );
}

function LabelCode({ code }: { code: string }) {
  const { colors } = useShell();
  return (
    <HumText
      type="meta"
      mono
      color={colors.textSecondary}
      ellipsizeMode="middle"
      // Keep the label code readable as a single identifier at any text size.
      lines={{ normal: 1, large: 1 }}
    >
      {code}
    </HumText>
  );
}

function RequestPage({
  store,
  request,
  onRequest,
  canEdit,
  readsSite,
  siteId,
  photoLimit,
  onWrite,
  onPhoto,
  place,
}: Pick<
  SiteRequests & PhoneMyRequests,
  | "store"
  | "onRequest"
  | "canEdit"
  | "readsSite"
  | "siteId"
  | "photoLimit"
  | "onWrite"
  | "onPhoto"
> & {
  request: SiteRequest;
  place: RequestPlace | null;
}) {
  const { colors } = useShell();
  const [edit, setEdit] = useState<{ id?: string; text: string } | null>(null);
  const [editingPhotos, setEditingPhotos] = useState<Set<string> | null>(null);
  const [camera, setCamera] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mayEdit = canEdit && request.state === "sent";
  const shell = useShellStatus();
  // The same decision as the Today row: hidden offline or after a failed refresh.
  const status = shownLinkedStatus(store, request, {
    fresh: shell.connection === "online" && !shell.syncError,
    readsSite,
    siteId,
  });
  const refused = store
    .notApplied()
    .filter((entry) => belongs(entry, request.id))
    .reverse();
  const files = store.mediaOn("request", request.id);
  const used = store
    .confirmedRecords("media")
    .filter(
      ({ data }) =>
        data.request_id === request.id && !data.deleted_at && !data.purged_at,
    ).length;
  const photos = refused.filter(
    ({ change, detail }) =>
      change.table === "media" &&
      detail === "request_too_many_photos" &&
      files.some(({ id, path }) => id === change.record_id && path),
  );
  const photoIds = new Set(photos.map(({ change }) => change.change_id));
  const mayCorrectPhotos = mayEdit && photoLimit !== null;
  const pending = store
    .outbox()
    .filter(
      ({ state, change }) =>
        state !== "sent" &&
        change.resends &&
        ((change.table === "request" && change.record_id === request.id) ||
          (change.table === "media" &&
            change.fields.request_id === request.id)),
    );
  const discard = (id: string, pendingId?: string) => {
    if (pendingId && !store.withdraw(pendingId)) return;
    store.discard(id);
    setNotice(inboxCopy.discardedKept);
    onWrite();
  };
  const palette = {
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
  };
  const label = request.asset_id
    ? { kind: "asset" as const, id: request.asset_id }
    : { kind: "location" as const, id: request.location_id };

  return (
    <View style={styles.list}>
      {notice ? (
        <HumText
          accessibilityLiveRegion="polite"
          type="body"
          color={colors.textPrimary}
        >
          {notice}
        </HumText>
      ) : null}
      {pending.map(({ change }) => (
        <View key={change.change_id} style={[styles.card, palette]}>
          <HumText type="body" color={colors.textPrimary}>
            {words.waiting}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {words.canClose}
          </HumText>
          {typeof change.fields.description === "string" ? (
            <HumText selectable type="body" color={colors.textPrimary}>
              {change.fields.description}
            </HumText>
          ) : null}
          {change.resends ? (
            <WideButton
              tone="text"
              label={inboxCopy.discard}
              onPress={() =>
                discard(change.resends as string, change.change_id)
              }
            />
          ) : null}
        </View>
      ))}
      {refused
        .filter(
          ({ change }) => !mayCorrectPhotos || !photoIds.has(change.change_id),
        )
        .map(({ change, detail }) => (
          <View key={change.change_id} style={[styles.card, palette]}>
            <HumText type="meta" color={colors.textPrimary}>
              {inboxCopy.needsReview}
            </HumText>
            <HumText type="body" color={colors.textPrimary}>
              {request.state === "sent"
                ? detail === "request_description_invalid"
                  ? words.badText
                  : words.unavailable
                : words.decided[request.state]}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {words.entered}
            </HumText>
            <HumText selectable type="body" color={colors.textPrimary}>
              {typeof change.fields.description === "string"
                ? change.fields.description
                : workOrderCopy.aPhoto}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {words.current}
            </HumText>
            <HumText selectable type="body" color={colors.textPrimary}>
              {request.description}
            </HumText>
            {mayEdit &&
            detail === "request_description_invalid" &&
            typeof change.fields.description === "string" ? (
              <WideButton
                tone="primary"
                label={inboxCopy.correctAndResend}
                onPress={() =>
                  setEdit({
                    id: change.change_id,
                    text: String(change.fields.description),
                  })
                }
              />
            ) : null}
            <WideButton
              tone="text"
              label={inboxCopy.discard}
              onPress={() => discard(change.change_id)}
            />
          </View>
        ))}
      {mayCorrectPhotos && photos.length > 0 ? (
        <View style={[styles.card, palette]}>
          <HumText type="meta" color={colors.textPrimary}>
            {inboxCopy.needsReview}
          </HumText>
          <HumText type="body" color={colors.textPrimary}>
            {words.photoLimit(
              used + (editingPhotos?.size ?? photos.length),
              photoLimit,
            )}
          </HumText>
          {editingPhotos ? (
            <>
              <View style={styles.photos}>
                {photos
                  .filter(({ change }) => editingPhotos.has(change.change_id))
                  .map(({ change }) => {
                    const file = files.find(
                      ({ id }) => id === change.record_id,
                    );
                    return (
                      <View key={change.change_id}>
                        <Image
                          accessibilityLabel={spokenText(workOrderCopy.aPhoto)}
                          source={{ uri: file?.path ?? "" }}
                          style={styles.thumbnail}
                        />
                        <TextButton
                          align="start"
                          label={flagCopy.removePhoto}
                          onPress={() =>
                            setEditingPhotos(
                              new Set(
                                [...editingPhotos].filter(
                                  (id) => id !== change.change_id,
                                ),
                              ),
                            )
                          }
                        />
                      </View>
                    );
                  })}
              </View>
              <WideButton
                disabled={used + editingPhotos.size > photoLimit}
                tone="primary"
                label={
                  editingPhotos.size
                    ? inboxCopy.correctAndResend
                    : inboxCopy.discard
                }
                onPress={() => {
                  for (const { change } of photos)
                    if (editingPhotos.has(change.change_id))
                      store.resend(change.change_id, {});
                    else store.discard(change.change_id);
                  if (editingPhotos.size === 0)
                    setNotice(inboxCopy.discardedKept);
                  setEditingPhotos(null);
                  onWrite();
                }}
              />
              <TextButton
                align="start"
                label={workOrderCopy.cancel}
                onPress={() => setEditingPhotos(null)}
              />
            </>
          ) : (
            <>
              <WideButton
                tone="primary"
                label={inboxCopy.correctAndResend}
                onPress={() => setEditingPhotos(new Set(photoIds))}
              />
              <WideButton
                tone="text"
                label={inboxCopy.discard}
                onPress={() => {
                  for (const { change } of photos)
                    store.discard(change.change_id);
                  setNotice(inboxCopy.discardedKept);
                  onWrite();
                }}
              />
            </>
          )}
        </View>
      ) : null}
      {edit && mayEdit ? (
        <View style={[styles.card, palette]}>
          <TextInput
            accessibilityLabel={spokenText(words.description)}
            multiline
            value={edit.text}
            onChangeText={(text) => setEdit({ ...edit, text })}
            style={[
              styles.input,
              { color: colors.textPrimary, borderColor: colors.hairline },
            ]}
          />
          {requestDescriptionProblem(edit.text) === null ? (
            <WideButton
              tone="primary"
              label={edit.id ? inboxCopy.correctAndResend : words.edit}
              onPress={() => {
                const fields = { description: edit.text.trim() };
                if (edit.id) store.resend(edit.id, fields);
                else store.update("request", request.id, fields);
                setEdit(null);
                onWrite();
              }}
            />
          ) : null}
          <TextButton
            align="start"
            label={workOrderCopy.cancel}
            onPress={() => setEdit(null)}
          />
        </View>
      ) : null}
      <View style={[styles.card, palette]}>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {place?.name ?? words.thisLabel}
        </HumText>
        {place?.code ? <LabelCode code={place.code} /> : null}
        <View style={styles.trailingLarge}>
          <RowPill
            pill={decisionPill(request.state)}
            icon={decisionIcon(request.state)}
          />
        </View>
        {status ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.requests.mine.linkedStatus", {
              status: workOrderStatusLabels[status],
            })}
          </HumText>
        ) : null}
        <HumText selectable type="body" color={colors.textPrimary}>
          {request.description}
        </HumText>
        {request.reject_reason ? (
          <HumText type="body" color={colors.textSecondary}>
            {request.reject_reason}
          </HumText>
        ) : null}
        {mayEdit && !edit ? (
          <>
            <TextButton
              align="start"
              label={words.edit}
              onPress={() => setEdit({ text: request.description })}
            />
            <TextButton
              align="start"
              label={workOrderCopy.takePhoto}
              onPress={() => setCamera(true)}
            />
          </>
        ) : request.state !== "sent" ? (
          <TextButton
            align="start"
            label={words.newRequest}
            onPress={() => onRequest(label)}
          />
        ) : null}
      </View>
      <PhoneRequesterMessages record={{ table: "request", id: request.id }} />
      {camera ? (
        <PhotoCamera
          onClose={() => setCamera(false)}
          onTaken={(uri) => {
            setCamera(false);
            void onPhoto(request.id, uri).then(setNotice);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: "none" },
  body: { paddingHorizontal: screenMargin, paddingTop: spacing.lg },
  listTitle: { marginBottom: spacing.md },
  filter: { marginBottom: spacing.md },
  rootBody: { paddingTop: 0 },
  row: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  entry: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  rowText: { gap: spacing.unit },
  decision: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  unreadDot: { width: 6, height: 6, borderRadius: radius.pill },
  stacked: { alignItems: "stretch", flexDirection: "column" },
  trailing: { alignItems: "flex-end", flexShrink: 1, gap: spacing.unit },
  trailingLarge: { alignItems: "flex-start" },
  list: { gap: spacing.md },
  card: {
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  input: {
    minHeight: 96,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  thumbnail: { width: 96, height: 96, borderRadius: radius.sm },
});
