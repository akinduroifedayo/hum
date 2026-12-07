import { durationText, type MediaKind, type Role } from "@hum/session";
import type { MediaItem } from "@hum/sync/device";
import { radius, spacing } from "@hum/tokens";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Image,
  Linking,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { pictureSizeFor } from "../flags/photo.ts";
import { RowPill } from "../locations/LocationRow";
import { FullScreenTask, useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { workOrderCopy as words } from "./copy.ts";
import {
  type AttachmentRow,
  type AttachResult,
  attachmentsOf,
  type FileLimit,
  stoppedText,
} from "./media.ts";
import type { WorkOrderNode } from "./store.ts";

type Source = { uri: string; headers?: Record<string, string> };

/** What the work order page needs for photos and recordings (#160). */
export interface PhoneMedia {
  itemsOf: (workOrderId: string) => MediaItem[];
  /** The person's roles at the open site. */
  roles: readonly Role[];
  personId: string;
  limit: FileLimit;
  attach: (
    workOrderId: string,
    taken: { kind: MediaKind; uri: string; durationMs: number | null },
  ) => Promise<AttachResult>;
  /** Hum's copy of a verified file, sent with the session token; null where it may not be sent. */
  content: (mediaId: string) => Source | null;
}

const noun = (kind: MediaKind) =>
  kind === "photo" ? words.aPhoto : words.aVoiceNote;

const sourceOf = (row: AttachmentRow, media: PhoneMedia): Source | null =>
  row.path ? { uri: row.path } : row.verified ? media.content(row.id) : null;

/** Photos and recordings after Plan: the capture row, thumbnails and voice notes (DESIGN.md #145). */
export function Attachments({
  media,
  order,
  onReveal,
  heading = true,
  tileHeight = 50,
}: {
  media: PhoneMedia;
  order: WorkOrderNode;
  /** Brings a refusal or failure into view when it appears (its y and height in this section). */
  onReveal?: (y: number, height: number) => void;
  /** The close-out sheet's capture row has no section title (#162 P1). */
  heading?: boolean;
  /** `50pt` on the page, `56pt` in the close-out sheet. */
  tileHeight?: number;
}) {
  const { colors } = useShell();
  const view = attachmentsOf(
    media.itemsOf(order.id),
    { roles: media.roles, personId: media.personId },
    order.status,
    media.limit,
  );
  const [camera, setCamera] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [recording, setRecording] = useState(false);
  const player = useAudioPlayer(null);
  const playing = useAudioPlayerStatus(player);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const say = (text: string | null) => {
    setProblem(text);
    if (text) AccessibilityInfo.announceForAccessibility(text);
  };
  const save = async (taken: {
    kind: MediaKind;
    uri: string;
    durationMs: number | null;
  }) => {
    try {
      const result = await media.attach(order.id, taken);
      say(result.ok ? null : result.problem);
    } catch {
      say(words.notSaved(noun(taken.kind)));
    }
  };
  const voiceNote = async () => {
    if (!recording) {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          say(words.microphoneDenied);
          return;
        }
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setRecording(true);
        say(null);
        AccessibilityInfo.announceForAccessibility(words.recordingNow);
      } catch {
        say(words.notSaved(words.aVoiceNote));
      }
      return;
    }
    const ms = recorder.getStatus().durationMillis;
    setRecording(false);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
    } catch {
      say(words.notSaved(words.aVoiceNote));
      return;
    }
    AccessibilityInfo.announceForAccessibility(stoppedText(ms));
    if (recorder.uri)
      await save({ kind: "recording", uri: recorder.uri, durationMs: ms });
    else say(words.notSaved(words.aVoiceNote));
  };
  const play = (row: AttachmentRow) => {
    if (playingId === row.id && playing.playing) {
      player.pause();
      return;
    }
    const source = sourceOf(row, media);
    if (!source) return;
    if (playingId !== row.id) {
      player.replace(source);
      setPlayingId(row.id);
    } else if (playing.didJustFinish || playing.currentTime >= playing.duration)
      void player.seekTo(0);
    player.play();
  };

  if (!view.capture && view.rows.length === 0) return null;
  const photos = view.rows.filter((r) => r.kind === "photo");
  const recordings = view.rows.filter((r) => r.kind === "recording");
  const timer = durationText(recorderState.durationMillis);
  const showReason = (row: AttachmentRow) =>
    row.pill.reason
      ? () => Alert.alert(row.pill.label, row.pill.reason ?? "")
      : undefined;
  return (
    <View style={styles.group}>
      {heading ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityRole="header"
        >
          {words.photosAndRecordings}
        </HumText>
      ) : null}
      {view.capture ? (
        <View style={styles.tiles}>
          <Press
            label={words.photo}
            onPress={() => {
              say(null);
              setCamera(true);
            }}
            style={[
              styles.tile,
              {
                minHeight: tileHeight,
                backgroundColor: colors.surface,
                borderColor: colors.hairlineStrong,
              },
            ]}
          >
            <Icon name="camera" size={22} color={colors.textPrimary} />
            <HumText type="body-large" color={colors.textPrimary}>
              {words.photo}
            </HumText>
          </Press>
          <Press
            label={
              recording ? `${words.stopRecording}, ${timer}` : words.voiceNote
            }
            onPress={() => void voiceNote()}
            style={[
              styles.tile,
              {
                minHeight: tileHeight,
                backgroundColor: colors.surface,
                borderColor: recording ? colors.redline : colors.hairlineStrong,
              },
            ]}
          >
            {recording ? (
              <>
                <View
                  style={[styles.dot, { backgroundColor: colors.redline }]}
                />
                <HumText type="body-large" mono color={colors.textPrimary}>
                  {timer}
                </HumText>
              </>
            ) : (
              <>
                <Icon name="mic" size={22} color={colors.textPrimary} />
                <HumText type="body-large" color={colors.textPrimary}>
                  {words.voiceNote}
                </HumText>
              </>
            )}
          </Press>
        </View>
      ) : null}
      {problem ? (
        <View
          accessibilityLiveRegion="polite"
          onLayout={(e) =>
            onReveal?.(e.nativeEvent.layout.y, e.nativeEvent.layout.height)
          }
        >
          <HumText type="body" color={colors.redlineText}>
            {problem}
          </HumText>
        </View>
      ) : null}
      {photos.length > 0 ? (
        <View style={styles.thumbs}>
          {photos.map((row) => {
            const source = sourceOf(row, media);
            return (
              <View
                key={row.id}
                accessible
                accessibilityLabel={row.label}
                style={styles.thumbSlot}
              >
                {source ? (
                  <Image
                    source={source}
                    style={[styles.thumb, { backgroundColor: colors.surface }]}
                  />
                ) : row.missing ? (
                  <View
                    style={[
                      styles.thumb,
                      styles.centred,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.hairline,
                      },
                    ]}
                  >
                    <Icon
                      name="image-off"
                      size={22}
                      color={colors.textSecondary}
                    />
                  </View>
                ) : (
                  <View
                    style={[
                      styles.thumb,
                      styles.centred,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.hairline,
                      },
                    ]}
                  >
                    <Icon name="camera" size={22} color={colors.textMuted} />
                  </View>
                )}
                <RowPill pill={row.pill} onPress={showReason(row)} />
                <MissingLines row={row} style={styles.missingUnderThumb} />
              </View>
            );
          })}
        </View>
      ) : null}
      {recordings.length > 0 ? (
        <View
          style={[
            styles.box,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {recordings.map((row, i) => {
            const now = playingId === row.id && playing.playing;
            return (
              <View
                key={row.id}
                style={[
                  styles.row,
                  i > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.hairline,
                  },
                ]}
              >
                {row.mayPlay ? (
                  <Press
                    label={
                      now
                        ? words.pauseVoiceNote
                        : words.playVoiceNote(row.length ?? "")
                    }
                    onPress={() => play(row)}
                    style={styles.play}
                  >
                    <Icon
                      name={now ? "pause" : "play"}
                      size={20}
                      color={colors.textPrimary}
                    />
                  </Press>
                ) : (
                  <View style={styles.play}>
                    <Icon
                      name={row.missing ? "mic-off" : "waveform"}
                      size={20}
                      color={
                        row.missing ? colors.textSecondary : colors.textMuted
                      }
                    />
                  </View>
                )}
                <View
                  style={styles.fill}
                  accessible
                  accessibilityLabel={row.label}
                >
                  <HumText type="body-large" color={colors.textPrimary}>
                    {words.voiceNote}
                  </HumText>
                  <HumText type="meta" mono color={colors.textSecondary}>
                    {row.length}
                  </HumText>
                  <MissingLines row={row} />
                </View>
                <RowPill pill={row.pill} onPress={showReason(row)} />
              </View>
            );
          })}
        </View>
      ) : null}
      {camera ? (
        <PhotoCamera
          onTaken={(uri) => {
            setCamera(false);
            void save({ kind: "photo", uri, durationMs: null });
          }}
          onClose={() => setCamera(false)}
        />
      ) : null}
    </View>
  );
}

