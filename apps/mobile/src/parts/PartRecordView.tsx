import {
  flattenPartBins,
  type LabelRecord,
  mayHere,
  type PartSummary,
  partLabelRecord,
  type Session,
  type StockTargetDraft,
  type StockTargets,
  type StoreroomSummary,
  type SuggestedUsageScope,
  spokenText,
  stockTargetInput,
  stockTargetWords,
} from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { DocumentsEntry } from "../documents/DocumentsEntry";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { BackControl } from "../sites/ui";
import type { PartsApi } from "./api.ts";
import { stockCopy as words } from "./copy.ts";
import { fitCopy } from "./fit-copy.ts";
import { PART_DETAILS_ORDER, partDocumentOwner } from "./fit-model.ts";
import {
  metricsColumnsFor,
  stockPermissions,
  verifiedStockTotals,
} from "./model.ts";
import { OpeningBalanceActivity } from "./OpeningBalanceActivity.tsx";
import { PhonePartIssues } from "./PartIssues";
import { PartMovementActivity } from "./PartMovementActivity.tsx";
import { PhoneSerialSpares } from "./SerialSpares.tsx";
import { StockTargetSuggestion } from "./StockTargetSuggestion.tsx";
import { Transfers } from "./Transfers.tsx";
import { VendorOffers } from "./VendorOffers.tsx";

export interface PartRecordViewProps {
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  part: PartSummary;
  auditAccess: AuditAccess | null;
  backLabel?: string;
  onBack: () => void;
  onPartUpdated?: (part: PartSummary) => void;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onOpenRepairOrder?: (id: string) => void;
  onSignedOut: () => void;
  placementOnly?: boolean;
}

/**
 * Full Part record view (#1102, #1104):
 * - Header with Back, name, mono code, scope, stock unit, permitted QR label
 * - Details | Activity tabs
 * - Details order (`PART_DETAILS_ORDER`): Site totals → Bins → Technical documents → Vendors
 * - Technical documents reuses DocumentsEntry with `{ kind: "part", id, name }`
 */
