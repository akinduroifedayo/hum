import {
  type AssetPartsView,
  type AssetTypePartsView,
  type CompatiblePartView,
  type LabelRecord,
  mayHere,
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
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { AuditAccess } from "../audit/ui";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { stockCopy as words } from "./copy.ts";
import { fitCopy } from "./fit-copy.ts";
import {
  assetFitCache,
  assetTypeFitCache,
  fitErrorMessage,
  fitReducer,
  fitSourceLabels,
  fitSourceNotes,
  initialFitState,
  orderAssetParts,
  orderAssetTypeParts,
  validateLinkPart,
} from "./fit-model.ts";
import { verifiedStockTotals } from "./model.ts";
import { PhonePartCost } from "./PartIssues";
import { PartRecordModal } from "./PartRecordView";

export interface SparePartsAccess {
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  auditAccess: AuditAccess | null;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onSignedOut: () => void;
  onFitChanged?: () => void;
}

export function AssetSparePartsSection({
  assetId,
  assetName,
  retired,
  access,
}: {
  assetId: string;
  assetName: string;
  retired: boolean;
  access: SparePartsAccess;
}) {
  const {
    siteId,
    siteName,
    session,
    api,
    online,
    auditAccess,
    onPrintLabel,
    onSignedOut,
    onFitChanged,
  } = access;
  const { colors, fontScale } = useShell();
  const mayRead = mayHere(session, "readSiteRecords");
  const stacked = fontScale >= largeTextScale;

  const [state, dispatch] = useReducer(
    fitReducer<AssetPartsView>,
    { siteId, targetId: assetId },
    ({ siteId: s, targetId: t }) => initialFitState<AssetPartsView>(s, t),
  );
  const [linkOpen, setLinkOpen] = useState(false);
  const [openedPart, setOpenedPart] = useState<PartSummary | null>(null);
  const requestSeq = useRef(0);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const revoke = useCallback(() => {
    requestSeq.current++;
    assetFitCache.clearTarget(siteId, assetId);
    setOpenedPart(null);
    setLinkOpen(false);
    dispatch({ type: "access_lost", siteId, targetId: assetId });
  }, [siteId, assetId]);

  // Clear stale state on site switch, asset change, or lost read permission.
  useEffect(() => {
    if (!mayRead) {
      assetFitCache.clearSite(siteId);
      setOpenedPart(null);
      setLinkOpen(false);
      dispatch({ type: "access_lost", siteId, targetId: assetId });
      return;
    }
    setOpenedPart(null);
    setLinkOpen(false);
    dispatch({ type: "target_changed", siteId, targetId: assetId });
  }, [siteId, assetId, mayRead]);

  const load = useCallback(async () => {
    if (!mayRead) {
      assetFitCache.clearSite(siteId);
      dispatch({ type: "access_lost", siteId, targetId: assetId });
      return;
    }
    if (!online) {
      const cached = assetFitCache.get(siteId, assetId);
      if (cached) {
        dispatch({
          type: "loaded",
          siteId,
          targetId: assetId,
          view: cached.value,
          offline: true,
        });
      } else {
        dispatch({ type: "offline_unavailable", siteId, targetId: assetId });
      }
      return;
    }
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    dispatch({ type: "loading", siteId, targetId: assetId });
    const res = await api.listAssetParts(siteId, assetId, controller.signal);
    if (seq !== requestSeq.current) return;
    if (res.kind !== "ok") {
      if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        signedOut.current();
        return;
      }
      if (
        res.kind === "refused" &&
        (res.error.error === "role_refused" || res.error.error === "not_found")
      ) {
        revoke();
        return;
      }
      const cached = assetFitCache.get(siteId, assetId);
      if (cached) {
        dispatch({
          type: "loaded",
          siteId,
          targetId: assetId,
          view: cached.value,
          offline: true,
        });
        return;
      }
      dispatch({ type: "failed", siteId, targetId: assetId });
      return;
    }
    assetFitCache.set(siteId, assetId, res.value);
    dispatch({
      type: "loaded",
      siteId,
      targetId: assetId,
      view: res.value,
      offline: false,
    });
  }, [api, assetId, mayRead, online, siteId, revoke]);

  useEffect(() => {
    void load();
    return () => {
      requestSeq.current++;
    };
  }, [load]);

  if (!mayRead || state.siteId !== siteId || state.targetId !== assetId)
    return null;

  const view = state.load.kind === "loaded" ? state.load.view : null;
  const ordered = view ? orderAssetParts(view.parts) : [];
  const typeName = view?.asset.asset_type?.name ?? null;
  const canEdit = Boolean(view?.can_edit_asset_parts) && !retired && online;

  const handleRemove = async (part: CompatiblePartView) => {
    if (!online) {
      dispatch({ type: "action_error", message: fitCopy.offlineEditBlocked });
      return;
    }
    dispatch({ type: "removing", partId: part.id });
    const epoch = requestSeq.current;
    const res = await api.removeAssetPart(siteId, assetId, part.id);
    if (epoch !== requestSeq.current) return;
    if (
      res.kind === "refused" &&
      (res.error.error === "role_refused" || res.error.error === "not_found")
    ) {
      revoke();
      return;
    }
    if (res.kind !== "ok") {
      if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        signedOut.current();
        return;
      }
      dispatch({
        type: "action_error",
        message:
          res.kind === "refused"
            ? fitErrorMessage(res.error)
            : fitCopy.removeFailed,
      });
      return;
    }
    assetFitCache.set(siteId, assetId, res.value);
    dispatch({
      type: "loaded",
      siteId,
      targetId: assetId,
      view: res.value,
      offline: false,
    });
    onFitChanged?.();
  };

  return (
    <View style={styles.section}>
      {mayRead && api.movements && (
        <PhonePartCost
          movement={api.movements}
          site={siteId}
          scope={{ asset_id: assetId }}
          online={online}
          revision={auditAccess?.writes ?? 0}
        />
      )}
      <View style={[styles.headerRow, stacked && styles.headerRowStack]}>
        <View style={styles.titlePair}>
          <HumText type="row-title" color={colors.textPrimary}>
            {fitCopy.heading}
          </HumText>
          {view ? (
            <HumText type="meta" mono color={colors.textSecondary}>
              {ordered.length}
            </HumText>
          ) : null}
        </View>
        {canEdit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spokenText(fitCopy.add)}
            onPress={() => setLinkOpen(true)}
            style={[
              styles.secondaryBtn,
              { borderColor: colors.hairlineStrong },
            ]}
          >
            <HumText type="row-title" color={colors.textPrimary}>
              + {fitCopy.add}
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
          <Icon name="no-connection" size={14} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textSecondary} style={styles.flex}>
            {fitCopy.offlineCached}
          </HumText>
        </View>
      ) : null}

      {state.actionError ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.hairline,
            },
          ]}
        >
          <HumText type="meta" color={colors.redlineText} style={styles.flex}>
            {state.actionError}
          </HumText>
        </View>
      ) : null}

      {state.load.kind === "loading" ? (
        <SkeletonList />
      ) : state.load.kind === "offline_unavailable" ? (
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <View style={styles.inlineIcon}>
            <Icon name="no-connection" size={16} color={colors.textSecondary} />
            <HumText type="row-title" color={colors.textPrimary}>
              {fitCopy.connectionNeeded}
            </HumText>
          </View>
          <HumText type="meta" color={colors.textSecondary}>
            {fitCopy.offlineUnavailableBody}
          </HumText>
        </View>
      ) : state.load.kind === "failed" ? (
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <HumText type="row-title" color={colors.textPrimary}>
            {fitCopy.loadFailedTitle}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {fitCopy.loadFailedBody}
          </HumText>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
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
      ) : ordered.length === 0 ? (
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <HumText type="row-title" color={colors.textPrimary}>
            {fitCopy.emptyTitle}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {fitCopy.emptyAssetBody}
          </HumText>
        </View>
      ) : (
        <View
          style={[
            styles.listGroup,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {ordered.map((part, idx) => {
            const totals = verifiedStockTotals(part);
            const sources = fitSourceLabels(part, typeName);
            const notes = fitSourceNotes(part, typeName);
            const scopeWord =
              part.scope === "shared" ? words.scopeShared : words.scopeLocal;
            const availLine = fitCopy.availableLine(
              totals.available,
              part.stock_unit,
            );
            const removing = state.removingPartId === part.id;
            return (
              <View
                key={part.id}
                style={[
                  styles.partRowWrap,
                  idx > 0 && {
                    borderTopWidth: 1,
                    borderTopColor: colors.hairline,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={spokenText(
                    [
                      part.name,
                      part.code,
                      scopeWord,
                      availLine,
                      sources.join(", "),
                    ].join(", "),
                  )}
                  accessibilityHint={fitCopy.openPartHint}
                  onPress={() => setOpenedPart(part)}
                  style={styles.partRowPress}
                >
                  <View style={[styles.rowTop, stacked && styles.rowTopStack]}>
                    <View style={styles.rowTitleWrap}>
                      <HumText type="row-title" color={colors.textPrimary}>
                        {part.name}
                      </HumText>
                      <HumText type="meta" color={colors.textSecondary}>
                        <HumText type="meta" mono color={colors.textSecondary}>
                          {part.code}
                        </HumText>
                        {" · "}
                        {scopeWord}
                      </HumText>
                    </View>
                    <HumText type="meta" mono color={colors.textPrimary}>
                      {availLine}
                    </HumText>
                  </View>

                  <HumText type="meta" color={colors.textSecondary}>
                    {sources.join(" · ")}
                  </HumText>

                  {notes.map((note) => (
                    <HumText
                      key={note.source}
                      type="meta"
                      color={colors.textMuted}
                    >
                      {note.label}
                    </HumText>
                  ))}

                  {part.document_count > 0 ? (
                    <HumText type="meta" color={colors.textSecondary}>
                      {fitCopy.documentsCount(part.document_count)}
                    </HumText>
                  ) : null}
                </Pressable>

                {part.asset_specific && canEdit ? (
                  <View style={styles.rowActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={spokenText(
                        `${fitCopy.removeFromAsset}, ${part.name}`,
                      )}
                      disabled={removing}
                      onPress={() => void handleRemove(part)}
                      style={[
                        styles.unlinkBtn,
                        { borderColor: colors.hairlineStrong },
                      ]}
                    >
                      <HumText type="meta" color={colors.textPrimary}>
                        {removing ? fitCopy.removing : fitCopy.removeFromAsset}
                      </HumText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <LinkPartModal
        visible={linkOpen && canEdit}
        target="asset"
        siteId={siteId}
        api={api}
        online={online}
        onClose={() => setLinkOpen(false)}
        onSignedOut={onSignedOut}
        onLink={async (partId, notes) => {
          const epoch = requestSeq.current;
          const res = await api.addAssetPart(siteId, assetId, {
            part_id: partId,
            ...(notes ? { notes } : {}),
          });
          if (epoch !== requestSeq.current) return null;
          if (
            res.kind === "refused" &&
            (res.error.error === "role_refused" ||
              res.error.error === "not_found")
          ) {
            revoke();
            return null;
          }
          if (res.kind !== "ok") {
            if (
              res.kind === "refused" &&
              (res.error.error === "signed_out" ||
                res.error.error === "session_ended")
            ) {
              signedOut.current();
              return null;
            }
            return res.kind === "refused"
              ? fitErrorMessage(res.error)
              : words.saveFailed;
          }
          assetFitCache.set(siteId, assetId, res.value);
          dispatch({
            type: "loaded",
            siteId,
            targetId: assetId,
            view: res.value,
            offline: false,
          });
          onFitChanged?.();
          return null;
        }}
      />

      <PartRecordModal
        visible={view !== null && openedPart !== null}
        siteId={siteId}
        siteName={siteName}
        session={session}
        api={api}
        online={online}
        initialPart={openedPart}
        auditAccess={auditAccess}
        backLabel={assetName}
        onClose={() => setOpenedPart(null)}
        onPrintLabel={onPrintLabel}
        onSignedOut={onSignedOut}
      />
    </View>
  );
}

export function AssetTypeSparePartsSection({
  assetTypeId,
  assetTypeName,
  archived,
  mayEditType,
  access,
}: {
  assetTypeId: string;
  assetTypeName: string;
  archived: boolean;
  mayEditType: boolean;
  access: SparePartsAccess;
}) {
  const {
    siteId,
    siteName,
    session,
    api,
    online,
    auditAccess,
    onPrintLabel,
    onSignedOut,
    onFitChanged,
  } = access;
  const { colors, fontScale } = useShell();
  const mayRead = mayHere(session, "readSiteRecords");
  const stacked = fontScale >= largeTextScale;

  const [state, dispatch] = useReducer(
    fitReducer<AssetTypePartsView>,
    { siteId, targetId: assetTypeId },
    ({ siteId: s, targetId: t }) => initialFitState<AssetTypePartsView>(s, t),
  );
  const [linkOpen, setLinkOpen] = useState(false);
  const [openedPart, setOpenedPart] = useState<PartSummary | null>(null);
  const requestSeq = useRef(0);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const revoke = useCallback(() => {
    requestSeq.current++;
    assetTypeFitCache.clearTarget(siteId, assetTypeId);
    setOpenedPart(null);
    setLinkOpen(false);
    dispatch({ type: "access_lost", siteId, targetId: assetTypeId });
  }, [siteId, assetTypeId]);

  useEffect(() => {
    if (!mayRead) {
      assetTypeFitCache.clearSite(siteId);
      setOpenedPart(null);
      setLinkOpen(false);
      dispatch({ type: "access_lost", siteId, targetId: assetTypeId });
      return;
    }
    setOpenedPart(null);
    setLinkOpen(false);
    dispatch({ type: "target_changed", siteId, targetId: assetTypeId });
  }, [siteId, assetTypeId, mayRead]);

  const load = useCallback(async () => {
    if (!mayRead) {
      assetTypeFitCache.clearSite(siteId);
      dispatch({ type: "access_lost", siteId, targetId: assetTypeId });
      return;
    }
    if (!online) {
      const cached = assetTypeFitCache.get(siteId, assetTypeId);
      if (cached) {
        dispatch({
          type: "loaded",
          siteId,
          targetId: assetTypeId,
          view: cached.value,
          offline: true,
        });
      } else {
        dispatch({
          type: "offline_unavailable",
          siteId,
          targetId: assetTypeId,
        });
      }
      return;
    }
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    dispatch({ type: "loading", siteId, targetId: assetTypeId });
    const res = await api.listAssetTypeParts(
      siteId,
      assetTypeId,
      controller.signal,
    );
    if (seq !== requestSeq.current) return;
    if (res.kind !== "ok") {
      if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        signedOut.current();
        return;
      }
      if (
        res.kind === "refused" &&
        (res.error.error === "role_refused" || res.error.error === "not_found")
      ) {
        revoke();
        return;
      }
      const cached = assetTypeFitCache.get(siteId, assetTypeId);
      if (cached) {
        dispatch({
          type: "loaded",
          siteId,
          targetId: assetTypeId,
          view: cached.value,
          offline: true,
        });
        return;
      }
      dispatch({ type: "failed", siteId, targetId: assetTypeId });
      return;
    }
    assetTypeFitCache.set(siteId, assetTypeId, res.value);
    dispatch({
      type: "loaded",
      siteId,
      targetId: assetTypeId,
      view: res.value,
      offline: false,
    });
  }, [api, assetTypeId, mayRead, online, siteId, revoke]);

  useEffect(() => {
    void load();
    return () => {
      requestSeq.current++;
    };
  }, [load]);

  if (!mayRead || state.siteId !== siteId || state.targetId !== assetTypeId)
    return null;

  const view = state.load.kind === "loaded" ? state.load.view : null;
  const ordered = view ? orderAssetTypeParts(view.parts) : [];
  const canEdit =
    Boolean(view?.can_edit_type_parts) && mayEditType && !archived && online;

  const handleRemove = async (partId: string) => {
    if (!online) {
      dispatch({ type: "action_error", message: fitCopy.offlineEditBlocked });
      return;
    }
    dispatch({ type: "removing", partId });
    const epoch = requestSeq.current;
    const res = await api.removeAssetTypePart(siteId, assetTypeId, partId);
    if (epoch !== requestSeq.current) return;
    if (
      res.kind === "refused" &&
      (res.error.error === "role_refused" || res.error.error === "not_found")
    ) {
      revoke();
      return;
    }
    if (res.kind !== "ok") {
      if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        signedOut.current();
        return;
      }
      dispatch({
        type: "action_error",
        message:
          res.kind === "refused"
            ? fitErrorMessage(res.error)
            : fitCopy.removeFailed,
      });
      return;
    }
    assetTypeFitCache.set(siteId, assetTypeId, res.value);
    dispatch({
      type: "loaded",
      siteId,
      targetId: assetTypeId,
      view: res.value,
      offline: false,
    });
    onFitChanged?.();
  };

  return (
    <View style={styles.section}>
      <View style={[styles.headerRow, stacked && styles.headerRowStack]}>
        <View style={styles.titlePair}>
          <HumText type="row-title" color={colors.textPrimary}>
            {fitCopy.heading}
          </HumText>
          {view ? (
            <HumText type="meta" mono color={colors.textSecondary}>
              {ordered.length}
            </HumText>
          ) : null}
        </View>
        {canEdit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spokenText(fitCopy.add)}
            onPress={() => setLinkOpen(true)}
            style={[
              styles.secondaryBtn,
              { borderColor: colors.hairlineStrong },
            ]}
          >
            <HumText type="row-title" color={colors.textPrimary}>
              + {fitCopy.add}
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
          <Icon name="no-connection" size={14} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textSecondary} style={styles.flex}>
            {fitCopy.offlineCached}
          </HumText>
        </View>
      ) : null}

      {state.actionError ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.hairline,
            },
          ]}
        >
          <HumText type="meta" color={colors.redlineText} style={styles.flex}>
            {state.actionError}
          </HumText>
        </View>
      ) : null}

      {state.load.kind === "loading" ? (
        <SkeletonList />
      ) : state.load.kind === "offline_unavailable" ? (
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <View style={styles.inlineIcon}>
            <Icon name="no-connection" size={16} color={colors.textSecondary} />
            <HumText type="row-title" color={colors.textPrimary}>
              {fitCopy.connectionNeeded}
            </HumText>
          </View>
          <HumText type="meta" color={colors.textSecondary}>
            {fitCopy.offlineUnavailableBody}
          </HumText>
        </View>
      ) : state.load.kind === "failed" ? (
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <HumText type="row-title" color={colors.textPrimary}>
            {fitCopy.loadFailedTitle}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {fitCopy.loadFailedBody}
          </HumText>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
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
      ) : ordered.length === 0 ? (
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <HumText type="row-title" color={colors.textPrimary}>
            {fitCopy.emptyTitle}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {fitCopy.emptyTypeBody}
          </HumText>
        </View>
      ) : (
        <View
          style={[
            styles.listGroup,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {ordered.map((part, idx) => {
            const totals = verifiedStockTotals(part);
            const availLine = fitCopy.availableLine(
              totals.available,
              part.stock_unit,
            );
            const removing = state.removingPartId === part.id;
            return (
              <View
                key={part.id}
                style={[
                  styles.partRowWrap,
                  idx > 0 && {
                    borderTopWidth: 1,
                    borderTopColor: colors.hairline,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={spokenText(
                    [part.name, part.code, words.scopeShared, availLine].join(
                      ", ",
                    ),
                  )}
                  accessibilityHint={fitCopy.openPartHint}
                  onPress={() => setOpenedPart(part)}
                  style={styles.partRowPress}
                >
                  <View style={[styles.rowTop, stacked && styles.rowTopStack]}>
                    <View style={styles.rowTitleWrap}>
                      <HumText type="row-title" color={colors.textPrimary}>
                        {part.name}
                      </HumText>
                      <HumText type="meta" color={colors.textSecondary}>
                        <HumText type="meta" mono color={colors.textSecondary}>
                          {part.code}
                        </HumText>
                        {" · "}
                        {words.scopeShared}
                      </HumText>
                    </View>
                    <HumText type="meta" mono color={colors.textPrimary}>
                      {availLine}
                    </HumText>
                  </View>
                  {part.notes?.trim() ? (
                    <HumText type="meta" color={colors.textMuted}>
                      {part.notes.trim()}
                    </HumText>
                  ) : null}
                  {part.document_count > 0 ? (
                    <HumText type="meta" color={colors.textSecondary}>
                      {fitCopy.documentsCount(part.document_count)}
                    </HumText>
                  ) : null}
                </Pressable>

                {canEdit ? (
                  <View style={styles.rowActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={spokenText(
                        `${fitCopy.removeFromType(assetTypeName)}, ${part.name}`,
                      )}
                      disabled={removing}
                      onPress={() => void handleRemove(part.id)}
                      style={[
                        styles.unlinkBtn,
                        { borderColor: colors.hairlineStrong },
                      ]}
                    >
                      <HumText type="meta" color={colors.textPrimary}>
                        {removing
                          ? fitCopy.removing
                          : fitCopy.removeFromType(assetTypeName)}
                      </HumText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <LinkPartModal
        visible={linkOpen && canEdit}
        target="asset_type"
        siteId={siteId}
        api={api}
        online={online}
        onClose={() => setLinkOpen(false)}
        onSignedOut={onSignedOut}
        onLink={async (partId, notes) => {
          const epoch = requestSeq.current;
          const res = await api.addAssetTypePart(siteId, assetTypeId, {
            part_id: partId,
            ...(notes ? { notes } : {}),
          });
          if (epoch !== requestSeq.current) return null;
          if (
            res.kind === "refused" &&
            (res.error.error === "role_refused" ||
              res.error.error === "not_found")
          ) {
            revoke();
            return null;
          }
          if (res.kind !== "ok") {
            if (
              res.kind === "refused" &&
              (res.error.error === "signed_out" ||
                res.error.error === "session_ended")
            ) {
              signedOut.current();
              return null;
            }
            return res.kind === "refused"
              ? fitErrorMessage(res.error)
              : words.saveFailed;
          }
          assetTypeFitCache.set(siteId, assetTypeId, res.value);
          dispatch({
            type: "loaded",
            siteId,
            targetId: assetTypeId,
            view: res.value,
            offline: false,
          });
          onFitChanged?.();
          return null;
        }}
      />

      <PartRecordModal
        visible={view !== null && openedPart !== null}
        siteId={siteId}
        siteName={siteName}
        session={session}
        api={api}
        online={online}
        initialPart={openedPart}
        auditAccess={auditAccess}
        backLabel={assetTypeName}
        onClose={() => setOpenedPart(null)}
        onPrintLabel={onPrintLabel}
        onSignedOut={onSignedOut}
      />
    </View>
  );
}

function LinkPartModal({
  visible,
  target,
  siteId,
  api,
  online,
  onClose,
  onSignedOut,
  onLink,
}: {
  visible: boolean;
  target: "asset" | "asset_type";
  siteId: string;
  api: PartsApi;
  online: boolean;
  onClose: () => void;
  onSignedOut: () => void;
  onLink: (partId: string, notes: string | null) => Promise<string | null>;
}) {
  const { colors, scheme, reduceMotion } = useShell();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly PartSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PartSummary | null>(null);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const searchSeq = useRef(0);

  const runSearch = useCallback(
    async (q: string) => {
      if (!online) {
        setSearchError(fitCopy.offlineEditBlocked);
        return;
      }
      const seq = ++searchSeq.current;
      setSearching(true);
      setSearchError(null);
      const res = await api.listParts(siteId, q);
      if (seq !== searchSeq.current) return;
      setSearching(false);
      if (res.kind !== "ok") {
        if (
          res.kind === "refused" &&
          (res.error.error === "signed_out" ||
            res.error.error === "session_ended")
        ) {
          onSignedOut();
          return;
        }
        setSearchError(fitCopy.searchFailed);
        return;
      }
      setResults(res.value.parts);
    },
    [api, onSignedOut, online, siteId],
  );

  useEffect(() => {
    if (!visible) return;
    void runSearch(query);
  }, [visible, query, runSearch]);

  const handleSubmit = async () => {
    const validationError = validateLinkPart({
      target,
      selectedPart: selected,
      online,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }
    if (!selected) return;
    setSaving(true);
    setFormError(null);
    const trimmedNotes = notes.trim() || null;
    const error = await onLink(selected.id, trimmedNotes);
    setSaving(false);
    if (error) {
      setFormError(error);
      return;
    }
    setQuery("");
    setSelected(null);
    setNotes("");
    setFormError(null);
    onClose();
  };

  const scrimColor =
    scheme === "dark" ? shadows.dark.scrim : shadows.light.scrim;
  const hasQuery = query.trim().length > 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={["top", "bottom", "left", "right"]}
        style={[styles.modalBackdrop, { backgroundColor: scrimColor }]}
      >
        <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
          <HumText type="title-section" color={colors.textPrimary}>
            {fitCopy.addTitle}
          </HumText>
          {target === "asset_type" ? (
            <HumText type="meta" color={colors.textSecondary}>
              {fitCopy.addTypeHint}
            </HumText>
          ) : null}

          <View style={styles.searchRow}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={words.searchPlaceholder}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={spokenText(words.searchPlaceholder)}
              style={[
                styles.input,
                styles.flex,
                {
                  color: colors.textPrimary,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
            {hasQuery ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setQuery("")}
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

          {searchError ? (
            <View style={styles.searchErrorBox}>
              <HumText type="meta" color={colors.redlineText}>
                {searchError}
              </HumText>
              {online ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void runSearch(query)}
                  style={[
                    styles.secondaryBtn,
                    { borderColor: colors.hairlineStrong },
                  ]}
                >
                  <HumText type="row-title" color={colors.textPrimary}>
                    {words.tryAgain}
                  </HumText>
                </Pressable>
              ) : null}
            </View>
          ) : searching ? (
            <SkeletonList />
          ) : results.length === 0 ? (
            <View style={styles.emptySearch}>
              <HumText type="row-title" color={colors.textPrimary}>
                {hasQuery ? words.noMatchesTitle : words.emptyCatalogueTitle}
              </HumText>
              {hasQuery ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setQuery("")}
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
          ) : (
            <ScrollView style={styles.resultsScroll}>
              {results.map((item, idx) => {
                const isSelected = selected?.id === item.id;
                const totals = verifiedStockTotals(item);
                const scopeWord =
                  item.scope === "shared"
                    ? words.scopeShared
                    : words.scopeLocal;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      setSelected(item);
                      setFormError(
                        target === "asset_type" && item.scope !== "shared"
                          ? fitCopy.chooseSharedPart
                          : null,
                      );
                    }}
                    style={[
                      styles.pickerRow,
                      idx > 0 && {
                        borderTopWidth: 1,
                        borderTopColor: colors.hairline,
                      },
                      isSelected && {
                        backgroundColor: colors.surfaceElevated,
                      },
                    ]}
                  >
                    <View style={styles.rowTitleWrap}>
                      <HumText type="row-title" color={colors.textPrimary}>
                        {item.name}
                      </HumText>
                      <HumText type="meta" color={colors.textSecondary}>
                        <HumText type="meta" mono color={colors.textSecondary}>
                          {item.code}
                        </HumText>
                        {" · "}
                        {scopeWord}
                        {" · "}
                        {fitCopy.availableLine(
                          totals.available,
                          item.stock_unit,
                        )}
                      </HumText>
                    </View>
                    {isSelected ? (
                      <Icon name="check" size={16} color={colors.focus} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder={fitCopy.notePlaceholder}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={spokenText(fitCopy.noteLabel)}
            style={[
              styles.input,
              {
                color: colors.textPrimary,
                borderColor: colors.hairlineStrong,
              },
            ]}
          />

          {formError ? (
            <HumText type="meta" color={colors.redlineText}>
              {formError}
            </HumText>
          ) : null}

          <View style={styles.modalActions}>
            <Pressable
              accessibilityRole="button"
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
              disabled={saving}
              onPress={() => void handleSubmit()}
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.ctaPrimaryBg },
              ]}
            >
              <HumText type="row-title" color={colors.ctaPrimaryFg}>
                {saving ? fitCopy.linking : fitCopy.link}
              </HumText>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function SkeletonList() {
  const { colors } = useShell();
  return (
    <View style={styles.skeletonGroup}>
      {[0, 1].map((i) => (
        <View
          key={i}
          style={[styles.skeletonRow, { borderBottomColor: colors.hairline }]}
        >
          <View
            style={[
              styles.skeletonBar,
              { backgroundColor: colors.skeleton, width: "60%" },
            ]}
          />
          <View
            style={[
              styles.skeletonBar,
              { backgroundColor: colors.skeleton, width: "38%" },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  flex: { flex: 1 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  headerRowStack: {
    flexDirection: "column",
    alignItems: "flex-start",
  },
  titlePair: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  inlineIcon: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  card: {
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.sm,
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  listGroup: {
    borderWidth: 1,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  partRowWrap: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  partRowPress: {
    minHeight: 44,
    gap: 4,
  },
  rowTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  rowTopStack: {
    flexDirection: "column",
  },
  rowTitleWrap: {
    flex: 1,
    minWidth: 140,
    gap: 2,
  },
  rowActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingTop: spacing.unit / 2,
  },
  unlinkBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.sm,
    justifyContent: "center",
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
  skeletonGroup: { gap: spacing.unit },
  skeletonRow: {
    height: 60,
    justifyContent: "center",
    gap: 8,
    borderBottomWidth: 1,
  },
  skeletonBar: { height: 12, borderRadius: 4 },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.md,
  },
  modalCard: {
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
    maxHeight: "90%",
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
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
  resultsScroll: {
    maxHeight: 240,
  },
  pickerRow: {
    minHeight: 52,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  searchErrorBox: { gap: spacing.sm, alignItems: "flex-start" },
  emptySearch: {
    gap: spacing.sm,
    alignItems: "flex-start",
    paddingVertical: spacing.sm,
  },
  modalActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
});
