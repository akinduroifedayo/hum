import {
  type PartVendorState,
  type VendorTermsDraft,
  vendorErrorCopy,
  vendorFieldError,
  vendorFields,
  vendorTermFields,
  vendorTerms,
  vendorTermsDraft,
  vendorTermsPreview,
  vendorUnitPrice,
  vendorCopy as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { focusFirstField } from "../modal-dialog.ts";
import { changed, type FieldProblems } from "../shell/field-check.ts";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

type Editor = NonNullable<ReturnType<PartVendorState["snapshot"]>["editor"]>;

/** Each number that isn't one, asked about alone: a save stops at the first. */
function termProblems(draft: VendorTermsDraft): FieldProblems {
  return Object.fromEntries(
    (["pack_size", "last_price", "lead_time_days"] as const).flatMap((key) => {
      const alone = { ...vendorTermsDraft(), [key]: draft[key] };
      return "field" in vendorTerms(alone)
        ? [[key, vendorFieldError(key)]]
        : [];
    }),
  );
}

function problemsOf(editor: Editor | null): FieldProblems {
  if (editor?.kind === "terms") return termProblems(editor.draft);
  if (editor?.kind === "vendor" && !editor.draft.name.trim())
    return { name: vendorFieldError("name") };
  return {};
}

/** What is being filled in, and what it held when it opened. */
function subjectOf(editor: Editor | null) {
  if (editor?.kind === "terms")
    return { id: `terms ${editor.vendor.id}`, draft: editor.draft };
  if (editor?.kind === "vendor")
    return {
      id: `vendor ${editor.vendorId ?? editor.scope}`,
      draft: editor.draft,
    };
  return { id: "choose", draft: {} };
}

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
  const fields = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");
  const { editor, busy, error } = state;
  const subject = subjectOf(editor);
  const [opened, setOpened] = useState(subject);
  if (opened.id !== subject.id) setOpened(subject);
  const now = problemsOf(editor);
  const check = useFieldCheck(now);
  const leaving = useLeaveAsk({
    dirty: opened.id === subject.id && changed(subject.draft, opened.draft),
    onClose: owner.closeEditor,
  });

  const candidates = editor?.kind === "choose" ? editor.candidates : null;
  const choosing = (candidates?.length ?? 0) > 0;
  // The search arrives with the vendors, after the dialog has opened.
  useEffect(() => {
    if (editor?.kind !== "choose" || choosing) focusFirstField(fields.current);
  }, [editor?.kind, choosing]);

  if (!editor) return null;
  const submit = () => {
    if (!online || busy) return;
    check.askAll();
    if (Object.keys(now).length > 0) return;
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
  const matches = candidates?.filter(({ name }) =>
    name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );

  return (
    <>
      <Modal
        width={480}
        className="part-dialog"
        title={title}
        intro={
          editor.kind !== "terms"
            ? ""
            : "vendor_id" in editor.vendor
              ? editor.vendor.vendor_name
              : editor.vendor.name
        }
        busy={busy}
        onClose={leaving.close}
        onSubmit={submit}
        body={
          <div className="at-dialog-stack" ref={fields}>
            {editor.kind === "choose" ? (
              <>
                {candidates?.length ? (
                  <Row label={words.search}>
                    {(control) => (
                      <input
                        {...control}
                        className="hum-input at-input"
                        type="search"
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                      />
                    )}
                  </Row>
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
                  <div className="part-vendors-actions" role="status">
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
                    className="hum-btn hum-btn--secondary part-vendors-choice"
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
                  <Row
                    key={key}
                    label={label}
                    error={check.problems[key] ?? null}
                  >
                    {(control) => (
                      <input
                        {...control}
                        className="hum-input at-input"
                        value={editor.draft[key]}
                        maxLength={maxLength}
                        disabled={busy}
                        onChange={(event) =>
                          owner.updateVendor({
                            ...editor.draft,
                            [key]: event.target.value,
                          })
                        }
                        onBlur={(event) =>
                          check.leave(key, event, editor.draft[key])
                        }
                      />
                    )}
                  </Row>
                ))
              : null}
            {editor.kind === "terms" ? (
              <>
                {vendorTermFields(currency).map(
                  ({ key, label, maxLength, inputMode }) => (
                    <Row
                      key={key}
                      label={label}
                      error={check.problems[key] ?? null}
                    >
                      {(control) => (
                        <input
                          {...control}
                          className="hum-input at-input"
                          value={editor.draft[key]}
                          inputMode={inputMode}
                          maxLength={maxLength}
                          disabled={busy}
                          onChange={(event) =>
                            owner.updateTerms({
                              ...editor.draft,
                              [key]: event.target.value,
                            })
                          }
                          onBlur={(event) =>
                            check.leave(key, event, editor.draft[key])
                          }
                        />
                      )}
                    </Row>
                  ),
                )}
                <Checkbox
                  isSelected={editor.draft.whole_pack_only}
                  isDisabled={busy}
                  onChange={(checked) =>
                    owner.updateTerms({
                      ...editor.draft,
                      whole_pack_only: checked,
                    })
                  }
                >
                  {words.wholePack}
                </Checkbox>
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
              <p className="hum-field-error" role="alert">
                {vendorErrorCopy(
                  error,
                  editor.kind === "choose"
                    ? words.readFailed
                    : words.saveFailed,
                )}
              </p>
            ) : null}
          </div>
        }
        note={editor.kind === "choose" && busy ? words.loading : ""}
        actions={
          <>
            <Secondary
              busy={busy}
              label={words.cancel}
              onClick={leaving.close}
            />
            {editor.kind !== "choose" ? (
              <Primary
                busy={busy}
                online={online}
                label={isLink ? words.link : words.save}
                busyLabel={words.saving}
              />
            ) : null}
          </>
        }
      />
      {leaving.question}
    </>
  );
}
