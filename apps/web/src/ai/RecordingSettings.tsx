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
import { Select } from "@/select.tsx";
import { aiCopy } from "../ai-copy.ts";
import { recordingSettingsDirty } from "../ai-model.ts";
import { TryAgain } from "../shell/States.tsx";
import type { SitesApi } from "../sites-api.ts";

const languages = languageOptions();

/**
 * Settings › AI's `Recording retention` and `Site language` rows (#165, AI
 * rule 9), for the Admin who opens the page. Both stay with AI off: voice
 * notes are kept under the retention rule either way. They save through
 * the sites API (`PATCH /api/sites/:id`).
 */
export function useRecordingSettings({
  sitesApi,
  siteId,
  siteName,
  enabled,
  notify,
  onRefused,
  onSignedOut,
}: {
  sitesApi: SitesApi;
  siteId: string;
  siteName: string;
  /** False for a Manager, who can't read them. */
  enabled: boolean;
  notify: (message: string, done?: boolean) => void;
  onRefused: () => void;
  onSignedOut: () => void;
}) {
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

  const answers = useRef({ onRefused, onSignedOut });
  answers.current = { onRefused, onSignedOut };
  const refuse = useCallback((error: string) => {
    if (error === "signed_out" || error === "session_ended")
      answers.current.onSignedOut();
    else if (error === "not_allowed" || error === "not_found")
      answers.current.onRefused();
  }, []);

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
  useEffect(() => {
    if (enabled) read();
  }, [enabled, read]);

  const built = saved && draft ? recordingChanges(draft, saved) : null;
  const dirty = recordingSettingsDirty(saved, draft);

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

  const discard = () => {
    if (saved) edit(recordingDraftOf(saved));
  };
  return {
    draft,
    dirty,
    saving,
    failed: failed && !draft,
    daysError,
    problem,
    edit,
    save,
    discard,
    read,
  };
}

/** The panel. Its Save is the page's foot. */
export function RecordingSettings({
  recordings,
}: {
  recordings: ReturnType<typeof useRecordingSettings>;
}) {
  const base = useId();
  const { draft, daysError, edit } = recordings;
  const disabled = recordings.saving || !draft;
  const daysId = `${base}-days-kept`;
  const languageId = `${base}-language`;
  const days = useRef<HTMLInputElement>(null);
  // A refused save goes to the field it can't send.
  useEffect(() => {
    if (daysError) days.current?.focus();
  }, [daysError]);
  return (
    <section className="form-panel" aria-labelledby={`${base}-heading`}>
      <h2 id={`${base}-heading`}>{aiCopy.recordings}</h2>
      {recordings.failed ? (
        <div className="ai-row">
          <span className="ai-row-text ai-row-detail">
            {aiCopy.recordingsFailed}
          </span>
          <TryAgain onClick={recordings.read} />
        </div>
      ) : null}
      <div className="ai-row">
        <div className="ai-row-text" id={`${base}-retention`}>
          <span className="ai-row-label">{aiCopy.retention}</span>
          <span className="ai-row-detail">{aiCopy.retentionDetail}</span>
        </div>
        <RadioGroup
          className="ai-keep"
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
            <div key={keep}>
              <Radio value={keep}>{aiCopy.keep[keep]}</Radio>
              {keep === "days" && draft?.keep === "days" ? (
                <div className="hum-field ai-keep-days">
                  <label htmlFor={daysId} className="hum-label">
                    {aiCopy.days}
                  </label>
                  <input
                    ref={days}
                    id={daysId}
                    type="text"
                    inputMode="numeric"
                    className="hum-input"
                    value={draft.days}
                    disabled={disabled}
                    aria-invalid={daysError ? true : undefined}
                    aria-describedby={`${daysId}-help`}
                    onChange={(e) => edit({ ...draft, days: e.target.value })}
                    onKeyDown={keepArrowKeys}
                  />
                  <p
                    id={`${daysId}-help`}
                    className={daysError ? "hum-field-error" : "hum-field-help"}
                  >
                    {daysError ?? aiCopy.daysHelp(MAX_RECORDING_KEEP_DAYS)}
                  </p>
                </div>
              ) : null}
            </div>
          ))}
        </RadioGroup>
      </div>
      <div className="ai-row">
        <label className="ai-row-text" htmlFor={languageId}>
          <span className="ai-row-label">{aiCopy.language}</span>
          <span className="ai-row-detail" id={`${languageId}-help`}>
            {aiCopy.languageHelp}
          </span>
        </label>
        <div className="ai-lane is-field">
          <Select
            id={languageId}
            className="ai-language"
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
          </Select>
        </div>
      </div>
    </section>
  );
}
