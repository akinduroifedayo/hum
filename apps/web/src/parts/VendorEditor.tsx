import {
  type PartVendorState,
  vendorErrorCopy,
  vendorFieldError,
  vendorFields,
  vendorTermFields,
  vendorTermsPreview,
  vendorUnitPrice,
  vendorCopy as words,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { focusFirstField, useModalDialog } from "../modal-dialog.ts";

export function VendorEditor({
  owner,
  state,
  unit,
  currency,
  online,
  mayEdit,
  mayEditShared,
}: {
  owner: PartVendorState;
  state: ReturnType<PartVendorState["snapshot"]>;
  unit: string;
  currency: string;
  online: boolean;
  mayEdit: boolean;
  mayEditShared: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const fieldPrefix = useId();
  const openHeader = useModalDialog(ref);
  const [filter, setFilter] = useState("");
  const { editor, busy, error } = state;
  const field = editor && "field" in editor ? editor.field : undefined;

  useEffect(() => {
    focusFirstField(form.current);
  }, [editor?.kind]);

  useEffect(() => {
    if (field)
      form.current
        ?.querySelector<HTMLInputElement>("[aria-invalid=true]")
        ?.focus();
  }, [field]);

  if (!editor) return null;
  const submit = () => {
    if (!online || busy) return;
    if (editor.kind === "terms" && mayEdit) void owner.saveTerms();
    if (
      editor.kind === "vendor" &&
      (editor.scope === "shared" ? mayEditShared : mayEdit)
    )
      void owner.saveVendor();
  };

  const isLink = editor.kind === "terms" && !("vendor_id" in editor.vendor);
  const title =
    editor.kind === "choose"
      ? words.choose
      : editor.kind === "terms"
        ? isLink
          ? words.link
          : words.editTerms
        : editor.vendorId
          ? words.editVendor
          : editor.scope === "shared"
            ? words.addShared
            : words.addLocal;
  const preview =
    editor.kind === "terms" ? vendorTermsPreview(editor.draft) : null;
  const candidates = editor.kind === "choose" ? editor.candidates : null;
  const matches = candidates?.filter(({ name }) =>
    name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );

  return (
    <dialog
      ref={ref}
      className="parts-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        owner.closeEditor();
      }}
    >
      <h2 id={titleId} ref={openHeader} className="hum-type-title-section">
        {title}
      </h2>
      <form
        className="parts-form"
        ref={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {editor.kind === "choose" ? (
          <>
            {candidates?.length ? (
              <div className="parts-field">
                <label htmlFor={`${fieldPrefix}-search`}>{words.search}</label>
                <input
                  id={`${fieldPrefix}-search`}
                  type="search"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
              </div>
            ) : null}
            {matches?.map((vendor) => (
              <button
                key={vendor.id}
                className="hum-btn hum-btn--secondary part-vendors-choice"
                type="button"
                onClick={() => owner.editTerms(vendor)}
              >
                {vendor.name} ·{" "}
                {vendor.scope === "shared" ? words.shared : words.local}
              </button>
            ))}
            {matches?.length === 0 ? (
              <div role="status">
                {candidates?.length ? words.noMatches : words.noneEligible}
                {filter ? (
                  <button
                    className="hum-btn hum-btn--secondary"
                    type="button"
                    onClick={() => setFilter("")}
                  >
                    {words.clear}
                  </button>
                ) : null}
              </div>
            ) : null}
            {!candidates && !busy ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online}
                onClick={() => void owner.chooseVendor()}
              >
                {words.retry}
              </button>
            ) : null}
            <div className="part-vendors-actions">
              {mayEdit ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || !online}
                  onClick={() => owner.addVendor("local")}
                >
                  {words.addLocal}
                </button>
              ) : null}
              {mayEditShared ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || !online}
                  onClick={() => owner.addVendor("shared")}
                >
                  {words.addShared}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
        {editor.kind === "vendor"
          ? vendorFields.map(({ key, label, maxLength }) => (
              <div className="parts-field" key={key}>
                <label htmlFor={`${fieldPrefix}-${key}`}>{label}</label>
                <input
                  id={`${fieldPrefix}-${key}`}
                  value={editor.draft[key]}
                  maxLength={maxLength}
                  aria-invalid={field === key}
                  disabled={busy}
                  onChange={(event) =>
                    owner.updateVendor({
                      ...editor.draft,
                      [key]: event.target.value,
                    })
                  }
                />
                {field === key ? (
                  <p className="parts-field-error" role="alert">
                    {vendorFieldError(key)}
                  </p>
                ) : null}
              </div>
            ))
          : null}
        {editor.kind === "terms" ? (
          <>
            <p>
              {"vendor_id" in editor.vendor
                ? editor.vendor.vendor_name
                : editor.vendor.name}
            </p>
            {vendorTermFields(currency).map(
              ({ key, label, maxLength, inputMode }) => (
                <div className="parts-field" key={key}>
                  <label htmlFor={`${fieldPrefix}-${key}`}>{label}</label>
                  <input
                    id={`${fieldPrefix}-${key}`}
                    value={editor.draft[key]}
                    inputMode={inputMode}
                    maxLength={maxLength}
                    aria-invalid={field === key}
                    disabled={busy}
                    onChange={(event) =>
                      owner.updateTerms({
                        ...editor.draft,
                        [key]: event.target.value,
                      })
                    }
                  />
                  {field === key ? (
                    <p className="parts-field-error" role="alert">
                      {vendorFieldError(key)}
                    </p>
                  ) : null}
                </div>
              ),
            )}
            <label className="part-vendors-checkbox">
              <input
                type="checkbox"
                checked={editor.draft.whole_pack_only}
                disabled={busy}
                onChange={(event) =>
                  owner.updateTerms({
                    ...editor.draft,
                    whole_pack_only: event.target.checked,
                  })
                }
              />
              {words.wholePack}
            </label>
            <output className="part-vendors-number">
              {vendorUnitPrice(
                preview?.unit_price ?? null,
                preview?.unit_price_exact ?? true,
                currency,
                unit,
              )}
            </output>
          </>
        ) : null}
        {!online ? <p role="status">{words.onlineOnly}</p> : null}
        {error ? (
          <p className="parts-field-error" role="alert">
            {vendorErrorCopy(
              error,
              editor.kind === "choose" ? words.readFailed : words.saveFailed,
            )}
          </p>
        ) : null}
        <div className="parts-dialog-actions part-vendors-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={owner.closeEditor}
          >
            {words.cancel}
          </button>
          {editor.kind !== "choose" ? (
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
            >
              {busy ? words.saving : isLink ? words.link : words.save}
            </button>
          ) : busy ? (
            <p role="status">{words.loading}</p>
          ) : null}
        </div>
      </form>
    </dialog>
  );
}
