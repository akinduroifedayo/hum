import {
  dueCountBins,
  type LabelRecord,
  mayHere,
  type PartSummary,
  partLabelRecord,
  type Session,
  type StockTargetDraft,
  type SuggestedUsageScope,
  stockTargetWords,
  transferWords,
} from "@hum/session";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import type { DocumentsApi } from "../documents-api.ts";
import { words as documentsCopy } from "../documents-copy.ts";
import { ownerDocumentsList } from "../documents-model.ts";
import type { PartsApi } from "../parts-api.ts";
import { partsCopy as words } from "../parts-copy.ts";
import {
  initialPartsState,
  partsPermissions,
  partsReducer,
  verifiedSiteTotals,
} from "../parts-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { BinCountDialog } from "./BinCountDialog.tsx";
import { OpeningBalanceActivity } from "./OpeningBalanceActivity.tsx";
import {
  AddBinDialog,
  AddPartDialog,
  StockTargetsDialog,
} from "./PartDialogs.tsx";
import { PartIssues } from "./PartIssues.tsx";
import { PartMovementActivity } from "./PartMovementActivity.tsx";
import { SerialSparesSection } from "./SerialSpares.tsx";
import { StockTargetSuggestion } from "./StockTargetSuggestion.tsx";
import { Transfers } from "./Transfers.tsx";
import { VendorOffers } from "./VendorOffers.tsx";
import "../parts-catalogue.css";

