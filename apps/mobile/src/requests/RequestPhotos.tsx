import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { FullScreenTask } from "../shell/frame";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";

type Source = { uri: string; headers?: Record<string, string> };
export type PhotoSource = (id: string) => Source | null;

export function RequestPhotos({
  ids,
  content,
  online,
}: {
  ids: readonly string[];
  content: PhotoSource;
  online: boolean;
}) {
  const { colors, reduceMotion, type } = useShell();
  const [active, setActive] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const index = active ? Math.max(0, ids.indexOf(active)) : 0;
  const id = ids[index];
  if (!id) return null;
  const title = t("mobile.requests.evidence.title");
  const label =
    ids.length > 1 ? `${title} · ${index + 1} / ${ids.length}` : title;
  const source = online ? content(id) : null;
  const close = () => setActive(null);
  const blocked = !source || failed === id;
  const status = !online
    ? t("mobile.requests.evidence.offline")
    : !source
      ? t("mobile.requests.evidence.failed")
      : failed === id
        ? t("mobile.work-orders.copy.checklistCopy.tryAgain")
        : t("mobile.requests.evidence.open");
  return (
    <>
      <Press
        label={`${label}. ${status}`}
        onPress={
          !source
            ? undefined
            : () => {
                setFailed(null);
                setActive(id);
              }
        }
        state={{ disabled: !source }}
        style={[
          styles.preview,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        {blocked ? (
          <Icon
            name="image-off"
            size={iconSize.standard}
            color={colors.textMuted}
          />
        ) : (
          <Image
            key={id}
            accessible={false}
            source={source}
            resizeMode="contain"
            onError={() => setFailed(id)}
            style={[styles.thumb, { backgroundColor: colors.surfaceSubtle }]}
          />
        )}
        <View style={styles.flex}>
          <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
            {label}
          </HumText>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {status}
          </HumText>
        </View>
        {source && (
          <Icon
            name="eye"
            size={iconSize.standard}
            color={colors.textSecondary}
          />
        )}
      </Press>
      {active && source ? (
        <FullScreenTask
          animationType={reduceMotion ? "none" : "fade"}
          onRequestClose={close}
        >
          <GestureHandlerRootView
            style={[styles.flex, { backgroundColor: colors.canvas }]}
          >
            <SafeAreaProvider>
              <SafeAreaView
                style={styles.flex}
                accessibilityViewIsModal
                onAccessibilityEscape={close}
              >
                <View style={styles.header}>
                  <HumText
                    type="title-section"
                    color={colors.textPrimary}
                    accessibilityLiveRegion="polite"
                    accessibilityRole="header"
                  >
                    {label}
                  </HumText>
                </View>
                <PhotoDetail key={id} label={label} source={source} />
                <View style={styles.actions}>
                  {ids.length > 1 ? (
                    <>
                      <Press
                        label={t("mobile.requests.evidence.previous")}
                        style={styles.control}
                        state={{ disabled: index === 0 }}
                        onPress={
                          index > 0
                            ? () => setActive(ids[index - 1] ?? id)
                            : undefined
                        }
                      >
                        <Icon
                          name="chevron-left"
                          size={22}
                          color={
                            index > 0 ? colors.textPrimary : colors.textMuted
                          }
                        />
                      </Press>
                      <Press
                        label={t("mobile.requests.evidence.next")}
                        style={styles.control}
                        state={{ disabled: index === ids.length - 1 }}
                        onPress={
                          index < ids.length - 1
                            ? () => setActive(ids[index + 1] ?? id)
                            : undefined
                        }
                      >
                        <Icon
                          name="chevron-right"
                          size={22}
                          color={
                            index < ids.length - 1
                              ? colors.textPrimary
                              : colors.textMuted
                          }
                        />
                      </Press>
                    </>
                  ) : null}
                  <Press
                    label={t("mobile.work-orders.copy.workOrderCopy.close")}
                    onPress={close}
                    style={[
                      styles.control,
                      styles.close,
                      { backgroundColor: colors.inverseBg },
                    ]}
                  >
                    <Icon name="close" size={18} color={colors.textOnFill} />
                    <HumText type="body" color={colors.textOnFill}>
                      {t("mobile.work-orders.copy.workOrderCopy.close")}
                    </HumText>
                  </Press>
                </View>
              </SafeAreaView>
            </SafeAreaProvider>
          </GestureHandlerRootView>
        </FullScreenTask>
      ) : null}
    </>
  );
}

function limit(offset: number, size: number, frame: number) {
  "worklet";
  const max = Math.max(0, (size - frame) / 2);
  return Math.max(-max, Math.min(offset, max));
}

function PhotoDetail({ source, label }: { source: Source; label: string }) {
  const { colors, reduceMotion } = useShell();
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [ratio, setRatio] = useState(1);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const width = Math.min(frame.width, frame.height * ratio);
  const height = width / ratio;
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const start = useSharedValue({ x: 0, y: 0, scale: 1 });
  const pinch = usePinchGesture({
    onActivate: (event) => {
      start.set({
        x: event.focalX - frame.width / 2 - x.get(),
        y: event.focalY - frame.height / 2 - y.get(),
        scale: scale.get(),
      });
    },
    onUpdate: (event) => {
      const initial = start.get();
      const next = Math.max(1, Math.min(5, initial.scale * event.scale));
      scale.set(next);
      x.set(
        limit(
          event.focalX - frame.width / 2 - (initial.x * next) / initial.scale,
          width * next,
          frame.width,
        ),
      );
      y.set(
        limit(
          event.focalY - frame.height / 2 - (initial.y * next) / initial.scale,
          height * next,
          frame.height,
        ),
      );
    },
    onDeactivate: () => scheduleOnRN(setZoomed, scale.get() > 1),
  });
  const panStart = useSharedValue({ x: 0, y: 0 });
  const pan = usePanGesture({
    maxPointers: 1,
    onActivate: () => panStart.set({ x: x.get(), y: y.get() }),
    onUpdate: (event) => {
      if (event.numberOfPointers !== 1) return;
      x.set(
        limit(
          panStart.get().x + event.translationX,
          width * scale.get(),
          frame.width,
        ),
      );
      y.set(
        limit(
          panStart.get().y + event.translationY,
          height * scale.get(),
          frame.height,
        ),
      );
    },
  });
  const gestures = useSimultaneousGestures(pan, pinch);
  const transform = useAnimatedStyle(() => ({
    transform: [
      { translateX: limit(x.get(), width * scale.get(), frame.width) },
      { translateY: limit(y.get(), height * scale.get(), frame.height) },
      { scale: scale.get() },
    ],
  }));
  const zoom = zoomed
    ? t("mobile.requests.evidence.fit")
    : t("mobile.requests.evidence.zoom");
  if (failed)
    return (
      <View style={[styles.flex, styles.header]}>
        <Icon name="image-off" size={30} color={colors.textSecondary} />
        <HumText type="body" color={colors.textPrimary}>
          {t("mobile.requests.evidence.failed")}
        </HumText>
        <Press
          label={t("mobile.work-orders.copy.checklistCopy.tryAgain")}
          style={styles.control}
          onPress={() => setFailed(false)}
        >
          <HumText type="body" color={colors.textPrimary}>
            {t("mobile.work-orders.copy.checklistCopy.tryAgain")}
          </HumText>
        </Press>
      </View>
    );
  return (
    <>
      <GestureDetector gesture={gestures}>
        <View
          style={styles.clip}
          onLayout={({
            nativeEvent: {
              layout: { width, height },
            },
          }) => setFrame({ width, height })}
        >
          <Animated.Image
            source={source}
            resizeMode="contain"
            accessibilityLabel={spokenText(label)}
            onLoad={({ nativeEvent: { source } }) => {
              if (source.height && source.width)
                setRatio(source.width / source.height);
            }}
            onError={() => setFailed(true)}
            style={[styles.flex, transform]}
          />
        </View>
      </GestureDetector>
      <Press
        label={zoom}
        style={styles.control}
        onPress={() => {
          const timing = { duration: reduceMotion ? 0 : 180 };
          x.set(withTiming(0, timing));
          y.set(withTiming(0, timing));
          scale.set(withTiming(zoomed ? 1 : 2.5, timing));
          setZoomed(!zoomed);
        }}
      >
        <Icon name="search" size={18} color={colors.textPrimary} />
        <HumText type="body" color={colors.textPrimary}>
          {zoom}
        </HumText>
      </Press>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  clip: { flex: 1, overflow: "hidden" },
  preview: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    minHeight: 56,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  thumb: {
    width: "38%",
    maxWidth: 180,
    aspectRatio: 1.5,
    borderRadius: radius.md,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    flexWrap: "wrap",
  },
  header: {
    padding: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  control: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 48,
    minHeight: 48,
    gap: spacing.sm,
    borderRadius: radius.pill,
  },
  close: { paddingHorizontal: spacing.lg },
});
