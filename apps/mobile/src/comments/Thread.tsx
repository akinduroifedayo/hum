import { t } from "@hum/i18n/mobile";
import {
  type CommentMention,
  type CommentRecordRef,
  type CommentRow,
  type CommentTarget,
  type CommentView,
  type CommentViewer,
  can,
  commentMentionQuery,
  commentProblem,
  commentRowOf,
  commentThread,
  commentVersionRowOf,
  mayComment,
  mayMessageRequester,
  mayPlayRecording,
  mentionable,
  mentionSegments,
  moveCommentMentions,
  roleName,
  siteClock,
  siteCrewOf,
  siteGuestPersonOf,
  sitePersonOf,
  siteRequestOf,
  spokenText,
  trimCommentDraft,
} from "@hum/session";
import type { DeviceStore, MediaItem } from "@hum/sync/device";
import {
  nativeFontFamilies,
  nativeTextStyle,
  nextPhoneSizes,
  nextPhoneType,
  radius,
  spacing,
} from "@hum/tokens";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Alert, Image, StyleSheet, TextInput, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import {
  DetentSheet,
  type DetentSheetHandle,
  SheetScrollView,
} from "../shell/DetentSheet";
import { sheetDrafts } from "../shell/detent-sheet.ts";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { Attachments, PhotoCamera } from "../work-orders/Attachments";
import { workOrderCopy } from "../work-orders/copy.ts";
import type { AttachResult } from "../work-orders/media.ts";
import { Panel, PanelRow } from "../work-orders/next/kit";
import { SyncState, TimelineRow } from "../work-orders/next/steps-activity";
import {
  ChoiceCard,
  ChoiceRow,
  PersonMark,
  StepButton,
  StepNote,
} from "../work-orders/next/steps-kit";

export interface PhoneCommentAccess {
  store: DeviceStore;
  viewer: CommentViewer;
  siteId: string;
  zone: string;
  write: () => void;
  queuePurchasePhoto?: (
    orderId: string,
    body: string,
    uri: string,
    allowed: () => boolean,
    mentions?: readonly CommentMention[],
    durationMs?: number,
  ) => Promise<string>;
  attach: (
    order: string,
    comment: string,
    uri: string,
  ) => Promise<AttachResult>;
  content: (
    id: string,
  ) => { uri: string; headers: Record<string, string> } | null;
}

export const PhoneComments = createContext<PhoneCommentAccess | null>(null);