export function PartsPage({
  siteId,
  siteName,
  session,
  api,
  documentsApi,
  online,
  initialPartId,
  transferOpening,
  onClearTransferOpening,
  onClearInitialPart,
  originReturn,
  onPrintLabel,
  notify,
  onOpenRepairOrder,
  onOpenActivityOrder,
  covered = false,
  onSignedOut,
}: {
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  documentsApi?: DocumentsApi;
  online: boolean;
  initialPartId?: string | null;
  transferOpening?: { siteId: string; id: string } | null;
  onClearTransferOpening?: () => void;
  onClearInitialPart?: () => void;
  originReturn?: { label: string; onBack: () => void } | null;
  onPrintLabel?: (
    records: readonly LabelRecord[],
    mode: "single" | "batch",
  ) => void;
  notify: (text: string, done?: boolean) => void;
  onOpenRepairOrder?: (id: string) => void;
  onOpenActivityOrder?: (id: string, link: HTMLButtonElement) => void;
  covered?: boolean;
  onSignedOut: () => void;
}) {
  const perms = partsPermissions(session);
  const site = session.sites.find((site) => site.id === siteId);
  const zone = site?.time_zone ?? "UTC";
  const maySeeSuggestion =
    site && session.rolesAt[site.code]?.includes("Manager");
  const [usageOrigin, setUsageOrigin] = useState<{
    site: string;
    part: string;
    scope: SuggestedUsageScope;
  }>();
  const mayCount = mayHere(session, "recordBinCount");
  const [state, dispatch] = useReducer(partsReducer, siteId, initialPartsState);
  const [countsSite, setCountsSite] = useState<string | null>(null);
  const [countTarget, setCountTarget] = useState<{
    siteId: string;
    part: string;
    bin: ReturnType<typeof dueCountBins>[number]["bin"];
    balanceVersion: number;
  } | null>(null);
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
  const [addBinOpen, setAddBinOpen] = useState(false);
  const [targetEdit, setTargetEdit] = useState<{
    site: string;
    part: string;
    room: string;
    draft?: StockTargetDraft;
  }>();
  const [qrRetryPart, setQrRetryPart] = useState<LabelRecord | null>(null);
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);
  const [openingShipment, setOpeningShipment] = useState<{
    siteId: string;
    partId: string;
    id: string;
  } | null>(null);
  const clearOpeningShipment = useCallback(() => setOpeningShipment(null), []);

  // Recheck site membership and reset stale rows/totals on site switch.
  useEffect(() => {
    if (!perms.mayRead) {
      dispatch({ type: "access_lost", siteId });
      return;
    }
    dispatch({ type: "site_changed", siteId });
  }, [siteId, perms.mayRead]);

  const loadList = useCallback(
    async (activeSiteId: string, query: string) => {
      if (!perms.mayRead) {
        dispatch({ type: "access_lost", siteId: activeSiteId });
        return;
      }
      dispatch({ type: "loading" });
      const res = await api.listParts(activeSiteId, query);
      if (!res.ok) {
        if (
          res.error.error === "signed_out" ||
          res.error.error === "session_ended"
        ) {
          onSignedOut();
          return;
        }
        if (
          res.error.error === "role_refused" ||
          res.error.error === "not_found"
        ) {
          dispatch({ type: "access_lost", siteId: activeSiteId });
          return;
        }
        dispatch({
          type: "failed",
          siteId: activeSiteId,
          query,
          error: res.error,
        });
        return;
      }
      dispatch({
        type: "loaded",
        siteId: activeSiteId,
        query,
        parts: res.value.parts,
      });
    },
    [api, perms.mayRead, onSignedOut],
  );

  const loadStorerooms = useCallback(
    async (activeSiteId: string) => {
      if (!perms.mayRead) return;
      const res = await api.listStorerooms(activeSiteId);
      if (res.ok) {
        dispatch({
          type: "storerooms_loaded",
          siteId: activeSiteId,
          storerooms: res.value.storerooms,
        });
      }
    },
    [api, perms.mayRead],
  );

  useEffect(() => {
    void loadList(siteId, state.query);
  }, [siteId, state.query, loadList]);

  useEffect(() => {
    void loadStorerooms(siteId);
  }, [siteId, loadStorerooms]);

  // Open a part deep-linked from a Hum QR scan (/q/p...).
  useEffect(() => {
    if (!initialPartId || !perms.mayRead) return;
    let active = true;
    dispatch({ type: "select", partId: initialPartId });
    void api.detail(siteId, initialPartId).then((res) => {
      if (!active) return;
      if (res.ok) {
        dispatch({ type: "detail_loaded", siteId, part: res.value.part });
      }
      onClearInitialPart?.();
    });
    return () => {
      active = false;
    };
  }, [initialPartId, siteId, api, perms.mayRead, onClearInitialPart]);

  // Wait for the catalogue so its default selection cannot replace the link.
  const listLoading = state.load.kind === "loading";
  useEffect(() => {
    if (
      transferOpening?.siteId !== siteId ||
      !api.transferByProjection ||
      !perms.mayRead ||
      listLoading
    )
      return;
    let active = true;
    void api.transferByProjection(siteId, transferOpening.id).then(
      (shipment) => {
        if (!active) return;
        dispatch({ type: "select", partId: shipment.part_id });
        dispatch({ type: "rail_tab", tab: "activity" });
        setOpeningShipment({
          siteId,
          partId: shipment.part_id,
          id: shipment.id,
        });
        onClearTransferOpening?.();
      },
      (error: unknown) => {
        if (!active) return;
        onClearTransferOpening?.();
        const reason = error instanceof Error ? error.message : "";
        if (reason === "signed_out" || reason === "session_ended")
          onSignedOut();
        else if (reason === "not_found" || reason === "role_refused")
          notify(transferWords.unavailable);
        else notify(transferWords.failed);
      },
    );
    return () => {
      active = false;
    };
  }, [
    api,
    listLoading,
    notify,
    onClearTransferOpening,
    onSignedOut,
    perms.mayRead,
    siteId,
    transferOpening,
  ]);

  // Refresh full detail when selection changes.
  useEffect(() => {
    if (!state.selectedId || !perms.mayRead) return;
    let active = true;
    void api.detail(siteId, state.selectedId).then((res) => {
      if (!active) return;
      if (!res.ok) {
        if (
          res.error.error === "signed_out" ||
          res.error.error === "session_ended"
        ) {
          onSignedOut();
          return;
        }
        dispatch({ type: "detail_failed", siteId, error: res.error });
        return;
      }
      dispatch({ type: "detail_loaded", siteId, part: res.value.part });
    });
    return () => {
      active = false;
    };
  }, [siteId, state.selectedId, api, perms.mayRead, onSignedOut]);

  // Keep selected result in view.
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [state.selectedId]);

  const selected = state.detail;
  const targetRoom =
    targetEdit?.site === siteId && targetEdit.part === selected?.id
      ? selected.storerooms.find((room) => room.id === targetEdit.room)
      : undefined;
  const detailScope = useRef({
    siteId,
    id: selected?.id,
    allowed: perms.mayRead,
  });
  detailScope.current = { siteId, id: selected?.id, allowed: perms.mayRead };
  const totals = selected ? verifiedSiteTotals(selected) : null;
  const partActivity = useRecordActivity(
    "part",
    selected?.id ?? "",
    selected?.name ?? "",
    selected !== null,
  );
  const onOpeningDetailLoaded = useCallback(
    (part: PartSummary) => dispatch({ type: "detail_loaded", siteId, part }),
    [siteId],
  );
  const hasQuery = state.query.trim().length > 0;

  const dueBins =
    showCounts && state.siteId === siteId && state.load.kind === "loaded"
      ? dueCountBins(state.load.parts)
      : [];

  const openQrLabel = (record: LabelRecord) => {
    if (!onPrintLabel) {
      setQrRetryPart(record);
      return;
    }
    try {
      setQrRetryPart(null);
      onPrintLabel([record], "single");
    } catch {
      setQrRetryPart(record);
    }
  };

  return (
    <div
      hidden={covered}
      className={`parts-page${state.narrowDetailOpen && state.selectedId ? " has-selected" : ""}`}
      data-testid="parts-page"
    >
      <section className="parts-list-pane" aria-label={words.pageTitle}>
        <div className="parts-list-head">
          <h1 className="hum-type-title-page">{words.pageTitle}</h1>
          {perms.mayRead ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                setCountsSite(showCounts ? null : siteId);
                dispatch({ type: "select", partId: null });
              }}
            >
              {showCounts ? words.backFromCounts : words.counts}
            </button>
          ) : null}
          {!showCounts && perms.mayAddPart ? (
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!online}
              onClick={() => setAddPartOpen(true)}
            >
              <Icon id="plus" size={16} />
              {words.addPart}
            </button>
          ) : null}
        </div>

        <div className="parts-search-bar">
          <input
            type="search"
            className="parts-search-input"
            aria-label={words.searchLabel}
            placeholder={words.searchPlaceholder}
            value={state.query}
            onChange={(e) =>
              dispatch({ type: "query_changed", query: e.target.value })
            }
          />
          {hasQuery ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "query_changed", query: "" })}
            >
              {words.clearSearch}
            </button>
          ) : null}
        </div>

        {!online ? (
          <div className="parts-offline-banner" role="status">
            {words.offlineBanner}
          </div>
        ) : null}

        {state.load.kind === "loading" ? (
          <output aria-busy="true" aria-label={words.pageTitle}>
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="parts-skeleton-row">
                <span className="parts-skeleton-bar parts-skeleton-bar--wide" />
                <span className="parts-skeleton-bar parts-skeleton-bar--narrow" />
              </div>
            ))}
          </output>
        ) : state.load.kind === "failed" ? (
          <div className="parts-empty-state" role="alert">
            <h2 className="hum-type-title-section">{words.loadFailedTitle}</h2>
            <p>{words.loadFailedBody}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => void loadList(siteId, state.query)}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : showCounts ? (
          state.siteId === siteId && (
            <section aria-label={words.dueBins}>
              <h2>{words.dueBins}</h2>
              <ul className="parts-results">
                {dueBins.map(({ part, bin }) => (
                  <li key={bin.id} className="parts-result-item">
                    <button
                      type="button"
                      className="parts-result-btn"
                      onClick={(event) => {
                        selectedRowRef.current = event.currentTarget;
                        dispatch({ type: "select", partId: part.id });
                      }}
                    >
                      <span className="parts-result-main">
                        <span className="parts-result-name">{part.name}</span>
                        <span className="parts-result-meta">
                          {bin.storeroom_name} · {bin.bin_name}
                        </span>
                      </span>
                    </button>
                    {mayCount && typeof bin.balance_version === "number" && (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        disabled={!online}
                        onClick={() => {
                          if (typeof bin.balance_version === "number")
                            setCountTarget({
                              siteId,
                              part: part.name,
                              bin,
                              balanceVersion: bin.balance_version,
                            });
                        }}
                      >
                        {words.binCount.action}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {dueBins.length === 0 ? (
                <p role="status">{words.noDueBins}</p>
              ) : null}
            </section>
          )
        ) : state.load.parts.length === 0 ? (
          <div className="parts-empty-state">
            <h2 className="hum-type-title-section">
              {hasQuery ? words.noMatchesTitle : words.emptyCatalogueTitle}
            </h2>
            <p>{hasQuery ? words.noMatchesBody : words.emptyCatalogueBody}</p>
            {hasQuery ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => dispatch({ type: "query_changed", query: "" })}
              >
                {words.clearSearch}
              </button>
            ) : perms.mayAddPart ? (
              <button
                type="button"
                className="hum-btn hum-btn--primary"
                disabled={!online}
                onClick={() => setAddPartOpen(true)}
              >
                <Icon id="plus" size={16} />
                {words.addPart}
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="parts-results">
            {state.load.parts.map((part) => {
              const isCurrent = part.id === state.selectedId;
              const partTotals = verifiedSiteTotals(part);
              return (
                <li key={part.id} className="parts-result-item">
                  <button
                    ref={isCurrent ? selectedRowRef : undefined}
                    type="button"
                    className="parts-result-btn"
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() =>
                      dispatch({ type: "select", partId: part.id })
                    }
                  >
                    <span className="parts-result-main">
                      <span className="parts-result-name">{part.name}</span>
                      <span className="parts-result-meta">
                        <span className="parts-scope-badge">
                          {part.scope === "shared"
                            ? words.scopeShared
                            : words.scopeLocal}
                        </span>
                        <span>{part.stock_unit}</span>
                      </span>
                    </span>
                    <span className="parts-result-avail">
                      {words.availableShort(
                        partTotals.available,
                        part.stock_unit,
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        className="parts-detail-pane"
        aria-label={selected?.name ?? words.pageTitle}
      >
        {selected && totals ? (
          <>
            {originReturn ? (
              <div className="parts-origin-back">
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={originReturn.onBack}
                >
                  ‹ {originReturn.label}
                </button>
              </div>
            ) : null}

            <div className="parts-detail-back">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => dispatch({ type: "select", partId: null })}
              >
                {words.backToList}
              </button>
            </div>

            <header className="parts-detail-head">
              <div className="parts-detail-title-group">
                <h2 className="hum-type-title-page">{selected.name}</h2>
                <div className="parts-detail-meta">
                  <span className="parts-code-chip">
                    <span className="parts-code-dot" aria-hidden="true" />
                    {selected.code}
                  </span>
                  <span className="parts-scope-badge">
                    {selected.scope === "shared"
                      ? words.scopeShared
                      : words.scopeLocal}
                  </span>
                  <span>{selected.stock_unit}</span>
                  {selected.manufacturer ? (
                    <span>{selected.manufacturer}</span>
                  ) : null}
                  {selected.manufacturer_part_number ? (
                    <span>{selected.manufacturer_part_number}</span>
                  ) : null}
                </div>
              </div>

              <div className="parts-detail-actions">
                {perms.mayPrintQr && onPrintLabel ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => openQrLabel(partLabelRecord(selected))}
                  >
                    <Icon id="printer" size={16} />
                    {words.qrLabel}
                  </button>
                ) : null}
              </div>
            </header>

            {qrRetryPart && qrRetryPart.id === selected.id ? (
              <div className="parts-offline-banner" role="alert">
                <span>{words.qrLabelUnavailable} </span>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => openQrLabel(qrRetryPart)}
                >
                  {words.retryLabel}
                </button>
              </div>
            ) : null}

            {api.transfers &&
            perms.mayRead &&
            state.siteId === siteId &&
            selected.id === state.selectedId ? (
              <Transfers
                key={JSON.stringify([
                  siteId,
                  selected.id,
                  session.rolesAt,
                  session.sites,
                ])}
                site={siteId}
                part={selected}
                session={session}
                api={api.transfers}
                online={online}
                signedOut={onSignedOut}
                updated={onOpeningDetailLoaded}
                history={state.railTab === "activity"}
                openingId={
                  openingShipment?.siteId === siteId &&
                  openingShipment.partId === selected.id
                    ? openingShipment.id
                    : null
                }
                onOpeningHandled={clearOpeningShipment}
              />
            ) : null}
            <div className="parts-detail-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                className="parts-tab-btn"
                aria-selected={state.railTab === "details"}
                onClick={() => {
                  setUsageOrigin(undefined);
                  dispatch({ type: "rail_tab", tab: "details" });
                }}
              >
                {words.tabsDetails}
              </button>
              <button
                type="button"
                role="tab"
                className="parts-tab-btn"
                aria-selected={state.railTab === "activity"}
                onClick={() => dispatch({ type: "rail_tab", tab: "activity" })}
              >
                {words.tabsActivity}
              </button>
            </div>

            {state.railTab === "activity" ? (
              <div className="parts-detail-body">
                {perms.mayRead &&
                state.siteId === siteId &&
                selected.id === state.selectedId ? (
                  <PartMovementActivity
                    key={`${siteId}/${selected.id}/${mayHere(session, "readPurchases")}/${mayHere(session, "bookOpeningBalances")}`}
                    site={siteId}
                    part={selected}
                    online={online}
                    zone={zone}
                    suggestedUsage={
                      usageOrigin?.site === siteId &&
                      usageOrigin.part === selected.id
                        ? usageOrigin.scope
                        : undefined
                    }
                    onSignedOut={onSignedOut}
                    onOpenWorkOrder={onOpenActivityOrder}
                  >
                    <OpeningBalanceActivity
                      api={api}
                      siteId={siteId}
                      part={selected}
                      online={online}
                      timeZone={
                        session.sites.find((site) => site.id === siteId)
                          ?.time_zone
                      }
                      onSignedOut={onSignedOut}
                      onDetailLoaded={onOpeningDetailLoaded}
                    />
                    {partActivity ? (
                      <RecordActivity activity={partActivity} />
                    ) : null}
                  </PartMovementActivity>
                ) : null}
              </div>
            ) : (
              <div className="parts-detail-body">
                {perms.mayRead && state.siteId === siteId && (
                  <PartIssues
                    key={`${siteId}/${selected.id}/${session.person.name}`}
                    site={siteId}
                    timeZone={
                      session.sites.find((site) => site.id === siteId)
                        ?.time_zone
                    }
                    part={selected}
                    api={api}
                    online={online}
                    mayIssue={mayHere(session, "issueParts")}
                    mayReturn={mayHere(session, "returnParts")}
                    onChanged={() => {
                      void api.detail(siteId, selected.id).then((answer) => {
                        if (
                          answer.ok &&
                          detailScope.current.allowed &&
                          detailScope.current.id === selected.id &&
                          detailScope.current.siteId === siteId
                        )
                          onOpeningDetailLoaded(answer.value.part);
                      });
                    }}
                    onSignedOut={onSignedOut}
                  />
                )}
                <section className="parts-totals-section">
                  <h3>{words.siteTotalsHeading(siteName)}</h3>
                  <div className="parts-totals-grid">
                    <div className="parts-metric">
                      <span className="parts-metric-label">
                        {words.metricOnHand}
                      </span>
                      <span className="parts-metric-value">
                        {totals.on_hand}
                      </span>
                    </div>
                    <div className="parts-metric">
                      <span className="parts-metric-label">
                        {words.metricReserved}
                      </span>
                      <span className="parts-metric-value">
                        {totals.reserved}
                      </span>
                    </div>
                    <div className="parts-metric">
                      <span className="parts-metric-label">
                        {words.metricAvailable}
                      </span>
                      <span className="parts-metric-value">
                        {totals.available}
                      </span>
                    </div>
                    <div className="parts-metric">
                      <span className="parts-metric-label">
                        {words.metricOnOrder}
                      </span>
                      <span className="parts-metric-value">
                        {totals.on_order}
                      </span>
                    </div>
                  </div>
                </section>

                <section>
                  <div className="parts-bins-head">
                    <h3>{words.binsHeading}</h3>
                    {perms.mayAddBin ? (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        disabled={!online}
                        onClick={() => setAddBinOpen(true)}
                      >
                        <Icon id="plus" size={16} />
                        {words.addBin}
                      </button>
                    ) : null}
                  </div>

                  {selected.storerooms.length === 0 ? (
                    <div className="parts-empty-state">
                      <h4 className="hum-type-title-section">
                        {words.noBinsTitle}
                      </h4>
                      <p>{words.noBinsBody}</p>
                      {perms.mayAddBin ? (
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          disabled={!online}
                          onClick={() => setAddBinOpen(true)}
                        >
                          <Icon id="plus" size={16} />
                          {words.addBin}
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="parts-bin-table-wrap">
                      <table className="parts-bin-table">
                        <thead>
                          <tr>
                            <th scope="col">{words.colStoreroom}</th>
                            <th scope="col">{words.colBin}</th>
                            <th scope="col" className="is-num">
                              {words.metricOnHand}
                            </th>
                            <th scope="col" className="is-num">
                              {words.metricReserved}
                            </th>
                            <th scope="col" className="is-num">
                              {words.metricAvailable}
                            </th>
                            <th scope="col" className="is-num">
                              {words.metricOnOrder}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {selected.storerooms.flatMap((storeroom) => [
                            <tr
                              key={`sr-${storeroom.id}`}
                              className="parts-storeroom-row"
                            >
                              <td colSpan={2}>{storeroom.name}</td>
                              <td className="is-num">
                                {storeroom.totals.on_hand}
                              </td>
                              <td className="is-num">
                                {storeroom.totals.reserved}
                              </td>
                              <td className="is-num">
                                {storeroom.totals.available}
                              </td>
                              <td className="is-num">
                                {storeroom.totals.on_order}
                              </td>
                            </tr>,
                            storeroom.stock_targets && (
                              <tr key={`targets-${storeroom.id}`}>
                                <td colSpan={2}>{stockTargetWords.title()}</td>
                                <td colSpan={4}>
                                  {stockTargetWords.minimum()}{" "}
                                  {stockTargetWords.value(
                                    storeroom.stock_targets.minimum,
                                    selected.stock_unit,
                                  )}
                                  {" · "}
                                  {stockTargetWords.maximum()}{" "}
                                  {stockTargetWords.value(
                                    storeroom.stock_targets.maximum,
                                    selected.stock_unit,
                                  )}
                                  {online &&
                                    perms.mayEditLocal &&
                                    api.updateStockTargets && (
                                      <button
                                        type="button"
                                        className="hum-btn hum-btn--secondary"
                                        onClick={() =>
                                          setTargetEdit({
                                            site: siteId,
                                            part: selected.id,
                                            room: storeroom.id,
                                          })
                                        }
                                      >
                                        {stockTargetWords.edit()}
                                      </button>
                                    )}
                                  {maySeeSuggestion && (
                                    <StockTargetSuggestion
                                      key={`${siteId}/${selected.id}/${storeroom.id}`}
                                      site={siteId}
                                      part={selected.id}
                                      room={storeroom.id}
                                      unit={selected.stock_unit}
                                      zone={zone}
                                      online={online}
                                      onSignedOut={onSignedOut}
                                      onView={(scope) => {
                                        setUsageOrigin({
                                          site: siteId,
                                          part: selected.id,
                                          scope,
                                        });
                                        dispatch({
                                          type: "rail_tab",
                                          tab: "activity",
                                        });
                                      }}
                                      onReview={
                                        perms.mayEditLocal &&
                                        api.updateStockTargets
                                          ? (draft) =>
                                              setTargetEdit({
                                                site: siteId,
                                                part: selected.id,
                                                room: storeroom.id,
                                                draft,
                                              })
                                          : undefined
                                      }
                                    />
                                  )}
                                </td>
                              </tr>
                            ),
                            ...storeroom.bins.map((bin) => (
                              <tr key={bin.id}>
                                <td>{storeroom.name}</td>
                                <td>{bin.bin_name}</td>
                                <td className="is-num">{bin.on_hand}</td>
                                <td className="is-num">{bin.reserved}</td>
                                <td className="is-num">{bin.available}</td>
                                <td className="is-num">{bin.on_order}</td>
                              </tr>
                            )),
                          ])}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {perms.mayRead && state.siteId === siteId && (
                  <SerialSparesSection
                    key={`serial-spares/${siteId}/${selected.id}/${session.person.name}`}
                    api={api}
                    site={siteId}
                    part={selected}
                    online={online}
                    onOpen={() => {
                      if (!state.narrowDetailOpen)
                        dispatch({ type: "select", partId: selected.id });
                    }}
                    onOpenRepairOrder={onOpenRepairOrder}
                    onSignedOut={onSignedOut}
                    onStockChanged={() => {
                      void api.detail(siteId, selected.id).then((answer) => {
                        if (
                          answer.ok &&
                          detailScope.current.allowed &&
                          detailScope.current.id === selected.id &&
                          detailScope.current.siteId === siteId
                        )
                          onOpeningDetailLoaded(answer.value.part);
                      });
                    }}
                  />
                )}
                {documentsApi && state.siteId === siteId ? (
                  <section
                    className="parts-documents-section"
                    data-testid="part-technical-documents"
                  >
                    <DocumentsSection
                      key={`part:${siteId}:${selected.id}`}
                      api={documentsApi}
                      owner={{ kind: "part", id: selected.id }}
                      heading={documentsCopy.technicalCount}
                      load={async () => {
                        const r = await documentsApi.forOwner(
                          "part",
                          selected.id,
                        );
                        return r.ok
                          ? { ok: true, value: ownerDocumentsList(r.value) }
                          : r;
                      }}
                      online={online}
                      notify={notify}
                    />
                  </section>
                ) : null}
                {perms.mayRead &&
                state.siteId === siteId &&
                state.selectedId === selected.id ? (
                  <VendorOffers
                    key={`${siteId}:${selected.id}`}
                    siteId={siteId}
                    partId={selected.id}
                    unit={selected.stock_unit}
                    session={session}
                    online={online}
                    onSignedOut={onSignedOut}
                  />
                ) : null}
              </div>
            )}
          </>
        ) : (
          <div className="parts-empty-state">
            <h2 className="hum-type-title-section">
              {words.selectPromptTitle}
            </h2>
            <p>{words.selectPromptBody}</p>
          </div>
        )}
      </section>

      {countTarget && countTarget.siteId === siteId && mayCount && (
        <BinCountDialog
          siteId={siteId}
          siteName={siteName}
          part={countTarget.part}
          bin={countTarget.bin}
          balanceVersion={countTarget.balanceVersion}
          online={online}
          onSignedOut={onSignedOut}
          onClose={() => setCountTarget(null)}
          onSaved={(queued) => {
            setCountTarget(null);
            void loadList(siteId, state.query);
            notify(
              queued ? words.binCount.awaiting : words.binCount.recorded,
              true,
            );
          }}
        />
      )}
      {addPartOpen ? (
        <AddPartDialog
          siteId={siteId}
          api={api}
          online={online}
          perms={perms}
          onSaved={(part) => {
            setAddPartOpen(false);
            dispatch({ type: "part_saved", siteId, part });
            notify(words.partAdded(part.name), true);
          }}
          onSignedOut={onSignedOut}
          onClose={() => setAddPartOpen(false)}
        />
      ) : null}

      {targetRoom?.stock_targets &&
        selected &&
        perms.mayEditLocal &&
        api.updateStockTargets && (
          <StockTargetsDialog
            key={`${siteId}/${selected.id}/${targetRoom.id}`}
            room={targetRoom.name}
            unit={selected.stock_unit}
            targets={targetRoom.stock_targets}
            draft={targetEdit?.draft}
            online={online}
            save={api.updateStockTargets.bind(
              api,
              siteId,
              selected.id,
              targetRoom.id,
            )}
            onSignedOut={onSignedOut}
            onClose={() => setTargetEdit(undefined)}
            onSaved={(targets) => {
              if (
                detailScope.current.siteId !== siteId ||
                detailScope.current.id !== selected.id ||
                !detailScope.current.allowed
              )
                return;
              setTargetEdit(undefined);
              dispatch({
                type: "part_saved",
                siteId,
                part: {
                  ...selected,
                  storerooms: selected.storerooms.map((room) =>
                    room.id === targetRoom.id
                      ? { ...room, stock_targets: targets }
                      : room,
                  ),
                },
              });
            }}
          />
        )}
      {addBinOpen && selected ? (
        <AddBinDialog
          siteId={siteId}
          siteName={siteName}
          part={selected}
          storerooms={state.storerooms}
          api={api}
          online={online}
          onSaved={(part, binName) => {
            setAddBinOpen(false);
            dispatch({ type: "part_saved", siteId, part });
            void loadStorerooms(siteId);
            notify(words.binPlaced(binName), true);
          }}
          onSignedOut={onSignedOut}
          onClose={() => setAddBinOpen(false)}
        />
      ) : null}
    </div>
  );
}
