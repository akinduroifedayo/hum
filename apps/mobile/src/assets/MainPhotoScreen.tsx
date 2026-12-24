import { t } from "@hum/i18n/mobile";
import {
  type AssetPhotos,
  type MainPhoto,
  parseAssetPhotos,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { apiCaller } from "../auth/api.ts";
import { UploadDocumentForm } from "../documents/DocumentForms";
import { useDocumentsApi } from "../documents/DocumentsEntry";
import { DocumentProblem, documentStyles } from "../documents/ui";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { BarButton, ScreenBar } from "../sites/ui";
import { assetCopy as words } from "./copy.ts";
import { usePictureAccess } from "./picture";

const samePhoto = (a: MainPhoto | null, b: MainPhoto | null) =>
  a?.id === b?.id && a?.kind === b?.kind;

export function MainPhotoScreen({
  assetId,
  name,
  timeZone,
  onClose,
  onSaved,
}: {
  assetId: string;
  name: string;
  timeZone: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { colors, reduceMotion } = useShell();
  const access = usePictureAccess();
  const server = access?.server;
  const token = access?.token;
  const online = access?.online === true;
  const docs = useDocumentsApi();
  const call = useMemo(
    () => (server ? apiCaller(server, () => null) : null),
    [server],
  );
  const path = `/api/assets/${encodeURIComponent(assetId)}`;
  const [list, setList] = useState<AssetPhotos | null>(null);
  const [picked, setPicked] = useState<MainPhoto | null>(null);
  const [maxBytes, setMaxBytes] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [upload, setUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = saving || uploading;

  useEffect(() => {
    if (!call || !token || !online) return;
    let live = true;
    setLoading(true);
    setProblem(null);
    const init = { method: "GET", secret: true, token } as const;
    void Promise.all([
      call(`${path}/photos`, init, parseAssetPhotos),
      docs?.asset(assetId),
    ]).then(([answer, documents]) => {
      if (!live) return;
      setLoading(false);
      if (answer.kind !== "ok") {
        setProblem(words.photoChoicesFailed);
        return;
      }
      setList(answer.value);
      setPicked(answer.value.main_photo);
      setMaxBytes(
        documents?.kind === "ok" && documents.value.powers.edit
          ? documents.value.max_file_bytes
          : null,
      );
    });
    return () => {
      live = false;
    };
  }, [assetId, attempt, call, docs, online, path, token]);

  async function save(photo: MainPhoto | null) {
    if (!call || !token || !online || !list?.may_edit) return;
    setSaving(true);
    setProblem(null);
    const answer = await call(
      path,
      { method: "PATCH", secret: true, token, body: { main_photo: photo } },
      () => undefined,
    );
    setSaving(false);
    if (answer.kind === "ok") {
      access?.onChanged();
      onSaved(photo ? words.mainPhotoChosen : words.mainPhotoCleared);
      onClose();
      return;
    }
    setPicked(photo);
    setUpload(false);
    setProblem(words.photoChoiceFailed);
  }

  const close = () => {
    if (busy) return;
    if (upload) setUpload(false);
    else onClose();
  };
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });

  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="formSheet"
      onRequestClose={close}
    >
      <SafeAreaView
        edges={["top", "left", "right", "bottom"]}
        style={{ flex: 1, backgroundColor: colors.canvas }}
      >
        <ScreenBar
          kind="sheet"
          title={upload ? words.uploadMainPhoto : words.mainPhoto}
          leading={
            <BarButton
              label={t(
                "mobile.assets.MainPhotoScreen.MainPhotoScreen.leading.label",
              )}
              disabled={busy}
              onPress={close}
            />
          }
        />
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <HumText type="body" color={colors.textSecondary}>
            {name}
          </HumText>
          {!online ? (
            <DocumentProblem text={words.photoConnection} offline />
          ) : null}
          {online && loading ? (
            <HumText type="body" color={colors.textSecondary}>
              {words.loadingPhotos}
            </HumText>
          ) : null}
          {problem ? (
            <DocumentProblem
              text={problem}
              retry={list ? undefined : () => setAttempt((n) => n + 1)}
            />
          ) : null}
          {online && list?.may_edit && upload && docs && maxBytes !== null ? (
            <UploadDocumentForm
              api={docs}
              target={{
                kind: "new",
                owner: { kind: "asset", id: assetId, name },
              }}
              maxBytes={maxBytes}
              online={online}
              imageOnly
              onBusy={setUploading}
              onSaved={(_id, version) =>
                void save({ kind: "document_version", id: version })
              }
            />
          ) : null}
          {online && list?.may_edit && !upload ? (
            <>
              {list.photos.length === 0 ? (
                <HumText type="body" color={colors.textSecondary}>
                  {words.noMainPhotoSources}
                </HumText>
              ) : null}
              {list.photos.map((choice) => {
                const selected = samePhoto(choice.photo, picked);
                // A work photo reads `WO-12 · Photo 2`, a document image `Version 3` (#298).
                const meta = [
                  choice.code,
                  choice.number === null
                    ? null
                    : t(
                        choice.code === null
                          ? "mobile.assets.MainPhotoScreen.MainPhotoScreen.meta"
                          : "mobile.assets.MainPhotoScreen.MainPhotoScreen.photo",
                        { number: choice.number },
                      ),
                  date.format(new Date(choice.added_at)),
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <Press
                    key={`${choice.photo.kind}:${choice.photo.id}`}
                    label={`${choice.title}. ${meta}`}
                    role="radio"
                    state={{ checked: selected, disabled: busy }}
                    onPress={busy ? undefined : () => setPicked(choice.photo)}
                    style={[
                      styles.row,
                      {
                        backgroundColor: selected
                          ? colors.focusBg
                          : colors.surface,
                        borderColor: selected ? colors.focus : colors.hairline,
                      },
                    ]}
                  >
                    <View style={styles.label}>
                      <HumText type="body-large" color={colors.textPrimary}>
                        {choice.title}
                      </HumText>
                      <HumText type="meta" color={colors.textSecondary}>
                        {meta}
                      </HumText>
                    </View>
                    {selected ? (
                      <Icon name="check" size={18} color={colors.focus} />
                    ) : null}
                  </Press>
                );
              })}
              <ActionButton
                label={words.useMainPhoto}
                disabled={busy || !picked || samePhoto(picked, list.main_photo)}
                onPress={() => void save(picked)}
              />
              <View style={documentStyles.actions}>
                {maxBytes !== null ? (
                  <ActionButton
                    tone="secondary"
                    size="list"
                    label={words.uploadMainPhoto}
                    disabled={busy}
                    onPress={() => setUpload(true)}
                  />
                ) : null}
                {list.main_photo ? (
                  <ActionButton
                    tone="secondary"
                    size="list"
                    label={words.clearMainPhoto}
                    disabled={busy}
                    onPress={() => void save(null)}
                  />
                ) : null}
              </View>
            </>
          ) : null}
          {online && list && !list.may_edit ? (
            <DocumentProblem text={words.photoReadOnly} />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, padding: spacing.lg },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.md,
    minHeight: 48,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  label: { flex: 1, gap: spacing.unit },
});