export function usePhoneComments(
  ref: CommentRecordRef | null,
  livePurchaseOrder?: { id: string; siteId: string },
) {
  const access = useContext(PhoneComments);
  const [now, setNow] = useState(Date.now);
  const id = ref?.id;
  useEffect(() => {
    if (!id) return;
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(tick);
  }, [id]);
  if (!ref || !access || !id) return null;
  const { store, viewer, siteId } = access;
  const local = store.record(ref.table, id);
  if (ref.table === "purchase_order") {
    if (
      livePurchaseOrder?.id !== id ||
      livePurchaseOrder.siteId !== siteId ||
      viewer.guest ||
      !viewer.roles.some((role) => can(role, "readPurchases"))
    )
      return null;
  } else if (!local || local.site_id !== siteId) return null;
  const target: CommentTarget =
    ref.table === "work_order"
      ? {
          table: "work_order",
          id,
          assignee_ids: Array.isArray(local?.data.assignee_ids)
            ? local.data.assignee_ids.filter(
                (v): v is string => typeof v === "string",
              )
            : [],
        }
      : { table: ref.table, id };
  const mayWrite = mayComment(viewer, target);
  const requestOnly =
    ref.table === "request" &&
    !viewer.roles.some((role) => role !== "Requester");
  const scoped = (table: string) =>
    store
      .confirmedRecords(table)
      .filter((r) => r.site_id === siteId)
      .map((r) => r.data);
  const carried =
    ref.table === "work_order" && !viewer.guest
      ? scoped("request").flatMap((r) => {
          const request = siteRequestOf(r);
          if (!request || request.work_order_id !== id) return [];
          const asset = request.asset_id
            ? store.record("asset", request.asset_id)
            : null;
          const place =
            asset?.data.name ??
            store.record("location", request.location_id)?.data.name;
          return [
            {
              request_id: request.id,
              place: typeof place === "string" ? place : "",
              sent_at: request.created_at,
            },
          ];
        })
      : [];
  const isOn = (comment: NonNullable<ReturnType<typeof commentRowOf>>) =>
    (comment.record.table === ref.table && comment.record.id === ref.id) ||
    (comment.record.table === "request" &&
      carried.some((r) => r.request_id === comment.record.id));
  const comments = scoped("comment")
    .map(commentRowOf)
    .filter((row): row is CommentRow => row !== null && isOn(row));
  const versions = scoped("comment_version")
    .map(commentVersionRowOf)
    .filter((row) => row !== null);
  const states = new Map<string, string>();
  const refused = store
    .notApplied()
    .filter(
      (entry) =>
        entry.change.site_id === siteId &&
        (entry.change.table === "comment" ||
          entry.change.table === "comment_version"),
    );
  const discarding = new Set(
    store
      .outbox()
      .flatMap(({ change, receipt }) =>
        change.op === "discard" &&
        receipt?.outcome !== "refused" &&
        typeof change.fields.change_id === "string"
          ? [change.fields.change_id]
          : [],
      ),
  );
  for (const { change, state, receipt } of store.outbox()) {
    if (
      change.site_id !== siteId ||
      change.op !== "create" ||
      discarding.has(change.change_id)
    )
      continue;
    if (receipt?.outcome === "refused" && change.table === "comment_version")
      continue;
    if (receipt?.outcome === "late") continue;
    const row = {
      ...change.fields,
      id: change.record_id,
      site_id: siteId,
      made_at: change.made_at,
      made_offline: change.made_offline,
      created_by: viewer.id,
      author_name: viewer.name,
      author_role:
        viewer.roles.findLast((role) =>
          can(
            role,
            change.fields.to_requester
              ? "messageRequester"
              : "commentOnRecords",
          ),
        ) ?? null,
    };
    const label =
      receipt?.outcome === "refused"
        ? t("mobile.comments.needsReview")
        : state === "uploading" || receipt?.outcome === "applied"
          ? t("mobile.comments.uploading")
          : state === "queued"
            ? t("mobile.comments.queued")
            : t("mobile.comments.saved");
    if (
      change.table === "comment" &&
      !comments.some((c) => c.id === change.record_id)
    ) {
      const comment = commentRowOf(row);
      if (comment && isOn(comment)) {
        comments.push(comment);
        states.set(comment.id, label);
      }
    } else if (
      change.table === "comment_version" &&
      !versions.some((v) => v.id === change.record_id)
    ) {
      const version = commentVersionRowOf({
        ...row,
        number:
          receipt?.outcome === "applied" ? receipt.field_versions.number : null,
      });
      if (version) {
        versions.push(version);
        states.set(version.comment_id, label);
      }
    }
  }
  const ids = new Set(comments.map((c) => c.id));
  const photos = new Map<string, MediaItem>(
    comments.flatMap((c) =>
      store.mediaOn("comment", c.id).map((photo) => [photo.id, photo] as const),
    ),
  );
  const views = commentThread({
    comments,
    versions: versions.filter((v) => ids.has(v.comment_id)),
    media: [...photos.values()].map((photo) => ({
      id: photo.id,
      comment_id: String(photo.data.comment_id),
      verified_at: photo.verified ? "verified" : null,
      deleted_at: null,
      purged_at: null,
      missing: photo.missing,
      ...(photo.data.kind === "recording" &&
      typeof photo.data.duration_ms === "number"
        ? { duration_ms: photo.data.duration_ms }
        : {}),
    })),
    viewer,
    now,
    carried,
  }).filter(
    (comment) => !requestOnly || (comment.toRequester && !comment.withdrawn),
  );
  return {
    ...access,
    ref,
    views,
    states,
    photos,
    requestOnly,
    mayWrite,
    mayMessage: ref.table === "request" && mayMessageRequester(viewer),
    refused: refused.filter((r) => !discarding.has(r.change.change_id)),
    people: mayWrite
      ? mentionable({
          record: target,
          members: scoped("site_member")
            .map(sitePersonOf)
            .filter((p) => p !== null)
            .filter(
              (p) =>
                ref.table !== "purchase_order" ||
                p.roles.some((role) => can(role, "readPurchases")),
            ),
          guests: scoped("site_guest")
            .map(siteGuestPersonOf)
            .filter((p) => p !== null),
          crews: scoped("site_crew")
            .map(siteCrewOf)
            .filter((c) => c !== null),
        })
      : [],
  };
}