/** WO rule 20: who marked a file Missing, in which role and when, then why in quotes. */
function MissingLines({
  row,
  style,
}: {
  row: AttachmentRow;
  style?: StyleProp<TextStyle>;
}) {
  const { colors } = useShell();
  if (!row.missing) return null;
  return (
    <>
      <HumText type="meta" color={colors.textSecondary} style={style}>
        {row.missing}
      </HumText>
      <HumText type="meta" color={colors.textMuted} style={style}>
        {row.missingReason}
      </HumText>
    </>
  );
}

/** The camera, taking a photo to a file rather than base64 (flags' camera, #98). */
function PhotoCamera({
  onTaken,
  onClose,
}: {
  onTaken: (uri: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const [permission, requestPermission] = useCameraPermissions();
  const [size, setSize] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const camera = useRef<CameraView>(null);
  const take = async () => {
    const picture = await camera.current
      ?.takePictureAsync({ quality: 0.7, exif: false })
      .catch(() => undefined);
    if (picture?.uri) onTaken(picture.uri);
    else setFailed(true);
  };
  return (
    <FullScreenTask onRequestClose={onClose}>
      <View
        style={[
          styles.fill,
          { backgroundColor: colors.canvas, paddingTop: topInset },
        ]}
      >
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
          <View style={[styles.fill, styles.cameraBody]}>
            <HumText type="body" color={colors.textSecondary}>
              {words.cameraDenied}
            </HumText>
            <PrimaryButton
              label={
                permission?.canAskAgain === false
                  ? words.openSettings
                  : words.allowCamera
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
          style={[
            styles.cameraBody,
            { paddingBottom: bottomInset + spacing.lg },
          ]}
        >
          {failed ? (
            <HumText type="body" color={colors.redlineText}>
              {words.notSaved(words.aPhoto)}
            </HumText>
          ) : null}
          {permission?.granted ? (
            <PrimaryButton
              label={words.takePhoto}
              onPress={() => void take()}
            />
          ) : null}
          <TextButton label={words.cancel} onPress={onClose} />
        </View>
      </View>
    </FullScreenTask>
  );
}

const photoTileSize = 76;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centred: { alignItems: "center", justifyContent: "center" },
  group: { gap: spacing.sm },
  tiles: { flexDirection: "row", gap: spacing.sm },
  tile: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  dot: { width: 10, height: 10, borderRadius: radius.pill },
  thumbs: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  thumbSlot: { gap: spacing.unit, alignItems: "flex-start" },
  missingUnderThumb: { width: photoTileSize },
  thumb: {
    width: photoTileSize,
    height: photoTileSize,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  box: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  play: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  cameraBody: { padding: spacing.lg, gap: spacing.md },
});
