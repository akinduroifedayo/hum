import {
  MAX_NAMEPLATE_PHOTO_CHARS,
  type NameplateKey,
  type NotReadReason,
  type UnreadableReason,
} from "@hum/session";
import { humTheme, radius, spacing } from "@hum/tokens";
import { CameraView, useCameraPermissions } from "expo-camera";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Image, Linking, StyleSheet, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { FullScreenTask, Screen, useBottomInset } from "../shell/frame";
import { HumText, Press, useShell } from "../shell/ui";
import type { PlateForm, PlatePhoto } from "./nameplate.ts";

const notReadReason: Record<NotReadReason, string> = {
  cut_off: "it’s cut off",
  glare: "glare covers it",
  covered: "something covers it",
  worn: "it’s worn away",
  out_of_focus: "it’s out of focus",
};
const unreadable: Record<UnreadableReason, string> = {
  cut_off: "The plate is cut off. Fit the whole plate in the frame.",
  glare: "Glare covers the plate. Try again from straight on without glare.",
  out_of_focus:
    "The plate is out of focus. Hold the phone still and try again.",
  no_plate: "Hum couldn’t find a nameplate. Try again closer to the plate.",
};

/** The native pickers return a cache copy. The draft only keeps an in-memory preview. */
async function platePhoto(asset: {
  uri: string;
  base64?: string | null;
  mimeType?: string;
  width: number;
  height: number;
}): Promise<PlatePhoto> {
  const file = new File(asset.uri);
  try {
    const base64 = asset.base64 ?? (await file.base64());
    const jpeg = base64.startsWith("/9j/");
    return {
      uri: `data:${jpeg ? "image/jpeg" : (asset.mimeType ?? "image/jpeg")};base64,${base64}`,
      width: asset.width,
      height: asset.height,
      ...(jpeg && base64.length <= MAX_NAMEPLATE_PHOTO_CHARS ? { base64 } : {}),
    };
  } finally {
    const cache = Paths.cache.uri.replace(/\/?$/, "/");
    // A library original is never ours to remove.
    if (file.uri.startsWith(cache) && file.exists) file.delete();
  }
}

export function nameplateFieldReview(
  form: PlateForm,
  key: NameplateKey,
  label: string,
  value: string,
  formatRead: (value: string) => string,
): { label: string; help?: string; n?: number } {
  const { read } = form;
  if (read.kind !== "review" || read.cleared) return { label };
  const found = read.result.fields.find((field) => field.key === key);
  if (found && read.filled[key] !== undefined)
    return found.box
      ? { label: `${label} · AI · ${found.n}`, n: found.n }
      : {
          label: `${label} · AI`,
          help: "Hum inferred the asset type from the plate.",
        };
  if (found)
    return {
      label,
      n: found.box ? found.n : undefined,
      help: `Hum read ${formatRead(String(found.value))}.`,
    };
  const missed = read.result.not_read.find((field) => field.key === key);
  if (missed && !value.trim())
    return {
      label: `${label} · Not read · ${missed.n}`,
      n: missed.n,
      help: `Hum couldn’t read this field because ${notReadReason[missed.reason]}. You can type it from the plate.`,
    };
  return { label, n: missed?.n };
}

