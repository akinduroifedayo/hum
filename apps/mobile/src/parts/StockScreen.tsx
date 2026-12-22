import {
  type CountFilter,
  countRegister,
  dueCountBins,
  type LabelRecord,
  mayHere,
  type PartScope,
  type PartSummary,
  type Session,
  type StockView,
  countRegisterWords as shelf,
  spokenText,
  stockList,
  stockViewWords,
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
import type { AskParts } from "../ask/AskHum";
import { Segments } from "../asset-types/ui";
import type { AuditAccess } from "../audit/ui";
import { useBack } from "../shell/back-handler.ts";
import { Screen, useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { BackControl } from "../sites/ui";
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
} from "./model.ts";
import { PartRecordView } from "./PartRecordView";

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
  showAddPart,
  quickAdd,
  ask,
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
  showAddPart?: boolean;
  quickAdd?: { label: string; onPress: () => void } | null;
  /** Ask Hum for the Stock list, which draws its own header. */
  ask?: AskParts | null;
}) {
  const { colors, scheme, reduceMotion, platform } = useShell();
  const [searchFocused, setSearchFocused] = useState(false);
  const bottomInset = useBottomInset();
  const perms = stockPermissions(session);
  const mayCount = mayHere(session, "recordBinCount");
  const [state, dispatch] = useReducer(stockReducer, siteId, initialStockState);
  const [view, setView] = useState<StockView>("all");
  useEffect(() => {
    setView("all");
  }, [siteId, perms.mayRead]);
  const [counts, setCounts] = useState<
    (CountFilter & { site: string; previous: string }) | null
  >(null);
  const countsSite = counts?.site ?? null;
  const [countTarget, setCountTarget] = useState<{
    siteId: string;
    bin: ReturnType<typeof dueCountBins>[number]["bin"];
    part: string;
    unit: string;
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
  const openCounts = () => {
    setCounts({
      site: siteId,
      query: state.query,
      previous: state.query,
      room: null,
    });
    if (state.query) dispatch({ type: "query_changed", query: "" });
  };
  const closeCounts = () => {
    if (counts?.previous)
      dispatch({ type: "query_changed", query: counts.previous });
    setCounts(null);
  };
  const searchText = showCounts && counts ? counts.query : state.query;
  const find = (query: string) => {
    if (showCounts && counts) setCounts({ ...counts, query });
    else dispatch({ type: "query_changed", query });
  };
  useEffect(() => {
    if (countsSite !== null && (!perms.mayRead || countsSite !== siteId)) {
      setCounts(null);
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

  // Hardware/back gesture returns from Add part modal.
  useBack(() => {
    if (addPartOpen) {
      setAddPartOpen(false);
      return true;
    }
    if (showCounts && state.openPartId === null) {
      closeCounts();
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

  const addAction =
    showAddPart && perms.mayAddPart
      ? { label: words.addPart, onPress: () => setAddPartOpen(true) }
      : quickAdd;
  // Top-level Stock search screen.
  const stock = stockList(
    state.load.kind === "loaded" && state.siteId === siteId && perms.mayRead
      ? state.load.parts
      : [],
    view,
  );
  const hasQuery = searchText.trim().length > 0;
  const pendingCounts =
    showCounts && mayCount ? api.pendingBinCounts?.(siteId) : undefined;
  const due =
    showCounts && state.siteId === siteId && state.load.kind === "loaded"
      ? dueCountBins(state.load.parts)
      : [];
  const {
    rows: dueBins,
    rooms,
    total,
  } = countRegister(due, counts ?? { room: null, query: "" });
  return (
    <>
      {/* A sheet has its own window: inside Screen its top inset would be 0. */}
      {countTarget?.siteId === siteId && mayCount && api.submitBinCount && (
        <BinCountSheet
          siteId={siteId}
          siteName={siteName}
          part={countTarget.part}
          unit={countTarget.unit}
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
        {ask?.strip}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          accessibilityElementsHidden={!!countTarget}
          importantForAccessibility={
            countTarget ? "no-hide-descendants" : "auto"
          }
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
          <View style={[styles.listHeader, showCounts && styles.countHeader]}>
            {showCounts ? (
              <BackControl label={words.title} onPress={closeCounts} />
            ) : null}
            <HumText
              type="large-title"
              style={{
                fontSize: platform === "ios" ? 34 : 26,
                letterSpacing: -0.8,
                flexGrow: 1,
              }}
              accessibilityRole="header"
              color={colors.textPrimary}
            >
              {showCounts ? words.counts : words.title}
            </HumText>

            {showCounts ? null : ask?.trigger(true)}
            {perms.mayRead && !showCounts ? (
              <Press
                label={words.counts}
                onPress={openCounts}
                style={[
                  styles.countsControl,
                  {
                    borderColor: colors.hairline,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <Icon name="checklist" size={18} color={colors.textSecondary} />
                <HumText type="row-title" color={colors.textPrimary}>
                  {words.counts}
                </HumText>
              </Press>
            ) : null}
            {addAction && !showCounts ? (
              <Press
                label={addAction.label}
                onPress={addAction.onPress}
                style={{
                  width: 48,
                  height: 48,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: platform === "ios" ? 17 : 10,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.ctaPrimaryBg,
                  }}
                >
                  <Icon name="plus" size={20} color={colors.ctaPrimaryFg} />
                </View>
              </Press>
            ) : null}
          </View>

          <View style={styles.searchRow}>
            <View
              style={[
                styles.find,
                {
                  backgroundColor: colors.surface,
                  borderColor: searchFocused
                    ? colors.focus
                    : colors.hairlineStrong,
                },
              ]}
            >
              <Icon name="search" size={18} color={colors.textSecondary} />
              <TextInput
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                autoCorrect={false}
                spellCheck={false}
                autoCapitalize="none"
                returnKeyType="search"
                value={searchText}
                onChangeText={find}
                placeholder={
                  showCounts ? shelf.search : words.searchPlaceholder
                }
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={spokenText(
                  showCounts ? shelf.search : words.searchPlaceholder,
                )}
                style={[styles.searchInput, { color: colors.textPrimary }]}
              />
            </View>
            {hasQuery ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => find("")}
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

          {!showCounts &&
          state.load.kind === "loaded" &&
          state.load.parts.length > 0 ? (
            <Segments
              stackLarge
              choices={stock.choices}
              label={stockViewWords.label}
              value={view}
              onChange={setView}
            />
          ) : null}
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
              <View style={{ gap: spacing.sm }}>
                <View style={styles.listHeader}>
                  <HumText
                    type="title-section"
                    accessibilityRole="header"
                    color={colors.textPrimary}
                  >
                    {words.dueBins}
                  </HumText>
                  <HumText type="telemetry" mono color={colors.textSecondary}>
                    {dueBins.length}
                  </HumText>
                </View>
                {counts && (rooms.length > 1 || counts.room !== null) ? (
                  <ScrollView
                    horizontal
                    keyboardShouldPersistTaps="handled"
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.roomList}
                  >
                    {[
                      { id: null, name: shelf.all, count: total },
                      ...rooms,
                    ].map((room) => (
                      <Press
                        key={room.id ?? "all"}
                        label={`${room.name}, ${room.count}`}
                        state={{ selected: room.id === counts.room }}
                        onPress={() => setCounts({ ...counts, room: room.id })}
                        style={[
                          styles.room,
                          {
                            borderColor:
                              room.id === counts.room
                                ? colors.textPrimary
                                : colors.hairlineStrong,
                            backgroundColor:
                              room.id === counts.room
                                ? colors.surface
                                : undefined,
                          },
                        ]}
                      >
                        <HumText type="body" color={colors.textPrimary}>
                          {room.name}
                        </HumText>
                        <HumText type="meta" mono color={colors.textSecondary}>
                          {room.count}
                        </HumText>
                      </Press>
                    ))}
                  </ScrollView>
                ) : null}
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
                    {counts?.room || hasQuery ? shelf.empty : words.noDueBins}
                  </HumText>
                ) : (
                  <View
                    style={[
                      styles.listGroup,
                      styles.dueGroup,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.hairline,
                      },
                    ]}
                  >
                    {dueBins.map(({ part, bin }, index) => (
                      <View
                        key={bin.id}
                        style={[
                          styles.countRow,
                          index > 0 && {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.hairline,
                          },
                        ]}
                      >
                        <Press
                          label={`${part.name}, ${bin.storeroom_name}, ${bin.bin_name}`}
                          onPress={() =>
                            dispatch({ type: "open", partId: part.id, part })
                          }
                          pressedStyle={{
                            backgroundColor: colors.surfaceSubtle,
                          }}
                          style={[styles.listRowMain, styles.countPart]}
                        >
                          <HumText
                            type="meta"
                            mono
                            color={colors.textSecondary}
                          >
                            {bin.bin_name}
                            {bin.count_schedule?.priority
                              ? ` · ${shelf.priority}`
                              : ""}
                          </HumText>
                          <HumText type="row-title" color={colors.textPrimary}>
                            {part.name}
                          </HumText>
                          <HumText type="meta" color={colors.textSecondary}>
                            {bin.storeroom_name} · {part.code}
                          </HumText>
                        </Press>
                        {pendingCounts?.has(bin.id) ? (
                          <HumText type="meta" color={colors.textSecondary}>
                            {words.binCount.pending}
                          </HumText>
                        ) : mayCount &&
                          api.submitBinCount &&
                          typeof bin.balance_version === "number" ? (
                          <Press
                            label={`${words.binCount.action}, ${part.name}, ${bin.storeroom_name}, ${bin.bin_name}`}
                            state={{ disabled: !online && !api.queueBinCount }}
                            style={[
                              styles.countAction,
                              {
                                borderColor: colors.hairlineStrong,
                                opacity:
                                  !online && !api.queueBinCount ? 0.5 : 1,
                              },
                            ]}
                            onPress={
                              !online && !api.queueBinCount
                                ? undefined
                                : () => {
                                    if (
                                      typeof bin.balance_version === "number"
                                    ) {
                                      setCountNotice(undefined);
                                      setCountTarget({
                                        siteId,
                                        bin,
                                        part: part.name,
                                        unit: part.stock_unit,
                                        version: bin.balance_version,
                                      });
                                    }
                                  }
                            }
                          >
                            <HumText
                              type="row-title"
                              color={colors.textPrimary}
                            >
                              {words.binCount.action}
                            </HumText>
                          </Press>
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
          ) : stock.rows.length === 0 ? (
            <View style={styles.emptyCard}>
              <HumText type="row-title" color={colors.textPrimary}>
                {stockViewWords.empty}
              </HumText>
              <Press
                label={stockViewWords.clear}
                onPress={() => setView("all")}
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.hairlineStrong },
                ]}
              >
                <HumText type="row-title" color={colors.textPrimary}>
                  {stockViewWords.clear}
                </HumText>
              </Press>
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
              {stock.rows.map(
                (
                  { part, totals: { available, on_hand, reserved }, bin },
                  idx,
                ) => {
                  const scope =
                    part.scope === "shared"
                      ? words.scopeShared
                      : words.scopeLocal;
                  return (
                    <Press
                      key={part.id}
                      label={[
                        part.name,
                        part.code,
                        scope,
                        ...(bin ? [bin] : []),
                        words.availableLine(available, part.stock_unit),
                        ...(reserved > 0
                          ? [`${words.reserved} ${reserved}`]
                          : []),
                      ].join(", ")}
                      onPress={() =>
                        dispatch({ type: "open", partId: part.id, part })
                      }
                      pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
                      style={[
                        styles.listRow,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.hairline,
                        },
                      ]}
                    >
                      <View style={styles.listRowMain}>
                        <View style={styles.partMeta}>
                          <HumText
                            type="meta"
                            mono
                            color={colors.textSecondary}
                          >
                            {part.code}
                          </HumText>
                          <HumText type="meta" color={colors.textSecondary}>
                            {scope}
                          </HumText>
                        </View>
                        <HumText
                          type="row-title"
                          style={{ fontWeight: "600" }}
                          color={colors.textPrimary}
                        >
                          {part.name}
                        </HumText>
                        <View
                          style={[
                            styles.partMeta,
                            { alignItems: "center", rowGap: 4 },
                          ]}
                        >
                          {bin ? (
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 4,
                                flexShrink: 1,
                              }}
                            >
                              <Icon
                                name="pin"
                                size={14}
                                color={colors.textSecondary}
                              />
                              <HumText
                                type="meta"
                                color={colors.textSecondary}
                                style={{ flexShrink: 1 }}
                              >
                                {bin}
                              </HumText>
                            </View>
                          ) : null}
                          {reserved > 0 ? (
                            <HumText type="meta" color={colors.amberText}>
                              {words.reserved} {reserved}
                            </HumText>
                          ) : null}
                        </View>
                      </View>
                      <View style={styles.quantity}>
                        {reserved > 0 &&
                        on_hand > 0 &&
                        available >= 0 &&
                        available + reserved === on_hand ? (
                          <View
                            accessible={false}
                            style={{
                              height: 4,
                              width: 48,
                              backgroundColor: colors.amberText,
                              borderRadius: 3,
                              overflow: "hidden",
                            }}
                          >
                            <View
                              style={{
                                height: 4,
                                width: `${(100 * available) / on_hand}%`,
                                backgroundColor: colors.focus,
                              }}
                            />
                          </View>
                        ) : null}
                        <HumText
                          type="telemetry"
                          style={{
                            fontVariant: ["tabular-nums"],
                            fontWeight: "600",
                            fontSize: 17,
                            lineHeight: 23,
                          }}
                          color={
                            available <= 0
                              ? colors.amberText
                              : colors.textPrimary
                          }
                          mono
                        >
                          {available}{" "}
                          <HumText type="meta" color={colors.textSecondary}>
                            {part.stock_unit}
                          </HumText>
                        </HumText>
                        <HumText type="meta" color={colors.textSecondary}>
                          {words.available}
                        </HumText>
                      </View>
                    </Press>
                  );
                },
              )}
            </View>
          )}
        </ScrollView>

        <Modal
          visible={addPartOpen}
          transparent
          animationType={reduceMotion ? "none" : "slide"}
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
                            ? colors.focus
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
                            ? colors.focus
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
  listHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  countHeader: { justifyContent: "flex-start" },
  countsControl: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  find: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  searchInput: { flex: 1, minHeight: 48, fontSize: 16 },
  quantity: { maxWidth: "46%", alignItems: "flex-end", gap: spacing.unit },
  partMeta: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.sm },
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
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  roomList: { gap: spacing.sm },
  room: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  dueGroup: { alignSelf: "stretch" },
  countRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    alignItems: "center",
    gap: spacing.sm,
  },
  countPart: {
    minHeight: 48,
    justifyContent: "center",
    gap: spacing.unit,
  },
  countAction: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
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
