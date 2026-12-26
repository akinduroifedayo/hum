import { t } from "@hum/i18n/web";
import {
  type CountFilter,
  countRegister,
  dueCountBins,
  type LabelRecord,
  mayHere,
  type PartSummary,
  partLabelRecord,
  type Session,
  type StockTargetDraft,
  type StockView,
  type SuggestedUsageScope,
  countRegisterWords as shelf,
  stockList,
  stockViewWords,
  transferWords,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { Empty, EmptyContent, EmptyTitle } from "@/empty.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import { scrollParent } from "../activity-return-dom.ts";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import type { DocumentsApi } from "../documents-api.ts";
import { words as documentsCopy } from "../documents-copy.ts";
import { ownerDocumentsList } from "../documents-model.ts";
import { pageHeading, restoreFocus } from "../focus-return.ts";
import type { PartsApi } from "../parts-api.ts";
import { partsCopy as words } from "../parts-copy.ts";
import {
  initialPartsState,
  partsPermissions,
  partsReducer,
  verifiedSiteTotals,
} from "../parts-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { ListDivider } from "../shell/ListDivider.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import { useMedia } from "../use-media.ts";
import { BinCountDialog } from "./BinCountDialog.tsx";
import { OpeningBalanceActivity } from "./OpeningBalanceActivity.tsx";
import {
  AddBinDialog,
  AddPartDialog,
  StockTargetsDialog,
} from "./PartDialogs.tsx";
import { PartIssues } from "./PartIssues.tsx";
import { PartMovementActivity } from "./PartMovementActivity.tsx";
import {
  PartFigures,
  PartRecordSkeleton,
  PartStorerooms,
} from "./PartStock.tsx";
import { SerialSparesSection } from "./SerialSpares.tsx";
import { StockTargetSuggestion } from "./StockTargetSuggestion.tsx";
import { Transfers } from "./Transfers.tsx";
import { VendorOffers } from "./VendorOffers.tsx";
import "../parts-catalogue.css";
import "../part-record.css";

export function PartsPage({
  siteId,
  siteName,
  filterRef,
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
  filterRef?: React.RefObject<HTMLInputElement | null>;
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
  const [counts, setCounts] = useState<
    (CountFilter & { site: string; previous: string }) | null
  >(null);
  const countsSite = counts?.site ?? null;
  const [countTarget, setCountTarget] = useState<{
    siteId: string;
    part: string;
    unit: string;
    bin: ReturnType<typeof dueCountBins>[number]["bin"];
    balanceVersion: number;
  } | null>(null);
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
  const [addBinOpen, setAddBinOpen] = useState(false);
  const [targetEdit, setTargetEdit] = useState<{
    site: string;
    part: string;
    room: string;
    draft?: StockTargetDraft;
  }>();
  const [qrRetryPart, setQrRetryPart] = useState<LabelRecord | null>(null);
  const listPane = useRef<HTMLElement>(null);
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);
  const openedFrom = useRef<{
    link: HTMLElement;
    area: Element;
    scrollTop: number;
  } | null>(null);
  const openPart = (link: HTMLElement, partId: string) => {
    const area = scrollParent(link);
    openedFrom.current = { link, area, scrollTop: area.scrollTop };
    dispatch({ type: "select", partId });
    // The part takes the list's place, so it starts at its own name.
    if (oneColumn || showCounts)
      requestAnimationFrame(() => {
        area.scrollTop = 0;
        recordTitle.current?.focus({ preventScroll: true });
      });
  };
  const closePart = () => {
    dispatch({ type: "select", partId: null });
    requestAnimationFrame(() => {
      if (!openedFrom.current) return;
      const { link, area, scrollTop } = openedFrom.current;
      area.scrollTop = scrollTop;
      link.focus({ preventScroll: true });
    });
  };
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
    async (activeSiteId: string, query: string, keepRows = false) => {
      if (!perms.mayRead) {
        dispatch({ type: "access_lost", siteId: activeSiteId });
        return;
      }
      if (!keepRows) dispatch({ type: "loading" });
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

  // Refresh full detail when selection changes, and on Try again.
  const [detailRead, setDetailRead] = useState(0);
  const [detailAnswered, setDetailAnswered] = useState(0);
  const readingAgain = detailAnswered !== detailRead;
  const askedAgain = useRef(false);
  useEffect(() => {
    if (!state.selectedId || !perms.mayRead) return;
    let active = true;
    void api.detail(siteId, state.selectedId).then((res) => {
      if (!active) return;
      setDetailAnswered(detailRead);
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
  }, [siteId, state.selectedId, api, perms.mayRead, onSignedOut, detailRead]);

  // Keep selected result in view.
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [state.selectedId]);

  // The list and the record take turns here, so no row is the open one
  // (parts-catalogue.css, the same query).
  const oneColumn = useMedia("(max-width: 960px)");
  const selected = state.detail;
  const refused =
    state.detailError?.error === "not_found" ||
    state.detailError?.error === "role_refused";
  // Try again leaves when the part opens or turns out to be refused, so focus
  // goes on to the title of what took its place.
  const recordTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!askedAgain.current || (readingAgain && !selected)) return;
    askedAgain.current = false;
    if (selected || refused)
      restoreFocus(null, document, () => recordTitle.current);
  }, [readingAgain, selected, refused]);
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
  const tabs = useId();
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
  const stock = stockList(
    state.load.kind === "loaded" && state.siteId === siteId && perms.mayRead
      ? state.load.parts
      : [],
    state.view,
  );
  const hasQuery = searchText.trim().length > 0;

  const due =
    showCounts && state.siteId === siteId && state.load.kind === "loaded"
      ? dueCountBins(state.load.parts)
      : [];
  const {
    rows: dueBins,
    rooms,
    total,
  } = countRegister(due, counts ?? { room: null, query: "" });

  // A bin just counted leaves the list with its button, so focus goes on to the
  // row that takes its place. While the list can't be read again, it waits on
  // Try again.
  const counted = useRef<{ bin: string; row: number } | null>(null);
  const tryAgain = useRef<HTMLButtonElement>(null);
  const loadKind = state.load.kind;
  useEffect(() => {
    if (loadKind === "failed" && counted.current)
      restoreFocus(null, document, () => tryAgain.current);
  }, [loadKind]);
  useEffect(() => {
    const was = counted.current;
    if (!was || loadKind !== "loaded") return;
    if (dueBins.some(({ bin }) => bin.id === was.bin)) return;
    counted.current = null;
    restoreFocus(null, document, () => {
      const buttons = listPane.current?.querySelectorAll<HTMLElement>(
        ".count-register tbody .hum-btn",
      );
      return buttons?.[Math.min(was.row, buttons.length - 1)] ?? pageHeading();
    });
  });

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

  const wayBack = (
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
          onClick={closePart}
        >
          {showCounts ? words.counts : words.backToList}
        </button>
      </div>
    </>
  );

  return (
    <main
      hidden={covered}
      className={`parts-page${showCounts ? " is-counting" : ""}${state.narrowDetailOpen && state.selectedId ? " has-selected" : ""}`}
      data-testid="parts-page"
    >
      <section
        ref={listPane}
        className="parts-list-pane"
        aria-label={words.pageTitle}
      >
        <div className="parts-list-head">
          <h1 className="hum-type-title-page">
            {showCounts ? words.dueBins : words.pageTitle}
          </h1>
          {perms.mayRead ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                dispatch({ type: "view", view: "all" });
                if (showCounts) closeCounts();
                else openCounts();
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
          <RecordSearch
            label={showCounts ? shelf.search : words.searchLabel}
            placeholder={showCounts ? shelf.search : words.searchPlaceholder}
            inputRef={filterRef}
            query={searchText}
            onChange={find}
            moveToResults={() => {
              const first = filterRef?.current
                ?.closest(".parts-list-pane")
                ?.querySelector<HTMLButtonElement>(
                  ".parts-result-btn, .count-link",
                );
              first?.focus();
              return !!first;
            }}
          />
          {showCounts && counts ? (
            <>
              <Select
                className="parts-count-room"
                aria-label={shelf.rooms}
                value={counts.room ?? ""}
                onChange={(e) =>
                  setCounts({ ...counts, room: e.target.value || null })
                }
              >
                <option value="">
                  {shelf.all} · {total}
                </option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name} · {room.count}
                  </option>
                ))}
                {counts.room && !rooms.some((r) => r.id === counts.room) && (
                  <option value={counts.room}>{shelf.empty}</option>
                )}
              </Select>
              <span role="status">
                {dueBins.length} / {due.length}
              </span>
            </>
          ) : null}
        </div>
        {!showCounts &&
        state.load.kind === "loaded" &&
        state.load.parts.length > 0 ? (
          <SegmentedControl
            className="parts-availability"
            aria-label={stockViewWords.label}
            selectedKeys={[state.view]}
            onSelectionChange={onChoice<StockView>((view) =>
              dispatch({ type: "view", view }),
            )}
          >
            {stock.choices.map(({ value, label }) => (
              <SegmentedControlItem key={value} id={value}>
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        ) : null}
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
              ref={tryAgain}
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => void loadList(siteId, state.query)}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : showCounts ? (
          state.siteId === siteId &&
          (dueBins.length ? (
            <div className="count-register">
              <Table
                aria-label={words.dueBins}
                onKeyDown={(event) => {
                  if (
                    // i18n-ignore: keyboard event keys
                    !["ArrowDown", "ArrowUp", "Home", "End"].includes(
                      event.key,
                    ) ||
                    !(event.target instanceof HTMLButtonElement)
                  )
                    return;
                  const buttons = Array.from(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>(
                      event.target.classList.contains("count-link")
                        ? ".count-link"
                        : ".hum-btn:not(:disabled)",
                    ),
                  );
                  const index = buttons.indexOf(event.target);
                  if (index < 0) return;
                  event.preventDefault();
                  if (event.key === "ArrowUp" && index === 0)
                    filterRef?.current?.focus();
                  else
                    buttons[
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? buttons.length - 1
                          : index + (event.key === "ArrowUp" ? -1 : 1)
                    ]?.focus();
                }}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>{words.colBin}</TableHead>
                    <TableHead>{shelf.part}</TableHead>
                    <TableHead className="count-room">
                      {words.colStoreroom}
                    </TableHead>
                    {mayCount && (
                      <TableHead>
                        <span className="sr-only">{words.binCount.action}</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dueBins.map(({ part, bin }) => {
                    const version = bin.balance_version;
                    return (
                      <TableRow key={bin.id}>
                        <TableCell>
                          <strong className="count-code">{bin.bin_name}</strong>
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            className="count-link"
                            onClick={(event) =>
                              openPart(event.currentTarget, part.id)
                            }
                          >
                            {part.name}
                          </button>
                          <div className="count-meta">
                            {part.code} · {part.stock_unit}
                            {bin.count_schedule?.priority
                              ? ` · ${shelf.priority}`
                              : ""}
                            <span className="count-inline-room">
                              {bin.storeroom_name}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="count-room">
                          {bin.storeroom_name}
                        </TableCell>
                        {mayCount && (
                          <TableCell>
                            {typeof version === "number" ? (
                              <button
                                type="button"
                                className="hum-btn hum-btn--secondary"
                                disabled={!online}
                                aria-label={`${words.binCount.action}, ${part.name}, ${bin.storeroom_name}, ${bin.bin_name}`}
                                onClick={() =>
                                  setCountTarget({
                                    siteId,
                                    part: part.name,
                                    unit: part.stock_unit,
                                    bin,
                                    balanceVersion: version,
                                  })
                                }
                              >
                                {words.binCount.action}
                              </button>
                            ) : null}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty role="status">
              <EmptyTitle>
                {counts?.room || hasQuery ? shelf.empty : words.noDueBins}
              </EmptyTitle>
              {counts && (counts.room || hasQuery) && (
                <EmptyContent>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() =>
                      setCounts({ ...counts, room: null, query: "" })
                    }
                  >
                    {stockViewWords.clear}
                  </button>
                </EmptyContent>
              )}
            </Empty>
          ))
        ) : state.load.refused ? (
          <div className="parts-empty-state">
            <h2 className="hum-type-title-section">{words.listRefusedTitle}</h2>
            <p>{words.listRefusedBody}</p>
          </div>
        ) : state.load.parts.length === 0 ? (
          <div className="parts-empty-state">
            <h2 className="hum-type-title-section">
              {hasQuery ? words.noMatchesTitle : words.emptyCatalogueTitle}
            </h2>
            {hasQuery ? null : <p>{words.emptyCatalogueBody}</p>}
            {hasQuery ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  dispatch({ type: "view", view: "all" });
                  dispatch({ type: "query_changed", query: "" });
                }}
              >
                {t("web.assets.reset")}
              </button>
            ) : perms.mayAddPart ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online}
                onClick={() => setAddPartOpen(true)}
              >
                <Icon id="plus" size={16} />
                {words.addPart}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {stock.rows.length > 0 ? (
              <div className="parts-results-head" aria-hidden="true">
                {words.metricAvailable}
              </div>
            ) : null}
            <ul
              className="parts-results"
              onKeyDown={(e) => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                const rows = Array.from(
                  e.currentTarget.querySelectorAll<HTMLButtonElement>(
                    ".parts-result-btn",
                  ),
                );
                const at = rows.findIndex((row) => row === e.target);
                if (at < 0) return;
                e.preventDefault();
                if (at === 0 && e.key === "ArrowUp")
                  filterRef?.current?.focus();
                else rows[at + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
              }}
            >
              {stock.rows.length === 0 ? (
                <li className="parts-empty-state">
                  <p role="status">{stockViewWords.empty}</p>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => dispatch({ type: "view", view: "all" })}
                  >
                    {stockViewWords.clear}
                  </button>
                </li>
              ) : null}
              {stock.rows.map(({ part, totals: partTotals, bin }) => {
                const isCurrent = part.id === state.selectedId;
                const scope = (
                  <span className="parts-scope-badge">
                    {part.scope === "shared"
                      ? words.scopeShared
                      : words.scopeLocal}
                  </span>
                );
                return (
                  <li key={part.id} className="parts-result-item">
                    <button
                      ref={isCurrent ? selectedRowRef : undefined}
                      type="button"
                      className="parts-result-btn"
                      aria-current={
                        isCurrent && !oneColumn ? "true" : undefined
                      }
                      title={part.name}
                      onClick={(event) =>
                        openPart(event.currentTarget, part.id)
                      }
                    >
                      <Icon id="part" size={16} />
                      <span className="parts-result-main">
                        <span className="parts-result-line">
                          <span className="parts-result-name">{part.name}</span>
                          <span
                            className="parts-result-avail"
                            data-empty={partTotals.available <= 0 || undefined}
                            aria-hidden="true"
                          >
                            {partTotals.available}{" "}
                            <span className="parts-result-unit">
                              {part.stock_unit}
                            </span>
                          </span>
                        </span>
                        <span className="parts-result-line">
                          <span className="parts-result-meta">
                            <span className="parts-stock-id">{part.code}</span>
                            {scope}
                            {bin ? (
                              <span className="parts-result-bin">
                                {words.colBin} {bin}
                              </span>
                            ) : null}
                          </span>
                          <span
                            className="parts-result-held"
                            aria-hidden="true"
                          >
                            {words.onHandShort(partTotals.on_hand)}
                          </span>
                        </span>
                      </span>
                      <span className="sr-only">
                        {words.availableShort(
                          partTotals.available,
                          part.stock_unit,
                        )}
                        {", "}
                        {words.onHandShort(partTotals.on_hand)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
      <ListDivider />

      <section
        className="parts-detail-pane part-record"
        aria-label={selected?.name ?? words.pageTitle}
      >
        {selected && totals ? (
          <>
            {wayBack}
            <header className="parts-detail-head">
              <div className="parts-detail-title-group">
                <h2 ref={recordTitle} tabIndex={-1}>
                  {selected.name}
                </h2>
                <p className="part-facts">
                  <span className="parts-stock-id">{selected.code}</span>
                  <span>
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
                </p>
              </div>

              <div className="parts-detail-actions">
                <SectionMenu
                  scope=".parts-detail-pane"
                  headings=".parts-detail-body :is(h2,h3)"
                />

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
              <div className="part-note" role="alert">
                <Icon id="alert" size={16} />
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

            <div
              className="parts-detail-nav"
              data-history={state.railTab === "activity" || undefined}
            >
              <div
                className="side-tabs-list"
                role="tablist"
                aria-label={selected.name}
                onKeyDown={(e) => {
                  const next =
                    e.key === "Home"
                      ? "details"
                      : e.key === "End"
                        ? "activity"
                        : e.key === "ArrowRight" || e.key === "ArrowLeft"
                          ? state.railTab === "details"
                            ? "activity"
                            : "details"
                          : null;
                  if (!next) return;
                  e.preventDefault();
                  const tabs = e.currentTarget.querySelectorAll("button");
                  const target = tabs[next === "details" ? 0 : 1];
                  target?.focus();
                  target?.click();
                }}
              >
                <button
                  type="button"
                  role="tab"
                  id={`${tabs}-details`}
                  aria-controls={
                    state.railTab === "details" ? `${tabs}-body` : undefined
                  }
                  tabIndex={state.railTab === "details" ? 0 : -1}
                  aria-selected={state.railTab === "details"}
                  onClick={() => {
                    setUsageOrigin(undefined);
                    dispatch({ type: "rail_tab", tab: "details" });
                  }}
                >
                  <span>{words.tabsDetails}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id={`${tabs}-activity`}
                  aria-controls={
                    state.railTab === "activity" ? `${tabs}-body` : undefined
                  }
                  tabIndex={state.railTab === "activity" ? 0 : -1}
                  aria-selected={state.railTab === "activity"}
                  onClick={() =>
                    dispatch({ type: "rail_tab", tab: "activity" })
                  }
                >
                  <span>{words.tabsActivity}</span>
                </button>
              </div>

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
            </div>
            <div
              className="parts-detail-body"
              role="tabpanel"
              id={`${tabs}-body`}
              aria-labelledby={`${tabs}-${state.railTab}`}
            >
              {state.railTab === "activity" ? (
                perms.mayRead &&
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
                      <section
                        className="part-panel part-activity"
                        aria-label={words.tabsActivity}
                      >
                        <RecordActivity activity={partActivity} />
                      </section>
                    ) : null}
                  </PartMovementActivity>
                ) : null
              ) : (
                <>
                  <PartFigures
                    siteName={siteName}
                    part={selected}
                    totals={totals}
                  />
                  <PartStorerooms
                    part={selected}
                    online={online}
                    onAddBin={
                      perms.mayAddBin ? () => setAddBinOpen(true) : undefined
                    }
                    onEditTargets={
                      perms.mayEditLocal && api.updateStockTargets
                        ? (room) =>
                            setTargetEdit({
                              site: siteId,
                              part: selected.id,
                              room,
                            })
                        : undefined
                    }
                    suggestionFor={
                      maySeeSuggestion
                        ? (room) => (
                            <StockTargetSuggestion
                              key={`${siteId}/${selected.id}/${room}`}
                              site={siteId}
                              part={selected.id}
                              room={room}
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
                                dispatch({ type: "rail_tab", tab: "activity" });
                              }}
                              onReview={
                                perms.mayEditLocal && api.updateStockTargets
                                  ? (draft) =>
                                      setTargetEdit({
                                        site: siteId,
                                        part: selected.id,
                                        room,
                                        draft,
                                      })
                                  : undefined
                              }
                            />
                          )
                        : undefined
                    }
                  />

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
                  {documentsApi && state.siteId === siteId ? (
                    <section
                      className="part-panel"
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
                </>
              )}
            </div>
          </>
        ) : state.selectedId && state.detailError ? (
          <>
            {wayBack}
            <div className="part-missing" role="alert">
              <h2 ref={recordTitle} tabIndex={-1}>
                {refused ? words.recordRefusedTitle : words.recordFailedTitle}
              </h2>
              <p>
                {readingAgain
                  ? words.recordLoading
                  : refused
                    ? words.recordRefusedBody
                    : words.loadFailedBody}
              </p>
              {refused ? null : (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  aria-busy={readingAgain || undefined}
                  onClick={() => {
                    if (readingAgain) return;
                    askedAgain.current = true;
                    setDetailRead(detailRead + 1);
                  }}
                >
                  {words.tryAgain}
                </button>
              )}
            </div>
          </>
        ) : perms.mayRead &&
          (state.selectedId || state.load.kind === "loading") ? (
          <>
            {wayBack}
            <PartRecordSkeleton />
          </>
        ) : state.load.kind === "loaded" && state.load.parts.length > 0 ? (
          <div className="part-missing">
            <h2>{words.selectPromptTitle}</h2>
            <p>{words.selectPromptBody}</p>
          </div>
        ) : null}
      </section>

      {countTarget && countTarget.siteId === siteId && mayCount && (
        <BinCountDialog
          siteId={siteId}
          siteName={siteName}
          part={countTarget.part}
          unit={countTarget.unit}
          bin={countTarget.bin}
          balanceVersion={countTarget.balanceVersion}
          online={online}
          onSignedOut={onSignedOut}
          onClose={() => setCountTarget(null)}
          onSaved={(queued) => {
            setCountTarget(null);
            const { id } = countTarget.bin;
            counted.current = {
              bin: id,
              row: dueBins.findIndex(({ bin }) => bin.id === id),
            };
            void loadList(siteId, state.query, true);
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
    </main>
  );
}