export function NameplatePanel({
  form,
  offline,
  fixedPhoto = false,
  selected,
  onSelect,
  onPhoto,
  onRead,
  onStop,
  onClear,
  onRemove,
}: {
  form: PlateForm;
  offline: boolean;
  fixedPhoto?: boolean;
  selected: number | undefined;
  onSelect: (n: number | undefined) => void;
  onPhoto: (photo: PlatePhoto) => void;
  onRead: (photo: PlatePhoto) => void;
  onStop: () => void;
  onClear: () => void;
  onRemove: () => void;
}) {
  const { colors, platform } = useShell();
  const { photo, read } = form;
  const [photoWidth, setPhotoWidth] = useState(0);
  const [camera, setCamera] = useState(false);
  const [problem, setProblem] = useState(false);
  const choosing = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const libraryLabel =
    platform === "ios" ? "Choose from Photos" : "Choose photo";
  const usePhoto = (next: PlatePhoto) => {
    setProblem(false);
    setCamera(false);
    onPhoto(next);
  };
  const choose = async () => {
    if (choosing.current) return;
    choosing.current = true;
    setProblem(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.65,
        base64: true,
        exif: false,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (!result.canceled && result.assets[0]) {
        const next = await platePhoto(result.assets[0]);
        if (mounted.current) usePhoto(next);
      }
    } catch {
      if (mounted.current) {
        setCamera(false);
        setProblem(true);
      }
    } finally {
      choosing.current = false;
    }
  };
  const openCamera = () => {
    onStop();
    setCamera(true);
  };
  const proposal = read.kind === "review" && !read.cleared;
  const pending = read.kind === "reading";
  const note = (() => {
    if (proposal)
      return "Check each numbered field against the matching box on the photo.";
    if (read.kind === "review")
      return "You cleared what Hum read. Fill in the fields from the photo.";
    if (pending)
      return "Reading the nameplate… Keep filling in the form. Hum only fills empty fields.";
    if (read.kind === "unreadable")
      return `${unreadable[read.reason]} Nothing was filled in.`;
    if (offline)
      return "No connection. You can fill in the fields from the photo and add the asset on this phone.";
    if (read.kind === "off")
      return "Hum doesn’t read photos at this site. Fill in the fields from the photo.";
    if (read.kind === "too_large")
      return "This photo is too large to read. Take a new photo, choose a smaller one, or fill in the fields yourself.";
    if (read.kind === "failed")
      return "Hum couldn’t read the photo just now. Try again or fill in the fields yourself.";
    return "Read the nameplate when you’re ready, or fill in the fields from the photo.";
  })();
  const ratio =
    photo && photo.width > 0 && photo.height > 0
      ? photo.width / photo.height
      : 1;
  const pictureWidth = Math.min(photoWidth, 340 * ratio);
  const boxes = proposal
    ? [
        ...read.result.fields.map((field) => ({
          ...field,
          look: read.filled[field.key] !== undefined ? "ai" : "edited",
        })),
        ...read.result.not_read.map((field) => ({ ...field, look: "unread" })),
      ]
    : [];

  return (
    <View
      style={[
        styles.card,
        { borderColor: colors.hairlineStrong, backgroundColor: colors.surface },
      ]}
    >
      {photo ? (
        <>
          <View
            style={styles.photoRow}
            onLayout={(event) => setPhotoWidth(event.nativeEvent.layout.width)}
          >
            <View
              style={[
                styles.photo,
                { width: pictureWidth, height: pictureWidth / ratio },
              ]}
            >
              <Image
                accessibilityLabel="Nameplate photo"
                source={{ uri: photo.uri }}
                resizeMode="stretch"
                style={StyleSheet.absoluteFill}
              />
              {boxes.map(({ n, box, look }) => {
                if (!box) return null;
                const accent =
                  look === "ai"
                    ? colors.focus
                    : selected === n
                      ? colors.textPrimary
                      : colors.textSecondary;
                return (
                  <Press
                    key={n}
                    label={`Photo mark ${n}`}
                    state={{ selected: selected === n }}
                    onPress={() => onSelect(n)}
                    style={{
                      position: "absolute",
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                      borderColor: accent,
                      borderWidth: selected === n ? 3 : 2,
                      borderStyle: look === "unread" ? "dashed" : "solid",
                    }}
                  >
                    <HumText
                      maxScale={1}
                      type="meta"
                      color={accent}
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: colors.surface,
                        paddingHorizontal: spacing.unit,
                      }}
                    >
                      {n}
                    </HumText>
                  </Press>
                );
              })}
            </View>
          </View>
          <HumText
            type="body"
            color={colors.textSecondary}
            accessibilityLiveRegion="polite"
          >
            {note}
          </HumText>
          {proposal && read.result.also_on_plate.length > 0 ? (
            <View>
              <HumText type="meta" color={colors.textSecondary}>
                Also on the plate · not added
              </HumText>
              <HumText type="body" color={colors.textPrimary}>
                {read.result.also_on_plate.join(" · ")}
              </HumText>
            </View>
          ) : null}
          <View style={styles.actions}>
            {pending ? (
              <TextButton label="Stop reading" onPress={onStop} />
            ) : null}
            {proposal ? (
              <TextButton label="Clear what Hum read" onPress={onClear} />
            ) : null}
            {!offline &&
            (read.kind === "idle" ||
              read.kind === "failed" ||
              read.kind === "off") ? (
              <TextButton
                label="Read the nameplate"
                onPress={() => onRead(photo)}
              />
            ) : null}
            {fixedPhoto ? null : (
              <>
                <TextButton label="Retake photo" onPress={openCamera} />
                <TextButton
                  label={libraryLabel}
                  onPress={() => void choose()}
                />
                <TextButton label="Remove photo" onPress={onRemove} />
              </>
            )}
          </View>
        </>
      ) : (
        <>
          <HumText
            type="title-section"
            accessibilityRole="header"
            color={colors.textPrimary}
          >
            Start from a nameplate photo
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            Get the whole plate, straight on, with no glare. You can also fill
            in the fields yourself.
          </HumText>
          <View style={styles.actions}>
            <TextButton label="Take photo" onPress={openCamera} />
            <TextButton label={libraryLabel} onPress={() => void choose()} />
          </View>
        </>
      )}
      {problem ? (
        <HumText type="body" color={colors.textSecondary}>
          Hum couldn’t open that photo. Choose another or fill in the fields
          yourself.
        </HumText>
      ) : null}
      {camera ? (
        <NameplateCamera
          onClose={() => setCamera(false)}
          onUse={usePhoto}
          onChoose={() => void choose()}
          libraryLabel={libraryLabel}
        />
      ) : null}
    </View>
  );
}