export type PhoneThread = NonNullable<ReturnType<typeof usePhoneComments>>;

type Editing = { comment: CommentView | null };
export function usePhoneCommentControls(id?: string) {
  const [selection, setEditing] = useState<(Editing & { id?: string }) | null>(
    null,
  );
  return {
    editing: selection?.id === id ? selection : null,
    start: () => setEditing({ id, comment: null }),
    edit: (comment: CommentView) => setEditing({ id, comment }),
    close: () => setEditing(null),
  };
}
type Controls = ReturnType<typeof usePhoneCommentControls>;

function CommentRecording({
  source,
}: {
  source: { uri: string; headers?: Record<string, string> };
}) {
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  return (
    <TextButton
      label={
        status.playing
          ? workOrderCopy.pauseVoiceNote
          : workOrderCopy.playVoiceNote("")
      }
      onPress={async () => {
        if (status.playing) {
          player.pause();
          return;
        }
        if (
          status.didJustFinish ||
          status.playbackState === "ended" ||
          (status.duration > 0 && status.currentTime >= status.duration)
        ) {
          try {
            await player.seekTo(0);
          } catch {
            return;
          }
        }
        player.play();
      }}
    />
  );
}

export function PhoneCommentRow({
  thread,
  comment,
  controls,
  focused = false,
}: {
  thread: PhoneThread;
  comment: CommentView;
  controls: Controls;
  focused?: boolean;
}) {
  const { colors, look, platform } = useShell();
  const text = look === "next" ? nextPhoneType[platform].fact : undefined;
  const own = comment.author.id === thread.viewer.id && thread.mayWrite;
  const mayEdit =
    own && comment.mayEdit && (!comment.toRequester || thread.mayMessage);
  const [history, setHistory] = useState(false);
  const stamp = (at: string) => siteClock(at, thread.zone);
  const status =
    thread.states.get(comment.id) ??
    (comment.photos.some(
      (photo) => thread.photos.get(photo.id)?.sync === "needs_review",
    )
      ? t("mobile.comments.needsReview")
      : null);
  const retry = (entry: PhoneThread["refused"][number]) => {
    const draft = entry.change.fields;
    const fields = {
      [`${comment.record.table}_id`]: comment.record.id,
      body: draft.body ?? null,
      mentions: draft.mentions ?? [],
      to_requester: comment.toRequester,
    };
    if (commentProblem("comment", fields)) return;
    // A restart between saving the replacement and discarding the refusal
    // should find the same replacement when the author tries again.
    const id = entry.change.record_id;
    if (!thread.store.record("comment", id))
      thread.store.create("comment", thread.siteId, fields, undefined, id);
    thread.store.discard(entry.change.change_id);
    thread.write();
  };
  const role = comment.author.role
    ? roleName(comment.author.role)
    : comment.reachedAt
      ? t("mobile.comments.guest")
      : null;
  const label = [comment.author.name, role].filter(Boolean).join(" · ");
  const align = look === "next" ? "start" : undefined;
  const words = (
    <HumText type="body" text={text} color={colors.textPrimary}>
      {mentionSegments(comment.body ?? "", comment.mentions).map((segment) =>
        segment.mention ? (
          <HumText
            type="body"
            text={text}
            key={segment.mention.at}
            color={colors.textPrimary}
            style={styles.mention}
          >
            {segment.text}
          </HumText>
        ) : (
          segment.text
        ),
      )}
    </HumText>
  );
  const media = comment.photos.length ? (
    <View style={styles.photos}>
      {comment.photos.map((photo) => {
        const local = thread.photos.get(photo.id)?.path;
        const source = local
          ? { uri: local }
          : photo.verified
            ? thread.content(photo.id)
            : null;
        if (thread.photos.get(photo.id)?.data.kind === "recording") {
          const { viewer } = thread;
          return source &&
            mayPlayRecording(viewer.roles, comment.author.id, viewer.id) ? (
            <CommentRecording source={source} key={photo.id} />
          ) : null;
        }
        return source ? (
          <Image
            key={photo.id}
            source={source}
            style={styles.photo}
            accessibilityLabel={spokenText(t("mobile.comments.photo"))}
          />
        ) : (
          <View
            key={photo.id}
            style={[styles.photo, { backgroundColor: colors.skeleton }]}
          />
        );
      })}
    </View>
  ) : null;
  const versions = (
    <>
      {comment.history ? (
        <TextButton
          align={align}
          label={t("mobile.comments.history")}
          onPress={() => setHistory(!history)}
        />
      ) : null}
      {history && comment.history ? (
        <View style={styles.body}>
          <HumText type="body" color={colors.textPrimary}>
            {t("mobile.comments.historyTitle")}
          </HumText>
          {comment.history.map((version, i) => (
            <View
              key={version.number ?? `${version.kind}:${version.at}`}
              style={styles.body}
            >
              <HumText type="meta" color={colors.textSecondary}>
                {i === 0
                  ? t("mobile.comments.current")
                  : t("mobile.comments.version", {
                      number: version.number ?? 0,
                    })}{" "}
                · {stamp(version.at)}
              </HumText>
              <HumText type="body" color={colors.textPrimary}>
                {version.body ?? t("mobile.comments.withdraw")}
              </HumText>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
  const actions =
    own && (mayEdit || comment.mayWithdraw) ? (
      <TextButton
        align={align}
        label={t("mobile.comments.actions")}
        onPress={() =>
          Alert.alert(t("mobile.comments.actions"), undefined, [
            ...(mayEdit
              ? [
                  {
                    text: t("mobile.comments.edit"),
                    onPress: () => controls.edit(comment),
                  },
                ]
              : []),
            ...(comment.mayWithdraw
              ? [
                  {
                    text: t("mobile.comments.withdraw"),
                    onPress: () => {
                      thread.store.create("comment_version", thread.siteId, {
                        comment_id: comment.id,
                        kind: "withdraw",
                      });
                      thread.write();
                    },
                  },
                ]
              : []),
            { text: t("mobile.comments.cancel"), style: "cancel" as const },
          ])
        }
      />
    ) : null;
  const refusals =
    thread.ref.id === comment.record.id
      ? thread.refused
          .filter(
            (entry) =>
              entry.change.fields.comment_id === comment.id ||
              entry.change.record_id === comment.id,
          )
          .map((entry) => (
            <View key={entry.change.change_id}>
              <HumText type="body" color={colors.textSecondary}>
                {entry.detail === "comment_edit_window"
                  ? t("mobile.comments.lateEdit")
                  : t("mobile.comments.writeFailed")}
              </HumText>
              <HumText type="body" color={colors.textSecondary}>
                {typeof entry.change.fields.body === "string"
                  ? entry.change.fields.body
                  : ""}
              </HumText>
              {entry.detail === "comment_edit_window" &&
              thread.mayWrite &&
              (!comment.toRequester || thread.mayMessage) ? (
                <TextButton
                  align={align}
                  label={t("mobile.comments.postNew")}
                  onPress={() => retry(entry)}
                />
              ) : null}
              <TextButton
                align={align}
                label={t("mobile.comments.discard")}
                onPress={() => {
                  thread.store.discard(entry.change.change_id);
                  thread.write();
                }}
              />
            </View>
          ))
      : null;
  if (look === "next") {
    const waiting =
      status ??
      (comment.uploading && !comment.withdrawn
        ? t("mobile.comments.uploading")
        : null);
    const about = [
      !thread.requestOnly && comment.toRequester
        ? t("mobile.comments.toRequester")
        : null,
      comment.edited ? t("mobile.comments.edited") : null,
      mayEdit && comment.editLeftMs
        ? t("mobile.comments.editLeft", {
            count: Math.ceil(comment.editLeftMs / 60_000),
          })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <View
        accessibilityState={{ selected: focused }}
        style={focused && { backgroundColor: colors.focusBg }}
      >
        <TimelineRow
          mark={
            thread.requestOnly ? undefined : (
              <PersonMark name={comment.author.name} />
            )
          }
          title={
            thread.requestOnly
              ? t("mobile.comments.message")
              : comment.author.name
          }
          quiet={thread.requestOnly ? null : role}
          time={stamp(comment.madeAt)}
        >
          {comment.withdrawn ? (
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.comments.withdrawn", {
                name: comment.withdrawn.name,
                time: stamp(comment.withdrawn.at),
              })}
            </HumText>
          ) : (
            <>
              {comment.body ? words : null}
              {media}
            </>
          )}
          {waiting ? (
            <SyncState
              label={waiting}
              tone={
                waiting === t("mobile.comments.needsReview")
                  ? "redline"
                  : "amber"
              }
            />
          ) : null}
          {about ? (
            <HumText type="meta" tabular color={colors.textSecondary}>
              {about}
            </HumText>
          ) : null}
          {versions}
          {actions}
          {refusals}
        </TimelineRow>
      </View>
    );
  }
  return (
    <View
      accessibilityState={{ selected: focused }}
      style={[
        styles.row,
        { borderColor: focused ? colors.textPrimary : colors.hairline },
      ]}
    >
      {thread.requestOnly ? null : (
        <View style={[styles.avatar, { backgroundColor: colors.canvas }]}>
          <HumText type="meta" color={colors.textPrimary}>
            {comment.author.name
              .split(/\s+/)
              .slice(0, 2)
              .map((s) => s[0])
              .join("")}
          </HumText>
        </View>
      )}
      <View style={styles.body}>
        <HumText type="body" color={colors.textPrimary}>
          {thread.requestOnly ? t("mobile.comments.message") : label}
        </HumText>
        {!thread.requestOnly && comment.toRequester ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.comments.toRequester")}
          </HumText>
        ) : null}
        {comment.withdrawn ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.comments.withdrawn", {
              name: comment.withdrawn.name,
              time: stamp(comment.withdrawn.at),
            })}
          </HumText>
        ) : (
          <>
            {words}
            {media}
          </>
        )}
        <HumText type="meta" mono color={colors.textSecondary}>
          {[
            stamp(comment.madeAt),
            status ??
              (comment.uploading && !comment.withdrawn
                ? t("mobile.comments.uploading")
                : null),
            comment.edited ? t("mobile.comments.edited") : null,
            mayEdit && comment.editLeftMs
              ? t("mobile.comments.editLeft", {
                  count: Math.ceil(comment.editLeftMs / 60_000),
                })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </HumText>
        {versions}
        {actions}
        {refusals}
      </View>
    </View>
  );
}

