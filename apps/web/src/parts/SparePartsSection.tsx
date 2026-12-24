import type {
  AssetPartsView,
  AssetTypePartsView,
  PartSummary,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { PartsApi } from "../parts-api.ts";
import { partsCopy as words } from "../parts-copy.ts";
import {
  canEditAssetSpares,
  canEditTypeSpares,
  dedupeTypeParts,
  fitListReducer,
  fitNotesForPart,
  fitSourceLabels,
  initialFitListState,
  isAccessLossError,
  isSessionEndedError,
  mapUnlinkPartFailure,
  orderCompatibleParts,
  shownFitData,
} from "../parts-fit-model.ts";
import { verifiedSiteTotals } from "../parts-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LinkPartDialog } from "./LinkPartDialog.tsx";
import { PartCost } from "./PartIssues.tsx";
import "../parts-catalogue.css";

function FitSkeletonRows() {
  return (
    <ul
      className="parts-fit-list"
      aria-busy="true"
      aria-label={words.fit.loading}
    >
      {[0, 1, 2].map((idx) => (
        <li key={idx} className="parts-fit-row parts-fit-row--skeleton">
          <span className="parts-skeleton-bar parts-skeleton-bar--wide" />
          <span className="parts-skeleton-bar parts-skeleton-bar--narrow" />
        </li>
      ))}
    </ul>
  );
}

export function AssetSparePartsSection({
  siteId,
  assetId,
  assetName,
  retired,
  api,
  online,
  notify,
  onSignedOut,
  onOpenPart,
  restorePartId,
  onRestored,
}: {
  siteId: string;
  assetId: string;
  assetName: string;
  retired: boolean;
  api: PartsApi;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
  onSignedOut: () => void;
  onOpenPart: (partId: string) => void;
  restorePartId?: string | null;
  onRestored?: () => void;
}) {
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const key = `${siteId}:${assetId}`;
  const [state, dispatch] = useReducer(
    fitListReducer<AssetPartsView>,
    key,
    initialFitListState,
  );
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<{
    partId: string;
    partName: string;
    message: string;
  } | null>(null);

  const revision = useRef(0);
  const load = useCallback(
    async (signal?: AbortSignal, background = false) => {
      const before = revision.current;
      if (!background) dispatch({ type: "loading", key });
      const res = await api.listAssetParts(siteId, assetId, signal);
      if (signal?.aborted) return;
      if (!res.ok) {
        if (isSessionEndedError(res.error)) {
          dispatch({ type: "access_lost", key });
          onSignedOut();
          return;
        }
        if (isAccessLossError(res.error)) {
          dispatch({ type: "access_lost", key });
          return;
        }
        if (before === revision.current && !background)
          dispatch({ type: "failed", key, error: res.error });
        return;
      }
      if (before === revision.current)
        dispatch({ type: "loaded", key, value: res.value });
    },
    [api, siteId, assetId, key, onSignedOut],
  );

  useEffect(() => {
    const controller = new AbortController();
    dispatch({ type: "reset", key });
    setRemoveError(null);
    setAdding(false);
    void load(controller.signal);
    const timer = window.setInterval(() => {
      if (!document.hidden && navigator.onLine)
        void load(controller.signal, true);
    }, 5000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [key, load]);

  useEffect(() => {
    if (state.kind !== "access_lost") return;
    ++revision.current;
    setAdding(false);
    setRemoveError(null);
  }, [state.kind]);
  const data = shownFitData(state);
  const orderedParts = useMemo(
    () => (data ? orderCompatibleParts(data.parts) : []),
    [data],
  );
  const directLinkedIds = useMemo(
    () =>
      new Set(orderedParts.filter((p) => p.asset_specific).map((p) => p.id)),
    [orderedParts],
  );

  // Restore focus to the originating spare part row after Back from PartsPage.
  useEffect(() => {
    if (!restorePartId || state.kind !== "ready") return;
    const row = sectionRef.current?.querySelector<HTMLElement>(
      `[data-spare-part-row="${CSS.escape(restorePartId)}"]`,
    );
    if (row) row.focus();
    onRestored?.();
  }, [restorePartId, state.kind, onRestored]);

  const canEdit = canEditAssetSpares(data, retired, online);
  const typeName = data?.asset.asset_type?.name ?? null;

  const handleRemove = async (partId: string, partName: string) => {
    if (!online) {
      setRemoveError({
        partId,
        partName,
        message: words.fit.offlineEditBlocked,
      });
      return;
    }
    setRemovingId(partId);
    setRemoveError(null);
    const res = await api.removeAssetPart(siteId, assetId, partId);
    setRemovingId(null);
    if (!res.ok) {
      if (isSessionEndedError(res.error)) {
        onSignedOut();
        return;
      }
      if (isAccessLossError(res.error)) {
        dispatch({ type: "access_lost", key });
        return;
      }
      setRemoveError({
        partId,
        partName,
        message: mapUnlinkPartFailure(partName, res.error),
      });
      return;
    }
    ++revision.current;
    dispatch({ type: "loaded", key, value: res.value });
    notify(words.fit.removedToast(partName, assetName), true);
  };

  return (
    <section
      ref={sectionRef}
      className="asset-section parts-fit-section"
      aria-labelledby={headingId}
      data-testid="asset-spare-parts"
    >
      <div className="parts-fit-head">
        <div className="parts-fit-title-wrap">
          <h2 id={headingId} className="hum-type-title-section">
            {words.fit.assetHeading}
          </h2>
          {data ? (
            <span className="parts-fit-count hum-type-telemetry">
              {orderedParts.length}
            </span>
          ) : null}
        </div>
        {canEdit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setAdding(true)}
          >
            <Icon id="plus" size={16} />
            {words.fit.addAction}
          </button>
        ) : null}
      </div>

      {!online && data ? (
        <p className="parts-fit-offline-note" role="status">
          {words.fit.offlineCached}
        </p>
      ) : null}

      {state.kind === "access_lost" ? (
        <p className="parts-fit-empty" role="status">
          {words.fit.accessLost}
        </p>
      ) : state.kind === "loading" ? (
        <FitSkeletonRows />
      ) : state.kind === "failed" && !data ? (
        <div className="parts-fit-error" role="alert">
          <Icon id="alert" size={16} />
          <span>
            {!online ? words.fit.offlineUnavailable : words.fit.loadFailed}
          </span>
          {online ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => void load()}
            >
              {words.tryAgain}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {state.kind === "failed" && data ? (
            <div className="parts-fit-error" role="status">
              <Icon id="alert" size={16} />
              <span>{words.fit.refreshFailed}</span>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => void load()}
              >
                {words.tryAgain}
              </button>
            </div>
          ) : null}

          {removeError ? (
            <div className="parts-fit-error" role="alert">
              <Icon id="alert" size={16} />
              <span>{removeError.message}</span>
              {online ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    void handleRemove(removeError.partId, removeError.partName)
                  }
                >
                  {words.tryAgain}
                </button>
              ) : null}
            </div>
          ) : null}

          {orderedParts.length === 0 ? (
            <p className="parts-fit-empty">{words.fit.empty}</p>
          ) : (
            <ul className="parts-fit-list">
              {orderedParts.map((part) => {
                const totals = verifiedSiteTotals(part);
                const sources = fitSourceLabels(part, typeName);
                const notes = fitNotesForPart(part, typeName);
                const isRemoving = removingId === part.id;
                return (
                  <li key={part.id} className="parts-fit-row">
                    <button
                      type="button"
                      className="parts-fit-row-main"
                      data-spare-part-row={part.id}
                      aria-label={words.fit.openPartAria(part.name, part.code)}
                      onClick={() => onOpenPart(part.id)}
                    >
                      <span className="parts-fit-row-top">
                        <span className="parts-fit-row-name">{part.name}</span>
                        <span className="parts-fit-row-avail hum-type-telemetry">
                          {words.fit.availableLine(
                            totals.available,
                            part.stock_unit,
                          )}
                        </span>
                      </span>
                      <span className="parts-fit-row-meta">
                        <span className="parts-fit-code hum-type-telemetry">
                          {part.code}
                        </span>
                        <span className="parts-scope-badge">
                          {part.scope === "shared"
                            ? words.scopeShared
                            : words.scopeLocal}
                        </span>
                        {sources.length > 0 ? (
                          <span className="parts-fit-sources">
                            {sources.join(" · ")}
                          </span>
                        ) : null}
                      </span>
                      {notes.length > 0 ? (
                        <span className="parts-fit-notes">
                          {notes.map((entry) => (
                            <span
                              key={entry.source}
                              className="parts-fit-note-line"
                            >
                              <span className="parts-fit-note-source">
                                {entry.sourceLabel}:
                              </span>{" "}
                              {entry.text}
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </button>
                    {part.asset_specific && canEdit ? (
                      <div className="parts-fit-row-actions">
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary parts-fit-remove-btn"
                          disabled={isRemoving}
                          onClick={() => void handleRemove(part.id, part.name)}
                        >
                          {isRemoving
                            ? words.fit.removing
                            : words.fit.removeFromAsset}
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <PartCost site={siteId} scope={{ asset_id: assetId }} online={online} />

      {adding && canEdit ? (
        <LinkPartDialog
          siteId={siteId}
          targetKind="asset"
          targetName={assetName}
          alreadyLinkedIds={directLinkedIds}
          api={api}
          online={online}
          onSubmitLink={async (part: PartSummary, notes: string | null) => {
            const res = await api.addAssetPart(siteId, assetId, {
              part_id: part.id,
              ...(notes ? { notes } : {}),
            });
            if (!res.ok && isAccessLossError(res.error))
              dispatch({ type: "access_lost", key });
            if (res.ok) {
              ++revision.current;
              dispatch({ type: "loaded", key, value: res.value });
              notify(words.fit.addedToast(part.name, assetName), true);
            }
            return res;
          }}
          onSignedOut={onSignedOut}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </section>
  );
}

export function TypeSparePartsSection({
  siteId,
  assetTypeId,
  assetTypeName,
  archived,
  api,
  online,
  notify,
  onSignedOut,
  onOpenPart,
  restorePartId,
  onRestored,
}: {
  siteId: string;
  assetTypeId: string;
  assetTypeName: string;
  archived: boolean;
  api: PartsApi;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
  onSignedOut: () => void;
  onOpenPart: (partId: string) => void;
  restorePartId?: string | null;
  onRestored?: () => void;
}) {
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const key = `${siteId}:${assetTypeId}`;
  const [state, dispatch] = useReducer(
    fitListReducer<AssetTypePartsView>,
    key,
    initialFitListState,
  );
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<{
    partId: string;
    partName: string;
    message: string;
  } | null>(null);

  const revision = useRef(0);
  const load = useCallback(
    async (signal?: AbortSignal, background = false) => {
      const before = revision.current;
      if (!background) dispatch({ type: "loading", key });
      const res = await api.listAssetTypeParts(siteId, assetTypeId, signal);
      if (signal?.aborted) return;
      if (!res.ok) {
        if (isSessionEndedError(res.error)) {
          dispatch({ type: "access_lost", key });
          onSignedOut();
          return;
        }
        if (isAccessLossError(res.error)) {
          dispatch({ type: "access_lost", key });
          return;
        }
        if (before === revision.current && !background)
          dispatch({ type: "failed", key, error: res.error });
        return;
      }
      if (before === revision.current)
        dispatch({ type: "loaded", key, value: res.value });
    },
    [api, siteId, assetTypeId, key, onSignedOut],
  );

  useEffect(() => {
    const controller = new AbortController();
    dispatch({ type: "reset", key });
    setRemoveError(null);
    setAdding(false);
    void load(controller.signal);
    const timer = window.setInterval(() => {
      if (!document.hidden && navigator.onLine)
        void load(controller.signal, true);
    }, 5000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [key, load]);

  useEffect(() => {
    if (state.kind !== "access_lost") return;
    ++revision.current;
    setAdding(false);
    setRemoveError(null);
  }, [state.kind]);
  const data = shownFitData(state);
  const parts = useMemo(
    () => (data ? dedupeTypeParts(data.parts) : []),
    [data],
  );
  const linkedIds = useMemo(() => new Set(parts.map((p) => p.id)), [parts]);

  useEffect(() => {
    if (!restorePartId || state.kind !== "ready") return;
    const row = sectionRef.current?.querySelector<HTMLElement>(
      `[data-spare-part-row="${CSS.escape(restorePartId)}"]`,
    );
    if (row) row.focus();
    onRestored?.();
  }, [restorePartId, state.kind, onRestored]);

  const canEdit = canEditTypeSpares(data, archived, online);

  const handleRemove = async (partId: string, partName: string) => {
    if (!online) {
      setRemoveError({
        partId,
        partName,
        message: words.fit.offlineEditBlocked,
      });
      return;
    }
    setRemovingId(partId);
    setRemoveError(null);
    const res = await api.removeAssetTypePart(siteId, assetTypeId, partId);
    setRemovingId(null);
    if (!res.ok) {
      if (isSessionEndedError(res.error)) {
        onSignedOut();
        return;
      }
      if (isAccessLossError(res.error)) {
        dispatch({ type: "access_lost", key });
        return;
      }
      setRemoveError({
        partId,
        partName,
        message: mapUnlinkPartFailure(partName, res.error),
      });
      return;
    }
    ++revision.current;
    dispatch({ type: "loaded", key, value: res.value });
    notify(words.fit.removedToast(partName, assetTypeName), true);
  };

  return (
    <section
      ref={sectionRef}
      className="at-section parts-fit-section"
      aria-labelledby={headingId}
      data-testid="type-spare-parts"
    >
      <div className="parts-fit-head">
        <div className="parts-fit-title-wrap">
          <h2 id={headingId} className="hum-type-title-section">
            {words.fit.typeHeading}
          </h2>
          {data ? (
            <span className="parts-fit-count hum-type-telemetry">
              {parts.length}
            </span>
          ) : null}
        </div>
        {canEdit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setAdding(true)}
          >
            <Icon id="plus" size={16} />
            {words.fit.addAction}
          </button>
        ) : null}
      </div>

      {!online && data ? (
        <p className="parts-fit-offline-note" role="status">
          {words.fit.offlineCached}
        </p>
      ) : null}

      {state.kind === "access_lost" ? (
        <p className="parts-fit-empty" role="status">
          {words.fit.accessLost}
        </p>
      ) : state.kind === "loading" ? (
        <FitSkeletonRows />
      ) : state.kind === "failed" && !data ? (
        <div className="parts-fit-error" role="alert">
          <Icon id="alert" size={16} />
          <span>
            {!online ? words.fit.offlineUnavailable : words.fit.loadFailed}
          </span>
          {online ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => void load()}
            >
              {words.tryAgain}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {state.kind === "failed" && data ? (
            <div className="parts-fit-error" role="status">
              <Icon id="alert" size={16} />
              <span>{words.fit.refreshFailed}</span>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => void load()}
              >
                {words.tryAgain}
              </button>
            </div>
          ) : null}

          {removeError ? (
            <div className="parts-fit-error" role="alert">
              <Icon id="alert" size={16} />
              <span>{removeError.message}</span>
              {online ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    void handleRemove(removeError.partId, removeError.partName)
                  }
                >
                  {words.tryAgain}
                </button>
              ) : null}
            </div>
          ) : null}

          {parts.length === 0 ? (
            <p className="parts-fit-empty">{words.fit.empty}</p>
          ) : (
            <ul className="parts-fit-list">
              {parts.map((part) => {
                const totals = verifiedSiteTotals(part);
                const isRemoving = removingId === part.id;
                const noteText = part.notes?.trim();
                return (
                  <li key={part.id} className="parts-fit-row">
                    <button
                      type="button"
                      className="parts-fit-row-main"
                      data-spare-part-row={part.id}
                      aria-label={words.fit.openPartAria(part.name, part.code)}
                      onClick={() => onOpenPart(part.id)}
                    >
                      <span className="parts-fit-row-top">
                        <span className="parts-fit-row-name">{part.name}</span>
                        <span className="parts-fit-row-avail hum-type-telemetry">
                          {words.fit.availableLine(
                            totals.available,
                            part.stock_unit,
                          )}
                        </span>
                      </span>
                      <span className="parts-fit-row-meta">
                        <span className="parts-fit-code hum-type-telemetry">
                          {part.code}
                        </span>
                        <span className="parts-scope-badge">
                          {part.scope === "shared"
                            ? words.scopeShared
                            : words.scopeLocal}
                        </span>
                      </span>
                      {noteText ? (
                        <span className="parts-fit-notes">
                          <span className="parts-fit-note-line">
                            {noteText}
                          </span>
                        </span>
                      ) : null}
                    </button>
                    {canEdit ? (
                      <div className="parts-fit-row-actions">
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary parts-fit-remove-btn"
                          disabled={isRemoving}
                          onClick={() => void handleRemove(part.id, part.name)}
                        >
                          {isRemoving
                            ? words.fit.removing
                            : words.fit.removeFromType(assetTypeName)}
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {adding && canEdit ? (
        <LinkPartDialog
          siteId={siteId}
          targetKind="asset_type"
          targetName={assetTypeName}
          alreadyLinkedIds={linkedIds}
          api={api}
          online={online}
          onSubmitLink={async (part: PartSummary, notes: string | null) => {
            const res = await api.addAssetTypePart(siteId, assetTypeId, {
              part_id: part.id,
              ...(notes ? { notes } : {}),
            });
            if (!res.ok && isAccessLossError(res.error))
              dispatch({ type: "access_lost", key });
            if (res.ok) {
              ++revision.current;
              dispatch({ type: "loaded", key, value: res.value });
              notify(words.fit.addedToast(part.name, assetTypeName), true);
            }
            return res;
          }}
          onSignedOut={onSignedOut}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </section>
  );
}
