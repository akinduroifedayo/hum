import type { LabelRecord, LabelRef, LabelScanOutcome } from "@hum/session";
import { spokenText } from "@hum/session";
import { humTheme, primitives, radius, spacing } from "@hum/tokens";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ImpactFeedbackStyle, impactAsync } from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { PrimaryButton, TextButton } from "../auth/ui";
import type { RequesterReportSeed } from "../requests/report-api.ts";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset, useSafeWidth, useTopInset } from "../shell/frame";
import { showFullLabel } from "../shell/full-label";
import { Icon } from "../shell/icons";
import {
  scanBarLayout,
  scanHeaderGap,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { BarPill, BarText } from "../shell/parts";
import { shellSyncPill } from "../shell/sync.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { labelCopy as words } from "./copy.ts";
import type { LabelVia, PhoneLabelOutcome } from "./lookup.ts";

type Found = { site_id: string; record: LabelRecord };

export type ScanResolution =
  | PhoneLabelOutcome
  | { outcome: "selected" }
  | { outcome: "requester_report"; report: RequesterReportSeed }
  | { outcome: "public_request"; ref: LabelRef };

type Step =
  | { kind: "scanning" }
  | { kind: "checking" }
  | { kind: "typing"; query: string }
  | {
      kind: "result";
      outcome: Exclude<PhoneLabelOutcome, { outcome: "open" }>;
      via: LabelVia;
    };

export function ScanScreen({
  siteName,
  resolve,
  matches,
  decide,
  nameOfSite,
  opening,
  onClearOpening,
  onOpen,
  onSwitch,
  onReport,
  onPublicRequest,
  onTypeInstead,
  onClose,
}: {
  siteName: string;
  resolve: (text: string) => Promise<ScanResolution>;
  matches: (query: string) => Found[];
  decide: (found: Found) => LabelScanOutcome;
  nameOfSite: (siteId: string) => string;
  opening: "loading" | "offline" | null;
  onClearOpening: () => void;
  onOpen: (record: LabelRecord, via: LabelVia) => void;
  onSwitch: (siteId: string, record: LabelRecord, via: LabelVia) => void;
  onReport?: (report: RequesterReportSeed) => void;
  onPublicRequest?: (ref: LabelRef) => void;
  onTypeInstead?: () => void;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const ios = platform === "ios";
  const bottomInset = useBottomInset();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [scanStep, setStep] = useState<Step>({ kind: "scanning" });
  const step: Step =
    opening === "loading"
      ? { kind: "checking" }
      : opening === "offline"
        ? { kind: "result", outcome: { outcome: "offline_miss" }, via: "scan" }
        : scanStep;
  const busy = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const close = () => {
    active.current = false;
    onClose();
  };
  useBack(close);

  const settle = (outcome: PhoneLabelOutcome, via: LabelVia) => {
    if (outcome.outcome === "open") {
      onOpen(outcome.record, via);
      return;
    }
    setStep({ kind: "result", outcome, via });
  };
  const pick = (found: Found) => {
    Keyboard.dismiss();
    settle(decide(found), "code");
  };

  const onScanned = async ({ data }: { data: string }) => {
    if (busy.current) return;
    busy.current = true;
    setStep({ kind: "checking" });
    try {
      const outcome = await resolve(data);
      if (!active.current) return;
      if (outcome.outcome === "selected") {
        close();
        return;
      }
      if (outcome.outcome === "requester_report") {
        if (onReport) onReport(outcome.report);
        else settle({ outcome: "no_access" }, "scan");
        return;
      }
      if (outcome.outcome === "public_request") {
        if (onPublicRequest) onPublicRequest(outcome.ref);
        else settle({ outcome: "no_access" }, "scan");
        return;
      }
      if (outcome.outcome === "open" || outcome.outcome === "switch")
        void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
      settle(outcome, "scan");
    } catch {
      if (active.current) settle({ outcome: "offline_miss" }, "scan");
    } finally {
      busy.current = false;
    }
  };

  const again = () => {
    onClearOpening();
    setStep({ kind: "scanning" });
  };
  const typing = () => {
    if (onTypeInstead) {
      active.current = false;
      onTypeInstead();
      return;
    }
    onClearOpening();
    setStep({ kind: "typing", query: "" });
  };

  if (permission && !permission.granted && !permission.canAskAgain)
    return (
      <Modal
        animationType={reduceMotion ? "none" : "slide"}
        presentationStyle="fullScreen"
        onRequestClose={close}
      >
        <ScannerBar siteName={siteName} onClose={close} />
        <ScrollView
          style={[styles.fill, { backgroundColor: colors.canvas }]}
          contentContainerStyle={[
            styles.centre,
            {
              flexGrow: 1,
              padding: screenMargin,
              paddingBottom: bottomInset + screenMargin,
            },
          ]}
        >
          <Icon name="ban" color={colors.textSecondary} />
          <HumText type="title-section" color={colors.textPrimary}>
            {words.camera.off}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {words.camera.offBody}
          </HumText>
          <PrimaryButton
            label={words.camera.settings}
            onPress={() => void Linking.openSettings()}
          />
          <TextButton label={words.results.typeInstead} onPress={typing} />
          <TextButton
            label={words.results.closeScanner}
            tone="neutral"
            onPress={close}
          />
        </ScrollView>
        {step.kind === "typing" ? (
          <TypeCode
            query={step.query}
            onQuery={(query) => setStep({ kind: "typing", query })}
            matches={matches(step.query)}
            onPick={pick}
            onClose={again}
          />
        ) : null}
      </Modal>
    );

  const ink = primitives.white;
  const background = humTheme.dark.inverseBg;
  const reticle =
    step.kind !== "result" || step.outcome.outcome === "unknown"
      ? ink
      : step.outcome.outcome === "not_hum"
        ? humTheme.dark.redline
        : humTheme.dark.amber;

  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={close}
    >
      <StatusBar style="light" />
      <View style={[styles.fill, { backgroundColor: background }]}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={step.kind === "scanning" ? onScanned : undefined}
          />
        ) : null}
        <ScannerBar siteName={siteName} onClose={close} />
        <View
          style={[styles.fill, styles.centre]}
          pointerEvents="none"
          accessibilityElementsHidden={step.kind === "typing"}
          importantForAccessibility={
            step.kind === "typing" ? "no-hide-descendants" : "auto"
          }
        >
          <View style={styles.reticle}>
            <Svg width="100%" height="100%" viewBox="0 0 236 236">
              <Path
                d="M30 2H10a8 8 0 0 0-8 8v20M206 2h20a8 8 0 0 1 8 8v20M2 206v20a8 8 0 0 0 8 8h20M234 206v20a8 8 0 0 1-8 8h-20"
                fill="none"
                stroke={reticle}
                strokeWidth={3}
                strokeLinecap="round"
              />
            </Svg>
          </View>
          <HumText type="body" color={ink}>
            {step.kind === "checking" ? words.opening : words.point}
          </HumText>
        </View>
        {!permission?.granted && step.kind === "scanning" ? (
          <View style={styles.permission}>
            <PrimaryButton
              label={words.scan}
              onPress={() => void requestPermission()}
            />
          </View>
        ) : null}
        <View
          accessibilityElementsHidden={step.kind === "typing"}
          importantForAccessibility={
            step.kind === "typing" ? "no-hide-descendants" : "auto"
          }
          style={[styles.bottom, { paddingBottom: bottomInset + spacing.lg }]}
        >
          <Press
            label={words.typeCode}
            onPress={typing}
            onLongPress={showFullLabel?.bind(null, words.typeCode)}
            largeContentTitle={ios ? words.typeCode : undefined}
            style={styles.thumb}
          >
            <Icon name="search" color={ink} />
            <BarText label="scanTool" color={ink}>
              {words.typeCode}
            </BarText>
          </Press>
          {permission?.granted ? (
            <Press
              label={words.torch}
              state={{ selected: torch }}
              onPress={() => setTorch((t) => !t)}
              onLongPress={showFullLabel?.bind(null, words.torch)}
              largeContentTitle={ios ? words.torch : undefined}
              style={[styles.thumb, torch ? { backgroundColor: ink } : null]}
            >
              <Icon name="torch" color={torch ? background : ink} />
              <BarText label="scanTool" color={torch ? background : ink}>
                {words.torch}
              </BarText>
            </Press>
          ) : null}
        </View>
        {step.kind === "result" ? (
          <ResultSheet
            outcome={step.outcome}
            nameOfSite={nameOfSite}
            onAgain={again}
            onType={typing}
            onSwitch={(siteId, record) => onSwitch(siteId, record, step.via)}
            onClose={close}
          />
        ) : null}
        {step.kind === "typing" ? (
          <TypeCode
            query={step.query}
            onQuery={(query) => setStep({ kind: "typing", query })}
            matches={matches(step.query)}
            onPick={pick}
            onClose={again}
          />
        ) : null}
      </View>
    </Modal>
  );
}