export function PhoneCommentComposer({
  thread,
  controls,
  label,
}: {
  thread: PhoneThread;
  controls: Controls;
  label: string;
}) {
  const { colors, platform, look } = useShell();
  if (!thread.mayWrite) return null;
  return (
    <>
      {look === "next" ? (
        <View style={styles.nextWrite}>
          <StepButton
            icon="comment"
            label={t(
              platform === "android"
                ? "mobile.comments.comment"
                : "mobile.comments.write",
            )}
            onPress={controls.start}
          />
        </View>
      ) : platform === "android" ? (
        <Press
          label={t("mobile.comments.comment")}
          onPress={controls.start}
          style={[
            styles.fab,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.hairline,
            },
          ]}
        >
          <Icon name="comment" size={18} color={colors.textPrimary} />
          <HumText type="body" color={colors.textPrimary}>
            {t("mobile.comments.comment")}
          </HumText>
        </Press>
      ) : (
        <TextButton
          align="start"
          label={t("mobile.comments.write")}
          onPress={controls.start}
        />
      )}
      {controls.editing ? (
        <ComposerSheet
          key={controls.editing.comment?.id ?? "new"}
          thread={thread}
          active={controls.editing}
          close={controls.close}
          label={label}
        />
      ) : null}
    </>
  );
}