export function PartRecordView({
  siteId,
  siteName,
  session,
  api,
  online,
  part,
  auditAccess,
  backLabel,
  onBack,
  onPartUpdated,
  onPrintLabel,
  onOpenRepairOrder,
  onSignedOut,
  placementOnly = false,
}: PartRecordViewProps) {
  const { colors, scheme, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  const { width, fontScale } = useWindowDimensions();
  const perms = stockPermissions(session);
  const site = session.sites.find((site) => site.id === siteId);
  const zone = site?.time_zone ?? "UTC";
  const maySeeSuggestion =
    site && session.rolesAt[site.code]?.includes("Manager");
  const [usageOrigin, setUsageOrigin] = useState<{
    site: string;
    part: string;
    scope: SuggestedUsageScope;
  }>();
  const [tab, setTab] = useState<"details" | "activity">("details");
  const [storerooms, setStorerooms] = useState<readonly StoreroomSummary[]>([]);
  const [addBinOpen, setAddBinOpen] = useState(placementOnly);
  const [targetRoomId, setTargetRoomId] = useState<string>();
  const [targetDraft, setTargetDraft] = useState<StockTargetDraft>();
  const targetRoom = part.storerooms.find((room) => room.id === targetRoomId);
  const [qrRetryPart, setQrRetryPart] = useState<LabelRecord | null>(null);

  const [selectedStoreroomId, setSelectedStoreroomId] =
    useState<string>("__new__");
  const [newStoreroomName, setNewStoreroomName] = useState("");
  const [selectedBinId, setSelectedBinId] = useState<string>("__new__");
  const [newBinName, setNewBinName] = useState("");
  const [addBinError, setAddBinError] = useState<string | null>(null);
  const [savingBin, setSavingBin] = useState(false);
  const newStoreroomInputRef = useRef<TextInputInstance>(null);
  const newBinInputRef = useRef<TextInputInstance>(null);

  const activity = useRecordActivity(auditAccess, "part", part.id);
  const generalActivity = (
    <>
      {perms.mayRead ? (
        <OpeningBalanceActivity
          key={`${siteId}/${part.id}`}
          api={api}
          siteId={siteId}
          part={part}
          online={online}
          writes={auditAccess?.writes ?? 0}
          timeZone={session.sites.find((site) => site.id === siteId)?.time_zone}
          onSignedOut={onSignedOut}
          onDetailLoaded={onPartUpdated ?? (() => {})}
        />
      ) : null}
      <ActivityPanel
        flush
        activity={activity}
        access={auditAccess}
        name={part.name}
        code={part.code}
      />
    </>
  );

  useEffect(() => {
    setTab("details");
  }, [part.id, siteId]);

  const closeAddBin = () => {
    if (savingBin) return;
    if (placementOnly) onBack();
    else setAddBinOpen(false);
  };
  useBack(() => {
    if (addBinOpen) {
      closeAddBin();
      return true;
    }
    onBack();
    return true;
  });

  const loadStorerooms = useCallback(async () => {
    if (!perms.mayRead || !online || !perms.mayAddBin) return;
    const res = await api.listStorerooms(siteId);
    if (res.kind === "ok") {
      setStorerooms(res.value.storerooms);
      const first = res.value.storerooms[0];
      if (first) {
        setSelectedStoreroomId(first.id);
        setSelectedBinId(first.bins[0]?.id ?? "__new__");
      } else {
        setSelectedStoreroomId("__new__");
        setSelectedBinId("__new__");
      }
    }
  }, [api, online, perms.mayAddBin, perms.mayRead, siteId]);

  useEffect(() => {
    if (addBinOpen) void loadStorerooms();
  }, [addBinOpen, loadStorerooms]);

  const cols = metricsColumnsFor(width - 32, fontScale);
  const metricBasis = cols === 4 ? "23%" : cols === 2 ? "47%" : "100%";
  const scrimColor =
    scheme === "dark" ? shadows.dark.scrim : shadows.light.scrim;

  const totals = verifiedStockTotals(part);
  const bins = flattenPartBins(part);
  const backText = backLabel ?? words.title;

  const triggerQrLabel = (target: PartSummary) => {
    const rec = partLabelRecord(target);
    if (!onPrintLabel) {
      setQrRetryPart(rec);
      return;
    }
    try {
      setQrRetryPart(null);
      onPrintLabel([rec]);
    } catch {
      setQrRetryPart(rec);
    }
  };

  const handleSaveBin = async () => {
    if (!online || !perms.mayAddBin) {
      setAddBinError(words.offlineSaveBlocked);
      return;
    }
    if (selectedStoreroomId === "__new__" && !newStoreroomName.trim()) {
      setAddBinError(words.storeroomRequired);
      newStoreroomInputRef.current?.focus();
      return;
    }
    if (
      (selectedStoreroomId === "__new__" || selectedBinId === "__new__") &&
      !newBinName.trim()
    ) {
      setAddBinError(words.binRequired);
      newBinInputRef.current?.focus();
      return;
    }
    setSavingBin(true);
    setAddBinError(null);

    let storeroomId = selectedStoreroomId;
    if (storeroomId === "__new__") {
      const created = await api.createStoreroom(siteId, {
        name: newStoreroomName.trim(),
      });
      if (created.kind !== "ok") {
        setSavingBin(false);
        if (
          created.kind === "refused" &&
          (created.error.error === "signed_out" ||
            created.error.error === "session_ended")
        ) {
          onSignedOut();
          return;
        }
        setAddBinError(words.saveFailed);
        return;
      }
      storeroomId = created.value.storeroom.id;
    }

    let binId = selectedStoreroomId === "__new__" ? "__new__" : selectedBinId;
    if (binId === "__new__") {
      const createdBin = await api.createBin(siteId, storeroomId, {
        name: newBinName.trim(),
      });
      if (createdBin.kind !== "ok") {
        setSavingBin(false);
        setAddBinError(words.saveFailed);
        return;
      }
      binId = createdBin.value.bin.id;
    }

    const placed = await api.placePartInBin(siteId, part.id, binId);
    setSavingBin(false);
    if (placed.kind !== "ok") {
      setAddBinError(
        placed.kind === "refused" && placed.error.error === "already_placed"
          ? words.alreadyPlaced
          : words.saveFailed,
      );
      return;
    }
    setNewStoreroomName("");
    setNewBinName("");
    setAddBinError(null);
    setAddBinOpen(false);
    onPartUpdated?.(placed.value.part);
    if (placementOnly) onBack();
    else void loadStorerooms();
  };

  const addBinDialog = (
    <Modal
      visible={addBinOpen && perms.mayAddBin}
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={closeAddBin}
    >
      <View style={[styles.modalBackdrop, { backgroundColor: scrimColor }]}>
        <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
          <HumText type="title-section" color={colors.textPrimary}>
            {words.addBinTitle}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {words.siteLabel}: {siteName}
          </HumText>

          {storerooms.length > 0 ? (
            <View style={styles.chipRow}>
              {storerooms.map((sr) => (
                <Pressable
                  key={sr.id}
                  onPress={() => {
                    setSelectedStoreroomId(sr.id);
                    setSelectedBinId(sr.bins[0]?.id ?? "__new__");
                  }}
                  style={[
                    styles.choiceChip,
                    {
                      borderColor:
                        selectedStoreroomId === sr.id
                          ? colors.focus
                          : colors.hairlineStrong,
                    },
                  ]}
                >
                  <HumText type="body" color={colors.textPrimary}>
                    {sr.name}
                  </HumText>
                </Pressable>
              ))}
              <Pressable
                onPress={() => {
                  setSelectedStoreroomId("__new__");
                  setSelectedBinId("__new__");
                }}
                style={[
                  styles.choiceChip,
                  {
                    borderColor:
                      selectedStoreroomId === "__new__"
                        ? colors.focus
                        : colors.hairlineStrong,
                  },
                ]}
              >
                <HumText type="body" color={colors.textPrimary}>
                  + {words.storeroomLabel}
                </HumText>
              </Pressable>
            </View>
          ) : null}

          {selectedStoreroomId === "__new__" ? (
            <TextInput
              ref={newStoreroomInputRef}
              value={newStoreroomName}
              onChangeText={setNewStoreroomName}
              placeholder={words.newStoreroomLabel}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
          ) : (
            <View style={styles.chipRow}>
              {(
                storerooms.find((s) => s.id === selectedStoreroomId)?.bins ?? []
              ).map((b) => (
                <Pressable
                  key={b.id}
                  onPress={() => setSelectedBinId(b.id)}
                  style={[
                    styles.choiceChip,
                    {
                      borderColor:
                        selectedBinId === b.id
                          ? colors.focus
                          : colors.hairlineStrong,
                    },
                  ]}
                >
                  <HumText type="body" color={colors.textPrimary}>
                    {b.name}
                  </HumText>
                </Pressable>
              ))}
              <Pressable
                onPress={() => setSelectedBinId("__new__")}
                style={[
                  styles.choiceChip,
                  {
                    borderColor:
                      selectedBinId === "__new__"
                        ? colors.focus
                        : colors.hairlineStrong,
                  },
                ]}
              >
                <HumText type="body" color={colors.textPrimary}>
                  + {words.binLabel}
                </HumText>
              </Pressable>
            </View>
          )}

          {selectedStoreroomId === "__new__" || selectedBinId === "__new__" ? (
            <TextInput
              ref={newBinInputRef}
              value={newBinName}
              onChangeText={setNewBinName}
              placeholder={words.newBinLabel}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
          ) : null}

          {addBinError ? (
            <HumText type="meta" color={colors.redlineText}>
              {addBinError}
            </HumText>
          ) : null}

          <View style={styles.modalActions}>
            <Pressable
              onPress={closeAddBin}
              style={[
                styles.secondaryBtn,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {words.cancel}
              </HumText>
            </Pressable>
            <Pressable
              disabled={savingBin}
              onPress={() => void handleSaveBin()}
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.ctaPrimaryBg },
              ]}
            >
              <HumText type="row-title" color={colors.ctaPrimaryFg}>
                {savingBin ? words.saving : words.save}
              </HumText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
  if (placementOnly) return addBinDialog;

  const partDocOwner = partDocumentOwner(part);

  const sections: Record<(typeof PART_DETAILS_ORDER)[number], React.ReactNode> =
    {
      totals: (
        <View key="totals">
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.sectionTitle}
          >
            {words.siteTotals(siteName)}
          </HumText>
          <View
            style={[
              styles.metricsWrap,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.hairline,
              },
            ]}
          >
            {(
              [
                [words.available, totals.available],
                [words.onHand, totals.on_hand],
                [words.reserved, totals.reserved],
                [words.onOrder, totals.on_order],
              ] as const
            ).map(([label, value], index) => (
              <View
                key={label}
                style={[styles.metricCell, { flexBasis: metricBasis }]}
              >
                <HumText type="meta" color={colors.textSecondary}>
                  {label}
                </HumText>
                <HumText
                  type="title-section"
                  color={
                    index === 0 && value <= 0
                      ? colors.amberText
                      : colors.textPrimary
                  }
                  mono
                  style={[
                    styles.metricValue,
                    index === 0 && styles.availableValue,
                  ]}
                >
                  {value}
                </HumText>
              </View>
            ))}
          </View>
        </View>
      ),
      bins: (
        <View key="bins">
          <View style={styles.binsHeader}>
            <HumText type="meta" color={colors.textSecondary}>
              {words.binsHeading} ·{" "}
              {part.storerooms.reduce((n, room) => n + room.bins.length, 0)}
            </HumText>
            {perms.mayAddBin && online ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setAddBinOpen(true)}
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.hairlineStrong },
                ]}
              >
                <HumText type="row-title" color={colors.textPrimary}>
                  + {words.addBin}
                </HumText>
              </Pressable>
            ) : null}
          </View>

          {bins.length === 0 ? (
            <View style={[styles.emptyCard, { borderColor: colors.hairline }]}>
              <HumText type="row-title" color={colors.textPrimary}>
                {words.noBinsTitle}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {words.noBinsBody}
              </HumText>
            </View>
          ) : (
            <View style={[styles.binGroup, { borderColor: colors.hairline }]}>
              {part.storerooms.flatMap((room) => [
                room.stock_targets && (
                  <View key={`targets-${room.id}`} style={styles.binCard}>
                    <HumText type="row-title" color={colors.textPrimary}>
                      {room.name} · {stockTargetWords.title()}
                    </HumText>
                    <HumText type="body" color={colors.textSecondary}>
                      {stockTargetWords.minimum()}{" "}
                      {stockTargetWords.value(
                        room.stock_targets.minimum,
                        part.stock_unit,
                      )}
                    </HumText>
                    <HumText type="body" color={colors.textSecondary}>
                      {stockTargetWords.maximum()}{" "}
                      {stockTargetWords.value(
                        room.stock_targets.maximum,
                        part.stock_unit,
                      )}
                    </HumText>
                    {online && perms.mayEditLocal && api.updateStockTargets && (
                      <Pressable
                        accessibilityRole="button"
                        style={[
                          styles.secondaryBtn,
                          { borderColor: colors.hairlineStrong },
                        ]}
                        onPress={() => {
                          setTargetDraft(undefined);
                          setTargetRoomId(room.id);
                        }}
                      >
                        <HumText type="row-title" color={colors.textPrimary}>
                          {stockTargetWords.edit()}
                        </HumText>
                      </Pressable>
                    )}
                    {maySeeSuggestion && api.stockTargetSuggestion && (
                      <StockTargetSuggestion
                        key={`${siteId}/${part.id}/${room.id}`}
                        site={siteId}
                        part={part.id}
                        room={room.id}
                        unit={part.stock_unit}
                        zone={zone}
                        online={online}
                        read={api.stockTargetSuggestion}
                        onSignedOut={onSignedOut}
                        onView={(scope) => {
                          setUsageOrigin({
                            site: siteId,
                            part: part.id,
                            scope,
                          });
                          setTab("activity");
                        }}
                        onReview={
                          perms.mayEditLocal && api.updateStockTargets
                            ? (draft) => {
                                setTargetDraft(draft);
                                setTargetRoomId(room.id);
                              }
                            : undefined
                        }
                      />
                    )}
                  </View>
                ),
                ...room.bins.map((bin, idx) => (
                  <View
                    key={bin.id}
                    style={[
                      styles.binCard,
                      idx > 0 && {
                        borderTopWidth: 1,
                        borderTopColor: colors.hairline,
                      },
                    ]}
                  >
                    <HumText type="row-title" color={colors.textPrimary}>
                      {bin.bin_name} · {bin.storeroom_name}
                    </HumText>
                    <View style={styles.metricsWrapPlain}>
                      {(
                        [
                          [words.available, bin.available],
                          [words.onHand, bin.on_hand],
                          [words.reserved, bin.reserved],
                          [words.onOrder, bin.on_order],
                        ] as const
                      ).map(([label, value]) => (
                        <View
                          key={label}
                          style={[
                            styles.metricCell,
                            { flexBasis: metricBasis },
                          ]}
                        >
                          <HumText type="meta" color={colors.textSecondary}>
                            {label}
                          </HumText>
                          <HumText
                            type="row-title"
                            color={colors.textPrimary}
                            mono
                            style={styles.metricValueSmall}
                          >
                            {value}
                          </HumText>
                        </View>
                      ))}
                    </View>
                  </View>
                )),
              ])}
            </View>
          )}
          {perms.mayRead && (
            <PhoneSerialSpares
              key={`${siteId}/${part.id}/${session.person.name}`}
              api={api}
              site={siteId}
              part={part}
              online={online}
              mayInspect={mayHere(session, "inspectSerialSpare")}
              onOpenRepairOrder={onOpenRepairOrder}
              onSignedOut={onSignedOut}
              onStockChanged={() => {
                void api.detail(siteId, part.id).then((answer) => {
                  if (answer.kind === "ok") onPartUpdated?.(answer.value.part);
                });
              }}
            />
          )}
        </View>
      ),
      technical_documents: (
        <View key="technical_documents" style={styles.documentsWrap}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.sectionTitle}
          >
            {fitCopy.technicalDocuments}
          </HumText>
          <DocumentsEntry owner={partDocOwner} />
        </View>
      ),
      vendors: perms.mayRead ? (
        <VendorOffers
          key={`${siteId}:${part.id}`}
          siteId={siteId}
          partId={part.id}
          unit={part.stock_unit}
          session={session}
          api={api}
          online={online}
          onSignedOut={onSignedOut}
        />
      ) : null,
    };

  return (
    <View style={[styles.fill, { backgroundColor: colors.surface }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.detailContent,
          { paddingBottom: bottomInset + spacing.xl },
        ]}
      >
        <View style={[styles.metaRow, { justifyContent: "space-between" }]}>
          <BackControl label={backText} onPress={onBack} />
          {perms.mayPrintQr && onPrintLabel ? (
            <Press
              label={words.qrLabel}
              onPress={() => triggerQrLabel(part)}
              style={styles.qrAction}
            >
              <Icon name="scan" size={18} color={colors.textSecondary} />
              <HumText type="body" color={colors.textPrimary}>
                {words.qrLabel}
              </HumText>
            </Press>
          ) : null}
        </View>
        <View style={styles.recordHeader}>
          <HumText
            type="title-page"
            accessibilityRole="header"
            color={colors.textPrimary}
          >
            {part.name}
          </HumText>
          <View style={styles.metaRow}>
            <View
              style={[styles.codeChip, { borderColor: colors.hairlineStrong }]}
            >
              <HumText type="meta" color={colors.textPrimary} mono>
                {part.code}
              </HumText>
            </View>
            <HumText type="meta" color={colors.textSecondary}>
              {part.scope === "shared" ? words.scopeShared : words.scopeLocal}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {part.stock_unit}
            </HumText>
          </View>
        </View>

        {qrRetryPart && qrRetryPart.id === part.id ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.hairline,
              },
            ]}
          >
            <HumText type="meta" color={colors.textPrimary}>
              {words.qrRetryMessage}
            </HumText>
            <Pressable
              accessibilityRole="button"
              onPress={() => triggerQrLabel(part)}
              style={[
                styles.secondaryBtn,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {words.retryLabel}
              </HumText>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.tabsRow, { borderBottomColor: colors.hairline }]}>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === "details" }}
            onPress={() => {
              setUsageOrigin(undefined);
              setTab("details");
            }}
            style={[
              styles.tabBtn,
              tab === "details" && { borderBottomColor: colors.tabCurrentFg },
            ]}
          >
            <HumText
              type="row-title"
              color={
                tab === "details" ? colors.textPrimary : colors.textSecondary
              }
            >
              {words.tabDetails}
            </HumText>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === "activity" }}
            onPress={() => setTab("activity")}
            style={[
              styles.tabBtn,
              tab === "activity" && { borderBottomColor: colors.tabCurrentFg },
            ]}
          >
            <HumText
              type="row-title"
              color={
                tab === "activity" ? colors.textPrimary : colors.textSecondary
              }
            >
              {activityTabLabel(activity)}
            </HumText>
          </Pressable>
        </View>

        {api.transfers && perms.mayRead ? (
          <Transfers
            key={JSON.stringify([
              siteId,
              part.id,
              session.rolesAt,
              session.sites,
            ])}
            site={siteId}
            part={part}
            session={session}
            api={api.transfers}
            queue={api.transferQueue}
            revision={api.transferRevision}
            online={online}
            signedOut={onSignedOut}
            updated={onPartUpdated ?? (() => {})}
            history={tab === "activity"}
          />
        ) : null}
        {tab === "activity" ? (
          perms.mayRead && api.partUsage ? (
            <PartMovementActivity
              key={`${siteId}/${part.id}/${mayHere(session, "readPurchases")}/${mayHere(session, "bookOpeningBalances")}`}
              site={siteId}
              part={part}
              zone={zone}
              suggestedUsage={
                usageOrigin?.site === siteId && usageOrigin.part === part.id
                  ? usageOrigin.scope
                  : undefined
              }
              online={online}
              read={api.partUsage}
              onOpenWorkOrder={onOpenRepairOrder}
              onSignedOut={onSignedOut}
            >
              {generalActivity}
            </PartMovementActivity>
          ) : (
            generalActivity
          )
        ) : (
          <View style={styles.sectionStack}>
            {PART_DETAILS_ORDER.map((section) => sections[section])}
            {perms.mayRead && api.movements && (
              <PhonePartIssues
                key={`${siteId}/${part.id}`}
                access={{ siteId, api, revision: auditAccess?.writes ?? 0 }}
                online={online}
                part={part}
                timeZone={
                  session.sites.find((site) => site.id === siteId)?.time_zone ??
                  "UTC"
                }
                mayIssue={mayHere(session, "issueParts")}
                mayReturn={mayHere(session, "returnParts")}
                onStockChanged={onPartUpdated}
              />
            )}
          </View>
        )}
      </ScrollView>

      {targetRoom?.stock_targets &&
        perms.mayEditLocal &&
        api.updateStockTargets && (
          <StockTargetsModal
            key={`${siteId}/${part.id}/${targetRoom.id}`}
            room={targetRoom.name}
            unit={part.stock_unit}
            targets={targetRoom.stock_targets}
            draft={targetDraft}
            online={online}
            save={api.updateStockTargets.bind(
              api,
              siteId,
              part.id,
              targetRoom.id,
            )}
            onSignedOut={onSignedOut}
            onClose={() => setTargetRoomId(undefined)}
            onSaved={(targets) => {
              setTargetRoomId(undefined);
              onPartUpdated?.({
                ...part,
                storerooms: part.storerooms.map((room) =>
                  room.id === targetRoom.id
                    ? { ...room, stock_targets: targets }
                    : room,
                ),
              });
            }}
          />
        )}
      {addBinDialog}
    </View>
  );
}

