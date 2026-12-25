import type { PartSummary } from "@hum/session";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import type { PartsApi, PartsResult } from "../parts-api.ts";
import { partsCopy as words } from "../parts-copy.ts";
import {
  isSessionEndedError,
  type LinkTargetKind,
  mapLinkPartFailure,
  validateLinkPart,
} from "../parts-fit-model.ts";
import { verifiedSiteTotals } from "../parts-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

export function LinkPartDialog({
  siteId,
  targetKind,
  targetName,
  alreadyLinkedIds,
  api,
  online,
  onSubmitLink,
  onSignedOut,
  onClose,
}: {
  siteId: string;
  targetKind: LinkTargetKind;
  targetName: string;
  alreadyLinkedIds: ReadonlySet<string>;
  api: PartsApi;
  online: boolean;
  onSubmitLink: (
    part: PartSummary,
    notes: string | null,
  ) => Promise<PartsResult<unknown>>;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly PartSummary[]>([]);
  const [searchState, setSearchState] = useState<
    "loading" | "ready" | "failed"
  >("loading");
  const [selected, setSelected] = useState<PartSummary | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const leaving = useLeaveAsk({
    dirty: selected !== null || note !== "",
    onClose,
  });

  useEffect(() => {
    let active = true;
    setSearchState("loading");
    void api.listParts(siteId, query).then((res) => {
      if (!active) return;
      if (!res.ok) {
        if (isSessionEndedError(res.error)) {
          onSignedOut();
          return;
        }
        setSearchState("failed");
        return;
      }
      setResults(res.value.parts);
      setSearchState("ready");
    });
    return () => {
      active = false;
    };
  }, [api, siteId, query, onSignedOut, attempt]);

  const handleChoose = (part: PartSummary) => {
    setSelected(part);
    if (targetKind === "asset_type" && part.scope !== "shared") {
      setError(words.fit.chooseSharedPart);
    } else if (alreadyLinkedIds.has(part.id)) {
      setError(words.fit.alreadyLinkedError);
    } else {
      setError(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const validationError = validateLinkPart(
      targetKind,
      selected,
      alreadyLinkedIds,
      online,
    );
    if (validationError || !selected) {
      setError(validationError ?? words.fit.choosePartRequired);
      searchInputRef.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    const trimmedNote = note.trim();
    const res = await onSubmitLink(
      selected,
      trimmedNote.length > 0 ? trimmedNote : null,
    );
    setSaving(false);
    if (!res.ok) {
      if (isSessionEndedError(res.error)) {
        onSignedOut();
        return;
      }
      setError(mapLinkPartFailure(res.error));
      return;
    }
    onClose();
  };

  const hasQuery = query.trim().length > 0;
  const dialogTitle =
    targetKind === "asset_type"
      ? words.fit.dialogTypeTitle(targetName)
      : words.fit.dialogAssetTitle(targetName);

  const clearSearch = () => {
    setQuery("");
    searchInputRef.current?.focus();
  };

  return (
    <>
      <Modal
        width={540}
        title={dialogTitle}
        intro={targetKind === "asset_type" ? words.fit.dialogTypeHint : ""}
        busy={saving}
        onClose={leaving.close}
        onSubmit={(e) => void handleSubmit(e)}
        body={
          <>
            <Row label={words.fit.searchLabel}>
              {(control) => (
                <div className="parts-fit-search-row">
                  <input
                    {...control}
                    ref={searchInputRef}
                    type="search"
                    className="hum-input at-input"
                    placeholder={words.fit.searchPlaceholder}
                    value={query}
                    disabled={saving}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {hasQuery ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      disabled={saving}
                      onClick={clearSearch}
                    >
                      {words.clearSearch}
                    </button>
                  ) : null}
                </div>
              )}
            </Row>
            <div className="parts-fit-picker-box">
              {searchState === "loading" ? (
                <output aria-busy="true" aria-label={words.fit.loading}>
                  {[0, 1, 2].map((idx) => (
                    <div key={idx} className="parts-skeleton-row">
                      <span className="parts-skeleton-bar parts-skeleton-bar--wide" />
                      <span className="parts-skeleton-bar parts-skeleton-bar--narrow" />
                    </div>
                  ))}
                </output>
              ) : searchState === "failed" ? (
                <div className="parts-fit-picker-empty" role="alert">
                  <p>{words.fit.searchFailed}</p>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={saving}
                    onClick={() => setAttempt((n) => n + 1)}
                  >
                    {words.tryAgain}
                  </button>
                </div>
              ) : results.length === 0 ? (
                <div className="parts-fit-picker-empty">
                  <p>
                    {hasQuery
                      ? words.fit.noMatches(query.trim())
                      : words.fit.emptyCatalogue}
                  </p>
                  {hasQuery ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={clearSearch}
                    >
                      {words.clearSearch}
                    </button>
                  ) : null}
                </div>
              ) : (
                <ul
                  className="parts-fit-picker-list"
                  aria-label={words.pageTitle}
                >
                  {results.map((part) => {
                    const isSelected = selected?.id === part.id;
                    const isLinked = alreadyLinkedIds.has(part.id);
                    const isLocalOnType =
                      targetKind === "asset_type" && part.scope !== "shared";
                    const totals = verifiedSiteTotals(part);
                    return (
                      <li key={part.id} className="parts-fit-picker-item">
                        <button
                          type="button"
                          className={`parts-fit-picker-btn${isSelected ? " is-selected" : ""}${isLocalOnType ? " is-local-disallowed" : ""}`}
                          aria-pressed={isSelected}
                          disabled={saving}
                          onClick={() => handleChoose(part)}
                        >
                          <span className="parts-fit-picker-main">
                            <span className="parts-fit-picker-name">
                              {isSelected ? (
                                <Icon id="check" size={16} />
                              ) : null}
                              {part.name}
                            </span>
                            <span className="parts-fit-picker-meta">
                              <span className="parts-fit-code hum-type-telemetry">
                                {part.code}
                              </span>
                              <span className="parts-scope-badge">
                                {part.scope === "shared"
                                  ? words.scopeShared
                                  : words.scopeLocal}
                              </span>
                              {isLinked ? (
                                <span className="parts-fit-linked-tag">
                                  {words.fit.alreadyLinkedBadge}
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <span className="parts-fit-picker-avail hum-type-telemetry">
                            {words.fit.availableLine(
                              totals.available,
                              part.stock_unit,
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <Row label={words.fit.noteLabel}>
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input at-input"
                  rows={3}
                  value={note}
                  disabled={saving}
                  placeholder={words.fit.notePlaceholder}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Row>
            {!online ? (
              <p className="parts-offline-banner" role="status">
                {words.fit.offlineEditBlocked}
              </p>
            ) : null}
            {error ? (
              <p className="hum-field-error" role="alert">
                {error}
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
            {online ? (
              <Primary
                busy={saving}
                online
                label={words.fit.submit}
                busyLabel={words.fit.saving}
              />
            ) : null}
          </>
        }
      />
      {leaving.question}
    </>
  );
}
