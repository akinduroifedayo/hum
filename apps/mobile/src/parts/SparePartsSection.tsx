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
import { phoneSizes, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";
import {
  FormSheet,
  PickRow,
  SearchEmpty,
  SecondaryAction,
  Section,
  SkeletonRows,
} from "../asset-types/ui";
import type { AuditAccess } from "../audit/ui";
import { Field, Note, SearchField } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Notice, Panel } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { stockCopy as words } from "./copy.ts";
import { Quiet } from "./facts";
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
  const mayRead = mayHere(session, "readSiteRecords");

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
      <FitList
        load={state.load.kind}
        offline={state.load.kind === "loaded" && state.load.offline}
        count={view ? ordered.length : undefined}
        wrong={state.actionError}
        empty={fitCopy.emptyAssetBody}
        onAdd={canEdit ? () => setLinkOpen(true) : undefined}
        onRetry={() => void load()}
      >
        {ordered.map((part) => {
          const sources = fitSourceLabels(part, typeName);
          return (
            <FitRow
              key={part.id}
              part={part}
              sources={sources}
              notes={fitSourceNotes(part, typeName).map((note) => note.label)}
              remove={fitCopy.removeFromAsset}
              removing={state.removingPartId === part.id}
              onOpen={() => setOpenedPart(part)}
              onRemove={
                part.asset_specific && canEdit
                  ? () => void handleRemove(part)
                  : undefined
              }
            />
          );
        })}
      </FitList>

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
              ? { error: fitErrorMessage(res.error), answered: true }
              : { error: words.saveFailed, answered: false };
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
  const mayRead = mayHere(session, "readSiteRecords");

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
      <FitList
        load={state.load.kind}
        offline={state.load.kind === "loaded" && state.load.offline}
        count={view ? ordered.length : undefined}
        wrong={state.actionError}
        empty={fitCopy.emptyTypeBody}
        onAdd={canEdit ? () => setLinkOpen(true) : undefined}
        onRetry={() => void load()}
      >
        {ordered.map((part) => (
          <FitRow
            key={part.id}
            part={{ ...part, scope: "shared" }}
            sources={[]}
            notes={part.notes?.trim() ? [part.notes.trim()] : []}
            remove={fitCopy.removeFromType(assetTypeName)}
            removing={state.removingPartId === part.id}
            onOpen={() => setOpenedPart(part)}
            onRemove={canEdit ? () => void handleRemove(part.id) : undefined}
          />
        ))}
      </FitList>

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
              ? { error: fitErrorMessage(res.error), answered: true }
              : { error: words.saveFailed, answered: false };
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

/** The heading with its count and action, then the list or why there is none. */
function FitList({
  load,
  offline,
  count,
  wrong,
  empty,
  onAdd,
  onRetry,
  children,
}: {
  load: "loading" | "loaded" | "failed" | "offline_unavailable";
  offline: boolean;
  count?: number;
  wrong?: string | null;
  empty: string;
  onAdd?: () => void;
  onRetry: () => void;
  children: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <>
      <Section
        flush
        title={fitCopy.heading}
        count={count}
        action={
          onAdd && { label: fitCopy.add, icon: "plus" as const, onPress: onAdd }
        }
      />
      {offline ? (
        <Notice
          icon="no-connection"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          body={fitCopy.offlineCached}
        />
      ) : null}
      {wrong ? <Note tone="redline" icon="alert" body={wrong} /> : null}
      {load === "loading" ? (
        <SkeletonRows rows={2} label={fitCopy.loading} flush />
      ) : load === "offline_unavailable" ? (
        <Notice
          icon="no-connection"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={fitCopy.connectionNeeded}
          body={fitCopy.offlineUnavailableBody}
        />
      ) : load === "failed" ? (
        <Notice
          icon="alert"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={fitCopy.loadFailedTitle}
          body={fitCopy.loadFailedBody}
          action={<SecondaryAction label={words.tryAgain} onPress={onRetry} />}
        />
      ) : count === 0 ? (
        <Notice
          color={colors.textPrimary}
          title={fitCopy.emptyTitle}
          body={empty}
        />
      ) : (
        <Panel>{children}</Panel>
      )}
    </>
  );
}