function NameplateCamera({
  onClose,
  onUse,
  onChoose,
  libraryLabel,
}: {
  onClose: () => void;
  onUse: (photo: PlatePhoto) => void;
  onChoose: () => void;
  libraryLabel: string;
}) {
  const colors = humTheme.dark;
  const inset = useBottomInset();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [size, setSize] = useState<string>();
  const [photo, setPhoto] = useState<PlatePhoto | null>(null);
  const take = async () => {
    if (busy || !ready) return;
    setBusy(true);
    try {
      const shot = await camera.current?.takePictureAsync({
        base64: true,
        quality: 0.65,
        exif: false,
      });
      if (shot) {
        const next = await platePhoto(shot);
        setProblem(false);
        setReady(false);
        setPhoto(next);
      }
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FullScreenTask onRequestClose={onClose}>
      <Screen
        accessibilityViewIsModal
        style={[styles.fill, { backgroundColor: colors.canvas }]}
      >
        {photo ? (
          <Image
            accessibilityLabel="Captured nameplate photo"
            source={{ uri: photo.uri }}
            resizeMode="contain"
            style={styles.fill}
          />
        ) : permission?.granted ? (
          <View style={styles.fill}>
            <CameraView
              ref={camera}
              style={styles.fill}
              facing="back"
              enableTorch={torch}
              pictureSize={size}
              onCameraReady={async () => {
                const sizes = await camera.current
                  ?.getAvailablePictureSizesAsync()
                  .catch((): string[] => []);
                const usable = sizes
                  ?.map((option) => ({
                    option,
                    side: Math.max(...option.split("x").map(Number)),
                  }))
                  .filter(({ side }) => side <= 2048)
                  .sort((a, b) => b.side - a.side);
                setSize(usable?.[0]?.option);
                setReady(true);
              }}
            />
            <View
              pointerEvents="none"
              style={[styles.guide, { borderColor: colors.textPrimary }]}
            />
          </View>
        ) : (
          <View style={[styles.fill, styles.controls]}>
            <HumText type="body" color={colors.textPrimary}>
              Allow camera access to take a nameplate photo.
            </HumText>
            <PrimaryButton
              label={
                permission?.canAskAgain === false
                  ? "Open settings"
                  : "Allow camera"
              }
              onPress={() => {
                if (permission?.canAskAgain === false)
                  void Linking.openSettings();
                else void requestPermission();
              }}
            />
          </View>
        )}
        <View style={[styles.controls, { paddingBottom: inset + spacing.md }]}>
          {problem ? (
            <HumText type="body" color={colors.textPrimary}>
              Hum couldn’t take that photo. Try again.
            </HumText>
          ) : null}
          {!photo && permission?.granted ? (
            <>
              <HumText type="body" color={colors.textPrimary}>
                Fit the whole plate in the frame. Straight on, no glare, held
                still.
              </HumText>
              <PrimaryButton
                label="Take photo"
                loading={busy}
                disabled={!ready}
                onPress={() => void take()}
              />
            </>
          ) : null}
          {photo ? (
            <PrimaryButton label="Use photo" onPress={() => onUse(photo)} />
          ) : null}
          <View style={styles.actions}>
            <CameraAction label="Cancel" onPress={onClose} />
            <CameraAction label={libraryLabel} onPress={onChoose} />
            {photo ? (
              <CameraAction label="Retake" onPress={() => setPhoto(null)} />
            ) : permission?.granted ? (
              <CameraAction
                label={torch ? "Turn torch off" : "Turn torch on"}
                onPress={() => setTorch(!torch)}
              />
            ) : null}
          </View>
        </View>
      </Screen>
    </FullScreenTask>
  );
}

function CameraAction({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Press label={label} onPress={onPress} style={styles.cameraAction}>
      <HumText type="body" color={humTheme.dark.textPrimary}>
        {label}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: {
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    gap: spacing.sm,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg },
  photoRow: { alignItems: "center" },
  photo: { overflow: "hidden", borderRadius: radius.md },
  guide: {
    position: "absolute",
    left: "8%",
    right: "8%",
    top: "28%",
    bottom: "28%",
    borderRadius: radius.md,
    borderWidth: 2,
  },
  controls: { padding: spacing.lg, gap: spacing.md },
  cameraAction: { minHeight: 48, justifyContent: "center" },
});
