import {
  flattenPartBins,
  type LabelRecord,
  type PartScope,
  type PartSummary,
  partLabelRecord,
  type Session,
  type StoreroomSummary,
  spokenText,
} from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { stockCopy as words } from "./copy.ts";
import {
  filterOfflineParts,
  initialStockState,
  metricsColumnsFor,
  type StockSnapshot,
  stockPermissions,
  stockReducer,
  validateMobileAddPart,
  verifiedStockTotals,
} from "./model.ts";
import { OpeningBalanceActivity } from "./OpeningBalanceActivity.tsx";
import { VendorOffers } from "./VendorOffers.tsx";

/** In-memory per-site last synced snapshot so offline Stock shows cached data. */
const siteSnapshots = new Map<string, StockSnapshot>();

export function StockScreen({
  siteId,
  siteName,
  session,
  api,
  online,
  auditAccess,
  initialPartId,
  onClearInitialPart,
  onPrintLabel,
  onSignedOut,
  onRecordOpenChange,
  openAddPartToken,
}: {
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  auditAccess: AuditAccess | null;
  initialPartId?: string | null;
  onClearInitialPart?: () => void;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onSignedOut: () => void;
  onRecordOpenChange?: (open: boolean) => void;
  openAddPartToken?: number;
}) {
  const { colors, scheme } = useShell();
  const bottomInset = useBottomInset();
  const { width, fontScale } = useWindowDimensions();
  const perms = stockPermissions(session);
  const [state, dispatch] = useReducer(stockReducer, siteId, initialStockState);
  const [storerooms, setStorerooms] = useState<readonly StoreroomSummary[]>([]);
  const [addPartOpen, setAddPartOpen] = useState(false);
  const [addBinOpen, setAddBinOpen] = useState(false);
  const [qrRetryPart, setQrRetryPart] = useState<LabelRecord | null>(null);
  const listScrollRef = useRef<ScrollViewInstance>(null);

  // Add part modal form state
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("");
  const [newScope, setNewScope] = useState<PartScope>(
    perms.mayEditLocal ? "local" : "shared",
  );
  const [addPartErrors, setAddPartErrors] = useState<
    Partial<Record<"name" | "stock_unit" | "scope", string>>
  >({});
  const [addPartFormError, setAddPartFormError] = useState<string | null>(null);
  const [savingPart, setSavingPart] = useState(false);
  const nameInputRef = useRef<TextInputInstance>(null);
  const unitInputRef = useRef<TextInputInstance>(null);

  // Add bin modal form state
  const [selectedStoreroomId, setSelectedStoreroomId] =
    useState<string>("__new__");
  const [newStoreroomName, setNewStoreroomName] = useState("");
  const [selectedBinId, setSelectedBinId] = useState<string>("__new__");
  const [newBinName, setNewBinName] = useState("");
  const [addBinError, setAddBinError] = useState<string | null>(null);
  const [savingBin, setSavingBin] = useState(false);
  const newStoreroomInputRef = useRef<TextInputInstance>(null);
  const newBinInputRef = useRef<TextInputInstance>(null);

  const activity = useRecordActivity(
    auditAccess,
    "part",
    state.openPart?.id ?? "",
  );

  const onOpeningDetailLoaded = useCallback(
    (part: PartSummary) => dispatch({ type: "detail_loaded", siteId, part }),
    [siteId],
  );

  // Notify shell when pushed full record opens/closes (plain ground vs top-level wash).
  useEffect(() => {
    onRecordOpenChange?.(state.openPartId !== null);
  }, [state.openPartId, onRecordOpenChange]);

  // Trigger Add part from floating + button.
  useEffect(() => {
    if (openAddPartToken && perms.mayAddPart) {
      setAddPartOpen(true);
    }
  }, [openAddPartToken, perms.mayAddPart]);

  // Hardware/back gesture returns from pushed record to list preserving query & scroll.
  useBack(() => {
    if (addPartOpen) {
      setAddPartOpen(false);
      return true;
    }
    if (addBinOpen) {
      setAddBinOpen(false);
      return true;
    }
    if (state.openPartId !== null) {
      dispatch({ type: "close" });
      return true;
    }
    return false;
  });

  // Restore scroll position when returning to list.
  useEffect(() => {
    if (state.openPartId === null && state.scrollY > 0) {
      requestAnimationFrame(() => {
        listScrollRef.current?.scrollTo({ y: state.scrollY, animated: false });
      });
    }
  }, [state.openPartId, state.scrollY]);

  // Reset on site switch or lost membership.
  useEffect(() => {
    if (!perms.mayRead) {
      siteSnapshots.delete(siteId);
      dispatch({ type: "access_lost", siteId });
      return;
    }
    dispatch({ type: "site_changed", siteId });
  }, [siteId, perms.mayRead]);

  const loadList = useCallback(
    async (activeSiteId: string, query: string) => {
      if (!perms.mayRead) {
        siteSnapshots.delete(activeSiteId);
        dispatch({ type: "access_lost", siteId: activeSiteId });
        return;
      }
      if (!online) {
        const snap = siteSnapshots.get(activeSiteId);
        if (snap) {
          dispatch({
            type: "loaded",
            siteId: activeSiteId,
            parts: filterOfflineParts(snap.parts, query),
            offline: true,
          });
        } else {
          dispatch({ type: "offline_unavailable", siteId: activeSiteId });
        }
        return;
      }
      dispatch({ type: "loading" });
      const res = await api.listParts(activeSiteId, query);
      if (res.kind !== "ok") {
        if (
          res.kind === "refused" &&
          (res.error.error === "signed_out" ||
            res.error.error === "session_ended")
        ) {
          onSignedOut();
          return;
        }
        if (
          res.kind === "refused" &&
          (res.error.error === "role_refused" ||
            res.error.error === "not_found")
        ) {
          siteSnapshots.delete(activeSiteId);
          dispatch({ type: "access_lost", siteId: activeSiteId });
          return;
        }
        const snap = siteSnapshots.get(activeSiteId);
        if (snap) {
          dispatch({
            type: "loaded",
            siteId: activeSiteId,
            parts: filterOfflineParts(snap.parts, query),
            offline: true,
          });
          return;
        }
        dispatch({ type: "failed", siteId: activeSiteId });
        return;
      }
      if (!query.trim()) {
        siteSnapshots.set(activeSiteId, {
          siteId: activeSiteId,
          parts: res.value.parts,
          syncedAt: Date.now(),
        });
      }
      dispatch({
        type: "loaded",
        siteId: activeSiteId,
        parts: res.value.parts,
        offline: false,
      });
    },
    [api, online, perms.mayRead, onSignedOut],
  );

  const loadStorerooms = useCallback(async () => {
    if (!perms.mayRead || !online) return;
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
  }, [api, online, perms.mayRead, siteId]);

  useEffect(() => {
    void loadList(siteId, state.query);
  }, [siteId, state.query, loadList]);

  useEffect(() => {
    void loadStorerooms();
  }, [loadStorerooms]);

  // Open a part pushed from Scan QR.
  useEffect(() => {
    if (!initialPartId || !perms.mayRead) return;
    let active = true;
    dispatch({ type: "open", partId: initialPartId });
    if (online) {
      void api.detail(siteId, initialPartId).then((res) => {
        if (!active) return;
        if (res.kind === "ok") {
          dispatch({ type: "detail_loaded", siteId, part: res.value.part });
        }
        onClearInitialPart?.();
      });
    } else {
      onClearInitialPart?.();
    }
    return () => {
      active = false;
    };
  }, [initialPartId, siteId, api, online, perms.mayRead, onClearInitialPart]);

  // Refresh open part detail when online.
  useEffect(() => {
    if (!state.openPartId || !online || !perms.mayRead) return;
    let active = true;
    void api.detail(siteId, state.openPartId).then((res) => {
      if (!active) return;
      if (res.kind === "ok") {
        dispatch({ type: "detail_loaded", siteId, part: res.value.part });
      }
    });
    return () => {
      active = false;
    };
  }, [siteId, state.openPartId, api, online, perms.mayRead]);

  const cols = metricsColumnsFor(width - 32, fontScale);
  const metricBasis = cols === 4 ? "23%" : cols === 2 ? "47%" : "100%";
  const scrimColor =
    scheme === "dark" ? shadows.dark.scrim : shadows.light.scrim;

  const handleSavePart = async () => {
    if (!online) {
      setAddPartFormError(words.offlineSaveBlocked);
      return;
    }
    const checked = validateMobileAddPart(
      { name: newName, stock_unit: newUnit, scope: newScope },
      perms,
    );
    setAddPartErrors(checked.errors);
    if (checked.firstInvalid === "name") {
      nameInputRef.current?.focus();
      return;
    }
    if (checked.firstInvalid === "stock_unit") {
      unitInputRef.current?.focus();
      return;
    }
    if (checked.firstInvalid) return;

    setSavingPart(true);
    setAddPartFormError(null);
    const res = await api.createPart(siteId, {
      name: newName.trim(),
      stock_unit: newUnit.trim(),
      scope: newScope,
    });
    setSavingPart(false);
    if (res.kind !== "ok") {
      if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        onSignedOut();
        return;
      }
      setAddPartFormError(
        res.kind === "refused" && res.error.error === "duplicate_name"
          ? words.duplicateName
          : res.kind === "refused" && res.error.error === "role_refused"
            ? words.sharedDenied
            : words.saveFailed,
      );
      return;
    }
    setNewName("");
    setNewUnit("");
    setAddPartErrors({});
    setAddPartFormError(null);
    setAddPartOpen(false);
    dispatch({ type: "part_saved", siteId, part: res.value.part });
  };

  const handleSaveBin = async () => {
    if (!state.openPart) return;
    if (!online) {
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

    const placed = await api.placePartInBin(siteId, state.openPart.id, binId);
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
    dispatch({ type: "part_saved", siteId, part: placed.value.part });
    void loadStorerooms();
  };

  const triggerQrLabel = (part: PartSummary) => {
    const rec = partLabelRecord(part);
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

  // Pushed full record screen (plain ground, no top-level wash).
  if (state.openPartId !== null && state.openPart) {
    const part = state.openPart;
    const totals = verifiedStockTotals(part);
    const bins = flattenPartBins(part);

    return (
      <View style={[styles.fill, { backgroundColor: colors.surface }]}>
        <ScrollView
          contentContainerStyle={[
            styles.detailContent,
            { paddingBottom: bottomInset + spacing.xl },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spokenText(words.back)}
            onPress={() => dispatch({ type: "close" })}
            style={styles.backBtn}
          >
            <HumText type="row-title" color={colors.brandViolet}>
              ‹ {words.back}
            </HumText>
          </Pressable>

          <View style={styles.recordHeader}>
            <HumText type="title-page" color={colors.textPrimary}>
              {part.name}
            </HumText>
            <View style={styles.metaRow}>
              <View
                style={[
                  styles.codeChip,
                  { borderColor: colors.hairlineStrong },
                ]}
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
            {perms.mayPrintQr && onPrintLabel ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => triggerQrLabel(part)}
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.hairlineStrong },
                ]}
              >
                <Icon name="scan" size={16} color={colors.textPrimary} />
                <HumText type="row-title" color={colors.textPrimary}>
                  {words.qrLabel}
                </HumText>
              </Pressable>
            ) : null}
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

          <View
            style={[styles.tabsRow, { borderBottomColor: colors.hairline }]}
          >
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: state.tab === "details" }}
              onPress={() => dispatch({ type: "tab", tab: "details" })}
              style={[
                styles.tabBtn,
                state.tab === "details" && {
                  borderBottomColor: colors.brandViolet,
                },
              ]}
            >
              <HumText
                type="row-title"
                color={
                  state.tab === "details"
                    ? colors.textPrimary
                    : colors.textSecondary
                }
              >
                {words.tabDetails}
              </HumText>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: state.tab === "activity" }}
              onPress={() => dispatch({ type: "tab", tab: "activity" })}
              style={[
                styles.tabBtn,
                state.tab === "activity" && {
                  borderBottomColor: colors.brandViolet,
                },
              ]}
            >
              <HumText
                type="row-title"
                color={
                  state.tab === "activity"
                    ? colors.textPrimary
                    : colors.textSecondary
                }
              >
                {activityTabLabel(activity)}
              </HumText>
            </Pressable>
          </View>

          {state.tab === "activity" ? (
            <>
              {perms.mayRead &&
              state.siteId === siteId &&
              part.id === state.openPartId ? (
                <OpeningBalanceActivity
                  key={`${siteId}/${part.id}`}
                  api={api}
                  siteId={siteId}
                  part={part}
                  online={online}
                  writes={auditAccess?.writes ?? 0}
                  timeZone={
                    session.sites.find((site) => site.id === siteId)?.time_zone
                  }
                  onSignedOut={onSignedOut}
                  onDetailLoaded={onOpeningDetailLoaded}
                />
              ) : null}
              <ActivityPanel
                activity={activity}
                access={auditAccess}
                name={part.name}
                code={part.code}
              />
            </>
          ) : (
            <View style={styles.sectionStack}>
              <View>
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
                      [words.onHand, totals.on_hand],
                      [words.reserved, totals.reserved],
                      [words.available, totals.available],
                      [words.onOrder, totals.on_order],
                    ] as const
                  ).map(([label, value]) => (
                    <View
                      key={label}
                      style={[styles.metricCell, { flexBasis: metricBasis }]}
                    >
                      <HumText type="meta" color={colors.textSecondary}>
                        {label}
                      </HumText>
                      <HumText
                        type="title-section"
                        color={colors.textPrimary}
                        mono
                        style={styles.metricValue}
                      >
                        {value}
                      </HumText>
                    </View>
                  ))}
                </View>
              </View>

              <View>
                <View style={styles.binsHeader}>
                  <HumText type="meta" color={colors.textSecondary}>
                    {words.binsHeading}
                  </HumText>
                  {perms.mayAddBin ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={!online}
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
                  <View
                    style={[styles.emptyCard, { borderColor: colors.hairline }]}
                  >
                    <HumText type="row-title" color={colors.textPrimary}>
                      {words.noBinsTitle}
                    </HumText>
                    <HumText type="meta" color={colors.textSecondary}>
                      {words.noBinsBody}
                    </HumText>
                  </View>
                ) : (
                  <View
                    style={[styles.binGroup, { borderColor: colors.hairline }]}
                  >
                    {bins.map((bin, idx) => (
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
                              [words.onHand, bin.on_hand],
                              [words.reserved, bin.reserved],
                              [words.available, bin.available],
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
                    ))}
                  </View>
                )}
              </View>
              {perms.mayRead && state.siteId === siteId ? (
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
              ) : null}
            </View>
          )}
        </ScrollView>

        <Modal
          visible={addBinOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setAddBinOpen(false)}
        >
          <View style={[styles.modalBackdrop, { backgroundColor: scrimColor }]}>
            <View
              style={[styles.modalCard, { backgroundColor: colors.surface }]}
            >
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
                              ? colors.brandViolet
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
                            ? colors.brandViolet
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
                    storerooms.find((s) => s.id === selectedStoreroomId)
                      ?.bins ?? []
                  ).map((b) => (
                    <Pressable
                      key={b.id}
                      onPress={() => setSelectedBinId(b.id)}
                      style={[
                        styles.choiceChip,
                        {
                          borderColor:
                            selectedBinId === b.id
                              ? colors.brandViolet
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
                            ? colors.brandViolet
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

              {selectedStoreroomId === "__new__" ||
              selectedBinId === "__new__" ? (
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
                  onPress={() => setAddBinOpen(false)}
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
      </View>
    );
  }

  // Top-level Stock search screen.
  const hasQuery = state.query.trim().length > 0;
  return (
    <View style={styles.fill}>
      <ScrollView
        ref={listScrollRef}
        onScroll={(e) =>
          dispatch({
            type: "scroll_saved",
            scrollY: e.nativeEvent.contentOffset.y,
          })
        }
        scrollEventThrottle={64}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: bottomInset + 84 },
        ]}
      >
        <HumText type="large-title" color={colors.textPrimary}>
          {words.title}
        </HumText>

        <View style={styles.searchRow}>
          <TextInput
            value={state.query}
            onChangeText={(text) =>
              dispatch({ type: "query_changed", query: text })
            }
            placeholder={words.searchPlaceholder}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={spokenText(words.searchPlaceholder)}
            style={[
              styles.input,
              styles.searchInput,
              {
                color: colors.textPrimary,
                backgroundColor: colors.surface,
                borderColor: colors.hairlineStrong,
              },
            ]}
          />
          {hasQuery ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => dispatch({ type: "query_changed", query: "" })}
              style={[
                styles.secondaryBtn,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {words.clear}
              </HumText>
            </Pressable>
          ) : null}
        </View>

        {state.load.kind === "loaded" && state.load.offline ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.hairline,
              },
            ]}
          >
            <HumText type="meta" color={colors.textSecondary}>
              {words.offlineCached}
            </HumText>
          </View>
        ) : null}

        {state.load.kind === "loading" ? (
          <View style={styles.skeletonGroup}>
            {[0, 1, 2, 3].map((i) => (
              <View
                key={i}
                style={[
                  styles.skeletonRow,
                  { borderBottomColor: colors.hairline },
                ]}
              >
                <View
                  style={[
                    styles.skeletonBar,
                    { backgroundColor: colors.skeleton, width: "65%" },
                  ]}
                />
                <View
                  style={[
                    styles.skeletonBar,
                    { backgroundColor: colors.skeleton, width: "35%" },
                  ]}
                />
              </View>
            ))}
          </View>
        ) : state.load.kind === "offline_unavailable" ? (
          <View style={styles.emptyCard}>
            <HumText type="row-title" color={colors.textPrimary}>
              {words.offlineUnavailableTitle}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {words.offlineUnavailableBody}
            </HumText>
          </View>
        ) : state.load.kind === "failed" ? (
          <View style={styles.emptyCard}>
            <HumText type="row-title" color={colors.textPrimary}>
              {words.loadFailedTitle}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {words.loadFailedBody}
            </HumText>
            <Pressable
              accessibilityRole="button"
              onPress={() => void loadList(siteId, state.query)}
              style={[
                styles.secondaryBtn,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {words.tryAgain}
              </HumText>
            </Pressable>
          </View>
        ) : state.load.parts.length === 0 ? (
          <View style={styles.emptyCard}>
            <HumText type="row-title" color={colors.textPrimary}>
              {hasQuery ? words.noMatchesTitle : words.emptyCatalogueTitle}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {hasQuery ? words.noMatchesBody : words.emptyCatalogueBody}
            </HumText>
            {hasQuery ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => dispatch({ type: "query_changed", query: "" })}
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.hairlineStrong },
                ]}
              >
                <HumText type="row-title" color={colors.textPrimary}>
                  {words.clear}
                </HumText>
              </Pressable>
            ) : perms.mayAddPart ? (
              <Pressable
                accessibilityRole="button"
                disabled={!online}
                onPress={() => setAddPartOpen(true)}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.ctaPrimaryBg },
                ]}
              >
                <HumText type="row-title" color={colors.ctaPrimaryFg}>
                  {words.addPart}
                </HumText>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View
            style={[
              styles.listGroup,
              {
                backgroundColor: colors.surface,
                borderColor: colors.hairline,
              },
            ]}
          >
            {state.load.parts.map((part, idx) => {
              const partTotals = verifiedStockTotals(part);
              return (
                <Pressable
                  key={part.id}
                  accessibilityRole="button"
                  onPress={() =>
                    dispatch({ type: "open", partId: part.id, part })
                  }
                  style={[
                    styles.listRow,
                    idx > 0 && {
                      borderTopWidth: 1,
                      borderTopColor: colors.hairline,
                    },
                  ]}
                >
                  <View style={styles.listRowMain}>
                    <HumText type="row-title" color={colors.textPrimary}>
                      {part.name}
                    </HumText>
                    <HumText type="meta" color={colors.textSecondary}>
                      {part.scope === "shared"
                        ? words.scopeShared
                        : words.scopeLocal}{" "}
                      · {part.stock_unit}
                    </HumText>
                  </View>
                  <HumText type="meta" color={colors.textPrimary} mono>
                    {words.availableLine(partTotals.available, part.stock_unit)}
                  </HumText>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Modal
        visible={addPartOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddPartOpen(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: scrimColor }]}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <HumText type="title-section" color={colors.textPrimary}>
              {words.addPartTitle}
            </HumText>

            <TextInput
              ref={nameInputRef}
              value={newName}
              onChangeText={setNewName}
              placeholder={words.nameLabel}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
            {addPartErrors.name ? (
              <HumText type="meta" color={colors.redlineText}>
                {addPartErrors.name}
              </HumText>
            ) : null}

            <TextInput
              ref={unitInputRef}
              value={newUnit}
              onChangeText={setNewUnit}
              placeholder={words.stockUnitLabel}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
            {addPartErrors.stock_unit ? (
              <HumText type="meta" color={colors.redlineText}>
                {addPartErrors.stock_unit}
              </HumText>
            ) : null}

            <View style={styles.chipRow}>
              {perms.mayEditLocal ? (
                <Pressable
                  onPress={() => setNewScope("local")}
                  style={[
                    styles.choiceChip,
                    {
                      borderColor:
                        newScope === "local"
                          ? colors.brandViolet
                          : colors.hairlineStrong,
                    },
                  ]}
                >
                  <HumText type="body" color={colors.textPrimary}>
                    {words.scopeLocal}
                  </HumText>
                </Pressable>
              ) : null}
              {perms.mayEditShared ? (
                <Pressable
                  onPress={() => setNewScope("shared")}
                  style={[
                    styles.choiceChip,
                    {
                      borderColor:
                        newScope === "shared"
                          ? colors.brandViolet
                          : colors.hairlineStrong,
                    },
                  ]}
                >
                  <HumText type="body" color={colors.textPrimary}>
                    {words.scopeShared}
                  </HumText>
                </Pressable>
              ) : null}
            </View>
            {addPartErrors.scope ? (
              <HumText type="meta" color={colors.redlineText}>
                {addPartErrors.scope}
              </HumText>
            ) : null}
            {addPartFormError ? (
              <HumText type="meta" color={colors.redlineText}>
                {addPartFormError}
              </HumText>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setAddPartOpen(false)}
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
                disabled={savingPart}
                onPress={() => void handleSavePart()}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.ctaPrimaryBg },
                ]}
              >
                <HumText type="row-title" color={colors.ctaPrimaryFg}>
                  {savingPart ? words.saving : words.save}
                </HumText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  detailContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  searchInput: { flex: 1 },
  input: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    fontSize: 15,
  },
  banner: {
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    gap: spacing.sm,
  },
  listGroup: {
    borderWidth: 1,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  listRow: {
    minHeight: 60,
    padding: spacing.md,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  listRowMain: { flex: 1, minWidth: 140, gap: 4 },
  backBtn: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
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
  tabsRow: { flexDirection: "row", gap: spacing.lg, borderBottomWidth: 1 },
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
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  metricsWrapPlain: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.unit,
  },
  metricCell: { flexGrow: 1, minWidth: 96, gap: 2 },
  metricValue: { fontVariant: ["tabular-nums"] },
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
  emptyCard: { padding: spacing.lg, gap: spacing.sm, alignItems: "flex-start" },
  skeletonGroup: { gap: spacing.unit },
  skeletonRow: {
    height: 60,
    justifyContent: "center",
    gap: 8,
    borderBottomWidth: 1,
  },
  skeletonBar: { height: 12, borderRadius: 4 },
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
