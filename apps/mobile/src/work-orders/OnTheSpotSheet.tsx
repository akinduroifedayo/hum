import { t } from "@hum/i18n/mobile";
import {
  type OnTheSpotWork,
  spokenText,
  titleProblem,
  type Urgency,
  urgencies,
  urgencyLabels,
  urgencyLines,
  workTypeLabels,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Segments } from "../asset-types/ui";
import { revealDelta } from "../auth/look.ts";
import { PrimaryButton, TextButton } from "../auth/ui";
import { ScanScreen } from "../labels/ScanScreen";
import { useBack } from "../shell/back-handler.ts";
import { useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import {
  followSheetKeyboardTop,
  formSheetKeyboardInset,
} from "./close-out-draft-model.ts";
import { workOrderCopy as words } from "./copy.ts";
import { Choice, Input, type PhoneWorkOrders } from "./WorkOrdersScreen";

export function OnTheSpotSheet({
  data,
  source,
  offline,
  running,
  onClose,
}: {
  data: PhoneWorkOrders;
  source: NonNullable<NonNullable<PhoneWorkOrders["today"]>["onTheSpot"]>;
  offline: boolean;
  running: string[];
  onClose: () => void;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const top = useTopInset();
  const keyboardInset = useKeyboardInset(platform === "ios");
  // From the threshold Cancel takes its own trailing row above the full-width
  // title, and the help scrolls with the body so the keyboard leaves it room,
  // as on the Hold sheet (DESIGN.md › Header at large text (#502)).
  const large = fontScale >= largeTextScale;
  const [type, setType] = useState<OnTheSpotWork["work_type"]>("breakdown");
  const [assetId, setAsset] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [urgency, setUrgency] = useState<Urgency | null>(null);
  const [stopped, setStopped] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [tried, setTried] = useState(false);
  const submitted = useRef(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  useBack(onClose);
  const assets = data.assets.filter((a) => a.state !== "retired");
  const asset = assets.find((a) => a.id === assetId);
  const alreadyStopped = asset?.downtime?.restarted_at === null;
  const choose = (id: string | null) => {
    setAsset(id);
    setStopped(false);
    setScanError(false);
  };
  const save = () => {
    setTried(true);
    setSaveFailed(false);
    if (!asset || !urgency || titleProblem(title) || submitted.current) return;
    submitted.current = true;
    const result = source.start({
      asset_id: asset.id,
      location_id: asset.location_id,
      title,
      urgency,
      work_type: type,
      machine_stopped: stopped || alreadyStopped,
    });
    if (result.ok) onClose();
    else {
      submitted.current = false;
      setSaveFailed(true);
    }
  };
  // iOS: when the keyboard and the bar coming into flow shrink the body after
  // a field takes focus, UIScrollView keeps its offset and leaves the field
  // behind the bar, so the body scrolls it whole above the bar (`clear` is a
  // docked bar's overlap). Android's ScrollView scrolls its focused child back
  // on screen itself. While scanning, the focused field is the scan screen's.
  const reveal = (clear: number) => {
    const input = TextInput.State.currentlyFocusedInput();
    const body = scroll.current;
    if (platform !== "ios" || scanning || !input || !body) return;
    body.measureInWindow((_x, top, _w, height) =>
      input.measureInWindow((_fx, y, _fw, h) => {
        const delta = revealDelta(
          { top, height: height - clear },
          { top: y, height: h },
          spacing.lg,
        );
        if (delta !== 0)
          scroll.current?.scrollTo({
            y: Math.max(0, offset.current + delta),
            animated: !reduceMotion,
          });
      }),
    );
  };
  const help = (
    <HumText type="body" color={colors.textSecondary}>
      {t("mobile.onTheSpot.subtitle")}
    </HumText>
  );
  return (
    <Modal
      animationType="slide"
      presentationStyle={platform === "ios" ? "formSheet" : "fullScreen"}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: platform === "ios" ? spacing.md : top,
            paddingBottom: keyboardInset,
          },
        ]}
      >
        <View
          style={[
            styles.header,
            { borderColor: colors.hairline },
            large && styles.headerStacked,
          ]}
        >
          <View style={large ? styles.headingStacked : styles.fill}>
            <HumText
              accessibilityRole="header"
              type="title-section"
              color={colors.textPrimary}
            >
              {type === "breakdown"
                ? t("mobile.onTheSpot.titleBreakdown")
                : t("mobile.onTheSpot.titleSafety")}
            </HumText>
            {large ? null : help}
          </View>
          <TextButton
            label={words.cancel}
            onPress={onClose}
            align={large ? "end" : undefined}
          />
        </View>
        <PinnedBarScope
          style={styles.fill}
          bar={
            <PinnedActionBar>
              {saveFailed ? (
                <HumText
                  type="body"
                  color={colors.redlineText}
                  accessibilityLiveRegion="assertive"
                >
                  {t("mobile.onTheSpot.saveFailed")}
                </HumText>
              ) : null}
              <PrimaryButton
                gloved
                label={t("mobile.onTheSpot.start")}
                leading={
                  <Icon name="play" color={colors.ctaPrimaryFg} size={18} />
                }
                onPress={save}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onScroll={(e) => {
                offset.current = e.nativeEvent.contentOffset.y;
              }}
              onLayout={() => reveal(clearance ?? 0)}
              contentContainerStyle={[
                styles.body,
                { paddingBottom: (clearance ?? 0) + spacing.lg },
              ]}
            >
              {large ? help : null}
              <Segments
                stackLarge
                label={words.workType}
                value={type}
                onChange={setType}
                choices={[
                  { value: "breakdown", label: workTypeLabels.breakdown },
                  { value: "safety", label: workTypeLabels.safety },
                ]}
              />
              <View style={styles.row}>
                <View style={styles.fill}>
                  <Choice
                    label={words.asset}
                    placeholder={words.chooseAsset}
                    value={assetId}
                    onChange={choose}
                    options={assets.map((a) => ({
                      value: a.id,
                      label: a.name,
                      sub: [
                        a.code,
                        data.places.find((p) => p.id === a.location_id)?.name,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    }))}
                    error={
                      scanError
                        ? t("mobile.onTheSpot.scanMiss")
                        : tried && !asset
                          ? words.pickAsset
                          : null
                    }
                  />
                </View>
                <Press
                  label={t("mobile.labels.copy.labelCopy.scan")}
                  onPress={() => setScanning(true)}
                  style={[styles.scan, { backgroundColor: colors.surface }]}
                >
                  <Icon name="scan" size={22} color={colors.textPrimary} />
                </Press>
              </View>
              <Input
                label={t("mobile.onTheSpot.problem")}
                multiline
                value={title}
                onChange={setTitle}
                error={
                  tried && titleProblem(title)
                    ? t("mobile.onTheSpot.titleLength")
                    : null
                }
              />
              <View
                style={[styles.toggle, { backgroundColor: colors.surface }]}
              >
                <HumText type="body-large" color={colors.textPrimary}>
                  {t("mobile.onTheSpot.stopped")}
                </HumText>
                <Switch
                  accessibilityLabel={spokenText(t("mobile.onTheSpot.stopped"))}
                  disabled={alreadyStopped}
                  value={alreadyStopped || stopped}
                  onValueChange={setStopped}
                  trackColor={{
                    true: colors.textPrimary,
                    false: colors.hairlineStrong,
                  }}
                  thumbColor={colors.surface}
                  ios_backgroundColor={colors.hairlineStrong}
                />
              </View>
              <Choice
                label={words.urgency}
                placeholder={t("mobile.onTheSpot.urgency")}
                value={urgency}
                onChange={setUrgency}
                options={urgencies.map((value) => ({
                  value,
                  label: urgencyLabels[value],
                  sub: urgencyLines[value],
                }))}
                error={
                  tried && !urgency
                    ? t("mobile.onTheSpot.urgencyRequired")
                    : null
                }
              />
              {running.length ? (
                <HumText type="body" color={colors.textSecondary}>
                  {t("mobile.onTheSpot.switch", { work: running.join(", ") })}
                </HumText>
              ) : null}
              {offline ? (
                <View
                  style={[styles.note, { backgroundColor: colors.amberBg }]}
                >
                  <Icon
                    name="no-connection"
                    size={18}
                    color={colors.amberText}
                  />
                  <HumText
                    style={styles.fill}
                    type="body"
                    color={colors.textPrimary}
                  >
                    {t("mobile.onTheSpot.offline")}
                  </HumText>
                </View>
              ) : null}
            </ScrollView>
          )}
        </PinnedBarScope>
      </View>
      {scanning ? (
        <ScanScreen
          siteName={data.siteName}
          opening={null}
          onClearOpening={() => {}}
          resolve={async (text) => {
            const result = source.scan(text);
            return result.outcome === "ask_server"
              ? { outcome: "offline_miss" }
              : result;
          }}
          matches={(q) =>
            assets
              .filter(
                (a) =>
                  q.trim() &&
                  [a.code, a.name].some((s) =>
                    s?.toLowerCase().includes(q.trim().toLowerCase()),
                  ),
              )
              .map((a) => ({
                site_id: source.siteId,
                record: { kind: "asset", id: a.id, name: a.name, code: a.code },
              }))
          }
          decide={(found) => ({ outcome: "open", record: found.record })}
          nameOfSite={() => data.siteName}
          onOpen={(record) => {
            setScanning(false);
            if (
              record.kind === "asset" &&
              assets.some((a) => a.id === record.id)
            )
              choose(record.id);
            else setScanError(true);
          }}
          onSwitch={() => {
            setScanning(false);
            setScanError(true);
          }}
          onClose={() => setScanning(false)}
        />
      ) : null}
    </Modal>
  );
}

/**
 * How far the keyboard reaches into the sheet, in window coordinates. A
 * KeyboardAvoidingView inside the iOS form sheet measures from the sheet's
 * top and under-pads by the sheet's offset (#390), and Android's edge-to-edge
 * Modal window doesn't resize for the keyboard (#824), so the sheet pads its
 * own content by this instead.
 */
function useKeyboardInset(ios: boolean): number {
  const { height } = useWindowDimensions();
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  useLayoutEffect(
    () => followSheetKeyboardTop(Keyboard, ios, setKeyboardTop),
    [ios],
  );
  return formSheetKeyboardInset(height, keyboardTop);
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: spacing.lg, gap: spacing.lg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.lg,
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerStacked: {
    flexDirection: "column-reverse",
    alignItems: "flex-end",
    gap: 0,
  },
  // Stacked, the title takes the full width under Cancel.
  headingStacked: { alignSelf: "stretch" },
  row: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  scan: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
  },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: spacing.md,
    borderRadius: radius.sm,
  },
  note: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.sm,
  },
});
