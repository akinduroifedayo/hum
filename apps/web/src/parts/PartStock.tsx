import { t } from "@hum/i18n/web";
import {
  type PartSummary,
  type StockCounts,
  stockTargetWords,
} from "@hum/session";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { partsCopy as words } from "../parts-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { QuickView } from "../shell/QuickView.tsx";

/** The four stock figures, in the order they are always read (DESIGN.md). */
const FIGURES = [
  ["available", words.metricAvailable],
  ["on_hand", words.metricOnHand],
  ["reserved", words.metricReserved],
  ["on_order", words.metricOnOrder],
] as const;

/** Nothing free is the one figure that stands out. */
const isShort = (figure: keyof StockCounts, counts: StockCounts) =>
  (figure === "available" && counts.available <= 0) || undefined;

/** The site's figures for one part, each with the part's unit. */
export function PartFigures({
  siteName,
  part,
  totals,
}: {
  siteName: string;
  part: PartSummary;
  totals: StockCounts;
}) {
  const heading = useId();
  return (
    <section className="part-panel" aria-labelledby={heading}>
      <div className="part-panel-head">
        <h3 id={heading}>{words.siteTotalsHeading(siteName)}</h3>
        {part.storerooms.some((room) => room.bins.length > 0) && (
          <QuickView
            key={part.id}
            label={part.name}
            trigger={
              <>
                <Icon id="pin" size={15} />
                {t("web.stock.locate")}
                <Icon id="chevron-down" size={14} />
              </>
            }
          >
            {() => (
              <div className="quick-list">
                <div className="quick-caption">
                  {words.metricAvailable} · {part.stock_unit}
                </div>
                {part.storerooms
                  .flatMap((room) =>
                    room.bins.map((bin) => ({ bin, room: room.name })),
                  )
                  .sort((a, b) => b.bin.available - a.bin.available)
                  .map(({ bin, room }) => (
                    <div className="quick-line" key={bin.id}>
                      <span>
                        {room}
                        <small>{bin.bin_name}</small>
                      </span>
                      <strong>{bin.available}</strong>
                    </div>
                  ))}
              </div>
            )}
          </QuickView>
        )}
      </div>
      <div className="part-figures">
        <dl>
          {FIGURES.map(([figure, name]) => (
            <div key={figure} data-short={isShort(figure, totals)}>
              <dt>{name}</dt>
              <dd>
                {totals[figure]} <span>{part.stock_unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Whether what is inside a box runs past its side, so it has to scroll. */
function useScrollsSideways(drawn: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const node = box.current;
    if (!drawn || !node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setScrolls(node.scrollWidth > node.clientWidth),
    );
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [drawn]);
  return { box, scrolls };
}

/**
 * Where the part is kept: the bin first, so it stays in view when the figures
 * scroll, then a heading row with the subtotal for each storeroom.
 */
export function PartStorerooms({
  part,
  online,
  onAddBin,
  onEditTargets,
  suggestionFor,
}: {
  part: PartSummary;
  online: boolean;
  /** Left out for someone who may not add bins. */
  onAddBin?: () => void;
  /** Left out for someone who may not change stock targets. */
  onEditTargets?: (storeroomId: string) => void;
  suggestionFor?: (storeroomId: string) => ReactNode;
}) {
  const heading = useId();
  const { box, scrolls } = useScrollsSideways(part.storerooms.length > 0);
  const addBin = onAddBin ? (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={!online}
      onClick={onAddBin}
    >
      <Icon id="plus" size={16} />
      {words.addBin}
    </button>
  ) : null;
  const figureCells = (counts: StockCounts) =>
    FIGURES.map(([figure]) => (
      <td key={figure} className="is-num" data-short={isShort(figure, counts)}>
        {counts[figure]}
      </td>
    ));
  return (
    <section className="part-panel" aria-labelledby={heading}>
      <div className="part-panel-head">
        <h3 id={heading}>
          {words.binsHeading}{" "}
          <span className="row-quantity">
            {part.storerooms.reduce((sum, room) => sum + room.bins.length, 0)}
          </span>
        </h3>
        {addBin}
      </div>
      {part.storerooms.length === 0 ? (
        <div className="part-panel-empty">
          <h4>{words.noBinsTitle}</h4>
          <p>{words.noBinsBody}</p>
          {addBin}
        </div>
      ) : (
        <div
          ref={box}
          className="part-bins-scroll"
          {...(scrolls && {
            role: "region",
            tabIndex: 0,
            "aria-labelledby": heading,
          })}
        >
          <table className="part-bins">
            <thead>
              <tr>
                <th scope="col">{words.colBin}</th>
                <th scope="col">{words.colStoreroom}</th>
                {FIGURES.map(([figure, name]) => (
                  <th key={figure} scope="col" className="is-num">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            {part.storerooms.map((room) => (
              <tbody key={room.id}>
                <tr className="part-room">
                  <th scope="rowgroup">
                    <span>{room.name}</span>
                  </th>
                  <td />
                  {figureCells(room.totals)}
                </tr>
                {room.bins.map((bin) => (
                  <tr key={bin.id}>
                    <th scope="row">
                      <span>{bin.bin_name}</span>
                    </th>
                    <td>
                      <span>{room.name}</span>
                    </td>
                    {figureCells(bin)}
                  </tr>
                ))}
                {room.stock_targets && (
                  <tr>
                    <td colSpan={2 + FIGURES.length}>
                      <div className="part-targets">
                        <strong>{stockTargetWords.title()}</strong>
                        <dl>
                          {(["minimum", "maximum"] as const).map((bound) => (
                            <Fragment key={bound}>
                              <dt>{stockTargetWords[bound]()}</dt>
                              <dd>
                                {stockTargetWords.value(
                                  room.stock_targets?.[bound] ?? null,
                                  part.stock_unit,
                                )}
                              </dd>
                            </Fragment>
                          ))}
                        </dl>
                        {online && onEditTargets ? (
                          <button
                            type="button"
                            className="hum-btn hum-btn--secondary"
                            onClick={() => onEditTargets(room.id)}
                          >
                            {stockTargetWords.edit()}
                          </button>
                        ) : null}
                        {suggestionFor?.(room.id)}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  );
}

/** The record's own shape while the part is on its way. */
export function PartRecordSkeleton() {
  return (
    <div className="part-record-skeleton" role="status" aria-busy="true">
      <span className="sr-only">{words.recordLoading}</span>
      <div className="part-skeleton-head" aria-hidden="true">
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
      </div>
      <div className="parts-detail-body" aria-hidden="true">
        {["figures", "bins"].map((panel) => (
          <div key={panel} className="part-panel">
            <span className="hum-skeleton" />
            <span className="hum-skeleton" />
            <span className="hum-skeleton" />
          </div>
        ))}
      </div>
    </div>
  );
}
