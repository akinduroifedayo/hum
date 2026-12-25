import { t } from "@hum/i18n/mobile";
import {
  type DocumentDetail,
  type DocumentFile,
  type DocumentOwner,
  documentTextProblem,
  fileSizeText,
  MAX_DOCUMENT_NOTE,
  MAX_DOCUMENT_TITLE,
  mainPhotoMimeTypes,
  spokenText,
  titleFromFileName,
} from "@hum/session";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useEffect, useRef, useState } from "react";
import { Switch, View } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { Field } from "../auth/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { inSystemWindow } from "../shell/system-window.ts";
import { HumText, useShell } from "../shell/ui";
import { useFormChanged } from "../sites/leave-form.ts";
import { readPart } from "../work-orders/media-files.ts";
import type { DocumentsApi } from "./api.ts";
import {
  documentCopy as copy,
  type PickedDocument,
  prepareDocument,
  uploadDocument,
} from "./model.ts";
import {
  captureDocumentNoteStamp,
  type DocumentNoteStamp,
  noteRefusalReason,
  offlineNoteCopy,
  queueOfflineDocumentNote,
  replaceRefusedDocumentNote,
} from "./offline-notes.ts";
import { DocumentMeta, DocumentProblem, documentStyles } from "./ui";
import { workOrderDocumentsCopy as instructionCopy } from "./work-order-documents.ts";

type Target =
  | { kind: "new"; owner: DocumentOwner }
  | { kind: "version"; documentId: string };

function deletePick(uri: string | undefined) {
  if (!uri) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}