function StockTargetsModal({
  room,
  unit,
  targets,
  draft,
  online,
  save,
  onSaved,
  onSignedOut,
  onClose,
}: {
  room: string;
  unit: string;
  targets: StockTargets;
  draft?: StockTargetDraft;
  online: boolean;
  save: (
    input: StockTargets,
  ) => ReturnType<NonNullable<PartsApi["updateStockTargets"]>>;
  onSaved: (targets: StockTargets) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const { colors, scheme, reduceMotion } = useShell();
  const scrim = scheme === "dark" ? shadows.dark.scrim : shadows.light.scrim;
  const [minimum, setMinimum] = useState(
    String(draft?.minimum ?? targets.minimum ?? ""),
  );
  const [maximum, setMaximum] = useState(
    String(draft?.maximum ?? targets.maximum ?? ""),
  );
  const [version] = useState(targets.version);
  const [error, setError] = useState<{
    field?: "minimum" | "maximum";
    text: string;
  }>();
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const submit = async () => {
    if (!online || savingNow.current) return;
    const input = stockTargetInput(minimum, maximum, version);
    if ("error" in input) {
      setError({ field: input.field, text: input.error });
      return;
    }
    savingNow.current = true;
    setSaving(true);
    setError(undefined);
    const result = await save(input.values);
    if (!active.current) return;
    savingNow.current = false;
    setSaving(false);
    if (result.kind === "ok") {
      onSaved(result.value);
      return;
    }
    if (
      result.kind === "refused" &&
      (result.error.error === "session_ended" ||
        result.error.error === "signed_out")
    ) {
      onSignedOut();
      return;
    }
    setError({
      text:
        result.kind === "refused" && result.error.error === "version_changed"
          ? stockTargetWords.stale()
          : stockTargetWords.failed(),
    });
  };
  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={() => {
        if (!saving) onClose();
      }}
    >
      <View style={[styles.modalBackdrop, { backgroundColor: scrim }]}>
        <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
          <HumText type="title-section" color={colors.textPrimary}>
            {stockTargetWords.edit()}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {room} · {unit}
          </HumText>
          {(
            [
              ["minimum", stockTargetWords.minimum(), minimum, setMinimum],
              ["maximum", stockTargetWords.maximum(), maximum, setMaximum],
            ] as const
          ).map(([key, label, value, set]) => (
            <View key={key}>
              <HumText type="meta" color={colors.textSecondary}>
                {label}
              </HumText>
              <TextInput
                accessibilityLabel={spokenText(label)}
                keyboardType="decimal-pad"
                editable={!saving}
                value={value}
                onChangeText={set}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    borderColor: colors.hairlineStrong,
                  },
                ]}
              />
              {error?.field === key && (
                <HumText type="meta" color={colors.redlineText}>
                  {error.text}
                </HumText>
              )}
            </View>
          ))}
          {error && !error.field && (
            <HumText type="meta" color={colors.redlineText}>
              {error.text}
            </HumText>
          )}
          <View style={styles.modalActions}>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={onClose}
              style={[
                styles.secondaryBtn,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {words.cancel}
              </HumText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={saving || !online}
              onPress={() => void submit()}
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.ctaPrimaryBg },
              ]}
            >
              <HumText type="row-title" color={colors.ctaPrimaryFg}>
                {saving ? stockTargetWords.saving() : stockTargetWords.save()}
              </HumText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Full-screen pushed Modal for opening a Part record from an Asset or Asset Type
 * without unmounting the originating screen, so Back restores scroll and focus.
 */
