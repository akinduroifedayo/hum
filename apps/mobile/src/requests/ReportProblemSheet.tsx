import { t } from "@hum/i18n/mobile";
import {
  MAX_REQUEST_TEXT,
  type RequestForm,
  requestDescriptionProblem,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Note, PrimaryButton, TextButton } from "../auth/ui";
import { flagCopy } from "../flags/copy.ts";
import {
  DetentSheet,
  type DetentSheetHandle,
  SheetScrollView,
} from "../shell/DetentSheet";
import { sheetDrafts } from "../shell/detent-sheet.ts";
import { SheetInsets } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { PhotoCamera } from "../work-orders/Attachments";
import { workOrderCopy } from "../work-orders/copy.ts";

/** What was typed into a report that closed unsent, by site and label (#824 G1). */
const reportDrafts = sheetDrafts<string>();

export type ReportNotice =
  | { tone: "redline"; body: string }
  | { tone: "amber"; body: string; retryAt: number; time: string };

export function ReportProblemSheet({
  siteName,
  place,
  photoLimit,
  paused,
  onClose,
  onSend,
}: {
  siteName: string | null;
  place: RequestForm["place"] | null;
  photoLimit: number;
  paused: boolean;
  onClose: () => void;
  onSend: (
    description: string,
    photos: readonly string[],
  ) => Promise<ReportNotice | null>;
}) {
  const { colors, platform, fontScale } = useShell();
  const draftKey = `${siteName ?? ""} ${place?.code ?? ""}`;
  const [description, setDescription] = useState(
    () => reportDrafts.get(draftKey) ?? "",
  );
  const [photos, setPhotos] = useState<string[]>([]);
  const [camera, setCamera] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ReportNotice | null>(null);
  const busy = useRef(false);
  const valid = requestDescriptionProblem(description) === null;
  const hasRoom = photos.length < photoLimit;
  const title = t("mobile.requests.report.title");
  const prompt = t("mobile.requests.mine.description");
  const ios = platform === "ios";
  const limit = error?.tone === "amber" ? error : null;
  useEffect(() => {
    if (!limit) return;
    const timer = setTimeout(
      () => {
        setError((notice) => (notice === limit ? null : notice));
      },
      Math.max(0, limit.retryAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [limit]);
  // #824 G1: Cancel and Back let the sheet leave; what was typed is kept.
  const sheet = useRef<DetentSheetHandle>(null);
  const close = () => sheet.current?.dismiss();
  const keepDraft = () => {
    if (description.trim()) reportDrafts.keep(draftKey, description);
    else reportDrafts.drop(draftKey);
    onClose();
  };

  const submit = async () => {
    if (busy.current || !valid || paused || limit) return;
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      const problem = await onSend(description.trim(), photos);
      if (problem) setError(problem);
      else {
        reportDrafts.drop(draftKey);
        onClose();
      }
    } catch {
      setError({ tone: "redline", body: t("mobile.requests.report.failed") });
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  const contents = (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <ScreenBar
        kind="screen"
        title={null}
        leading={
          <TextButton
            label={workOrderCopy.cancel}
            tone="neutral"
            onPress={close}
          />
        }
      />
      <PinnedBarScope
        bar={
          paused ? null : (
            <PinnedActionBar>
              <PrimaryButton
                label={
                  limit
                    ? t("mobile.requests.report.sendFrom", { time: limit.time })
                    : title
                }
                loadingLabel={t("mobile.requests.report.sending")}
                loading={sending}
                disabled={!valid || limit !== null}
                onPress={() => void submit()}
              />
            </PinnedActionBar>
          )
        }
      >
        {(bottom) => (
          <SheetScrollView
            style={styles.fill}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.body,
              { paddingBottom: (bottom ?? 0) + spacing.lg },
            ]}
          >
            <HumText type="meta" color={colors.textSecondary}>
              {siteName
                ? t("mobile.requests.report.openedAt", { site: siteName })
                : t("mobile.requests.report.opened")}
            </HumText>
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {title}
            </HumText>
            <View
              style={[
                styles.place,
                fontScale >= largeTextScale ? styles.stacked : null,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairline,
                },
              ]}
            >
              <Icon name="scan" color={colors.textMuted} size={28} />
              <View style={styles.placeWords}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {place?.name ?? t("mobile.requests.mine.thisLabel")}
                </HumText>
                {place ? (
                  <>
                    <HumText
                      type="meta"
                      mono
                      color={colors.textSecondary}
                      ellipsizeMode="middle"
                      lines={{ normal: 1, large: 1 }}
                    >
                      {place.code}
                    </HumText>
                    {place.path.length ? (
                      <HumText
                        type="meta"
                        color={colors.textSecondary}
                        ellipsizeMode="middle"
                        lines={{ normal: 1, large: "wrap" }}
                      >
                        {place.path.join(" › ")}
                      </HumText>
                    ) : null}
                  </>
                ) : (
                  <HumText type="meta" color={colors.textSecondary}>
                    {t("mobile.requests.report.detailsAfter")}
                  </HumText>
                )}
              </View>
            </View>
            {paused ? (
              <HumText type="body" color={colors.redlineText}>
                {t("mobile.requests.mine.labelPaused")}
              </HumText>
            ) : (
              <>
                <HumText type="meta" color={colors.textSecondary}>
                  {t("mobile.requests.report.savedFirst")}
                </HumText>
                <HumText type="title-section" color={colors.textPrimary}>
                  {prompt}
                </HumText>
                <TextInput
                  accessibilityLabel={spokenText(prompt)}
                  editable={!sending}
                  maxLength={MAX_REQUEST_TEXT}
                  multiline
                  onChangeText={setDescription}
                  style={[
                    styles.input,
                    { color: colors.textPrimary, borderColor: colors.hairline },
                  ]}
                  value={description}
                />
                {error ? (
                  <View accessibilityLiveRegion="polite">
                    <Note tone={error.tone} body={error.body} />
                  </View>
                ) : null}
                <View style={styles.photos}>
                  {photos.map((uri) => (
                    <View key={uri}>
                      <Image
                        accessibilityLabel={spokenText(workOrderCopy.aPhoto)}
                        source={{ uri }}
                        style={styles.photo}
                      />
                      {!sending ? (
                        <TextButton
                          label={flagCopy.removePhoto}
                          onPress={() =>
                            setPhotos((previous) =>
                              previous.filter((photo) => photo !== uri),
                            )
                          }
                        />
                      ) : null}
                    </View>
                  ))}
                </View>
                {photoLimit > 0 ? (
                  <>
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {t("mobile.requests.mine.photoLimit", {
                        count: photos.length,
                        limit: photoLimit,
                      })}
                    </HumText>
                    {hasRoom && !sending ? (
                      <TextButton
                        align="start"
                        label={t("mobile.requests.report.addPhoto")}
                        onPress={() => setCamera(true)}
                      />
                    ) : null}
                  </>
                ) : null}
              </>
            )}
          </SheetScrollView>
        )}
      </PinnedBarScope>
      {camera ? (
        <PhotoCamera
          onClose={() => setCamera(false)}
          onTaken={(uri) => {
            setCamera(false);
            setPhotos((previous) =>
              previous.length < photoLimit ? [...previous, uri] : previous,
            );
          }}
        />
      ) : null}
    </View>
  );
  // #824 G1: half and full detents; Back is Android's predictive back.
  return (
    <DetentSheet ref={sheet} mayClose={() => !busy.current} onClose={keepDraft}>
      <SheetInsets top={0}>
        <KeyboardAvoidingView
          behavior={ios ? "padding" : undefined}
          style={styles.fill}
        >
          {contents}
        </KeyboardAvoidingView>
      </SheetInsets>
    </DetentSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    gap: spacing.md,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.md,
  },
  place: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  placeWords: { flexShrink: 1, gap: spacing.unit },
  stacked: { alignItems: "flex-start", flexDirection: "column" },
  input: {
    minHeight: 112,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    fontSize: 17,
    padding: spacing.md,
    textAlignVertical: "top",
  },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  photo: { width: 96, height: 96, borderRadius: radius.sm },
});
