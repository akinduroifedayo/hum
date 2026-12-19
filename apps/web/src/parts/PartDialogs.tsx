import {
  type PartScope,
  type PartSummary,
  type StockTargetDraft,
  type StockTargets,
  type StoreroomSummary,
  stockTargetInput,
  stockTargetWords,
} from "@hum/session";
import { type FormEvent, useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import type { PartsApi } from "../parts-api.ts";
import { partsCopy as words } from "../parts-copy.ts";
import {
  type AddBinDraft,
  type AddBinField,
  type AddPartDraft,
  type AddPartField,
  mapAddBinFailure,
  mapAddPartFailure,
  type PartsPermissions,
  validateAddBin,
  validateAddPart,
} from "../parts-model.ts";

export function AddPartDialog({
  siteId,
  api,
  online,
  perms,
  onSaved,
  onSignedOut,
  onClose,
}: {
  siteId: string;
  api: PartsApi;
  online: boolean;
  perms: Pick<PartsPermissions, "mayEditLocal" | "mayEditShared">;
  onSaved: (part: PartSummary) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const unitRef = useRef<HTMLInputElement>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  useModalDialog(ref);

  const defaultScope: PartScope = perms.mayEditLocal ? "local" : "shared";
  const [draft, setDraft] = useState<AddPartDraft>({
    name: "",
    stock_unit: "",
    scope: defaultScope,
    manufacturer: "",
    manufacturer_part_number: "",
    description: "",
  });
  const [errors, setErrors] = useState<Partial<Record<AddPartField, string>>>(
    {},
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const focusField = (field: AddPartField) => {
    if (field === "name") nameRef.current?.focus();
    else if (field === "stock_unit") unitRef.current?.focus();
    else scopeRef.current?.focus();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) {
      setFormError(words.offlineSaveBlocked);
      return;
    }
    const checked = validateAddPart(draft, perms);
    setErrors(checked.errors);
    if (checked.firstInvalid) {
      focusField(checked.firstInvalid);
      return;
    }
    setSaving(true);
    setFormError(null);
    const res = await api.createPart(siteId, {
      scope: draft.scope,
      name: draft.name.trim(),
      stock_unit: draft.stock_unit.trim(),
      ...(draft.manufacturer.trim()
        ? { manufacturer: draft.manufacturer.trim() }
        : {}),
      ...(draft.manufacturer_part_number.trim()
        ? { manufacturer_part_number: draft.manufacturer_part_number.trim() }
        : {}),
      ...(draft.description.trim()
        ? { description: draft.description.trim() }
        : {}),
    });
    setSaving(false);
    if (!res.ok) {
      if (
        res.error.error === "signed_out" ||
        res.error.error === "session_ended"
      ) {
        onSignedOut();
        return;
      }
      setFormError(mapAddPartFailure(res.error));
      return;
    }
    onSaved(res.value.part);
  };

  return (
    <dialog
      ref={ref}
      className="parts-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
    >
      <h2 id={titleId} className="hum-type-title-section">
        {words.addPartDialog.title}
      </h2>
      <form className="parts-form" onSubmit={handleSubmit} noValidate>
        <div className="parts-field">
          <label htmlFor="part-name">{words.addPartDialog.nameLabel}</label>
          <input
            ref={nameRef}
            id="part-name"
            type="text"
            value={draft.name}
            placeholder={words.addPartDialog.namePlaceholder}
            aria-invalid={Boolean(errors.name)}
            onChange={(e) => {
              setDraft((d) => ({ ...d, name: e.target.value }));
              if (errors.name)
                setErrors((prev) => ({ ...prev, name: undefined }));
            }}
          />
          {errors.name ? (
            <p className="parts-field-error" role="alert">
              {errors.name}
            </p>
          ) : null}
        </div>

        <div className="parts-field">
          <label htmlFor="part-unit">
            {words.addPartDialog.stockUnitLabel}
          </label>
          <input
            ref={unitRef}
            id="part-unit"
            type="text"
            value={draft.stock_unit}
            placeholder={words.addPartDialog.stockUnitPlaceholder}
            aria-invalid={Boolean(errors.stock_unit)}
            onChange={(e) => {
              setDraft((d) => ({ ...d, stock_unit: e.target.value }));
              if (errors.stock_unit)
                setErrors((prev) => ({ ...prev, stock_unit: undefined }));
            }}
          />
          {errors.stock_unit ? (
            <p className="parts-field-error" role="alert">
              {errors.stock_unit}
            </p>
          ) : null}
        </div>

        <div ref={scopeRef} className="parts-field">
          <RadioGroup
            label={words.addPartDialog.scopeLabel}
            aria-label={words.addPartDialog.scopeLabel}
            name="part-scope"
            value={draft.scope}
            onChange={(value) => {
              if (value === "local" || value === "shared")
                setDraft((d) => ({ ...d, scope: value }));
            }}
            isInvalid={Boolean(errors.scope)}
            errorMessage={errors.scope}
          >
            {perms.mayEditLocal ? (
              <Radio value="local">
                {words.scopeLocal} — {words.addPartDialog.scopeLocalHelp}
              </Radio>
            ) : null}
            {perms.mayEditShared ? (
              <Radio value="shared">
                {words.scopeShared} — {words.addPartDialog.scopeSharedHelp}
              </Radio>
            ) : null}
          </RadioGroup>
        </div>

        <div className="parts-field">
          <label htmlFor="part-mfg">
            {words.addPartDialog.manufacturerLabel}
          </label>
          <input
            id="part-mfg"
            type="text"
            value={draft.manufacturer}
            onChange={(e) =>
              setDraft((d) => ({ ...d, manufacturer: e.target.value }))
            }
          />
        </div>

        <div className="parts-field">
          <label htmlFor="part-mpn">{words.addPartDialog.mpnLabel}</label>
          <input
            id="part-mpn"
            type="text"
            value={draft.manufacturer_part_number}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                manufacturer_part_number: e.target.value,
              }))
            }
          />
        </div>

        <div className="parts-field">
          <label htmlFor="part-desc">
            {words.addPartDialog.descriptionLabel}
          </label>
          <textarea
            id="part-desc"
            rows={2}
            value={draft.description}
            onChange={(e) =>
              setDraft((d) => ({ ...d, description: e.target.value }))
            }
          />
        </div>

        {formError ? (
          <p className="parts-field-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="parts-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={onClose}
          >
            {words.addPartDialog.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={saving || !online}
          >
            {saving ? words.addPartDialog.saving : words.addPartDialog.submit}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function StockTargetsDialog({
  room,
  unit,
  targets,
  draft,
  online,
  save,
  onSaved,
  onSignedOut,
  onClose,
}: {
  room: string;
  unit: string;
  targets: StockTargets;
  draft?: StockTargetDraft;
  online: boolean;
  save: (
    input: StockTargets,
  ) => ReturnType<NonNullable<PartsApi["updateStockTargets"]>>;
  onSaved: (targets: StockTargets) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useModalDialog(ref);
  const [minimum, setMinimum] = useState(
    String(draft?.minimum ?? targets.minimum ?? ""),
  );
  const [maximum, setMaximum] = useState(
    String(draft?.maximum ?? targets.maximum ?? ""),
  );
  const [version] = useState(targets.version);
  const [error, setError] = useState<{
    field?: "minimum" | "maximum";
    text: string;
  }>();
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!online || savingNow.current) return;
    const input = stockTargetInput(minimum, maximum, version);
    if ("error" in input) {
      setError({ field: input.field, text: input.error });
      return;
    }
    savingNow.current = true;
    setSaving(true);
    setError(undefined);
    const result = await save(input.values);
    savingNow.current = false;
    setSaving(false);
    if (result.ok) {
      onSaved(result.value);
      return;
    }
    if (
      result.error.error === "session_ended" ||
      result.error.error === "signed_out"
    ) {
      onSignedOut();
      return;
    }
    setError({
      text:
        result.error.error === "version_changed"
          ? stockTargetWords.stale()
          : stockTargetWords.failed(),
    });
  };
  return (
    <dialog
      ref={ref}
      className="parts-dialog"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <h2 id={id} className="hum-type-title-section">
        {stockTargetWords.edit()}
      </h2>
      <p>
        {room} · {unit}
      </p>
      <form className="parts-form" onSubmit={submit}>
        {(
          [
            ["minimum", stockTargetWords.minimum(), minimum, setMinimum],
            ["maximum", stockTargetWords.maximum(), maximum, setMaximum],
          ] as const
        ).map(([key, label, value, set]) => (
          <div className="parts-field" key={key}>
            <label htmlFor={`${id}-${key}`}>{label}</label>
            <input
              id={`${id}-${key}`}
              value={value}
              inputMode="decimal"
              aria-invalid={error?.field === key}
              aria-describedby={
                error?.field === key ? `${id}-error` : undefined
              }
              onChange={(event) => set(event.target.value)}
            />
            {error?.field === key && (
              <p className="parts-field-error" id={`${id}-error`} role="alert">
                {error.text}
              </p>
            )}
          </div>
        ))}
        {error && !error.field && (
          <p className="parts-field-error" role="alert">
            {error.text}
          </p>
        )}
        <div className="parts-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={onClose}
          >
            {words.addPartDialog.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={saving || !online}
          >
            {saving ? stockTargetWords.saving() : stockTargetWords.save()}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function AddBinDialog({
  siteId,
  siteName,
  part,
  storerooms,
  api,
  online,
  onSaved,
  onSignedOut,
  onClose,
}: {
  siteId: string;
  siteName: string;
  part: PartSummary;
  storerooms: readonly StoreroomSummary[];
  api: PartsApi;
  online: boolean;
  onSaved: (part: PartSummary, binName: string) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const storeroomRef = useRef<HTMLSelectElement>(null);
  const newStoreroomRef = useRef<HTMLInputElement>(null);
  const binRef = useRef<HTMLSelectElement>(null);
  const newBinRef = useRef<HTMLInputElement>(null);
  useModalDialog(ref);

  const initialStoreroomId = storerooms[0]?.id ?? "__new__";
  const initialBins = storerooms[0]?.bins ?? [];
  const [draft, setDraft] = useState<AddBinDraft>({
    storeroomId: initialStoreroomId,
    newStoreroomName: "",
    binId: initialBins[0]?.id ?? "__new__",
    newBinName: "",
  });
  const [errors, setErrors] = useState<Partial<Record<AddBinField, string>>>(
    {},
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeStoreroom =
    storerooms.find((s) => s.id === draft.storeroomId) ?? null;

  const focusField = (field: AddBinField) => {
    if (field === "storeroom") storeroomRef.current?.focus();
    else if (field === "newStoreroomName") newStoreroomRef.current?.focus();
    else if (field === "bin") binRef.current?.focus();
    else newBinRef.current?.focus();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) {
      setFormError(words.offlineSaveBlocked);
      return;
    }
    const checked = validateAddBin(draft);
    setErrors(checked.errors);
    if (checked.firstInvalid) {
      focusField(checked.firstInvalid);
      return;
    }
    setSaving(true);
    setFormError(null);

    let storeroomId = draft.storeroomId;
    if (storeroomId === "__new__") {
      const created = await api.createStoreroom(siteId, {
        name: draft.newStoreroomName.trim(),
      });
      if (!created.ok) {
        setSaving(false);
        if (
          created.error.error === "signed_out" ||
          created.error.error === "session_ended"
        ) {
          onSignedOut();
          return;
        }
        setFormError(mapAddBinFailure(created.error));
        return;
      }
      storeroomId = created.value.storeroom.id;
    }

    let binId = draft.storeroomId === "__new__" ? "__new__" : draft.binId;
    let binName =
      activeStoreroom?.bins.find((b) => b.id === binId)?.name ??
      draft.newBinName.trim();
    if (binId === "__new__") {
      const createdBin = await api.createBin(siteId, storeroomId, {
        name: draft.newBinName.trim(),
      });
      if (!createdBin.ok) {
        setSaving(false);
        if (
          createdBin.error.error === "signed_out" ||
          createdBin.error.error === "session_ended"
        ) {
          onSignedOut();
          return;
        }
        setFormError(mapAddBinFailure(createdBin.error));
        return;
      }
      binId = createdBin.value.bin.id;
      binName = createdBin.value.bin.name;
    }

    const placed = await api.placePartInBin(siteId, part.id, binId);
    setSaving(false);
    if (!placed.ok) {
      if (
        placed.error.error === "signed_out" ||
        placed.error.error === "session_ended"
      ) {
        onSignedOut();
        return;
      }
      setFormError(mapAddBinFailure(placed.error));
      return;
    }
    onSaved(placed.value.part, binName);
  };

  return (
    <dialog
      ref={ref}
      className="parts-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
    >
      <h2 id={titleId} className="hum-type-title-section">
        {words.addBinDialog.title}
      </h2>
      <form className="parts-form" onSubmit={handleSubmit} noValidate>
        <div className="parts-field">
          <label htmlFor="bin-site">{words.addBinDialog.siteLabel}</label>
          <input id="bin-site" type="text" value={siteName} readOnly />
        </div>

        <div className="parts-field">
          <label htmlFor="bin-storeroom">
            {words.addBinDialog.storeroomLabel}
          </label>
          <select
            ref={storeroomRef}
            id="bin-storeroom"
            value={draft.storeroomId}
            aria-invalid={Boolean(errors.storeroom)}
            onChange={(e) => {
              const nextId = e.target.value;
              const nextRoom = storerooms.find((s) => s.id === nextId);
              setDraft((d) => ({
                ...d,
                storeroomId: nextId,
                binId:
                  nextId === "__new__"
                    ? "__new__"
                    : (nextRoom?.bins[0]?.id ?? "__new__"),
              }));
              setErrors({});
            }}
          >
            {storerooms.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="__new__">
              {words.addBinDialog.newStoreroomOption}
            </option>
          </select>
          {errors.storeroom ? (
            <p className="parts-field-error" role="alert">
              {errors.storeroom}
            </p>
          ) : null}
        </div>

        {draft.storeroomId === "__new__" ? (
          <div className="parts-field">
            <label htmlFor="bin-new-storeroom">
              {words.addBinDialog.newStoreroomNameLabel}
            </label>
            <input
              ref={newStoreroomRef}
              id="bin-new-storeroom"
              type="text"
              value={draft.newStoreroomName}
              placeholder={words.addBinDialog.newStoreroomPlaceholder}
              aria-invalid={Boolean(errors.newStoreroomName)}
              onChange={(e) => {
                setDraft((d) => ({ ...d, newStoreroomName: e.target.value }));
                if (errors.newStoreroomName)
                  setErrors((prev) => ({
                    ...prev,
                    newStoreroomName: undefined,
                  }));
              }}
            />
            {errors.newStoreroomName ? (
              <p className="parts-field-error" role="alert">
                {errors.newStoreroomName}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="parts-field">
            <label htmlFor="bin-select">{words.addBinDialog.binLabel}</label>
            <select
              ref={binRef}
              id="bin-select"
              value={draft.binId}
              aria-invalid={Boolean(errors.bin)}
              onChange={(e) => {
                setDraft((d) => ({ ...d, binId: e.target.value }));
                setErrors((prev) => ({ ...prev, bin: undefined }));
              }}
            >
              {(activeStoreroom?.bins ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              <option value="__new__">{words.addBinDialog.newBinOption}</option>
            </select>
            {errors.bin ? (
              <p className="parts-field-error" role="alert">
                {errors.bin}
              </p>
            ) : null}
          </div>
        )}

        {draft.storeroomId === "__new__" || draft.binId === "__new__" ? (
          <div className="parts-field">
            <label htmlFor="bin-new-name">
              {words.addBinDialog.newBinNameLabel}
            </label>
            <input
              ref={newBinRef}
              id="bin-new-name"
              type="text"
              value={draft.newBinName}
              placeholder={words.addBinDialog.newBinPlaceholder}
              aria-invalid={Boolean(errors.newBinName)}
              onChange={(e) => {
                setDraft((d) => ({ ...d, newBinName: e.target.value }));
                if (errors.newBinName)
                  setErrors((prev) => ({ ...prev, newBinName: undefined }));
              }}
            />
            {errors.newBinName ? (
              <p className="parts-field-error" role="alert">
                {errors.newBinName}
              </p>
            ) : null}
          </div>
        ) : null}

        {formError ? (
          <p className="parts-field-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="parts-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={onClose}
          >
            {words.addBinDialog.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={saving || !online}
          >
            {saving ? words.addBinDialog.saving : words.addBinDialog.submit}
          </button>
        </div>
      </form>
    </dialog>
  );
}
