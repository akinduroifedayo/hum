import {
  languageOptions,
  MAX_RECORDING_KEEP_DAYS,
  type RecordingDraft,
  type RecordingKeep,
  recordingChanges,
  recordingDaysProblem,
  recordingDraftOf,
  recordingKeeps,
  type SiteLanguage,
  type SiteMediaSettings,
} from "@hum/session";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { keepArrowKeys, Radio, RadioGroup } from "@/radio.tsx";
import { aiCopy } from "../ai-copy.ts";
import { recordingSettingsDirty } from "../ai-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { SitesApi } from "../sites-api.ts";

const languages = languageOptions();

/**
 * Settings › AI's `Recording retention` and `Site language` rows (#165, AI
 * rule 9), for the Admin who opens the page. Both stay with AI off: voice
 * notes are kept under the retention rule either way. They save through
 * the sites API (`PATCH /api/sites/:id`).
 */
export function RecordingSettings({
  sitesApi,
  siteId,
  siteName,
  online,
  notify,
  onRefused,
  onSignedOut,
  onDirty,
}: {
  sitesApi: SitesApi;
  siteId: string;
  siteName: string;
  online: boolean;
  notify: (message: string, done?: boolean) => void;
  onRefused: () => void;
  onSignedOut: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const base = useId();
  const [saved, setSaved] = useState<SiteMediaSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<RecordingDraft | null>(null);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refuse = useCallback(
    (error: string) => {
      if (error === "signed_out" || error === "session_ended") onSignedOut();
      else if (error === "not_allowed" || error === "not_found") onRefused();
    },
    [onSignedOut, onRefused],
  );

  const read = useCallback(() => {
    setFailed(false);
    void sitesApi.list().then((result) => {
      if (!live.current) return;
      if (!result.ok) {
        refuse(result.error.error);
        setFailed(true);
        return;
      }
      const found = result.value.sites.find((s) => s.id === siteId);
      if (!found) return refuse("not_found");
      setSaved(found.media);
      setDraft((was) => was ?? recordingDraftOf(found.media));
    });
  }, [sitesApi, siteId, refuse]);
  useEffect(read, [read]);

  const built = saved && draft ? recordingChanges(draft, saved) : null;
  const dirty = recordingSettingsDirty(saved, draft);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const edit = (next: RecordingDraft) => {
    setDraft(next);
    setDaysError(null);
    setProblem(null);
  };

  const save = async () => {
    if (!built || saving) return;
    if (!built.ok) {
      setDaysError(built.days);
      return;
    }
    if (Object.keys(built.changes).length === 0) return;
    setSaving(true);
    const result = await sitesApi.edit(siteId, built.changes);
    if (!live.current) return;
    setSaving(false);
    if (result.ok) {
      setSaved(result.value.media);
      setDraft(recordingDraftOf(result.value.media));
      notify(aiCopy.recordingsSaved(siteName), true);
      return;
    }
    const { error } = result.error;
    if (
      error === "invalid_setting" &&
      "field" in result.error &&
      result.error.field === "recording_keep_days"
    ) {
      setDaysError(recordingDaysProblem());
      return;
    }
    refuse(error);
    setProblem(
      error === "no_connection" ? aiCopy.offlineBody : aiCopy.serverError,
    );
  };

  const disabled = !online || saving || !draft;
  const daysId = `${base}-days-kept`;
  const languageId = `${base}-language`;
  return (
    <section
      className="ai-section ai-overview"
      aria-labelledby={`${base}-heading`}
    >
      <h2 id={`${base}-heading`} className="ai-group">
        {aiCopy.recordings}
      </h2>
      {failed && !draft ? (
        <div className="ai-row">
          <span className="ai-row-text ai-muted">
            {aiCopy.recordingsFailed}
          </span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={read}
          >
            {aiCopy.tryAgain}
          </button>
        </div>
      ) : null}
      <fieldset className="ai-modes ai-retention">
        <legend
          id={`${base}-retention`}
          className="ai-row-text ai-retention-legend"
        >
          <span className="ai-row-label">{aiCopy.retention}</span>
          <span className="ai-row-detail">{aiCopy.retentionDetail}</span>
        </legend>
        <RadioGroup
          aria-labelledby={`${base}-retention`}
          name={`${base}-keep`}
          value={draft?.keep ?? null}
          onChange={(keep) =>
            draft && edit({ ...draft, keep: keep as RecordingKeep })
          }
          isDisabled={disabled}
          optionsClassName=""
        >
          {recordingKeeps.map((keep: RecordingKeep) => (
            <div key={keep} className="ai-mode">
              <div className="ai-row">
                <Radio
                  id={`${base}-${keep}`}
                  aria-labelledby={`${base}-${keep}-label`}
                  value={keep}
                />
                <label
                  id={`${base}-${keep}-label`}
                  className="ai-row-text"
                  htmlFor={`${base}-${keep}`}
                >
                  <span className="ai-row-label">{aiCopy.keep[keep]}</span>
                </label>
                {keep === "days" && draft?.keep === "days" ? (
                  <div className="ai-lane ai-days">
                    <label htmlFor={daysId} className="ai-muted">
                      {aiCopy.days}
                    </label>
                    <input
                      id={daysId}
                      type="text"
                      inputMode="numeric"
                      className="hum-input ai-days-input wo-mono"
                      value={draft.days}
                      disabled={disabled}
                      aria-invalid={daysError ? true : undefined}
                      aria-describedby={`${daysId}-help`}
                      onChange={(e) => edit({ ...draft, days: e.target.value })}
                      onKeyDown={keepArrowKeys}
                    />
                  </div>
                ) : null}
              </div>
              {keep === "days" && draft?.keep === "days" ? (
                <p
                  id={`${daysId}-help`}
                  className={daysError ? "hum-field-error" : "ai-muted"}
                >
                  {daysError ?? aiCopy.daysHelp(MAX_RECORDING_KEEP_DAYS)}
                </p>
              ) : null}
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      <div className="ai-row">
        <label className="ai-row-text" htmlFor={languageId}>
          <span className="ai-row-label">{aiCopy.language}</span>
          <span className="ai-row-detail" id={`${languageId}-help`}>
            {aiCopy.languageHelp}
          </span>
        </label>
        <div className="ai-lane">
          <div className="auth-input-wrap auth-chevron">
            <select
              id={languageId}
              className="hum-input auth-input has-trailing"
              value={draft?.language ?? "en"}
              disabled={disabled}
              aria-describedby={`${languageId}-help`}
              onChange={(e) =>
                draft &&
                edit({ ...draft, language: e.target.value as SiteLanguage })
              }
            >
              {languages.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
            <Icon id="chevron-down" size={14} />
          </div>
        </div>
      </div>
      {problem ? (
        <p className="hum-field-error ai-inline-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="ai-buttons ai-recordings-save">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={disabled || !dirty}
          aria-busy={saving ? true : undefined}
          onClick={() => void save()}
        >
          {saving ? aiCopy.saving : aiCopy.saveRecordings}
        </button>
      </div>
    </section>
  );
}
