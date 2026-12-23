import { t } from "@hum/i18n/mobile";
import {
  assetTypeIconShapes,
  equipmentPlate,
  type MainPhoto,
  mainPhotoPath,
  pictureRenditionPath,
  spokenText,
} from "@hum/session";
import { assetPicture } from "@hum/tokens";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  Image,
  type ImageSourcePropType,
  Modal,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { Press, useShell } from "../shell/ui";
import { BarButton, ScreenBar } from "../sites/ui";
import { keptPictureUri } from "./picture-shelf.ts";

export function TypeIconSvg({
  drawing,
  size,
  color,
}: {
  drawing: string | null;
  size: number;
  color: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {assetTypeIconShapes(drawing).map((shape) => {
        const key = JSON.stringify(shape);
        if (shape.kind === "path") return <Path key={key} d={shape.d} />;
        if (shape.kind === "circle")
          return <Circle key={key} cx={shape.cx} cy={shape.cy} r={shape.r} />;
        return (
          <Rect
            key={key}
            x={shape.x}
            y={shape.y}
            width={shape.width}
            height={shape.height}
            rx={shape.rx}
          />
        );
      })}
    </Svg>
  );
}

export type PictureSlot = keyof typeof assetPicture.native;

interface PictureAccessValue {
  server: string;
  token: string;
  personId: string;
  online: boolean;
  onChanged: () => void;
}

const Access = createContext<PictureAccessValue | null>(null);

export function usePictureAccess() {
  return useContext(Access);
}

export function PictureAccess({
  children,
  ...value
}: PictureAccessValue & { children: ReactNode }) {
  return <Access.Provider value={value}>{children}</Access.Provider>;
}

type PhotoSource = { uri: string; headers?: Record<string, string> };

/**
 * The slot's square (#349) and the photo itself for the viewer: each the
 * kept file of a photo on the person's assigned work, else Hum's protected
 * route with the session while online, else none. A slot falls back to a
 * kept original until its square is downloaded.
 */
function usePhotoSources(
  assetId: string,
  photo: MainPhoto | null,
  slot: PictureSlot,
): { square: PhotoSource | null; original: PhotoSource | null } {
  const access = useContext(Access);
  if (!access || !photo) return { square: null, original: null };
  const kept = (at: PictureSlot | null) =>
    keptPictureUri(access.server, access.personId, assetId, photo, at);
  const keptOriginal = kept(null);
  const keptSquare = kept(slot) ?? keptOriginal;
  const online = (path: string) =>
    access.online
      ? {
          uri: `${access.server}${path}`,
          headers: {
            // i18n-ignore: HTTP authorization scheme
            authorization: `Bearer ${access.token}`,
          },
        }
      : null;
  const path = mainPhotoPath(assetId, photo);
  return {
    square: keptSquare
      ? { uri: keptSquare }
      : online(pictureRenditionPath(path, "native", slot)),
    original: keptOriginal ? { uri: keptOriginal } : online(path),
  };
}

export type PhotoStatus = "loading" | "shown" | "failed";