export function PartRecordModal({
  visible,
  siteId,
  siteName,
  session,
  api,
  online,
  initialPart,
  auditAccess,
  backLabel,
  onClose,
  onPrintLabel,
  onSignedOut,
}: {
  visible: boolean;
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  initialPart: PartSummary | null;
  auditAccess: AuditAccess | null;
  backLabel: string;
  onClose: () => void;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onSignedOut: () => void;
}) {
  const { colors, reduceMotion } = useShell();
  const [part, setPart] = useState<PartSummary | null>(initialPart);
  const perms = stockPermissions(session);

  useEffect(() => {
    setPart(initialPart);
  }, [initialPart, siteId]);

  useEffect(() => {
    if (!visible || !initialPart || !online || !perms.mayRead) return;
    let active = true;
    void api.detail(siteId, initialPart.id).then((res) => {
      if (!active) return;
      if (res.kind === "ok") {
        setPart(res.value.part);
      } else if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        onSignedOut();
      } else if (
        res.kind === "refused" &&
        (res.error.error === "role_refused" || res.error.error === "not_found")
      ) {
        onClose();
      }
    });
    return () => {
      active = false;
    };
  }, [
    visible,
    initialPart,
    online,
    perms.mayRead,
    api,
    siteId,
    onSignedOut,
    onClose,
  ]);

  if (!visible || !part) return null;

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={["top", "left", "right"]}
        style={[styles.fill, { backgroundColor: colors.surface }]}
      >
        <PartRecordView
          siteId={siteId}
          siteName={siteName}
          session={session}
          api={api}
          online={online}
          part={part}
          auditAccess={auditAccess}
          backLabel={backLabel}
          onBack={onClose}
          onPartUpdated={setPart}
          onPrintLabel={onPrintLabel}
          onSignedOut={onSignedOut}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  detailContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  qrAction: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  recordHeader: { gap: spacing.sm },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  codeChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderRadius: 5,
  },
  tabsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    minHeight: 44,
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  sectionStack: { gap: spacing.lg },
  sectionTitle: { marginBottom: spacing.unit },
  metricsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.lg,
    columnGap: spacing.sm,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
  },
  metricsWrapPlain: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.unit,
  },
  metricCell: { flexGrow: 1, minWidth: 96, gap: 2 },
  metricValue: { fontVariant: ["tabular-nums"], fontSize: 19 },
  availableValue: { fontSize: 22, fontWeight: "700" },
  metricValueSmall: { fontVariant: ["tabular-nums"] },
  binsHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.unit,
  },
  binGroup: { borderWidth: 1, borderRadius: radius.sm, overflow: "hidden" },
  binCard: { padding: spacing.md, gap: spacing.unit },
  emptyCard: {
    padding: spacing.lg,
    gap: spacing.sm,
    alignItems: "flex-start",
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  documentsWrap: { gap: spacing.sm },
  banner: {
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    gap: spacing.sm,
  },
  input: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    fontSize: 15,
  },
  secondaryBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  primaryBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.md,
  },
  modalCard: {
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choiceChip: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.sm,
    justifyContent: "center",
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
});
