import {
  dueCountBins,
  type LabelRecord,
  mayHere,
  type PartScope,
  type PartSummary,
  type Session,
  spokenText,
} from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";
import type { AuditAccess } from "../audit/ui";
import { useBack } from "../shell/back-handler.ts";
import { Screen, useBottomInset } from "../shell/frame";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { BinCountSheet } from "./BinCountSheet";
import { stockCopy as words } from "./copy.ts";
import {
  filterOfflineParts,
  initialStockState,
  type StockSnapshot,
  stockPermissions,
  stockReducer,
  validateMobileAddPart,
  verifiedStockTotals,
} from "./model.ts";
import { PartRecordView } from "./PartRecordView";
import { VendorButton } from "./vendor-controls";

/** In-memory per-site last synced snapshot so offline Stock shows cached data. */
const siteSnapshots = new Map<string, StockSnapshot>();

export function StockScreen({
  siteId,
  siteName,
  session,
  api,
  online,
  syncedAt,
  auditAccess,
  initialPartId,
  onClearInitialPart,
  onPrintLabel,
  onOpenRepairOrder,
  onSignedOut,
  onRecordOpenChange,
  openAddPartToken,
}: {
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  syncedAt?: number | null;
  auditAccess: AuditAccess | null;
  initialPartId?: string | null;
  onClearInitialPart?: () => void;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onOpenRepairOrder?: (id: string) => void;
  onSignedOut: () => void;
  onRecordOpenChange?: (open: boolean) => void;
  openAddPartToken?: number;
}) {
  const { colors, scheme } = useShell();
  const bottomInset = useBottomInset();
  const perms = stockPermissions(session);
  const mayCount = mayHere(session, "recordBinCount");
  const [state, dispatch] = useReducer(stockReducer, siteId, initialStockState);
  const [countsSite, setCountsSite] = useState<string | null>(null);
  const [countTarget, setCountTarget] = useState<{
    siteId: string;
    bin: ReturnType<typeof dueCountBins>[number]["bin"];
    part: string;
    version: number;
  } | null>(null);
  const [countNotice, setCountNotice] = useState<{
    site: string;
    words: string;
  }>();
  useEffect(() => {
    if (!mayCount || (countTarget && countTarget.siteId !== siteId))
      setCountTarget(null);
  }, [countTarget, mayCount, siteId]);
  const showCounts = countsSite === siteId && perms.mayRead;
  useEffect(() => {
    if (countsSite !== null && (!perms.mayRead || countsSite !== siteId)) {
      setCountsSite(null);
    }
  }, [countsSite, perms.mayRead, siteId]);
  const [addPartOpen, setAddPartOpen] = useState(false);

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

  const onPartUpdated = useCallback(
    (part: PartSummary) => dispatch({ type: "part_saved", siteId, part }),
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

  // Hardware/back gesture returns from Add part modal.
  useBack(() => {
    if (addPartOpen) {
      setAddPartOpen(false);
      return true;
    }
    if (showCounts && state.openPartId === null) {
      setCountsSite(null);
      return true;
    }
    return false;
  });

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
        const parts =
          siteSnapshots.get(activeSiteId)?.parts ??
          (mayCount ? api.cachedStockCounts?.(activeSiteId) : null);
        if (parts) {
          dispatch({
            type: "loaded",
            siteId: activeSiteId,
            query,
            parts: filterOfflineParts(parts, query),
            offline: true,
          });
        } else {
          dispatch({
            type: "offline_unavailable",
            siteId: activeSiteId,
            query,
          });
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
          api.saveStockCounts?.(activeSiteId, null);
          dispatch({ type: "access_lost", siteId: activeSiteId });
          return;
        }
        const parts =
          siteSnapshots.get(activeSiteId)?.parts ??
          (mayCount ? api.cachedStockCounts?.(activeSiteId) : null);
        if (parts) {
          dispatch({
            type: "loaded",
            siteId: activeSiteId,
            query,
            parts: filterOfflineParts(parts, query),
            offline: true,
          });
          return;
        }
        dispatch({ type: "failed", siteId: activeSiteId, query });
        return;
      }
      if (!query.trim()) {
        if (mayCount) api.saveStockCounts?.(activeSiteId, res.value.parts);
        siteSnapshots.set(activeSiteId, {
          siteId: activeSiteId,
          parts: res.value.parts,
          syncedAt: Date.now(),
        });
      }
      dispatch({
        type: "loaded",
        siteId: activeSiteId,
        query,
        parts: res.value.parts,
        offline: false,
      });
    },
    [api, mayCount, online, perms.mayRead, onSignedOut],
  );

  useEffect(() => {
    void loadList(siteId, state.query);
  }, [siteId, state.query, loadList, showCounts ? syncedAt : null]);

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

  // Pushed full record screen (plain ground, no top-level wash).
  if (state.siteId === siteId && state.openPartId !== null && state.openPart) {
    return (
      <Screen style={[styles.fill, { backgroundColor: colors.surface }]}>
        <PartRecordView
          siteId={siteId}
          siteName={siteName}
          session={session}
          api={api}
          online={online}
          part={state.openPart}
          auditAccess={auditAccess}
          backLabel={words.back}
          onBack={() => dispatch({ type: "close" })}
          onPartUpdated={onPartUpdated}
          onPrintLabel={onPrintLabel}
          onOpenRepairOrder={onOpenRepairOrder}
          onSignedOut={onSignedOut}
        />
      </Screen>
    );
  }

  // Top-level Stock search screen.
  const hasQuery = state.query.trim().length > 0;
  const pendingCounts =
    showCounts && mayCount ? api.pendingBinCounts?.(siteId) : undefined;
  const dueBins =
    showCounts && state.siteId === siteId && state.load.kind === "loaded"
      ? dueCountBins(state.load.parts)
      : [];
  return (
    <>
      {/* A sheet has its own window: inside Screen its top inset would be 0. */}
      {countTarget?.siteId === siteId && mayCount && api.submitBinCount && (
        <BinCountSheet
          siteId={siteId}
          siteName={siteName}
          part={countTarget.part}
          bin={countTarget.bin}
          version={countTarget.version}
          send={api.submitBinCount}
          queue={api.queueBinCount}
          online={online}
          onSignedOut={onSignedOut}
          onClose={() => setCountTarget(null)}
          onSaved={(outcome) => {
            setCountTarget(null);
            if (outcome !== "pending") {
              setCountNotice({
                site: siteId,
                words:
                  outcome === "posted"
                    ? words.binCount.recorded
                    : words.binCount.awaiting,
              });
              void loadList(siteId, state.query);
            }
          }}
        />
      )}
      <Screen style={styles.fill}>
        <ScrollView
          contentOffset={{ x: 0, y: state.returnY }}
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

          {perms.mayRead ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setCountsSite(showCounts ? null : siteId)}
              style={[
                styles.secondaryBtn,
                { borderColor: colors.hairlineStrong },
              ]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {showCounts ? words.backFromCounts : words.counts}
              </HumText>
            </Pressable>
          ) : null}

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
          ) : showCounts ? (
            state.siteId === siteId && (
              <View style={styles.emptyCard}>
                <HumText type="title-section" color={colors.textPrimary}>
                  {words.dueBins}
                </HumText>
                {countNotice?.site === siteId && (
                  <HumText
                    type="body"
                    color={colors.textPrimary}
                    accessibilityLiveRegion="polite"
                  >
                    {countNotice.words}
                  </HumText>
                )}
                {dueBins.length === 0 ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {words.noDueBins}
                  </HumText>
                ) : (
                  <View style={[styles.listGroup, styles.dueGroup]}>
                    {dueBins.map(({ part, bin }) => (
                      <View key={bin.id}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            dispatch({ type: "open", partId: part.id, part })
                          }
                          style={[
                            styles.listRow,
                            {
                              borderTopWidth: 1,
                              borderTopColor: colors.hairline,
                            },
                          ]}
                        >
                          <View style={styles.listRowMain}>
                            <HumText
                              type="row-title"
                              color={colors.textPrimary}
                            >
                              {part.name}
                            </HumText>
                            <HumText type="meta" color={colors.textSecondary}>
                              {bin.storeroom_name} · {bin.bin_name}
                            </HumText>
                          </View>
                        </Pressable>
                        {pendingCounts?.has(bin.id) ? (
                          <HumText type="meta" color={colors.textSecondary}>
                            {words.binCount.pending}
                          </HumText>
                        ) : mayCount &&
                          api.submitBinCount &&
                          typeof bin.balance_version === "number" ? (
                          <VendorButton
                            disabled={!online && !api.queueBinCount}
                            onPress={() => {
                              if (typeof bin.balance_version === "number") {
                                setCountNotice(undefined);
                                setCountTarget({
                                  siteId,
                                  bin,
                                  part: part.name,
                                  version: bin.balance_version,
                                });
                              }
                            }}
                          >
                            {words.binCount.action}
                          </VendorButton>
                        ) : null}
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )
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
                      {words.availableLine(
                        partTotals.available,
                        part.stock_unit,
                      )}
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
            <View
              style={[styles.modalCard, { backgroundColor: colors.surface }]}
            >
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
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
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
  dueGroup: { alignSelf: "stretch" },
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