export function UploadDocumentForm({
  api,
  target,
  maxBytes,
  online,
  onChanged,
  onBusy,
  onSaved,
  imageOnly = false,
}: {
  api: DocumentsApi;
  target: Target;
  maxBytes: number;
  online: boolean;
  onChanged: (changed: boolean) => void;
  onBusy: (busy: boolean) => void;
  onSaved: (id: string, version: string) => void;
  imageOnly?: boolean;
}) {
  const { colors } = useShell();
  const selected = useRef<PickedDocument | null>(null);
  const prepared = useRef<Awaited<ReturnType<typeof prepareDocument>> | null>(
    null,
  );
  const live = useRef(false);
  const running = useRef(false);
  const [file, setFile] = useState<PickedDocument | null>(null);
  const [title, setTitle] = useState("");
  const [limit, setLimit] = useState(maxBytes);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [picking, setPicking] = useState(false);
  const [safety, setSafety] = useState(false);
  // Hum never answered this upload, so it may be saved already.
  const [unanswered, setUnanswered] = useState(false);
  useFormChanged(
    !unanswered && (file !== null || title !== "" || safety),
    onChanged,
  );
  const instruction =
    target.kind === "new" &&
    (target.owner.kind === "work_order" || target.owner.kind === "pm");
  const tooLarge = file !== null && file.size > limit;
  const sending = progress !== null;
  const hasTitle =
    target.kind === "version" ||
    documentTextProblem(title, MAX_DOCUMENT_TITLE) === null;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (!running.current) deletePick(selected.current?.uri);
    };
  }, []);

  async function pick() {
    setPicking(true);
    onBusy(true);
    try {
      const result = await inSystemWindow(() =>
        DocumentPicker.getDocumentAsync({
          copyToCacheDirectory: true,
          ...(imageOnly ? { type: [...mainPhotoMimeTypes] } : {}),
        }),
      );
      const asset = result.assets?.[0];
      if (!asset) return;
      if (!live.current) {
        deletePick(asset.uri);
        return;
      }
      const tuple: PickedDocument = {
        uri: asset.uri,
        name: asset.name,
        mime: asset.mimeType ?? "application/octet-stream",
        size: asset.size ?? new File(asset.uri).size,
        versionId: newDeviceId(),
      };
      deletePick(selected.current?.uri);
      selected.current = tuple;
      prepared.current = null;
      setFile(tuple);
      setUnanswered(false);
      setTitle((value) => value || titleFromFileName(asset.name));
      setError(
        tuple.size
          ? null
          : t("mobile.documents.DocumentForms.UploadDocumentForm.pick"),
      );
      setSubmitted(false);
    } catch {
      setError(t("mobile.documents.DocumentForms.UploadDocumentForm.pick.2"));
    } finally {
      if (live.current) {
        onBusy(false);
        setPicking(false);
      }
    }
  }

  async function upload() {
    if (!file?.size || tooLarge || !hasTitle || !online || running.current)
      return;
    running.current = true;
    onBusy(true);
    setProgress(0);
    setError(null);
    try {
      prepared.current ??= await prepareDocument(file, readPart);
      setSubmitted(true);
      const result = await uploadDocument(
        file,
        prepared.current,
        target.kind === "new"
          ? { ...target, title: title.trim(), safety: instruction && safety }
          : target,
        api,
        readPart,
        setProgress,
      );
      if (!live.current) return;
      setUnanswered(result.kind === "unreachable");
      if (result.kind === "ok") {
        onSaved(result.value.document_id, result.value.version_id);
      } else if (
        result.kind === "refused" &&
        result.error.error === "file_too_large"
      ) {
        setLimit(result.error.max_file_bytes ?? limit);
        setSubmitted(false);
        if (
          result.error.max_file_bytes === undefined ||
          result.error.max_file_bytes >= file.size
        )
          setError(copy.tooLarge(result.error.max_file_bytes ?? limit));
      } else {
        setError(
          result.kind === "refused" && result.error.error === "not_allowed"
            ? t("mobile.documents.DocumentForms.UploadDocumentForm.upload")
            : copy.uploadError,
        );
      }
    } catch {
      if (live.current) setError(copy.uploadError);
    } finally {
      running.current = false;
      if (live.current) {
        onBusy(false);
        setProgress(null);
      } else {
        deletePick(file.uri);
      }
    }
  }

  const canUpload =
    !!file?.size && hasTitle && !sending && !picking && !tooLarge && online;
  const percent =
    file && progress !== null ? Math.floor((progress / file.size) * 100) : null;
  return (
    <View style={documentStyles.stack}>
      <HumText type="body" color={colors.textSecondary}>
        {copy.limit(limit)}
      </HumText>
      {file ? (
        <View style={documentStyles.stack}>
          <HumText type="title-section" color={colors.textPrimary}>
            {file.name}
          </HumText>
          <DocumentMeta>{fileSizeText(file.size)}</DocumentMeta>
        </View>
      ) : null}
      <View style={documentStyles.actions}>
        <ActionButton
          tone="secondary"
          size="list"
          label={
            imageOnly
              ? file
                ? t("mobile.documents.DocumentForms.UploadDocumentForm.label")
                : t("mobile.documents.DocumentForms.UploadDocumentForm.label.2")
              : file
                ? t("mobile.documents.DocumentForms.UploadDocumentForm.label.3")
                : t("mobile.documents.DocumentForms.UploadDocumentForm.label.4")
          }
          onPress={pick}
          disabled={sending || picking}
        />
      </View>
      {target.kind === "new" ? (
        <Field
          label={t("mobile.documents.DocumentForms.UploadDocumentForm.label.5")}
          value={title}
          onChangeText={setTitle}
          maxLength={MAX_DOCUMENT_TITLE}
          editable={!sending && !submitted}
        />
      ) : null}
      {instruction ? (
        <View style={documentStyles.switchRow}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={documentStyles.fill}
          >
            {instructionCopy.safety}
          </HumText>
          <Switch
            accessibilityLabel={spokenText(instructionCopy.safety)}
            value={safety}
            disabled={sending || submitted}
            onValueChange={setSafety}
            {...switchLook(colors)}
          />
        </View>
      ) : null}
      {!online ? <DocumentProblem text={copy.connection} offline /> : null}
      {tooLarge ? <DocumentProblem text={copy.tooLarge(limit)} /> : null}
      {error ? (
        <DocumentProblem text={error} retry={canUpload ? upload : undefined} />
      ) : null}
      {percent !== null ? (
        <DocumentMeta
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
        >
          {percent === 0
            ? t("mobile.documents.DocumentForms.UploadDocumentForm")
            : t("mobile.documents.DocumentForms.UploadDocumentForm.2", {
                percent,
              })}
        </DocumentMeta>
      ) : !error || !canUpload ? (
        <ActionButton
          label={copy.upload}
          onPress={upload}
          disabled={!canUpload}
        />
      ) : null}
    </View>
  );
}

