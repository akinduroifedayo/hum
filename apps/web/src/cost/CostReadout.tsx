import { COST_KINDS, type CostKindId } from "@hum/session";
import { costCopy as words } from "../cost-copy.ts";
import type { CostTile, CostReadout as Readout } from "../cost-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";

export const COST_KIND_ICONS: Record<CostKindId, IconId> = {
  labour: "person",
  parts: "part",
  services: "vendor",
  other: "receipt",
};

/**
 * Total first, a decorative share bar, and a toggle tile per kind (DESIGN.md
 * "Labour and other cost", Readout). `readout` null keeps the geometry with
 * static skeletons and a dash for the pending total.
 */
export function CostReadout({
  readout,
  selected,
  onSelect,
}: {
  readout: Readout | null;
  selected: CostKindId | null;
  onSelect: (kind: CostKindId) => void;
}) {
  return (
    <div className={selected ? "cost-readout is-filtered" : "cost-readout"}>
      <p className="cost-total">
        <span className="cost-total-figure wo-mono-reading">
          {readout ? (
            <>
              <span className="cost-currency">{readout.currency}</span>{" "}
              {readout.total}
            </>
          ) : (
            "—"
          )}
        </span>
        <span className="cost-total-label">
          {words.total}
          {readout?.excludesLabour ? (
            <span className="cost-excluding">{words.excludingLabour}</span>
          ) : null}
        </span>
      </p>
      <div className="cost-bar" aria-hidden="true">
        {readout?.bar.map((segment) => (
          <span
            key={segment.kind}
            className={`cost-bar-segment is-${segment.kind}`}
            style={{ flexGrow: segment.share }}
          />
        ))}
      </div>
      <fieldset className="cost-tiles">
        <legend className="sr-only">{words.filterByKind}</legend>
        {readout
          ? readout.tiles.map((tile) =>
              tile.filters ? (
                <button
                  key={tile.kind}
                  type="button"
                  className="cost-tile"
                  aria-pressed={selected === tile.kind}
                  onClick={() => onSelect(tile.kind)}
                >
                  <span className="cost-tile-name">
                    <Icon id={COST_KIND_ICONS[tile.kind]} size={16} />
                    {tile.name}
                    {selected === tile.kind ? (
                      <span className="cost-tile-check">
                        <Icon id="check" size={14} />
                      </span>
                    ) : null}
                  </span>
                  <span className="cost-tile-amount wo-mono-reading">
                    {tile.amount}
                  </span>
                  <TileDetail tile={tile} />
                </button>
              ) : (
                <div key={tile.kind} className="cost-tile is-hidden">
                  <span className="cost-tile-name">
                    <Icon id="eye-off" size={16} />
                    {tile.name}
                  </span>
                  <span className="cost-tile-amount">{words.notShown}</span>
                  <TileDetail tile={tile} />
                </div>
              ),
            )
          : COST_KINDS.map((kind) => (
              <div key={kind} className="cost-tile is-loading">
                <span className="cost-tile-name">
                  <Icon id={COST_KIND_ICONS[kind]} size={16} />
                  {words.kinds[kind]}
                </span>
                <span className="hum-skeleton cost-skel-amount" />
                <span className="hum-skeleton cost-skel-detail" />
              </div>
            ))}
      </fieldset>
    </div>
  );
}

/** Hours read in mono tabular digits, like the ledger's; counts don't. */
function TileDetail({ tile }: { tile: CostTile }) {
  return (
    <span
      className={
        tile.kind === "labour"
          ? "cost-tile-detail wo-mono-reading"
          : "cost-tile-detail"
      }
    >
      {tile.detail}
    </span>
  );
}