export function AssetPicture({
  assetId,
  name,
  mainPhoto,
  type,
  slot,
  lane = false,
  muted = false,
  attempt = 0,
  onStatus,
  openable = false,
  style,
}: {
  assetId: string;
  name: string;
  mainPhoto: MainPhoto | null | undefined;
  type: { drawing: string | null } | null;
  slot: PictureSlot;
  lane?: boolean;
  muted?: boolean;
  attempt?: number;
  onStatus?: (status: PhotoStatus) => void;
  openable?: boolean;
  style?: ViewStyle;
}) {
  const { colors, look } = useShell();
  const next = look === "next";
  const { size, radius, icon } = assetPicture.native[slot];
  const plate = next ? null : equipmentPlate(type?.drawing ?? null, size);
  const { square: source, original } = usePhotoSources(
    assetId,
    mainPhoto ?? null,
    slot,
  );
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  const report = useRef(onStatus);
  report.current = onStatus;
  const box = { width: size, height: size, borderRadius: radius };
  const photoKey = mainPhoto
    ? `${mainPhoto.kind}:${mainPhoto.id}:${attempt}:${source?.uri ?? ""}`
    : null;
  const unavailable = photoKey !== null && source === null;
  const showPhoto = photoKey !== null && !unavailable && failedKey !== photoKey;
  const label = t("mobile.assets.picture.AssetPicture.label", { name });
  const canOpen = openable && showPhoto && loadedKey === photoKey;

  useEffect(() => {
    if (unavailable) report.current?.("failed");
  }, [unavailable]);

  if (!showPhoto && !type)
    return lane ? <View style={{ width: size }} /> : null;
  const image = (
    <View
      style={[styles.slot, box, muted ? styles.muted : null]}
      accessible={showPhoto && !canOpen}
      accessibilityRole={showPhoto && !canOpen ? "image" : undefined}
      accessibilityLabel={spokenText(showPhoto && !canOpen ? label : undefined)}
      importantForAccessibility={
        showPhoto && !canOpen ? "yes" : "no-hide-descendants"
      }
    >
      {type ? (
        <View
          style={[
            styles.tile,
            box,
            {
              // The new look's machine panel is already `focusBg`.
              backgroundColor: next ? colors.surface : colors.focusBg,
              borderColor: next ? colors.hairline : colors.focusBg,
            },
          ]}
        >
          {plate ? (
            <Svg
              width={size * 0.74}
              height={size * 0.74}
              viewBox="0 0 48 48"
              stroke={colors.focus}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <Path d={plate} />
            </Svg>
          ) : (
            <TypeIconSvg
              drawing={type.drawing}
              size={icon}
              color={colors.focus}
            />
          )}
        </View>
      ) : null}
      {showPhoto && source ? (
        <PhotoLayer
          key={photoKey}
          source={source}
          box={box}
          onStatus={(status) => {
            if (status === "failed") setFailedKey(photoKey);
            if (status === "shown") setLoadedKey(photoKey);
            report.current?.(status);
          }}
        />
      ) : null}
    </View>
  );
  if (!openable) return image;
  const close = () => setViewing(false);
  return (
    <View style={[styles.inline, style]}>
      {image}
      {canOpen ? (
        <Press
          label={label}
          onPress={() => setViewing(true)}
          style={StyleSheet.absoluteFill}
        >
          <View />
        </Press>
      ) : null}
      {viewing && canOpen && source ? (
        <Modal
          animationType="none"
          onRequestClose={close}
          presentationStyle="fullScreen"
        >
          <SafeAreaView
            edges={["left", "right", "bottom"]}
            style={[styles.viewer, { backgroundColor: colors.canvas }]}
          >
            <ScreenBar
              kind="screen"
              title={null}
              leading={
                <BarButton
                  label={t("mobile.assets.picture.AssetPicture.leading.label")}
                  onPress={close}
                />
              }
            />
            <Image
              source={original ?? source}
              resizeMode="contain"
              accessibilityLabel={spokenText(label)}
              style={styles.fullImage}
            />
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}

function PhotoLayer({
  source,
  box,
  onStatus,
}: {
  source: ImageSourcePropType;
  box: { width: number; height: number; borderRadius: number };
  onStatus: (status: PhotoStatus) => void;
}) {
  const { reduceMotion } = useShell();
  const fade = useRef(new Animated.Value(0)).current;
  const report = useRef(onStatus);
  report.current = onStatus;
  useEffect(() => {
    report.current("loading");
  }, []);
  return (
    <Animated.Image
      source={source}
      resizeMode="cover"
      style={[StyleSheet.absoluteFill, box, { opacity: fade }]}
      onLoad={() => {
        Animated.timing(fade, {
          toValue: 1,
          duration: reduceMotion ? 0 : assetPicture.fadeDuration,
          easing: Easing.bezier(0.23, 1, 0.32, 1),
          useNativeDriver: true,
        }).start();
        report.current("shown");
      }}
      onError={() => report.current("failed")}
    />
  );
}

const styles = StyleSheet.create({
  slot: { flexShrink: 0, overflow: "hidden" },
  inline: { flexShrink: 0, alignSelf: "flex-start" },
  viewer: { flex: 1 },
  fullImage: { width: "100%", flex: 1 },
  muted: { opacity: 0.6 },
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
});
