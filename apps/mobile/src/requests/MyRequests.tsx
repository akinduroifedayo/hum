import { t } from "@hum/i18n/mobile";
import {
  labelLink,
  requestDescriptionProblem,
  type SiteRequest,
  siteRequestOf,
  spokenText,
} from "@hum/session";
import type { DeviceStore, RefusedChange } from "@hum/sync/device";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { Image, Linking, StyleSheet, TextInput, View } from "react-native";
import { WideButton } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { PhoneRequesterMessages } from "../comments/Thread";
import { flagCopy } from "../flags/copy.ts";
import { inboxCopy } from "../inbox/copy.ts";
import { HumText, useShell } from "../shell/ui";
import { PhotoCamera } from "../work-orders/Attachments";
import { workOrderCopy } from "../work-orders/copy.ts";

const words = {
  title: t("mobile.requests.mine.title"),
  empty: t("mobile.requests.mine.empty"),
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

export function MyRequests({
  store,
  requests,
  server,
  canEdit,
  photoLimit,
  onWrite,
  onPhoto,
}: {
  store: DeviceStore;
  requests: SiteRequest[];
  server: string;
  canEdit: boolean;
  photoLimit: number | null;
  onWrite: () => void;
  onPhoto: (requestId: string, uri: string) => Promise<string | null>;
}) {
  const { colors } = useShell();
  const [opened, setOpened] = useState<string | null>(null);
  const request = requests.find(({ id }) => id === opened);
  if (request)
    return (
      <>
        <TextButton
          align="start"
          label={words.title}
          onPress={() => setOpened(null)}
        />
        <PhoneRequesterMessages record={{ table: "request", id: request.id }} />
        <RequestPage
          key={request.id}
          {...{ store, request, server, canEdit, photoLimit, onWrite, onPhoto }}
        />
      </>
    );
  return (
    <View style={styles.list}>
      <HumText type="body" color={colors.textPrimary}>
        {words.title}
      </HumText>
      {requests.length === 0 ? (
        <HumText type="body" color={colors.textMuted}>
          {words.empty}
        </HumText>
      ) : (
        requests.map((row) => (
          <WideButton
            key={row.id}
            tone="text"
            label={row.description}
            onPress={() => setOpened(row.id)}
          />
        ))
      )}
    </View>
  );
}

function RequestPage({
  store,
  request,
  server,
  canEdit,
  photoLimit,
  onWrite,
  onPhoto,
}: {
  store: DeviceStore;
  request: SiteRequest;
  server: string;
  canEdit: boolean;
  photoLimit: number | null;
  onWrite: () => void;
  onPhoto: (requestId: string, uri: string) => Promise<string | null>;
}) {
  const { colors } = useShell();
  const [edit, setEdit] = useState<{ id?: string; text: string } | null>(null);
  const [editingPhotos, setEditingPhotos] = useState<Set<string> | null>(null);
  const [camera, setCamera] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mayEdit = canEdit && request.state === "sent";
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
        <HumText type="meta" color={colors.textSecondary}>
          {words.state[request.state]}
        </HumText>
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
            onPress={() => void Linking.openURL(labelLink(server, label))}
          />
        ) : null}
      </View>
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