/** What was typed into a comment that closed unsent, by record and comment (#824 G1). */
const commentDrafts = sheetDrafts<{
  body: string;
  mentions: CommentMention[];
}>();

function ComposerSheet({
  thread,
  active,
  close,
  label,
}: {
  thread: PhoneThread;
  active: Editing;
  close: () => void;
  label: string;
}) {
  const { colors, platform, look } = useShell();
  const next = look === "next";
  const edit = active.comment;
  const draftKey = `${thread.ref.table} ${thread.ref.id} ${edit?.id ?? "new"}`;
  const [kept] = useState(() => commentDrafts.get(draftKey));
  const [body, setBody] = useState(kept?.body ?? edit?.body ?? "");
  const [mentions, setMentions] = useState(
    kept?.mentions ?? edit?.mentions ?? [],
  );
  const [caret, setCaret] = useState(body.length);
  const [message, setMessage] = useState(false);
  const [camera, setCamera] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [recording, setRecording] = useState<{
    uri: string;
    durationMs: number;
  }>();
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  const purchasePhoto =
    thread.ref.table === "purchase_order" && thread.queuePurchasePhoto;
  const query = commentMentionQuery(body, caret);
  const picks =
    query && !mentions.some((m) => m.at === query.start)
      ? thread.people
          .filter((m) =>
            m.name
              .toLocaleLowerCase()
              .includes(query.query.toLocaleLowerCase()),
          )
          .slice(0, 5)
      : [];
  const draft = trimCommentDraft(body, mentions);
  const fields = {
    [`${thread.ref.table}_id`]: thread.ref.id,
    body: draft.body,
    mentions: draft.mentions.map((m) => ({ ...m })),
    to_requester: message,
  };
  const valid = !commentProblem("comment", fields);
  // #824 G1: Cancel and Back let the sheet leave; what was typed is kept.
  const sheet = useRef<DetentSheetHandle>(null);
  const leave = () => sheet.current?.dismiss();
  const keepDraft = () => {
    if (!saved && body !== (edit?.body ?? ""))
      commentDrafts.keep(draftKey, { body, mentions });
    else commentDrafts.drop(draftKey);
    close();
  };
  const sent = () => {
    commentDrafts.drop(draftKey);
    close();
  };
  const send = async () => {
    if ((!valid && !saved) || busy || recordingBusy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (edit) {
        thread.store.create("comment_version", thread.siteId, {
          comment_id: edit.id,
          kind: "edit",
          body: fields.body,
          mentions: fields.mentions,
        });
        thread.write();
        sent();
        return;
      }
      const purchaseAttachment = recording?.uri ?? photos[0];
      if (purchasePhoto && purchaseAttachment) {
        const problem = await purchasePhoto(
          thread.ref.id,
          draft.body,
          purchaseAttachment,
          () => current.current,
          draft.mentions,
          recording?.durationMs,
        );
        if (problem) setProblem(problem);
        else sent();
        return;
      }
      const id =
        saved ??
        thread.store.create("comment", thread.siteId, fields).record_id;
      setSaved(id);
      thread.write();
      for (const uri of photos) {
        const result = await thread.attach(thread.ref.id, id, uri);
        setPhotos((files) => files.filter((file) => file !== uri));
        if (!result.ok) {
          setProblem(result.problem);
          return;
        }
      }
      sent();
    } catch {
      setProblem(t("mobile.comments.writeFailed"));
    } finally {
      setBusy(false);
    }
  };
  const mayAttach =
    (thread.ref.table === "work_order" || purchasePhoto) &&
    !edit &&
    !recording &&
    !recordingBusy;
  const mention = () => {
    const text = `${body}${body ? " " : ""}@`;
    setBody(text);
    setCaret(text.length);
  };
  const sendLabel = saved
    ? t("mobile.comments.retry")
    : edit
      ? t("mobile.comments.save")
      : message
        ? t("mobile.comments.send")
        : t("mobile.comments.comment");
  // #824 G1: half and full detents; Back is Android's predictive back.
  return (
    <DetentSheet
      ref={sheet}
      background={colors.surface}
      onClose={keepDraft}
      kept={Boolean(kept)}
      startInPlace={Boolean(kept)}
    >
      {camera ? (
        <PhotoCamera
          onClose={() => setCamera(false)}
          onTaken={(uri) => {
            setPhotos((previous) =>
              purchasePhoto ? [uri] : [...previous, uri],
            );
            setCamera(false);
          }}
        />
      ) : (
        // The DetentSheet keeps its content above the keyboard.
        <View style={styles.modal}>
          <SheetScrollView
            keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: colors.surface }}
            contentContainerStyle={styles.sheet}
          >
            <TextButton
              align="start"
              label={t("mobile.comments.cancel")}
              onPress={leave}
            />
            {thread.mayMessage && !edit && !saved && next ? (
              <ChoiceCard label={t("mobile.comments.comment")}>
                <ChoiceRow
                  label={t("mobile.comments.internal")}
                  chosen={!message}
                  onPress={() => setMessage(false)}
                />
                <ChoiceRow
                  label={t("mobile.comments.toRequester")}
                  chosen={message}
                  onPress={() => setMessage(true)}
                />
              </ChoiceCard>
            ) : null}
            {thread.mayMessage && !edit && !saved && !next ? (
              <View style={styles.photos}>
                <TextButton
                  label={t("mobile.comments.internal")}
                  onPress={() => setMessage(false)}
                />
                <TextButton
                  label={t("mobile.comments.toRequester")}
                  onPress={() => setMessage(true)}
                />
              </View>
            ) : null}
            {message ? (
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.comments.reach")}
              </HumText>
            ) : null}
            <TextInput
              multiline
              autoFocus
              editable={!saved && !busy}
              value={body}
              onChangeText={(next) => {
                setMentions(moveCommentMentions(body, next, mentions));
                setBody(next);
                setCaret(next.length);
              }}
              onSelectionChange={(event) =>
                setCaret(event.nativeEvent.selection.end)
              }
              accessibilityLabel={spokenText(t("mobile.comments.write"))}
              placeholder={t("mobile.comments.write")}
              placeholderTextColor={colors.textSecondary}
              style={[
                nativeTextStyle(platform, "body"),
                styles.input,
                {
                  color: colors.textPrimary,
                  borderColor: message ? colors.textPrimary : colors.hairline,
                },
                look === "next" && [
                  styles.nextInput,
                  {
                    backgroundColor: colors.surface,
                    borderColor: message ? colors.focus : colors.controlLine,
                  },
                ],
              ]}
            />
            {query && picks.length ? (
              <View>
                <HumText type="meta" color={colors.textSecondary}>
                  {thread.ref.table === "request"
                    ? t("mobile.comments.canReadRequest")
                    : t("mobile.comments.canRead", { record: label })}
                </HumText>
                {picks.map((pick) => {
                  const label = `${pick.name} · ${pick.detail}`;
                  const choose = () => {
                    const word = `@${pick.name} `;
                    const text =
                      body.slice(0, query.start) + word + body.slice(caret);
                    setMentions([
                      ...moveCommentMentions(body, text, mentions),
                      {
                        kind: pick.kind,
                        id: pick.id,
                        label: pick.name,
                        at: query.start,
                      },
                    ]);
                    setCaret(query.start + word.length);
                    setBody(text);
                  };
                  return next ? (
                    <Panel key={pick.id} style={styles.nextPick}>
                      <PanelRow label={label} onPress={choose}>
                        <HumText
                          type="body-large"
                          color={colors.textPrimary}
                          style={styles.nextName}
                        >
                          {pick.name}
                        </HumText>
                        <HumText type="meta" color={colors.textSecondary}>
                          {pick.detail}
                        </HumText>
                      </PanelRow>
                    </Panel>
                  ) : (
                    <TextButton key={pick.id} label={label} onPress={choose} />
                  );
                })}
              </View>
            ) : null}
            {recording ? (
              <View style={styles.photos}>
                <CommentRecording source={recording} />
                <TextButton
                  label={t("mobile.comments.removeRecording")}
                  onPress={() => setRecording(undefined)}
                />
              </View>
            ) : null}
            {purchasePhoto &&
            !edit &&
            !saved &&
            !busy &&
            !recording &&
            !photos.length ? (
              <Attachments
                heading={false}
                record={{ onRecording: setRecording }}
                onVoiceBusy={setRecordingBusy}
              />
            ) : null}
            {photos.map((uri) => (
              <View key={uri} style={styles.photos}>
                <Image
                  source={{ uri }}
                  style={styles.photo}
                  accessibilityLabel={spokenText(t("mobile.comments.photo"))}
                />
                <TextButton
                  label={t("mobile.comments.removePhoto")}
                  onPress={() =>
                    setPhotos((previous) =>
                      previous.filter((photo) => photo !== uri),
                    )
                  }
                />
              </View>
            ))}
            {problem && next ? (
              <StepNote icon="alert" color={colors.redlineText}>
                {problem}
              </StepNote>
            ) : null}
            {problem && !next ? (
              <HumText type="body" color={colors.textSecondary}>
                {problem}
              </HumText>
            ) : null}
            {next ? (
              <>
                {mayAttach || !edit ? (
                  <View style={styles.photos}>
                    {mayAttach ? (
                      <StepButton
                        icon="camera"
                        label={t("mobile.comments.attachPhoto")}
                        onPress={() => setCamera(true)}
                      />
                    ) : null}
                    {!edit ? (
                      <StepButton
                        icon="at"
                        label={t("mobile.comments.mention")}
                        onPress={mention}
                      />
                    ) : null}
                  </View>
                ) : null}
                <PrimaryButton
                  label={sendLabel}
                  disabled={!(valid || saved) || busy || recordingBusy}
                  onPress={() => void send()}
                />
              </>
            ) : (
              <View style={styles.photos}>
                {mayAttach ? (
                  <TextButton
                    label={t("mobile.comments.attachPhoto")}
                    onPress={() => setCamera(true)}
                  />
                ) : null}
                {!edit ? (
                  <TextButton
                    label={t("mobile.comments.mention")}
                    onPress={mention}
                  />
                ) : null}
                {(valid || saved) && !busy && !recordingBusy ? (
                  <TextButton label={sendLabel} onPress={() => void send()} />
                ) : null}
              </View>
            )}
          </SheetScrollView>
        </View>
      )}
    </DetentSheet>
  );
}

