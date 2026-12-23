import {
  durationText,
  levelOfDecibels,
  type MediaKind,
  peaksFromLevels,
  type Role,
  spokenText,
  waveformFailure,
} from "@hum/session";
import type { MediaItem } from "@hum/sync/device";
import { nextPhoneSizes, radius, spacing } from "@hum/tokens";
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
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Image,
  Linking,
  Platform,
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
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { closeOutCopy, workOrderCopy as words } from "./copy.ts";
import { LiveTranscript } from "./LiveTranscript";
import { HIDDEN, type LivePreview, livePreview } from "./live-transcript.ts";
import {
  type AttachmentRow,
  type AttachResult,
  attachmentsOf,
  type FileLimit,
  playbackText,
  stoppedText,
} from "./media.ts";
import { SyncState } from "./next/steps-activity";
import { StepNote } from "./next/steps-kit";
import { phoneLang, phoneRecognizer } from "./speech.ts";
import type { WorkOrderNode } from "./store.ts";
import {
  logRecorderStartFailure,
  type VoiceEvent,
  type VoiceMode,
  type VoicePhase,
  type VoicePreference,
  voiceActionOf,
  voiceLabelOf,
  voiceModeOf,
} from "./voice-capture.ts";
import { Waveform } from "./Waveform";

type Source = { uri: string; headers?: Record<string, string> };

/** What the work order page needs for photos and recordings (#160). */
export interface PhoneMedia {
  itemsOf: (workOrderId: string) => MediaItem[];
  reportPhotos?: ((workOrderId: string) => string[]) | undefined;
  /** The person's roles at the open site. */
  roles: readonly Role[];
  /** A guest, whose phone holds only work assigned to them (#176). */
  guest?: boolean;
  personId: string;
  limit: FileLimit;
  attach: (
    workOrderId: string,
    taken: {
      kind: MediaKind;
      uri: string;
      durationMs: number | null;
      peaks?: number[] | null;
    },
    draft?: { mayQueue: () => boolean },
  ) => Promise<AttachResult>;
  /** A recording's 48 peaks from Hum, for a person who may play it (#282); null when it has none. */
  peaks: (mediaId: string) => Promise<number[] | null>;
  /** Hum's copy of a verified file, sent with the session token; null where it may not be sent. */
  content: (mediaId: string) => Source | null;
}

const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

const noun = (kind: MediaKind) =>
  kind === "photo" ? words.aPhoto : words.aVoiceNote;

const sourceOf = (row: AttachmentRow, media: PhoneMedia): Source | null =>
  row.path ? { uri: row.path } : row.verified ? media.content(row.id) : null;

