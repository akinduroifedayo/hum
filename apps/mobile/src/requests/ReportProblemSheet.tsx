import { t } from "@hum/i18n/mobile";
import {
  MAX_REQUEST_TEXT,
  type RequestForm,
  requestDescriptionProblem,
  similarRequestsCopy,
  spokenText,
} from "@hum/session";
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { Image, StyleSheet, type TextInputInstance, View } from "react-native";
import { formLook } from "../auth/look.ts";
import { BusyForm, Field, Note, PrimaryButton, TextButton } from "../auth/ui";
import { flagCopy } from "../flags/copy.ts";
import { buttonLook } from "../primitives.ts";
import {
  DetentSheet,
  type DetentSheetHandle,
  FieldWithLine,
  SheetFirstField,
  SheetScrollView,
} from "../shell/DetentSheet";
import { sheetDrafts } from "../shell/detent-sheet.ts";
import { SheetInsets } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { PhotoCamera } from "../work-orders/Attachments";
import { Panel } from "../work-orders/blocks";
import { workOrderCopy } from "../work-orders/copy.ts";
import {
  type SimilarAccess,
  SimilarHelp,
  useDraftMatches,
} from "./SimilarRequests";

/** What was typed into a report that closed unsent, by site and label (#824 G1). */
const reportDrafts = sheetDrafts<string>();

export type ReportNotice =
  | { tone: "redline"; body: string }
  | { tone: "amber"; body: string; retryAt: number; time: string };

