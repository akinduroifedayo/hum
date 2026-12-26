import { t } from "@hum/i18n/mobile";
import {
  type AssetPhotos,
  creditedWords,
  type MainPhoto,
  parseAssetPhotos,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PickRow, Section } from "../asset-types/ui";
import { apiCaller } from "../auth/api.ts";
import { UploadDocumentForm } from "../documents/DocumentForms";
import { useDocumentsApi } from "../documents/DocumentsEntry";
import { DocumentProblem, documentStyles } from "../documents/ui";
import { ActionButton } from "../shell/action-button";
import { SheetInsets } from "../shell/frame";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm } from "../sites/leave-form.ts";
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
  const { colors, platform, reduceMotion } = useShell();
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
  const [changed, setChanged] = useState(false);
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

  const leaveForm = useLeaveForm(upload && !busy && changed, null);
  const close = () => {
    if (busy) return;
    if (upload) leaveForm(() => setUpload(false));
    else onClose();
  };
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });

  const bar = (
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
  );

  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="formSheet"
      onRequestClose={close}
    >
      <SafeAreaView
        edges={["left", "right", "bottom"]}
        style={{ flex: 1, backgroundColor: colors.canvas }}
      >
        {platform === "ios" ? <SheetInsets top={0}>{bar}</SheetInsets> : bar}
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
              onChanged={setChanged}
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
              ) : (
                <Section flush>
                  {list.photos.map((choice) => {
                    const selected = samePhoto(choice.photo, picked);
                    // A work photo reads `WO-12 · Photo 2`, a document image `Version 3` (#298).
                    const detail = [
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
                    const code = choice.code ?? undefined;
                    return (
                      <PickRow
                        key={`${choice.photo.kind}:${choice.photo.id}`}
                        label={`${creditedWords(choice.title, choice.title_by)}. ${[code, detail].filter(Boolean).join(" · ")}`}
                        title={creditedWords(choice.title, choice.title_by)}
                        code={code}
                        detail={detail}
                        chosen={selected}
                        disabled={busy}
                        onPress={() => setPicked(choice.photo)}
                      />
                    );
                  })}
                </Section>
              )}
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
});