/** Photos and recordings after Plan: the capture row, thumbnails and voice notes (DESIGN.md #145). */
export function Attachments({
  record,
  onReveal,
  heading = true,
  voice,
  onVoiceBusy,
  online = true,
}: {
  record:
    | { media: PhoneMedia; order: WorkOrderNode }
    | { onRecording: (draft: { uri: string; durationMs: number }) => void };
  /** Brings a refusal or failure into view when it appears (its y and height in this section). */
  onReveal?: (y: number, height: number) => void;
  /** The close-out sheet's capture row has no section title (#162 P1). */
  heading?: boolean;
  /** Only the AI-enabled close-out uses hold to talk. */
  voice?: VoicePreference;
  onVoiceBusy?: (busy: boolean) => void;
  /** For the live transcript: without an offline speech model it needs a connection (#408). */
  online?: boolean;
}) {
  const { colors, reduceMotion, fontScale, look } = useShell();
  const next = look === "next";
  const media = "media" in record ? record.media : null;
  const view =
    "media" in record
      ? attachmentsOf(
          record.media.itemsOf(record.order.id),
          {
            roles: record.media.roles,
            personId: record.media.personId,
            guest: record.media.guest,
          },
          record.order.status,
          record.media.limit,
        )
      : { capture: true, rows: [] };
  const [camera, setCamera] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Every recording reads its meter: the live waveform and the saved
  // peaks (#282) come from it.
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 250);
  const levels = useRef<number[]>([]);
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const capture = useRef({
    phase: "idle" as VoicePhase,
    mode: "toggle" as VoiceMode,
    started: 0,
    cancelled: false,
    mounted: false,
  });
  const [toggle, setToggle] = useState(() => voice?.tapToToggle() ?? false);
  const [preview, setPreview] = useState<LivePreview>(HIDDEN);
  const onlineNow = useRef(online);
  onlineNow.current = online;
  const liveTranscript = useRef<ReturnType<typeof livePreview> | null>(null);
  const liveWords = () => {
    liveTranscript.current ??= livePreview(
      phoneRecognizer,
      {
        online: () => onlineNow.current,
        lang: phoneLang(),
        ios: Platform.OS === "ios",
      },
      (next) => {
        if (capture.current.mounted) setPreview(next);
      },
    );
    return liveTranscript.current;
  };
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    capture.current.mounted = true;
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (live) setScreenReader(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      setScreenReader,
    );
    return () => {
      live = false;
      const active = capture.current;
      active.mounted = false;
      active.cancelled = true;
      subscription.remove();
      liveTranscript.current?.end();
      if (active.phase === "recording") {
        // The recorder hook releases the native recorder when this screen unmounts.
        void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
    };
  }, []);
  const mode = voice ? voiceModeOf(toggle, screenReader) : "toggle";
  const recording = phase === "recording";
  useEffect(() => {
    if (recording && recorderState.metering !== undefined)
      levels.current.push(levelOfDecibels(recorderState.metering));
  }, [recording, recorderState.durationMillis, recorderState.metering]);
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
    peaks?: number[] | null;
  }) => {
    try {
      if ("onRecording" in record) {
        if (
          taken.kind === "recording" &&
          taken.durationMs &&
          taken.durationMs > 0
        )
          record.onRecording({ uri: taken.uri, durationMs: taken.durationMs });
        else say(words.notSaved(words.aVoiceNote));
        return;
      }
      const result = await record.media.attach(record.order.id, taken);
      say(result.ok ? null : result.problem);
    } catch {
      say(words.notSaved(noun(taken.kind)));
    }
  };
  const setVoicePhase = (next: VoicePhase) => {
    capture.current.phase = next;
    if (capture.current.mounted) {
      setPhase(next);
      onVoiceBusy?.(next !== "idle");
    }
  };
  const start = async () => {
    const active = capture.current;
    active.mode = mode;
    active.cancelled = false;
    active.started = Date.now();
    setVoicePhase("starting");
    let audioMode = false;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!active.mounted) return;
      if (!permission.granted) {
        say(words.microphoneDenied);
        return;
      }
      if (active.cancelled) return;
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      audioMode = true;
      if (!active.mounted || active.cancelled) return;
      await recorder.prepareToRecordAsync();
      if (!active.mounted) return;
      if (active.cancelled) {
        await recorder.stop();
        return;
      }
      player.pause();
      levels.current = [];
      recorder.record();
      active.started = Date.now();
      setVoicePhase("recording");
      say(null);
      AccessibilityInfo.announceForAccessibility(words.recordingNow);
      // The live words start only once the recording has (#408).
      if (voice) void liveWords().begin();
    } catch (err) {
      logRecorderStartFailure(err);
      if (active.mounted) say(words.notSaved(words.aVoiceNote));
    } finally {
      if (active.phase === "starting") {
        if (audioMode)
          await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
        setVoicePhase("idle");
      }
    }
  };
  const stop = async (discard: boolean) => {
    liveTranscript.current?.end();
    setVoicePhase("stopping");
    try {
      const ms = recorder.getStatus().durationMillis;
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      if (!capture.current.mounted || discard) return;
      AccessibilityInfo.announceForAccessibility(stoppedText(ms));
      if (recorder.uri)
        await save({
          kind: "recording",
          uri: recorder.uri,
          durationMs: ms,
          peaks: peaksFromLevels(levels.current),
        });
      else say(words.notSaved(words.aVoiceNote));
    } catch {
      if (capture.current.mounted) say(words.notSaved(words.aVoiceNote));
    } finally {
      setVoicePhase("idle");
    }
  };
  const voiceEvent = (event: VoiceEvent) => {
    const active = capture.current;
    const action = voiceActionOf(
      active.phase === "idle" ? mode : active.mode,
      active.phase,
      event,
      Date.now() - active.started,
    );
    if (action === "start") void start();
    else if (active.phase === "starting" && action === "discard")
      active.cancelled = true;
    else if (action === "stop" || action === "discard")
      void stop(action === "discard");
  };
  const [asked, setAsked] = useState<{ id: string; at: number } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const pendingSeek = useRef<number | null>(null);
  const load = (row: AttachmentRow): boolean => {
    if (playingId === row.id && failedId !== row.id) return true;
    const source = media ? sourceOf(row, media) : null;
    if (!source) return false;
    pendingSeek.current = null;
    player.pause();
    player.replace(source);
    setPlayingId(row.id);
    setFailedId(null);
    setAsked({ id: row.id, at: Date.now() });
    return true;
  };
  const play = (row: AttachmentRow) => {
    if (playingId === row.id && playing.playing) {
      player.pause();
      return;
    }
    const fresh = playingId !== row.id || failedId === row.id;
    if (!load(row)) return;
    if (
      !fresh &&
      (playing.didJustFinish || playing.currentTime >= playing.duration)
    )
      void player.seekTo(0);
    player.play();
  };
  const seek = (row: AttachmentRow, ms: number) => {
    // Expo keeps an ended Android player seekable, though isLoaded is false.
    const ended =
      playingId === row.id &&
      failedId !== row.id &&
      playing.playbackState === "ended";
    if (!load(row)) return;
    if (player.isLoaded || ended) void player.seekTo(ms / 1000);
    else pendingSeek.current = ms / 1000;
  };
  useEffect(() => {
    const seconds = pendingSeek.current;
    if (!playingId || !playing.isLoaded || !player.isLoaded || seconds === null)
      return;
    pendingSeek.current = null;
    void player.seekTo(seconds);
  }, [player, playing.isLoaded, playingId]);
  // A play that never loads, or a player that reports a failure, shows
  // `Couldn't play this recording.` under its row (#282).
  useEffect(() => {
    if (!asked || playing.isLoaded) return;
    if (/fail|error/i.test(playing.playbackState ?? "")) {
      setFailedId(asked.id);
      return;
    }
    const wait = setTimeout(
      () => setFailedId(asked.id),
      Math.max(0, asked.at + LOAD_TIMEOUT_MS - Date.now()),
    );
    return () => clearTimeout(wait);
  }, [asked, playing.isLoaded, playing.playbackState]);

  if (!view.capture && view.rows.length === 0) return null;
  const photos = view.rows.filter((r) => r.kind === "photo");
  const recordings = view.rows.filter((r) => r.kind === "recording");
  const timer = durationText(recorderState.durationMillis);
  const mic = voiceLabelOf(
    phase === "idle" ? mode : capture.current.mode,
    phase,
    recorderState.durationMillis,
  );
  const busy = phase !== "idle";
  const showReason = (row: AttachmentRow) =>
    row.pill.reason
      ? () => Alert.alert(row.pill.label, row.pill.reason ?? "")
      : undefined;
  const tileLook = next && [
    styles.nextTile,
    { borderColor: colors.buttonOutline },
  ];
  return (
    <View style={styles.group}>
      {heading ? (
        <HumText
          type={next ? "title-section" : "body"}
          color={next ? colors.textPrimary : colors.textSecondary}
          accessibilityRole="header"
        >
          {words.photosAndRecordings}
        </HumText>
      ) : null}
      {view.capture ? (
        <View
          style={[
            styles.tiles,
            fontScale >= largeTextScale && styles.tilesStacked,
          ]}
        >
          {media && (
            <Press
              label={words.photo}
              state={{ disabled: busy }}
              onPress={
                busy
                  ? undefined
                  : () => {
                      say(null);
                      setCamera(true);
                    }
              }
              style={[
                styles.tile,
                {
                  minHeight: voice ? 80 : 50,
                  backgroundColor: colors.surface,
                  borderColor: colors.hairlineStrong,
                },
                tileLook,
              ]}
            >
              <Icon name="camera" size={22} color={colors.textPrimary} />
              <HumText type="body-large" color={colors.textPrimary}>
                {words.photo}
              </HumText>
            </Press>
          )}
          <Press
            label={
              voice
                ? mic.a11y
                : recording
                  ? `${words.stopRecording}, ${timer}`
                  : words.voiceNote
            }
            hint={voice && phase === "idle" ? mic.detail : undefined}
            state={{ busy: phase === "starting" || phase === "stopping" }}
            onPress={() => voiceEvent("press")}
            onPressIn={() => voiceEvent("press_in")}
            onPressOut={() => voiceEvent("press_out")}
            style={[
              styles.tile,
              voice && [
                styles.voiceTile,
                fontScale >= largeTextScale && styles.voiceTileStacked,
              ],
              {
                minHeight: voice ? 56 : 50,
                backgroundColor: colors.surface,
                borderColor: recording ? colors.redline : colors.hairlineStrong,
              },
              tileLook,
              next && recording && { borderColor: colors.redline },
            ]}
          >
            {recording ? (
              <View style={[styles.dot, { backgroundColor: colors.redline }]} />
            ) : (
              <Icon name="mic" size={22} color={colors.textPrimary} />
            )}
            {voice ? (
              <View style={styles.voiceText}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {mic.title}
                </HumText>
                {mic.detail ? (
                  <HumText
                    type="meta"
                    mono={recording && !next}
                    tabular={next}
                    color={colors.textSecondary}
                  >
                    {recording ? timer : mic.detail}
                  </HumText>
                ) : null}
                {recording ? (
                  reduceMotion ? (
                    <Icon
                      name="waveform"
                      size={20}
                      color={colors.textSecondary}
                    />
                  ) : (
                    <RecordingWave
                      elapsedMs={recorderState.durationMillis}
                      decibels={recorderState.metering}
                    />
                  )
                ) : null}
              </View>
            ) : (
              <HumText
                type="body-large"
                mono={recording && !next}
                tabular={next}
                color={colors.textPrimary}
              >
                {recording ? timer : words.voiceNote}
              </HumText>
            )}
          </Press>
        </View>
      ) : null}
      {voice ? (
        <LiveTranscript
          preview={preview}
          onOpenSettings={phoneRecognizer.openSettings}
        />
      ) : null}
      {voice && view.capture && !screenReader ? (
        <Press
          role="switch"
          label={closeOutCopy.voice.toggle}
          state={{ checked: toggle, disabled: busy }}
          onPress={
            busy
              ? undefined
              : () => {
                  try {
                    voice.setTapToToggle(!toggle);
                    setToggle(!toggle);
                  } catch {
                    say(closeOutCopy.voice.preferenceFailed);
                  }
                }
          }
          style={[styles.voicePreference, { borderColor: colors.hairline }]}
        >
          <HumText type="meta" color={colors.textSecondary}>
            {closeOutCopy.voice.toggle}:{" "}
            {toggle ? closeOutCopy.voice.on : closeOutCopy.voice.off}
          </HumText>
        </Press>
      ) : null}
      {problem ? (
        <View
          accessibilityLiveRegion="polite"
          onLayout={(e) =>
            onReveal?.(e.nativeEvent.layout.y, e.nativeEvent.layout.height)
          }
        >
          {next ? (
            <StepNote icon="alert" color={colors.redlineText} polite={false}>
              {problem}
            </StepNote>
          ) : (
            <HumText type="body" color={colors.redlineText}>
              {problem}
            </HumText>
          )}
        </View>
      ) : null}
      {media && photos.length > 0 ? (
        <View style={styles.thumbs}>
          {photos.map((row) => {
            const source = sourceOf(row, media);
            return (
              <View
                key={row.id}
                accessible
                accessibilityLabel={spokenText(row.label)}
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
                {next ? (
                  <View style={styles.nextState}>
                    <SyncState {...row.pill} onPress={showReason(row)} />
                  </View>
                ) : (
                  <RowPill
                    pill={row.pill}
                    icon={row.pill.tone === "slate" ? "image-off" : undefined}
                    onPress={showReason(row)}
                  />
                )}
                <MissingLines row={row} style={styles.missingUnderThumb} />
              </View>
            );
          })}
        </View>
      ) : null}
      {media && recordings.length > 0 ? (
        <View
          style={[
            styles.box,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
            next && styles.nextBox,
          ]}
        >
          {recordings.map((row, i) => {
            const loaded = playingId === row.id;
            return (
              <RecordingRow
                key={row.id}
                row={row}
                first={i === 0}
                media={media}
                player={loaded ? playing : null}
                loading={loaded && failedId !== row.id && !playing.isLoaded}
                failed={failedId === row.id}
                onPlay={() => play(row)}
                onSeek={(ms) => seek(row, ms)}
                showReason={showReason(row)}
              />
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

/** A play that hasn't loaded in this long has failed (#282). */
const LOAD_TIMEOUT_MS = 15_000;

type PlayerStatus = {
  playing: boolean;
  currentTime: number;
  duration: number;
  didJustFinish: boolean;
};

/**
 * One voice note (DESIGN.md › Recording row and Recording waveform, #282):
 * the 44pt play button, its waveform and mono time, and its state pill. A
 * person who may not play sees no button and no waveform; its peaks are
 * never asked for. At large text sizes the waveform takes the full width
 * under the row, and the label and state pill go under the waveform,
 * left-aligned with the track: the pill beside the label when both fit,
 * else under it, never cut off (#802). A row with no waveform keeps its
 * layout, the pill wrapping under the label the same way.
 */
function RecordingRow({
  row,
  first,
  media,
  player,
  loading,
  failed,
  onPlay,
  onSeek,
  showReason,
}: {
  row: AttachmentRow;
  first: boolean;
  media: PhoneMedia;
  /** The player's status when this row is the one loaded, else null. */
  player: PlayerStatus | null;
  loading: boolean;
  failed: boolean;
  onPlay: () => void;
  onSeek: (ms: number) => void;
  showReason?: () => void;
}) {
  const { colors, fontScale, look } = useShell();
  const next = look === "next";
  const [fromHum, setFromHum] = useState<number[] | null>(null);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const wantsHum = row.mayPlay && row.verified && row.peaks === null;
  useEffect(() => {
    if (!wantsHum) return;
    let live = true;
    void media
      .peaks(row.id)
      .then((peaks) => {
        if (live) setFromHum(peaks);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [wantsHum, media, row.id]);
  const now = player?.playing === true;
  const ended =
    !player ||
    player.didJustFinish ||
    (player.duration > 0 && player.currentTime > player.duration);
  const durationMs =
    player && player.duration > 0
      ? Math.round(player.duration * 1000)
      : (row.durationMs ?? 0);
  const positionMs = scrubMs ?? (ended ? 0 : (player?.currentTime ?? 0) * 1000);
  const time =
    scrubMs !== null
      ? words.playbackPosition(
          durationText(Math.floor(scrubMs / 1000) * 1000),
          row.length ?? "",
        )
      : playbackText(row.length ?? "", player);
  const large = fontScale >= largeTextScale;
  const wave = row.mayPlay ? (
    <Waveform
      peaks={row.peaks ?? fromHum}
      durationMs={durationMs}
      positionMs={positionMs}
      loading={loading}
      onSeek={onSeek}
      onScrub={setScrubMs}
    />
  ) : null;
  const failure = waveformFailure();
  // #802: at 200% and AX sizes the row reflows into three bands, with
  // nothing measured: the button and time, the waveform at full width, then
  // the label and pill under it, the pill wrapping under the label when
  // both don't fit.
  const banded = wave !== null && large;
  const pill = next ? (
    <SyncState
      {...row.pill}
      icon={row.pill.tone === "slate" ? "mic-off" : undefined}
      onPress={showReason}
    />
  ) : (
    <RowPill
      pill={row.pill}
      icon={row.pill.tone === "slate" ? "mic-off" : undefined}
      onPress={showReason}
      fit={large}
    />
  );
  const labelText = (
    <View accessible accessibilityLabel={spokenText(row.label)}>
      <HumText type="body-large" color={colors.textPrimary}>
        {row.playRestricted
          ? words.restrictedRecording(row.length ?? "")
          : words.voiceNote}
      </HumText>
      {row.playRestricted || wave ? null : (
        <HumText
          type="meta"
          mono={!next}
          tabular={next}
          color={colors.textSecondary}
        >
          {time}
        </HumText>
      )}
    </View>
  );
  return (
    <View
      style={[
        styles.recording,
        !first && {
          borderTopWidth: next ? 1 : StyleSheet.hairlineWidth,
          borderTopColor: colors.hairline,
        },
      ]}
    >
      <View style={styles.row}>
        {row.mayPlay ? (
          <Press
            label={
              now ? words.pauseVoiceNote : words.playVoiceNote(row.length ?? "")
            }
            state={{ disabled: loading }}
            onPress={loading ? undefined : onPlay}
            style={[styles.play, { backgroundColor: colors.surfaceSubtle }]}
          >
            <Icon
              name={now ? "pause" : "play"}
              size={20}
              color={colors.textPrimary}
            />
          </Press>
        ) : row.playRestricted ? null : (
          <View style={styles.play}>
            <Icon
              name={row.missing ? "mic-off" : "waveform"}
              size={20}
              color={row.missing ? colors.textSecondary : colors.textMuted}
            />
          </View>
        )}
        {banded ? (
          // 200% text and AX sizes: the time stays on the button's line (#282),
          // taking the rest of it and wrapping between words, never past the card.
          <HumText
            type="meta"
            mono={!next}
            tabular={next}
            color={colors.textSecondary}
            style={styles.timeBeside}
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {time}
          </HumText>
        ) : null}
        {banded ? null : (
          <View style={styles.fill}>
            {large ? (
              // Large text with no waveform (#811 verdict): the pill wraps
              // under the label when both don't fit, never squeezing it.
              <View style={styles.meta}>
                {labelText}
                {pill}
              </View>
            ) : (
              labelText
            )}
            {row.playRestricted ? (
              <HumText type="meta" color={colors.textSecondary}>
                {words.recordingPermission}
              </HumText>
            ) : null}
            {wave && !large ? (
              <View style={styles.waveLine}>
                {wave}
                <HumText
                  type="meta"
                  mono={!next}
                  tabular={next}
                  color={colors.textSecondary}
                  importantForAccessibility="no"
                  accessibilityElementsHidden
                >
                  {time}
                </HumText>
              </View>
            ) : null}
            <MissingLines row={row} />
          </View>
        )}
        {large ? null : pill}
      </View>
      {banded ? (
        <>
          <View style={styles.waveFull}>{wave}</View>
          <View style={styles.under}>
            <View style={styles.meta}>
              {labelText}
              {pill}
            </View>
            <MissingLines row={row} />
          </View>
        </>
      ) : null}
      {failed ? (
        <View style={styles.failure}>
          <HumText type="meta" color={colors.textSecondary}>
            {failure.text}
          </HumText>
          <TextButton label={failure.retry} onPress={onPlay} />
        </View>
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
export function PhotoCamera({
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

function RecordingWave({
  elapsedMs,
  decibels,
}: {
  elapsedMs: number;
  decibels?: number;
}) {
  const { colors } = useShell();
  const [levels, setLevels] = useState<number[]>([]);
  useEffect(() => {
    if (elapsedMs > 0 && decibels !== undefined) {
      const level = Math.max(0, Math.min(1, (decibels + 60) / 60));
      setLevels((samples) => [
        ...samples.slice(-7),
        spacing.unit + level * spacing.md,
      ]);
    }
  }, [elapsedMs, decibels]);
  if (levels.length === 0)
    return <Icon name="waveform" size={20} color={colors.textSecondary} />;
  return (
    <View
      style={styles.wave}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {levels.map((height, index) => (
        <View
          key={index}
          style={[
            styles.waveBar,
            { height, backgroundColor: colors.textSecondary },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centred: { alignItems: "center", justifyContent: "center" },
  group: { gap: spacing.sm },
  voiceTile: { flex: 2, alignSelf: "center" },
  voiceTileStacked: { alignSelf: "stretch" },
  tilesStacked: { flexDirection: "column" },
  wave: {
    height: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  waveBar: { width: spacing.unit, borderRadius: radius.pill },
  voiceText: { flex: 1 },
  voicePreference: {
    minHeight: 44,
    justifyContent: "center",
    alignSelf: "flex-end",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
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
  nextTile: {
    minHeight: nextPhoneSizes.barButton.height,
    borderWidth: 1,
    borderRadius: nextPhoneSizes.check.buttonRadius,
  },
  nextState: { maxWidth: 120 },
  nextBox: { borderWidth: 1, borderRadius: nextPhoneSizes.card.radius },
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
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  recording: { paddingBottom: spacing.unit },
  waveLine: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  waveFull: { paddingHorizontal: spacing.md },
  timeBeside: { flex: 1 },
  // Under the waveform, at the track's left edge: the label, then the
  // pill beside it or, when both don't fit, on the line under it (#802);
  // then who marked the file Missing and why (WO rule 20).
  under: {
    gap: spacing.unit,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.unit,
    paddingBottom: spacing.sm,
  },
  meta: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    rowGap: spacing.unit,
  },
  failure: {
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  cameraBody: { padding: spacing.lg, gap: spacing.md },
});