export function ReportProblemSheet({
  origin,
  siteName,
  place,
  photoLimit,
  paused,
  similar,
  onClose,
  onSend,
}: {
  origin: "qr" | "asset" | "request";
  siteName: string | null;
  place: RequestForm["place"] | null;
  photoLimit: number;
  paused: boolean;
  /** For a staff member only: requests like the draft (#1693). */
  similar?: SimilarAccess;
  onClose: () => void;
  onSend: (
    description: string,
    photos: readonly string[],
  ) => Promise<ReportNotice | null>;
}) {
  const { colors, fontScale, motion, scheme, type } = useShell();
  const [draftKey] = useState(`${siteName ?? ""} ${place?.code ?? ""}`);
  const [description, setDescription] = useState(
    () => reportDrafts.get(draftKey) ?? "",
  );
  // #824 G1: a kept draft opens the sheet at full; with none it opens where
  // What's wrong? shows whole above the docked bar, measured as it opens.
  const [kept] = useState(() => description !== "");
  const [bar, setBar] = useState<number | null>(null);
  const matches = useDraftMatches(similar, description);
  const [photos, setPhotos] = useState<string[]>([]);
  const [camera, setCamera] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ReportNotice | null>(null);
  const busy = useRef(false);
  const field = useRef<TextInputInstance>(null);
  const valid = requestDescriptionProblem(description) === null;
  const hasRoom = photos.length < photoLimit;
  const title = t("mobile.requests.report.title");
  const source =
    origin !== "qr"
      ? siteName
      : siteName
        ? t("mobile.requests.report.openedAt", { site: siteName })
        : t("mobile.requests.report.opened");
  const prompt = t("mobile.requests.mine.description");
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
  // #824 G1: Cancel and Back let the sheet leave; what was typed is kept. It
  // is kept as it is typed, because a pressed notification closes it unasked.
  const sheet = useRef<DetentSheetHandle>(null);
  const close = () => sheet.current?.dismiss();
  useEffect(() => {
    if (description.trim()) reportDrafts.keep(draftKey, description);
    else reportDrafts.drop(draftKey);
  }, [draftKey, description]);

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

  const stacked = fontScale >= largeTextScale;
  const paint = buttonLook(colors, scheme, "secondary", "default", motion);
  const addPhoto =
    !paused && hasRoom ? (
      <Press
        style={[
          styles.capture,
          {
            opacity: formLook(sending).opacity,
            backgroundColor: paint.backgroundColor,
            borderColor: paint.borderColor,
          },
        ]}
        label={t("mobile.requests.report.addPhoto")}
        hint={t("mobile.requests.mine.photoLimit", {
          count: photos.length,
          limit: photoLimit,
        })}
        state={{ disabled: sending }}
        onPress={sending ? undefined : () => setCamera(true)}
      >
        <Icon name="camera" size={iconSize.standard} color={paint.color} />
        {stacked ? (
          <HumText
            type="body-large"
            text={type.barButton}
            color={paint.color}
            style={styles.words}
          >
            {t("mobile.requests.report.addPhoto")}
          </HumText>
        ) : null}
      </Press>
    ) : null;
  const delivery = (
    <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
      {t("mobile.requests.report.localDelivery")}
    </HumText>
  );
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
        onBarHeight={setBar}
        bar={
          paused ? null : (
            <PinnedActionBar style={stacked ? undefined : styles.actionRow}>
              {!stacked ? addPhoto : null}
              <View style={stacked ? undefined : styles.send}>
                <PrimaryButton
                  label={
                    limit
                      ? t("mobile.requests.report.sendFrom", {
                          time: limit.time,
                        })
                      : title
                  }
                  loadingLabel={t("mobile.requests.report.sending")}
                  loading={sending}
                  disabled={!valid || limit !== null}
                  onPress={() => void submit()}
                />
              </View>
            </PinnedActionBar>
          )
        }
      >
        {(bottom) => (
          <SheetScrollView
            style={styles.fill}
            obscured={bottom}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.body,
              { paddingBottom: (bottom ?? 0) + spacing.lg },
            ]}
          >
            <View style={styles.top}>
              {source ? (
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {source}
                </HumText>
              ) : null}
              <HumText
                type="title-page"
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {title}
              </HumText>
            </View>
            <Panel
              kind="lead"
              style={stacked ? styles.placeStacked : styles.place}
            >
              <Icon
                name={origin === "qr" ? "scan" : "assets"}
                color={colors.textSecondary}
                size={iconSize.standard}
              />
              <View style={styles.placeWords}>
                <HumText
                  type="body-large"
                  text={type.rowTitle}
                  color={colors.textPrimary}
                >
                  {place?.name ?? t("mobile.requests.mine.thisLabel")}
                </HumText>
                {place ? (
                  <>
                    <HumText
                      type="body"
                      text={type.rowMeta}
                      mono
                      color={colors.textSecondary}
                      ellipsizeMode="middle"
                      lines={{ normal: 1, large: 1 }}
                    >
                      {place.code}
                    </HumText>
                    {place.path.length ? (
                      <HumText
                        type="body"
                        text={type.rowMeta}
                        color={colors.textSecondary}
                        ellipsizeMode="middle"
                        lines={{ normal: 1, large: "wrap" }}
                      >
                        {place.path.join(" › ")}
                      </HumText>
                    ) : null}
                  </>
                ) : (
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
                    {t("mobile.requests.report.detailsAfter")}
                  </HumText>
                )}
              </View>
            </Panel>
            {paused ? (
              <HumText type="body" color={colors.redlineText}>
                {t("mobile.requests.mine.labelPaused")}
              </HumText>
            ) : (
              <>
                {similar ? null : delivery}
                {/* What's wrong? and its label: the first field, kept whole
                    together above the keyboard's bar (#824 G1). */}
                <BusyForm value={sending}>
                  <SheetFirstField bar={bar}>
                    <FieldWithLine line={similar !== undefined} input={field}>
                      {(fit) => (
                        <>
                          <Field
                            {...fit}
                            ref={field}
                            label={prompt}
                            // The line under the field, read with it (#1693).
                            accessibilityHint={
                              similar &&
                              (matches.found
                                ? similarRequestsCopy.view
                                : spokenText(
                                    t("mobile.requests.report.localDelivery"),
                                  ))
                            }
                            maxLength={MAX_REQUEST_TEXT}
                            multiline
                            placeholder={t(
                              "mobile.requests.report.placeholder",
                            )}
                            onChangeText={setDescription}
                            value={description}
                          />
                          <SimilarHelp
                            access={similar}
                            place={place}
                            description={description}
                            disabled={sending}
                            matches={matches}
                            field={field}
                          >
                            {delivery}
                          </SimilarHelp>
                        </>
                      )}
                    </FieldWithLine>
                  </SheetFirstField>
                </BusyForm>
                {error ? (
                  <View accessibilityLiveRegion="polite">
                    <Note tone={error.tone} body={error.body} />
                  </View>
                ) : null}
                {photos.length > 0 && (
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
                )}
                {photoLimit > 0 ? (
                  <View style={styles.tools}>
                    <HumText
                      type="body"
                      text={type.rowMeta}
                      tabular
                      color={colors.textSecondary}
                      style={styles.words}
                    >
                      {t("mobile.requests.mine.photoLimit", {
                        count: photos.length,
                        limit: photoLimit,
                      })}
                    </HumText>
                    {stacked ? addPhoto : null}
                  </View>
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
    <DetentSheet
      ref={sheet}
      kept={kept}
      firstField={!paused}
      mayClose={() => !busy.current}
      onClose={onClose}
    >
      <SheetInsets top={0}>
        {/* The DetentSheet keeps its content above the keyboard. */}
        <View style={styles.fill}>{contents}</View>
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
  top: { gap: spacing.unit },
  place: { alignItems: "center", flexDirection: "row" },
  placeStacked: { alignItems: "flex-start" },
  placeWords: { flexShrink: 1, gap: 2 },
  words: { flexShrink: 1 },
  actionRow: { flexDirection: "row", alignItems: "center" },
  send: { flex: 1 },
  tools: {
    minHeight: 48,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  capture: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minWidth: phoneSizes.barButton.height,
    minHeight: phoneSizes.barButton.height,
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: phoneSizes.barButton.radius,
    paddingHorizontal: spacing.md,
  },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  photo: { width: 96, height: 96, borderRadius: radius.sm },
});