export function DocumentNoteForm({
  api,
  document,
  file,
  online,
  siteCode,
  authorName,
  initialNote = "",
  replacingNoteId,
  onChanged,
  onBusy,
  onSaved,
  onQueued,
  onBack,
}: {
  api: DocumentsApi;
  document: DocumentDetail;
  file: DocumentFile;
  online: boolean;
  siteCode?: string;
  authorName?: string;
  initialNote?: string;
  replacingNoteId?: string;
  onChanged: (changed: boolean) => void;
  onBusy: (busy: boolean) => void;
  onSaved: (answer: DocumentDetail) => void;
  onQueued?: () => void;
  onBack: () => void;
}) {
  const [note, setNote] = useState(initialNote);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pendingNote = useRef<{ id: string; stamp: DocumentNoteStamp } | null>(
    null,
  );
  // Hum never answered this note, so it may be saved already.
  const [unanswered, setUnanswered] = useState(false);
  useFormChanged(!unanswered && note !== initialNote, onChanged);
  const canQueueOffline = siteCode !== undefined;

  function changeNote(next: string) {
    pendingNote.current = null;
    setUnanswered(false);
    setNote(next);
  }

  async function saveLocally(
    noteId: string,
    trimmed: string,
    stamp: DocumentNoteStamp,
  ) {
    if (!siteCode) return false;
    const saved = replacingNoteId
      ? await replaceRefusedDocumentNote(replacingNoteId, trimmed, noteId)
      : await queueOfflineDocumentNote(
          {
            noteId,
            documentId: document.id,
            documentTitle: document.title,
            owner: document.owner,
            versionId: file.id,
            versionNumber: file.number,
            note: trimmed,
            siteCode,
            authorName: authorName ?? "",
          },
          stamp,
        );
    return saved !== null;
  }

  async function submit() {
    if (busy || documentTextProblem(note, MAX_DOCUMENT_NOTE)) return;
    if (!online && !canQueueOffline) return;
    const trimmed = note.trim();
    pendingNote.current ??= {
      id: newDeviceId(),
      stamp: captureDocumentNoteStamp(),
    };
    const { id: noteId, stamp } = pendingNote.current;
    setBusy(true);
    onBusy(true);
    setProblem(null);

    if (!online || replacingNoteId) {
      const queued = await saveLocally(noteId, trimmed, stamp).catch(
        () => false,
      );
      onBusy(false);
      setBusy(false);
      if (queued) onQueued?.();
      else setProblem(t("mobile.documents.noteStorageFailed"));
      return;
    }

    const answer = await api.note(document.id, file.id, trimmed, noteId, {
      ...stamp,
      siteCode,
    });
    if (answer.kind === "ok") {
      onBusy(false);
      setBusy(false);
      onSaved(answer.value);
      return;
    }
    if (answer.kind === "unreachable" && canQueueOffline) {
      const queued = await saveLocally(noteId, trimmed, stamp).catch(
        () => false,
      );
      onBusy(false);
      setBusy(false);
      if (queued) {
        onQueued?.();
        return;
      }
    }
    onBusy(false);
    setBusy(false);
    setUnanswered(answer.kind === "unreachable");
    if (answer.kind === "refused") {
      pendingNote.current = null;
      setProblem(
        answer.error.error === "not_allowed"
          ? t("mobile.documents.DocumentForms.DocumentNoteForm.submit")
          : noteRefusalReason(answer.error),
      );
    } else {
      setProblem(t("mobile.documents.DocumentForms.DocumentNoteForm.submit.2"));
    }
  }

  return (
    <View style={documentStyles.stack}>
      <Field
        label={t("mobile.documents.DocumentForms.DocumentNoteForm.label")}
        value={note}
        onChangeText={changeNote}
        maxLength={MAX_DOCUMENT_NOTE}
        multiline
        editable={!busy}
      />
      {!online ? (
        <DocumentProblem
          text={canQueueOffline ? offlineNoteCopy.hint : copy.connection}
          offline
        />
      ) : null}
      {problem ? <DocumentProblem text={problem} /> : null}
      <View style={documentStyles.actions}>
        <ActionButton
          tone="secondary"
          size="list"
          label={t("mobile.documents.DocumentForms.DocumentNoteForm.label.2")}
          onPress={onBack}
          disabled={busy}
        />
        <ActionButton
          label={
            busy
              ? t("mobile.documents.DocumentForms.DocumentNoteForm.label.3")
              : !online && canQueueOffline
                ? offlineNoteCopy.saveAction
                : t("mobile.documents.DocumentForms.DocumentNoteForm.label.4")
          }
          onPress={submit}
          disabled={(!online && !canQueueOffline) || busy || !note.trim()}
        />
      </View>
    </View>
  );
}
