import type { LabelRecord, LabelScanOutcome } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import {
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton, TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { useBack } from "../sites/ui";
import { labelCopy as words } from "./copy.ts";

type Found = { site_id: string; record: LabelRecord };

type Step =
  | { kind: "scanning" }
  | { kind: "checking" }
  | { kind: "typing"; query: string }
  | { kind: "result"; outcome: Exclude<LabelScanOutcome, { outcome: "open" }> };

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
  onClose,
}: {
  siteName: string;
  resolve: (text: string) => Promise<LabelScanOutcome>;
  matches: (query: string) => Found[];
  decide: (found: Found) => LabelScanOutcome;
  nameOfSite: (siteId: string) => string;
  opening: "loading" | "offline" | null;
  onClearOpening: () => void;
  onOpen: (record: LabelRecord) => void;
  onSwitch: (siteId: string, record: LabelRecord) => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const insets = useSafeAreaInsets();
  const target = touchTarget[platform].size;
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [scanStep, setStep] = useState<Step>({ kind: "scanning" });
  const step: Step =
    opening === "loading"
      ? { kind: "checking" }
      : opening === "offline"
        ? { kind: "result", outcome: { outcome: "offline_miss" } }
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

  const settle = (outcome: LabelScanOutcome) => {
    if (outcome.outcome === "open") {
      onOpen(outcome.record);
      return;
    }
    setStep({ kind: "result", outcome });
  };

  const onScanned = async ({ data }: { data: string }) => {
    if (busy.current) return;
    busy.current = true;
    setStep({ kind: "checking" });
    try {
      const outcome = await resolve(data);
      if (active.current) settle(outcome);
    } catch {
      if (active.current) settle({ outcome: "offline_miss" });
    } finally {
      busy.current = false;
    }
  };

  const again = () => {
    onClearOpening();
    setStep({ kind: "scanning" });
  };
  const typing = () => {
    onClearOpening();
    setStep({ kind: "typing", query: "" });
  };

  if (permission && !permission.granted && !permission.canAskAgain)
    return (
      <Modal
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={close}
      >
        <View
          style={[
            styles.fill,
            styles.centre,
            { backgroundColor: colors.canvas, padding: screenMargin },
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
        </View>
        {step.kind === "typing" ? (
          <TypeCode
            query={step.query}
            onQuery={(query) => setStep({ kind: "typing", query })}
            matches={matches(step.query)}
            onPick={(f) => settle(decide(f))}
            onClose={again}
          />
        ) : null}
      </Modal>
    );

  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={close}
    >
      <View style={[styles.fill, { backgroundColor: colors.dock }]}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={step.kind === "scanning" ? onScanned : undefined}
          />
        ) : null}
        <View style={[styles.top, { paddingTop: insets.top + spacing.sm }]}>
          <Press
            label={words.close}
            onPress={close}
            style={[styles.round, { width: target, height: target }]}
          >
            <Icon name="close" color={colors.surface} />
          </Press>
          <View style={styles.title}>
            <HumText type="body" color={colors.surface}>
              {words.scan}
            </HumText>
            <HumText type="meta" color={colors.surface}>
              {siteName}
            </HumText>
          </View>
        </View>
        <View style={[styles.fill, styles.centre]} pointerEvents="none">
          <View
            style={[
              styles.reticle,
              {
                borderColor:
                  step.kind === "result"
                    ? step.outcome.outcome === "not_hum"
                      ? colors.redline
                      : colors.amber
                    : colors.surface,
              },
            ]}
          />
          <HumText type="body" color={colors.surface}>
            {step.kind === "checking" ? words.opening : words.point}
          </HumText>
        </View>
        {!permission?.granted ? (
          <View style={styles.permission}>
            <PrimaryButton
              label={words.scan}
              onPress={() => void requestPermission()}
            />
          </View>
        ) : null}
        <View
          style={[styles.bottom, { paddingBottom: insets.bottom + spacing.lg }]}
        >
          <Press label={words.typeCode} onPress={typing} style={styles.thumb}>
            <Icon name="search" color={colors.surface} />
            <HumText type="meta" color={colors.surface}>
              {words.typeCode}
            </HumText>
          </Press>
          <Press
            label={words.torch}
            state={{ selected: torch }}
            onPress={() => setTorch((t) => !t)}
            style={[
              styles.thumb,
              torch ? { backgroundColor: colors.surface } : null,
            ]}
          >
            <Icon
              name="eye"
              color={torch ? colors.textPrimary : colors.surface}
            />
            <HumText
              type="meta"
              color={torch ? colors.textPrimary : colors.surface}
            >
              {words.torch}
            </HumText>
          </Press>
        </View>
        {step.kind === "result" ? (
          <ResultSheet
            outcome={step.outcome}
            nameOfSite={nameOfSite}
            onAgain={again}
            onType={typing}
            onSwitch={onSwitch}
            onClose={close}
          />
        ) : null}
        {step.kind === "typing" ? (
          <TypeCode
            query={step.query}
            onQuery={(query) => setStep({ kind: "typing", query })}
            matches={matches(step.query)}
            onPick={(f) => settle(decide(f))}
            onClose={again}
          />
        ) : null}
      </View>
    </Modal>
  );
}

function Sheet({ children }: { children: React.ReactNode }) {
  const { colors } = useShell();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.sheet,
        {
          backgroundColor: colors.surface,
          paddingBottom: insets.bottom + spacing.lg,
        },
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
  outcome: Exclude<LabelScanOutcome, { outcome: "open" }>;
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
          <HumText type="meta" color={colors.textMuted} mono numberOfLines={2}>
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
  const { colors } = useShell();
  return (
    <Sheet>
      <HumText type="title-section" color={colors.textPrimary}>
        {words.typeTitle}
      </HumText>
      <HumText type="meta" color={colors.textSecondary}>
        {words.typeHint}
      </HumText>
      <TextInput
        value={query}
        onChangeText={onQuery}
        autoFocus
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder={words.typePlaceholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={words.typeTitle}
        style={[
          styles.input,
          { borderColor: colors.hairlineStrong, color: colors.textPrimary },
        ]}
      />
      <ScrollView style={styles.matches} keyboardShouldPersistTaps="handled">
        {query.trim() !== "" && matches.length === 0 ? (
          <HumText type="body" color={colors.textMuted}>
            {words.noMatch(query.trim())}
          </HumText>
        ) : (
          matches.map((m) => (
            <Press
              key={`${m.record.kind}:${m.record.id}`}
              label={`${m.record.code ?? ""} ${m.record.name}`}
              onPress={() => onPick(m)}
              style={[styles.match, { borderColor: colors.hairline }]}
            >
              <HumText type="meta" color={colors.textSecondary} mono>
                {m.record.code ?? words.noCodeYet}
              </HumText>
              <HumText type="body" color={colors.textPrimary} numberOfLines={1}>
                {m.record.name}
              </HumText>
            </Press>
          ))
        )}
      </ScrollView>
      <TextButton label={words.results.scanAgain} onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { alignItems: "center", justifyContent: "center", gap: spacing.lg },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: screenMargin,
  },
  title: { flex: 1 },
  round: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  reticle: { width: 236, height: 236, borderWidth: 3, borderRadius: radius.lg },
  permission: { paddingHorizontal: screenMargin, paddingBottom: spacing.lg },
  bottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: screenMargin,
  },
  thumb: {
    width: 72,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.lg,
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    gap: spacing.md,
    padding: screenMargin,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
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
  matches: { maxHeight: 260 },
  match: {
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
