import {
  createPartVendorState,
  currentSite,
  mayHere,
  type Session,
  vendorErrorCopy,
  vendorOfferCopy,
  vendorCopy as words,
} from "@hum/session";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { VendorEditor } from "./VendorEditor.tsx";
import { webPartVendorApi } from "./vendor-api.ts";
import "./vendor-offers.css";

export function VendorOffers({
  siteId,
  partId,
  unit,
  session,
  online,
  onSignedOut,
}: {
  siteId: string;
  partId: string;
  unit: string;
  session: Session;
  online: boolean;
  onSignedOut: () => void;
}) {
  const owner = useMemo(
    () => createPartVendorState(webPartVendorApi(siteId, partId)),
    [siteId, partId],
  );
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot);
  const table = useRef<HTMLTableElement>(null);
  const [stacked, setStacked] = useState(false);
  const hasRows = Boolean(state.offers?.length);
  useLayoutEffect(() => {
    const element = table.current;
    if (!element) return;
    const measure = () =>
      setStacked(getComputedStyle(element).display === "block");
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasRows]);
  const titleId = useId();
  const mayEdit = !state.refused && mayHere(session, "editVendors");
  const mayEditShared = !state.refused && mayHere(session, "editSharedVendors");
  const canWrite = online && !state.busy;
  // A button that opens a dialog after a read stays focused through it, so the
  // dialog can give focus back. The owner ignores a press while busy.
  const reading = state.busy || undefined;
  const selected = state.offers?.find(({ id }) => id === state.selectedId);

  useEffect(() => {
    if (!online) return;
    const observer = owner.observe(() => navigator.onLine && !document.hidden);
    document.addEventListener("visibilitychange", observer.wake);
    window.addEventListener("online", observer.wake);
    return () => {
      document.removeEventListener("visibilitychange", observer.wake);
      window.removeEventListener("online", observer.wake);
      observer.stop();
    };
  }, [online, owner]);

  useEffect(() => {
    if (state.read === "signed_out") onSignedOut();
  }, [state.read, onSignedOut]);

  return (
    <section className="part-vendors" aria-labelledby={titleId}>
      <div className="parts-bins-head">
        <h3 id={titleId}>{words.heading}</h3>
        {mayEdit && state.offers ? (
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            disabled={!online}
            aria-disabled={reading}
            onClick={() => void owner.chooseVendor()}
          >
            {words.choose}
          </button>
        ) : null}
      </div>
      {!online && state.read !== "denied" && state.read !== "signed_out" ? (
        <p role="status">
          {state.offers ? words.cached : words.offlineUnavailable}
        </p>
      ) : null}
      {state.read === "denied" || state.read === "signed_out" ? (
        <p role="status">{words.accessLost}</p>
      ) : null}
      {online && state.read === "loading" ? (
        <p
          className={state.offers ? undefined : "part-vendors-loading"}
          role="status"
        >
          {words.loading}
        </p>
      ) : null}
      {online && state.read === "failed" ? (
        <div className="part-vendors-actions" role="status">
          <span>{words.readFailed}</span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={owner.load}
          >
            {words.retry}
          </button>
        </div>
      ) : null}
      {state.offers?.length === 0 ? <p>{words.empty}</p> : null}
      {state.offers?.length ? (
        <table
          ref={table}
          aria-label={words.heading}
          className="part-vendors-grid"
        >
          <thead>
            <tr className="part-vendors-row part-vendors-column-heads">
              {[
                words.name,
                words.lastPrice,
                words.perUnit(unit),
                words.lead,
                words.expected,
              ].map((label) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.offers.map((offer) => {
              const copy = vendorOfferCopy(offer, unit);
              const unitPrice = (
                <td>
                  <span className="part-vendors-mobile-label">
                    {words.perUnit(unit)}
                  </span>
                  <span className="part-vendors-number">{copy.unit}</span>
                </td>
              );
              const inspected = selected?.id === offer.id;
              return (
                <tr
                  key={offer.id}
                  className={`part-vendors-row${inspected ? " part-vendors-inspected" : ""}`}
                >
                  <td className="part-vendors-name">
                    <button
                      type="button"
                      className="part-vendors-pick"
                      aria-pressed={inspected}
                      onClick={() => owner.inspect(offer.id)}
                    >
                      {offer.vendor_name}
                    </button>
                    <span className="part-vendors-muted">
                      {copy.scope}
                      {offer.is_preferred ? <> · {words.preferred}</> : null}
                    </span>
                  </td>
                  {stacked ? unitPrice : null}
                  <td>
                    <span className="part-vendors-mobile-label">
                      {words.lastPrice}
                    </span>
                    <span className="part-vendors-number">{copy.pack}</span>
                    {offer.last_price === null ? (
                      <span className="part-vendors-muted">
                        {copy.contents}
                      </span>
                    ) : null}
                  </td>
                  {stacked ? null : unitPrice}
                  <td>
                    <span className="part-vendors-mobile-label">
                      {words.lead}
                    </span>
                    <span className="part-vendors-number">{copy.lead}</span>
                  </td>
                  <td>
                    <span className="part-vendors-mobile-label">
                      {words.expected}
                    </span>
                    <span className="part-vendors-number">{copy.date}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      {selected ? (
        <div className="part-vendors-inspection">
          <strong>{selected.vendor_name}</strong>
          <span className="part-vendors-muted">
            {selected.whole_pack_only ? words.wholePack : words.individualUnits}
          </span>
          {selected.vendor_part_number ? (
            <span className="part-vendors-number">
              {selected.vendor_part_number}
            </span>
          ) : null}
          <div className="part-vendors-actions">
            {mayEdit ? (
              <>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  aria-disabled={!canWrite || selected.is_preferred}
                  onClick={() => {
                    if (canWrite && !selected.is_preferred)
                      void owner.prefer(selected.id);
                  }}
                >
                  {words.prefer}
                </button>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!canWrite}
                  onClick={() => owner.editTerms(selected)}
                >
                  {words.editTerms}
                </button>
              </>
            ) : null}
            {(selected.vendor_scope === "shared" ? mayEditShared : mayEdit) ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online}
                aria-disabled={reading}
                onClick={() => void owner.editVendor(selected.vendor_id)}
              >
                {words.editVendor}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {state.busy && !state.editor ? <p role="status">{words.saving}</p> : null}
      {state.error && !state.editor ? (
        <p className="hum-field-error" role="alert">
          {vendorErrorCopy(state.error)}
        </p>
      ) : null}
      {state.editor && (mayEdit || mayEditShared) ? (
        <VendorEditor
          owner={owner}
          state={state}
          unit={unit}
          currency={currentSite(session).currency}
          online={online}
          mayEdit={mayEdit}
          mayEditShared={mayEditShared}
        />
      ) : null}
    </section>
  );
}
