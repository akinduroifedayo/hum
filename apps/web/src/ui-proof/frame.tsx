import { t } from "@hum/i18n/web-ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useSyncExternalStore,
} from "react";
import { HumMark } from "../shell/HumMark.tsx";
import { Icon, NAV_STROKE } from "../shell/Icon.tsx";
import { copy, layoutFor, modules, navFor } from "../shell-model.ts";

/**
 * The proof page's screen frame (#881): a shipped screen's own shell (dock,
 * tray, sheet, rail) drawn at the size of a proof cell, so a part can be seen
 * where it would sit. It takes the shipped `shell` classes and the layout the
 * shipped Shell picks for the window (wide from 1280px, the narrow bar below
 * 768px); `proof.css` only bounds its height.
 */

function subscribe(query: string) {
  return (onChange: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  };
}
const onLayout = subscribe("(min-width: 1280px)");
const onNav = subscribe("(min-width: 768px)");

/** The shipped Shell's layout for this window. */
export function useScreenLayout() {
  const layout = useSyncExternalStore(onLayout, () =>
    layoutFor(window.innerWidth),
  );
  const nav = useSyncExternalStore(onNav, () => navFor(window.innerWidth));
  return { layout, nav, wide: layout === "wide", narrow: nav === "bar" };
}

/** The dock as the shipped one draws it, with one module current. */
function ProofDock({ current }: { current: string }) {
  return (
    <nav className="shell-dock" aria-label={copy.modulesNav}>
      <div className="dock-brand" role="img" aria-label={copy.hum}>
        <HumMark height={20} />
      </div>
      <ul className="dock-modules">
        {modules.map((m) => (
          <li key={m.id}>
            <div className="dock-item">
              <button
                type="button"
                tabIndex={-1}
                className={`dock-tile${m.id === current ? " is-active" : ""}${m.built ? "" : " is-unbuilt"}`}
                aria-current={m.id === current ? "page" : undefined}
              >
                <Icon id={m.icon} size={20} stroke={NAV_STROKE} />
                <span className="dock-label">{m.label}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * One shipped screen, framed. `noRail` is the shipped `has-no-rail` (the
 * Manage pages); children are the screen's tray, sheet and rail.
 */
export function ScreenFrame({
  label,
  module,
  noRail = false,
  children,
}: {
  label: string;
  module: string;
  noRail?: boolean;
  children: ReactNode;
}) {
  const { layout, narrow } = useScreenLayout();
  return (
    <section className="proof-screen" aria-label={label}>
      <div
        className={`shell is-${layout}${narrow ? " is-narrow" : ""}${noRail ? " has-no-rail" : ""}`}
      >
        {narrow ? null : <ProofDock current={module} />}
        {children}
      </div>
    </section>
  );
}

/** A part alone, on the page ground and on a sheet. */
export function Grounds({ children }: { children: ReactNode }) {
  return (
    <div className="proof-grounds">
      <div className="proof-ground">
        <span className="proof-note">{t("web-ui.picks.onGround")}</span>
        {children}
      </div>
      <div className="proof-sheet">
        <span className="proof-note">{t("web-ui.picks.onSheet")}</span>
        {children}
      </div>
    </div>
  );
}

/**
 * Inside a pair's right-hand side: the stock look is on, so `Size` scopes
 * the stock heights (P4) around the parts it wraps.
 */
const StockLook = createContext(false);

/** True on a pair's stock side. */
export function useStockLook() {
  return useContext(StockLook);
}

/** Hum's look again inside a stock side, for what the pair isn't judging. */
export function HumLook({ children }: { children: ReactNode }) {
  return <StockLook.Provider value={false}>{children}</StockLook.Provider>;
}

/** What a control is, for the stock heights: 36, 32 or 24px (board 06, P4). */
type SizeRole = "primary" | "secondary" | "field" | "row";
const STOCK_HEIGHT: Record<SizeRole, string> = {
  primary: "stock-h36",
  field: "stock-h36",
  secondary: "stock-h32",
  row: "stock-h24",
};

/** Hum's 34px everywhere; on a stock side, the stock height for `as`. */
export function Size({ as, children }: { as: SizeRole; children: ReactNode }) {
  if (!useStockLook()) return children;
  return <span className={`stock-size ${STOCK_HEIGHT[as]}`}>{children}</span>;
}

/**
 * Hum's look on the left, the stock proposal on the right; `stacked` puts
 * them one above the other, for screens that need the full width.
 */
export function PickPair({
  hum,
  stock,
  stacked = false,
}: {
  hum: ReactNode;
  stock: ReactNode;
  stacked?: boolean;
}) {
  return (
    <div className={`proof-pair${stacked ? " is-stacked" : ""}`}>
      <div>
        <h5 className="proof-side">{t("web-ui.picks.default")}</h5>
        {hum}
      </div>
      <div data-proposal>
        <h5 className="proof-side proof-proposal">
          {t("web-ui.picks.proposalLabel")}
        </h5>
        <StockLook.Provider value={true}>{stock}</StockLook.Provider>
      </div>
    </div>
  );
}

/**
 * An open choice (record header A and B, the filter as a tray or as chips).
 * Every side not yet Hum's is marked as a proposal; `asBuilt` marks the one
 * shipped screens use today.
 */
export function ChoicePair({
  sides,
  stacked = false,
}: {
  sides: readonly [label: string, node: ReactNode, asBuilt?: boolean][];
  stacked?: boolean;
}) {
  return (
    <div className={`proof-pair${stacked ? " is-stacked" : ""}`}>
      {sides.map(([label, node, asBuilt]) =>
        asBuilt ? (
          <div key={label}>
            <h5 className="proof-side">{label}</h5>
            {node}
          </div>
        ) : (
          <div key={label} data-proposal>
            <h5 className="proof-side proof-proposal">{label}</h5>
            <p className="proof-side proof-proposal">
              {t("web-ui.picks.proposalLabel")}
            </p>
            {node}
          </div>
        ),
      )}
    </div>
  );
}

/** One pick Ife decides on: bare first, then inside a Hum screen. */
export function Pick({
  id,
  title,
  advice,
  bare,
  wrapped,
}: {
  id: string;
  title: string;
  advice?: string;
  bare: ReactNode;
  wrapped: ReactNode;
}) {
  return (
    <article className="proof-pick" id={id} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="hum-type-title-section">
        {title}
      </h3>
      {advice ? <p className="proof-note">{advice}</p> : null}
      <h4 className="hum-type-row-title">{t("web-ui.picks.bare")}</h4>
      {bare}
      <h4 className="hum-type-row-title">{t("web-ui.picks.wrapped")}</h4>
      {wrapped}
    </article>
  );
}