function FitRow({
  part,
  sources,
  notes,
  remove,
  removing,
  onOpen,
  onRemove,
}: {
  part: Pick<
    CompatiblePartView,
    "name" | "code" | "scope" | "stock_unit" | "document_count"
  > &
    Parameters<typeof verifiedStockTotals>[0];
  /** Why it fits: this asset, its type, or both. */
  sources: readonly string[];
  notes: readonly string[];
  remove: string;
  removing: boolean;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  const scope = part.scope === "shared" ? words.scopeShared : words.scopeLocal;
  const free = fitCopy.availableLine(
    verifiedStockTotals(part).available,
    part.stock_unit,
  );
  return (
    <View>
      <ListRow
        title={part.name}
        titleLines="wrap"
        figure={free}
        under={<Quiet>{[part.code, scope].join(" · ")}</Quiet>}
        label={spokenText(
          [part.name, part.code, scope, free, ...sources].join(", "),
        )}
        hint={fitCopy.openPartHint}
        onPress={onOpen}
      >
        {sources.length > 0 ? <Quiet>{sources.join(" · ")}</Quiet> : null}
        {notes.map((note) => (
          <Quiet key={note}>{note}</Quiet>
        ))}
        {part.document_count > 0 ? (
          <Quiet>{fitCopy.documentsCount(part.document_count)}</Quiet>
        ) : null}
      </ListRow>
      {onRemove ? (
        <View style={styles.rowActions}>
          <ActionButton
            tone="secondary"
            size="list"
            label={removing ? fitCopy.removing : remove}
            spoken={`${remove}, ${part.name}`}
            disabled={removing}
            onPress={onRemove}
          />
        </View>
      ) : null}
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
  onLink: (
    partId: string,
    notes: string | null,
  ) => Promise<{ error: string; answered: boolean } | null>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly PartSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PartSummary | null>(null);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const searchSeq = useRef(0);
  const draft = { id: selected?.id, part: selected?.name, notes };
  const { changed, sent, setSent } = useSentDraft(draft);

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
    const failed = await onLink(selected.id, trimmedNotes);
    setSaving(false);
    if (failed) {
      setSent(failed.answered ? null : draft);
      setFormError(failed.error);
      return;
    }
    leave();
  };

  // The form stays mounted while closed, so leaving empties it.
  const leave = () => {
    setQuery("");
    setSelected(null);
    setNotes("");
    setFormError(null);
    setSent(null);
    onClose();
  };

  const leaveForm = useLeaveForm(!saving && changed, sent?.part ?? null);
  if (!visible) return null;
  const hasQuery = query.trim().length > 0;

  return (
    <FormSheet
      title={fitCopy.addTitle}
      androidSystemInsets
      dismiss={{ label: words.cancel }}
      confirm={{
        label: fitCopy.link,
        disabled: false,
        busy: saving,
        onPress: () => void handleSubmit(),
      }}
      onClose={() => {
        if (!saving) leaveForm(leave);
      }}
    >
      {formError ? <Note tone="redline" icon="alert" body={formError} /> : null}
      {target === "asset_type" ? <Quiet>{fitCopy.addTypeHint}</Quiet> : null}
      <SearchField
        label={words.searchPlaceholder}
        value={query}
        onChangeText={setQuery}
      />
      {searchError ? (
        <Note
          tone="redline"
          icon="alert"
          body={searchError}
          action={
            online ? (
              <SecondaryAction
                label={words.tryAgain}
                onPress={() => void runSearch(query)}
              />
            ) : undefined
          }
        />
      ) : searching ? (
        <SkeletonRows rows={2} label={words.loading} flush />
      ) : results.length === 0 ? (
        hasQuery ? (
          <SearchEmpty
            title={words.noMatchesTitle}
            body={null}
            reset={{ label: words.clear, onPress: () => setQuery("") }}
          />
        ) : (
          <Quiet live>{words.emptyCatalogueTitle}</Quiet>
        )
      ) : (
        <Panel>
          {results.map((item) => {
            const detail = [
              item.code,
              item.scope === "shared" ? words.scopeShared : words.scopeLocal,
              fitCopy.availableLine(
                verifiedStockTotals(item).available,
                item.stock_unit,
              ),
            ].join(" · ");
            return (
              <PickRow
                key={item.id}
                label={spokenText(`${item.name}, ${detail}`)}
                title={item.name}
                detail={detail}
                chosen={selected?.id === item.id}
                onPress={() => {
                  setSelected(item);
                  setFormError(
                    target === "asset_type" && item.scope !== "shared"
                      ? fitCopy.chooseSharedPart
                      : null,
                  );
                }}
              />
            );
          })}
        </Panel>
      )}
      <Field
        label={fitCopy.noteLabel}
        placeholder={fitCopy.notePlaceholder}
        value={notes}
        onChangeText={setNotes}
      />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  rowActions: {
    alignItems: "flex-start",
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: phoneSizes.row.paddingVertical,
  },
});