export function PhoneRequesterMessages({
  record,
}: {
  record: CommentRecordRef;
}) {
  const { colors } = useShell();
  const thread = usePhoneComments(record);
  const controls = usePhoneCommentControls();
  if (!thread) return null;
  const messages = thread.views
    .filter((comment) => comment.toRequester && !comment.withdrawn)
    .reverse();
  if (!messages.length) return null;
  const publicThread = {
    ...thread,
    requestOnly: true,
    mayWrite: false,
    refused: [],
  };
  return (
    <View style={styles.body}>
      <HumText type="body" color={colors.textPrimary}>
        {t("mobile.comments.messages")}
      </HumText>
      {messages.map((comment) => (
        <PhoneCommentRow
          key={comment.id}
          thread={publicThread}
          comment={{ ...comment, history: null }}
          controls={controls}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fab: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  row: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, gap: spacing.sm },
  mention: { fontWeight: "700", textDecorationLine: "underline" },
  photos: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    alignItems: "center",
  },
  photo: { width: 72, height: 72, borderRadius: radius.sm },
  nextWrite: { paddingVertical: spacing.sm },
  nextInput: {
    fontFamily: nativeFontFamilies.sans,
    borderRadius: nextPhoneSizes.check.buttonRadius,
    padding: spacing.md,
  },
  nextPick: { marginTop: spacing.sm },
  nextName: { flex: 1 },
  modal: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    padding: spacing.lg,
    // #824 G1 (design ruling 7655449227): Cancel's frame starts where the
    // grabber's 60 x 33 area ends, so the grabber never takes its target.
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  input: {
    minHeight: 96,
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    textAlignVertical: "top",
  },
});
