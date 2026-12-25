import {
  type PartScope,
  type PartSummary,
  type StockTargetDraft,
  type StockTargets,
  type StoreroomSummary,
  stockTargetInput,
  stockTargetWords,
} from "@hum/session";
import { type FormEvent, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import type { PartsApi } from "../parts-api.ts";
import { partsCopy as words } from "../parts-copy.ts";
import {
  type AddBinDraft,
  type AddPartDraft,
  mapAddBinFailure,
  mapAddPartFailure,
  type PartsPermissions,
  validateAddBin,
  validateAddPart,
} from "../parts-model.ts";
import { FieldValue } from "../shell/FieldValue.tsx";
import { changed } from "../shell/field-check.ts";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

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
  const defaultScope: PartScope = perms.mayEditLocal ? "local" : "shared";
  const [start] = useState<AddPartDraft>({
    name: "",
    stock_unit: "",
    scope: defaultScope,
    manufacturer: "",
    manufacturer_part_number: "",
    description: "",
  });
  const [draft, setDraft] = useState(start);
  const check = useFieldCheck(validateAddPart(draft, perms).errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const leaving = useLeaveAsk({
    dirty: changed(draft, start),
    onClose,
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!online) {
      setFormError(words.offlineSaveBlocked);
      return;
    }
    check.askAll();
    if (validateAddPart(draft, perms).firstInvalid) return;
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

  const set = (change: Partial<AddPartDraft>) =>
    setDraft((was) => ({ ...was, ...change }));
  const errors = check.problems;

  return (
    <>
      <Modal
        width={480}
        title={words.addPartDialog.title}
        intro=""
        busy={saving}
        onClose={leaving.close}
        onSubmit={(e) => void handleSubmit(e)}
        body={
          <>
            <Row label={words.addPartDialog.nameLabel} error={errors.name}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  type="text"
                  value={draft.name}
                  disabled={saving}
                  placeholder={words.addPartDialog.namePlaceholder}
                  onChange={(e) => set({ name: e.target.value })}
                  onBlur={(e) => check.leave("name", e, draft.name)}
                />
              )}
            </Row>
            <Row
              label={words.addPartDialog.stockUnitLabel}
              error={errors.stock_unit}
            >
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  type="text"
                  value={draft.stock_unit}
                  disabled={saving}
                  placeholder={words.addPartDialog.stockUnitPlaceholder}
                  onChange={(e) => set({ stock_unit: e.target.value })}
                  onBlur={(e) => check.leave("stock_unit", e, draft.stock_unit)}
                />
              )}
            </Row>
            <RadioGroup
              label={words.addPartDialog.scopeLabel}
              aria-label={words.addPartDialog.scopeLabel}
              name="part-scope"
              value={draft.scope}
              isDisabled={saving}
              onChange={(value) => {
                if (value === "local" || value === "shared")
                  set({ scope: value });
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
            <Row label={words.addPartDialog.manufacturerLabel}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  type="text"
                  value={draft.manufacturer}
                  disabled={saving}
                  onChange={(e) => set({ manufacturer: e.target.value })}
                />
              )}
            </Row>
            <Row label={words.addPartDialog.mpnLabel}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  type="text"
                  value={draft.manufacturer_part_number}
                  disabled={saving}
                  onChange={(e) =>
                    set({ manufacturer_part_number: e.target.value })
                  }
                />
              )}
            </Row>
            <Row label={words.addPartDialog.descriptionLabel}>
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input at-input"
                  rows={3}
                  value={draft.description}
                  disabled={saving}
                  onChange={(e) => set({ description: e.target.value })}
                />
              )}
            </Row>
            {formError ? (
              <p className="hum-field-error" role="alert">
                {formError}
              </p>
            ) : null}
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={saving}
              label={words.addPartDialog.cancel}
              onClick={leaving.close}
            />
            <Primary
              busy={saving}
              online={online}
              label={words.addPartDialog.submit}
              busyLabel={words.addPartDialog.saving}
            />
          </>
        }
      />
      {leaving.question}
    </>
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
  const [start] = useState({
    minimum: String(draft?.minimum ?? targets.minimum ?? ""),
    maximum: String(draft?.maximum ?? targets.maximum ?? ""),
  });
  const [typed, setTyped] = useState(start);
  const [version] = useState(targets.version);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);
  const input = stockTargetInput(typed.minimum, typed.maximum, version);
  const check = useFieldCheck(
    "error" in input ? { [input.field]: input.error } : {},
  );
  const leaving = useLeaveAsk({ dirty: changed(typed, start), onClose });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!online || savingNow.current) return;
    check.askAll();
    if ("error" in input) return;
    savingNow.current = true;
    setSaving(true);
    setFailed(null);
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
    setFailed(
      result.error.error === "version_changed"
        ? stockTargetWords.stale()
        : stockTargetWords.failed(),
    );
  };
  return (
    <>
      <Modal
        width={480}
        title={stockTargetWords.edit()}
        intro={`${room} · ${unit}`}
        busy={saving}
        onClose={leaving.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            {(["minimum", "maximum"] as const).map((key) => (
              <Row
                key={key}
                label={stockTargetWords[key]()}
                error={check.problems[key]}
              >
                {(control) => (
                  <input
                    {...control}
                    className="hum-input at-input"
                    value={typed[key]}
                    inputMode="decimal"
                    disabled={saving}
                    onChange={(event) => {
                      const { value } = event.target;
                      setTyped((was) => ({ ...was, [key]: value }));
                    }}
                    onBlur={(event) => check.leave(key, event, typed[key])}
                  />
                )}
              </Row>
            ))}
            {failed ? (
              <p className="hum-field-error" role="alert">
                {failed}
              </p>
            ) : null}
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={saving}
              label={words.addPartDialog.cancel}
              onClick={leaving.close}
            />
            <Primary
              busy={saving}
              online={online}
              label={stockTargetWords.save()}
              busyLabel={stockTargetWords.saving()}
            />
          </>
        }
      />
      {leaving.question}
    </>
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
  const initialStoreroomId = storerooms[0]?.id ?? "__new__";
  const initialBins = storerooms[0]?.bins ?? [];
  const [start] = useState<AddBinDraft>({
    storeroomId: initialStoreroomId,
    newStoreroomName: "",
    binId: initialBins[0]?.id ?? "__new__",
    newBinName: "",
  });
  const [draft, setDraft] = useState(start);
  const check = useFieldCheck(validateAddBin(draft).errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeStoreroom =
    storerooms.find((s) => s.id === draft.storeroomId) ?? null;

  const leaving = useLeaveAsk({
    dirty: changed(draft, start),
    onClose,
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!online) {
      setFormError(words.offlineSaveBlocked);
      return;
    }
    check.askAll();
    if (validateAddBin(draft).firstInvalid) return;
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

  const set = (change: Partial<AddBinDraft>) =>
    setDraft((was) => ({ ...was, ...change }));
  const errors = check.problems;

  return (
    <>
      <Modal
        width={480}
        title={words.addBinDialog.title}
        intro=""
        busy={saving}
        onClose={leaving.close}
        onSubmit={(e) => void handleSubmit(e)}
        body={
          <>
            <FieldValue label={words.addBinDialog.siteLabel}>
              {siteName}
            </FieldValue>
            <Row
              label={words.addBinDialog.storeroomLabel}
              error={errors.storeroom}
            >
              {(control) => (
                <Select
                  {...control}
                  value={draft.storeroomId}
                  disabled={saving}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextRoom = storerooms.find((s) => s.id === nextId);
                    set({
                      storeroomId: nextId,
                      binId:
                        nextId === "__new__"
                          ? "__new__"
                          : (nextRoom?.bins[0]?.id ?? "__new__"),
                    });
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
                </Select>
              )}
            </Row>
            {draft.storeroomId === "__new__" ? (
              <Row
                label={words.addBinDialog.newStoreroomNameLabel}
                error={errors.newStoreroomName}
              >
                {(control) => (
                  <input
                    {...control}
                    className="hum-input at-input"
                    type="text"
                    value={draft.newStoreroomName}
                    disabled={saving}
                    placeholder={words.addBinDialog.newStoreroomPlaceholder}
                    onChange={(e) => set({ newStoreroomName: e.target.value })}
                    onBlur={(e) =>
                      check.leave("newStoreroomName", e, draft.newStoreroomName)
                    }
                  />
                )}
              </Row>
            ) : (
              <Row label={words.addBinDialog.binLabel} error={errors.bin}>
                {(control) => (
                  <Select
                    {...control}
                    value={draft.binId}
                    disabled={saving}
                    onChange={(e) => set({ binId: e.target.value })}
                  >
                    {(activeStoreroom?.bins ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                    <option value="__new__">
                      {words.addBinDialog.newBinOption}
                    </option>
                  </Select>
                )}
              </Row>
            )}
            {draft.storeroomId === "__new__" || draft.binId === "__new__" ? (
              <Row
                label={words.addBinDialog.newBinNameLabel}
                error={errors.newBinName}
              >
                {(control) => (
                  <input
                    {...control}
                    className="hum-input at-input"
                    type="text"
                    value={draft.newBinName}
                    disabled={saving}
                    placeholder={words.addBinDialog.newBinPlaceholder}
                    onChange={(e) => set({ newBinName: e.target.value })}
                    onBlur={(e) =>
                      check.leave("newBinName", e, draft.newBinName)
                    }
                  />
                )}
              </Row>
            ) : null}
            {formError ? (
              <p className="hum-field-error" role="alert">
                {formError}
              </p>
            ) : null}
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={saving}
              label={words.addBinDialog.cancel}
              onClick={leaving.close}
            />
            <Primary
              busy={saving}
              online={online}
              label={words.addBinDialog.submit}
              busyLabel={words.addBinDialog.saving}
            />
          </>
        }
      />
      {leaving.question}
    </>
  );
}