function ScannerBar({
  siteName,
  onClose,
}: {
  siteName: string;
  onClose: () => void;
}) {
  const { platform, fontScale } = useShell();
  const ink = primitives.white;
  const status = useShellStatus();
  const topInset = useTopInset();
  const safeWidth = useSafeWidth();
  const ios = platform === "ios";
  const target = touchTarget[platform].size;
  const title = `${words.scan} · ${siteName}`;
  const sync = shellSyncPill(status.sync);
  const bar = scanBarLayout({
    platform,
    fontScale,
    windowWidth: safeWidth,
    title: words.scan,
    pillLabel: sync?.label ?? null,
  });
  return (
    <View
      style={[
        styles.top,
        {
          paddingTop: topInset + spacing.sm,
          backgroundColor: humTheme.dark.inverseBg,
        },
      ]}
    >
      <Press
        label={words.close}
        onPress={onClose}
        style={[styles.round, { width: target, height: target }]}
      >
        <Icon name="close" color={ink} />
      </Press>
      <Pressable
        accessible
        accessibilityRole="header"
        accessibilityLabel={spokenText(title)}
        accessibilityShowsLargeContentViewer={ios}
        accessibilityLargeContentTitle={ios ? title : undefined}
        onLongPress={showFullLabel?.bind(null, title)}
        style={styles.title}
      >
        <BarText label="scanTitle" color={ink}>
          {words.scan}
        </BarText>
        <BarText label="scanSite" color={ink}>
          {siteName}
        </BarText>
      </Pressable>
      {sync ? <BarPill fit={bar.pill} pill={sync} /> : null}
    </View>
  );
}

