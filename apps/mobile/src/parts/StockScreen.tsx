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
  stockList,
  stockViewWords,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import {
  FormSheet,
  SearchEmpty,
  SectionTitle,
  Segments,
  SkeletonRows,
} from "../asset-types/ui";
import { type AuditAccess, Chip } from "../audit/ui";
import {
  Field,
  FieldGroup,
  Note,
  SearchField,
  SegmentedField,
  useBackground,
} from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useBack } from "../shell/back-handler.ts";
import { Screen, useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle, touchTarget } from "../shell/layout.ts";
import { EmptyState } from "../shell/parts";
import { LoadFailedNote } from "../shell/states";
import { HumText, LargeTitle, Press, useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { Banner, ScreenBar } from "../sites/ui";
import { ListRow, Notice, Panel, StatusLine } from "../work-orders/blocks";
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
  const { colors, platform, type, fontScale } = useShell();
  const background = useBackground();
  const titleInBody = platform === "ios" || !barShowsTitle(platform, fontScale);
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

  const onPartUpdated = useCallback(
    (part: PartSummary) => dispatch({ type: "part_saved", siteId, part }),
    [siteId],
  );

  // Notify shell when pushed full record opens/closes (plain ground vs top-level wash).
  useEffect(() => {
    onRecordOpenChange?.(state.openPartId !== null);
  }, [state.openPartId, onRecordOpenChange]);

  useBack(() => {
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

  // Pushed full record screen (plain ground, no top-level wash).
  if (state.siteId === siteId && state.openPartId !== null && state.openPart) {
    return (
      <Screen style={[styles.fill, { backgroundColor: background }]}>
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
        {showCounts ? (
          <ScreenBar
            kind="screen"
            title={titleInBody ? null : words.counts}
            back={{ label: words.title, onPress: closeCounts }}
          />
        ) : null}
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
          {!showCounts ? (
            <View style={styles.listHeader}>
              <LargeTitle kind="root" text={words.title} style={styles.title} />
              {ask?.trigger(true)}
              {perms.mayRead ? (
                <ActionButton
                  tone="secondary"
                  size="list"
                  icon="checklist"
                  label={words.counts}
                  onPress={openCounts}
                />
              ) : null}
              {addAction ? (
                <Press
                  label={addAction.label}
                  onPress={addAction.onPress}
                  style={[
                    styles.add,
                    {
                      width: touchTarget[platform].size,
                      height: touchTarget[platform].size,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.addMark,
                      platform === "ios" ? styles.addIos : styles.addAndroid,
                      { backgroundColor: colors.ctaPrimaryBg },
                    ]}
                  >
                    <Icon name="plus" color={colors.ctaPrimaryFg} size={21} />
                  </View>
                </Press>
              ) : null}
            </View>
          ) : titleInBody ? (
            <LargeTitle kind="record" text={words.counts} />
          ) : null}

          <SearchField
            label={showCounts ? shelf.search : words.searchPlaceholder}
            value={searchText}
            onChangeText={find}
          />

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
            <Banner
              icon="no-connection"
              lead={words.offlineCached}
              body=""
              inset
            />
          ) : null}

          {state.load.kind === "loading" ? (
            <SkeletonRows flush rows={4} label={words.loading} />
          ) : state.load.kind === "offline_unavailable" ? (
            <Banner
              icon="no-connection"
              lead={words.offlineUnavailableTitle}
              body={words.offlineUnavailableBody}
              inset
            />
          ) : state.load.kind === "failed" ? (
            <LoadFailedNote
              title={words.loadFailedTitle}
              body={words.loadFailedBody}
              action={{
                label: words.tryAgain,
                onPress: () => void loadList(siteId, state.query),
              }}
            />
          ) : showCounts ? (
            state.siteId === siteId && (
              <View style={styles.counts}>
                <SectionTitle title={words.dueBins} count={dueBins.length} />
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
                      <Chip
                        key={room.id ?? "all"}
                        label={`${room.name}, ${room.count}`}
                        name={room.name}
                        count={room.count}
                        chosen={room.id === counts.room}
                        onPress={() => setCounts({ ...counts, room: room.id })}
                      />
                    ))}
                  </ScrollView>
                ) : null}
                {countNotice?.site === siteId && (
                  <Notice
                    icon={
                      countNotice.words === words.binCount.recorded
                        ? "check"
                        : "clock"
                    }
                    color={colors.textPrimary}
                    title={countNotice.words}
                  />
                )}
                {dueBins.length === 0 ? (
                  <HumText type="body" color={colors.textSecondary}>
                    {counts?.room || hasQuery ? shelf.empty : words.noDueBins}
                  </HumText>
                ) : (
                  <Panel>
                    {dueBins.map(({ part, bin }) => {
                      const version = bin.balance_version;
                      const priority = bin.count_schedule?.priority
                        ? shelf.priority
                        : null;
                      return (
                        <View key={bin.id}>
                          <ListRow
                            label={[
                              part.name,
                              bin.storeroom_name,
                              bin.bin_name,
                              priority,
                            ]
                              .filter(Boolean)
                              .join(", ")}
                            title={bin.bin_name}
                            titleLines="wrap"
                            onPress={() =>
                              dispatch({
                                type: "open",
                                partId: part.id,
                                part,
                              })
                            }
                          >
                            {[
                              part.name,
                              `${bin.storeroom_name} · ${part.code}`,
                              priority,
                            ].map((line, i) =>
                              line ? (
                                <HumText
                                  key={line}
                                  type="body"
                                  text={type.rowMeta}
                                  color={
                                    i === 0
                                      ? colors.textPrimary
                                      : colors.textSecondary
                                  }
                                >
                                  {line}
                                </HumText>
                              ) : null,
                            )}
                          </ListRow>
                          {pendingCounts?.has(bin.id) ? (
                            <View style={styles.countEnd}>
                              <StatusLine
                                size="row"
                                icon="clock"
                                color={colors.amberText}
                                label={words.binCount.pending}
                              />
                            </View>
                          ) : mayCount &&
                            api.submitBinCount &&
                            typeof version === "number" ? (
                            <View style={styles.countEnd}>
                              <ActionButton
                                tone="secondary"
                                size="list"
                                label={words.binCount.action}
                                spoken={`${words.binCount.action}, ${part.name}, ${bin.storeroom_name}, ${bin.bin_name}`}
                                disabled={!online && !api.queueBinCount}
                                onPress={() => {
                                  setCountNotice(undefined);
                                  setCountTarget({
                                    siteId,
                                    bin,
                                    part: part.name,
                                    unit: part.stock_unit,
                                    version,
                                  });
                                }}
                              />
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </Panel>
                )}
              </View>
            )
          ) : state.load.parts.length === 0 && hasQuery ? (
            <SearchEmpty
              title={words.noMatchesTitle}
              body={words.noMatchesBody}
              reset={{
                label: words.clear,
                onPress: () => dispatch({ type: "query_changed", query: "" }),
              }}
            />
          ) : state.load.parts.length === 0 ? (
            <>
              <EmptyState
                title={words.emptyCatalogueTitle}
                body={words.emptyCatalogueBody}
                action={
                  perms.mayAddPart && online
                    ? {
                        label: words.addPart,
                        onPress: () => setAddPartOpen(true),
                      }
                    : null
                }
              />
              {perms.mayAddPart && !online ? (
                <ActionButton
                  tone="secondary"
                  size="list"
                  label={words.addPart}
                  disabled
                  onPress={() => {}}
                />
              ) : null}
            </>
          ) : stock.rows.length === 0 ? (
            <SearchEmpty
              title={stockViewWords.empty}
              body={null}
              reset={{
                label: stockViewWords.clear,
                onPress: () => setView("all"),
              }}
            />
          ) : (
            <Panel>
              {stock.rows.map(
                ({ part, totals: { available, reserved }, bin }) => {
                  const scope =
                    part.scope === "shared"
                      ? words.scopeShared
                      : words.scopeLocal;
                  const held =
                    reserved > 0 ? `${words.reserved} ${reserved}` : null;
                  const noneFree = available <= 0;
                  return (
                    <ListRow
                      key={part.id}
                      label={[
                        part.name,
                        part.code,
                        scope,
                        bin,
                        words.availableLine(available, part.stock_unit),
                        noneFree && words.noneFree,
                        held,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                      title={part.name}
                      figure={`${available} ${part.stock_unit}`}
                      figureColor={noneFree ? colors.amberText : undefined}
                      under={
                        <HumText
                          type="body"
                          text={type.rowMeta}
                          color={colors.textSecondary}
                        >
                          {[part.code, scope, bin, held]
                            .filter(Boolean)
                            .join(" · ")}
                        </HumText>
                      }
                      state={
                        noneFree ? (
                          <StatusLine
                            size="row"
                            icon="warning"
                            color={colors.amberText}
                            label={words.noneFree}
                          />
                        ) : undefined
                      }
                      onPress={() =>
                        dispatch({ type: "open", partId: part.id, part })
                      }
                    />
                  );
                },
              )}
            </Panel>
          )}
        </ScrollView>

        {addPartOpen ? (
          <AddPartSheet
            siteId={siteId}
            perms={perms}
            api={api}
            online={online}
            onSaved={(part) => {
              setAddPartOpen(false);
              dispatch({ type: "part_saved", siteId, part });
            }}
            onSignedOut={onSignedOut}
            onClose={() => setAddPartOpen(false)}
          />
        ) : null}
      </Screen>
    </>
  );
}

function AddPartSheet({
  siteId,
  perms,
  api,
  online,
  onSaved,
  onSignedOut,
  onClose,
}: {
  siteId: string;
  perms: ReturnType<typeof stockPermissions>;
  api: PartsApi;
  online: boolean;
  onSaved: (part: PartSummary) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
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
  const draft = { newName, newUnit, newScope };
  const { changed, sent, setSent } = useSentDraft(draft);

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
      setSent(res.kind === "unreachable" ? draft : null);
      setAddPartFormError(
        res.kind === "refused" && res.error.error === "duplicate_name"
          ? words.duplicateName
          : res.kind === "refused" && res.error.error === "role_refused"
            ? words.sharedDenied
            : words.saveFailed,
      );
      return;
    }
    onSaved(res.value.part);
  };

  const leaveForm = useLeaveForm(!savingPart && changed, sent?.newName ?? null);
  return (
    <FormSheet
      title={words.addPartTitle}
      androidSystemInsets
      dismiss={{ label: words.cancel }}
      confirm={{
        label: words.save,
        disabled: false,
        busy: savingPart,
        onPress: () => void handleSavePart(),
      }}
      onClose={() => {
        if (!savingPart) leaveForm(onClose);
      }}
    >
      {addPartFormError ? (
        <Note tone="redline" icon="alert" body={addPartFormError} />
      ) : null}
      <FieldGroup>
        <Field
          ref={nameInputRef}
          label={words.nameLabel}
          value={newName}
          onChangeText={setNewName}
          error={addPartErrors.name}
        />
        <Field
          ref={unitInputRef}
          label={words.stockUnitLabel}
          value={newUnit}
          onChangeText={setNewUnit}
          error={addPartErrors.stock_unit}
        />
        <SegmentedField
          label={words.scopeLabel}
          value={newScope}
          onChange={setNewScope}
          choices={[
            ...(perms.mayEditLocal
              ? [{ value: "local" as const, label: words.scopeLocal }]
              : []),
            ...(perms.mayEditShared
              ? [{ value: "shared" as const, label: words.scopeShared }]
              : []),
          ]}
          error={addPartErrors.scope}
        />
      </FieldGroup>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  listHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  title: { flexGrow: 1 },
  counts: { gap: spacing.md },
  roomList: { gap: spacing.sm },
  countEnd: {
    alignItems: "flex-start",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  add: { alignItems: "center", justifyContent: "center" },
  addMark: { alignItems: "center", justifyContent: "center" },
  addIos: { width: 30, height: 30, borderRadius: 15 },
  addAndroid: { width: 38, height: 38, borderRadius: 12 },
});