function Sheet({
  docked = false,
  children,
}: {
  docked?: boolean;
  children: React.ReactNode;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const body = [styles.sheetBody, { paddingBottom: bottomInset + spacing.lg }];
  // Docked above the keyboard, the whole sheet scrolls so a short window keeps the input, matches and action reachable.
  if (docked)
    return (
      <ScrollView
        style={[
          styles.sheet,
          styles.docked,
          { backgroundColor: colors.surface },
        ]}
        contentContainerStyle={body}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    );
  return (
    <View
      style={[
        styles.sheet,
        styles.floating,
        body,
        { backgroundColor: colors.surface },
      ]}
    >
      {children}
    </View>
  );
}

function ResultSheet({
  outcome,
  nameOfSite,
  onAgain,
  onType,
  onSwitch,
  onClose,
}: {
  outcome: Exclude<PhoneLabelOutcome, { outcome: "open" }>;
  nameOfSite: (siteId: string) => string;
  onAgain: () => void;
  onType: () => void;
  onSwitch: (siteId: string, record: LabelRecord) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const r = words.results;
  const text = (title: string, body: string | null) => (
    <>
      <HumText type="title-section" color={colors.textPrimary}>
        {title}
      </HumText>
      {body ? (
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
      ) : null}
    </>
  );
  switch (outcome.outcome) {
    case "not_hum":
      return (
        <Sheet>
          {text(r.unknownCode, r.unknownCodeBody)}
          <HumText
            type="meta"
            color={colors.textMuted}
            mono
            // DESIGN.md 55-22: the raw payload truncates at every size.
            lines={{ normal: 2, large: 2 }}
          >
            {outcome.text}
          </HumText>
          <PrimaryButton label={r.scanAgain} onPress={onAgain} />
          <TextButton label={r.typeInstead} onPress={onType} />
        </Sheet>
      );
    case "unknown":
      return (
        <Sheet>
          {text(r.notYet, r.notYetBody)}
          <PrimaryButton label={r.scanAgain} onPress={onAgain} />
          <TextButton label={r.closeScanner} tone="neutral" onPress={onClose} />
        </Sheet>
      );
    case "needs_review":
      return (
        <Sheet>
          {text(r.needsReview, words.refusedLabel)}
          <PrimaryButton label={r.scanAgain} onPress={onAgain} />
          <TextButton label={r.closeScanner} tone="neutral" onPress={onClose} />
        </Sheet>
      );
    case "no_access":
      return (
        <Sheet>
          {text(r.noAccess, r.noAccessBody)}
          <PrimaryButton label={r.scanAgain} onPress={onAgain} />
          <TextButton label={r.closeScanner} tone="neutral" onPress={onClose} />
        </Sheet>
      );
    case "offline_miss":
      return (
        <Sheet>
          {text(r.offline, r.offlineBody)}
          <PrimaryButton label={r.searchSaved} onPress={onType} />
          <TextButton label={r.scanAgain} onPress={onAgain} />
        </Sheet>
      );
    case "switch": {
      const site = nameOfSite(outcome.site_id);
      return (
        <Sheet>
          {text(r.atSite(outcome.record.kind, site), r.queuedStays)}
          <View style={[styles.card, { borderColor: colors.hairline }]}>
            <HumText type="body" color={colors.textPrimary}>
              {outcome.record.name}
            </HumText>
            {outcome.record.code ? (
              <HumText type="meta" color={colors.textSecondary} mono>
                {outcome.record.code}
              </HumText>
            ) : null}
          </View>
          <PrimaryButton
            label={r.switchOpen(site)}
            onPress={() => onSwitch(outcome.site_id, outcome.record)}
          />
          <TextButton label={r.scanAgain} onPress={onAgain} />
        </Sheet>
      );
    }
  }
}

function TypeCode({
  query,
  onQuery,
  matches,
  onPick,
  onClose,
}: {
  query: string;
  onQuery: (query: string) => void;
  matches: Found[];
  onPick: (found: Found) => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const header = topInset + spacing.sm + touchTarget[platform].size;
  // Lift the absolute sheet when the scanner window stays full height under the keyboard.
  return (
    <KeyboardAvoidingView
      behavior="padding"
      pointerEvents="box-none"
      style={[styles.keyboardFrame, { paddingTop: header }]}
    >
      <Sheet docked>
        <HumText type="title-section" color={colors.textPrimary}>
          {words.typeTitle}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {words.typeHint}
        </HumText>
        <TextInput
          defaultValue={query}
          onChangeText={onQuery}
          returnKeyType="search"
          clearButtonMode="while-editing"
          selectionColor={colors.focus}
          autoFocus
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          placeholder={words.typePlaceholder}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={spokenText(words.typeTitle)}
          style={[
            styles.input,
            { borderColor: colors.hairlineStrong, color: colors.textPrimary },
          ]}
        />
        {query.trim() !== "" && matches.length === 0 ? (
          <HumText type="body" color={colors.textMuted}>
            {words.noMatch(query.trim())}
          </HumText>
        ) : (
          <View>
            {matches.map((m) => (
              <Press
                key={`${m.record.kind}:${m.record.id}`}
                label={`${m.record.code ?? ""} ${m.record.name}`}
                onPress={() => onPick(m)}
                style={[styles.match, { borderColor: colors.hairline }]}
              >
                <HumText type="meta" color={colors.textSecondary} mono>
                  {m.record.code ?? words.noCodeYet}
                </HumText>
                <HumText type="body" color={colors.textPrimary}>
                  {m.record.name}
                </HumText>
              </Press>
            ))}
          </View>
        )}
        <TextButton label={words.results.scanAgain} onPress={onClose} />
      </Sheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { alignItems: "center", justifyContent: "center", gap: spacing.lg },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: scanHeaderGap,
    paddingHorizontal: screenMargin,
  },
  title: { flex: 1 },
  round: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  permission: { paddingHorizontal: screenMargin, paddingBottom: spacing.lg },
  bottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: screenMargin,
  },
  reticle: { flexShrink: 1, height: 236, maxWidth: 236, aspectRatio: 1 },
  thumb: {
    minWidth: 72,
    minHeight: 56,
    paddingHorizontal: spacing.sm,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.lg,
  },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  floating: { position: "absolute", left: 0, right: 0, bottom: 0 },
  sheetBody: { gap: spacing.md, padding: screenMargin },
  keyboardFrame: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "flex-end",
  },
  docked: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  card: {
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    gap: 2,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    fontSize: 17,
  },
  match: {
    minHeight: 56,
    justifyContent: "center",
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
