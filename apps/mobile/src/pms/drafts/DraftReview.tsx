import {
  type DocumentFile,
  type PmDraft,
  type PmDraftKey,
  type PmDraftRow,
  type PmDraftView,
  pmDraftActionBody,
  pmDraftApproveBody,
  pmDraftApproving,
  pmDraftBanner,
  pmDraftCountLine,
  pmDraftPartRefusal,
  pmDraftReviewCopy,
  pmDraftSafety,
  pmDraftSaveField,
  pmDraftSections,
  pmDraftSourcePlate,
  pmDraftSubtitle,
  pmPartChoiceCopy,
  pmSaveBody,
  spokenText,
  unresolvedPmPartChoices,
  urgencies,
  urgencyLabels,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { FormSheet, OptionSheet, Tag } from "../../asset-types/ui";
import {
  Field,
  FieldGroup,
  Note,
  TextButton,
  useBackground,
} from "../../auth/ui";
import { useDocumentsAccess } from "../../documents/DocumentsEntry";
import { DocumentViewer } from "../../documents/DocumentViewer";
import { ActionButton } from "../../shell/action-button";
import { useBack } from "../../shell/back-handler.ts";
import { useBottomInset } from "../../shell/frame";
import { Icon } from "../../shell/icons";
import { barShowsTitle, largeTextScale } from "../../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../../shell/pinned-bar";
import { useSheetMotion } from "../../shell/sheet-motion";
import { LoadFailedNote, SkeletonBars } from "../../shell/states";
import { HumText, LargeTitle, useShell } from "../../shell/ui";
import { useLeaveForm } from "../../sites/leave-form.ts";
import { ScreenBar } from "../../sites/ui";
import type { PmDetail } from "../api.ts";
import { pmCopy } from "../copy.ts";
import { Layer, PushedPage, usePad } from "../PmPages";
import type { PhonePms } from "../PmsScreen";
import { reasonProblemText, switchReason } from "../state-controls.ts";
import { draftsCopy } from "./copy.ts";
import { DraftPartChoice } from "./DraftPartChoice";
import {
  actionName,
  approveOutcome,
  editedValue,
  type FieldEdit,
  fieldEdit,
  popPage,
  pushPage,
  type ReviewPage,
  type ReviewRefusal,
  refusedKey,
  reviewRefusal,
  toleranceOf,
} from "./model.ts";
import { AiMark, DraftCard, DraftValue, RowButton, SourceLink } from "./ui";

type Focus = { key: PmDraftKey; to: "button" | "error" } | null;

/**
 * `Draft to review` (#525): a page over New PM, which stays mounted with
 * whatever the person typed while Hum drafted. Each decision goes to the
 * server as it is made; approving saves the PM with the form's sub-type,
 * crew, start and tolerance beside Hum's fields.
 */
export function DraftReview({
  data,
  initial,
  form,
  onClose,
  onSaved,
  onGone,
}: {
  data: PhonePms;
  initial: PmDraftView;
  /** New PM as it is now. */
  form: PmDraft;
  /** Back to New PM as it was. */
  onClose: () => void;
  onSaved: (detail: PmDetail) => void;
  onGone: (message: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const background = useBackground();
  const bottomInset = useBottomInset();
  const [view, setView] = useState(initial);
  const [procedureId, setProcedureId] = useState(initial.procedure_id);
  const [pages, setPages] = useState<ReviewPage[]>([]);
  const [editing, setEditing] = useState<{
    key: PmDraftKey;
    edit: FieldEdit;
    /** What a save that Hum never answered sent. */
    sent?: FieldEdit;
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{
    key: PmDraftKey;
    message: string;
    invalidChoice?: number;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [focus, setFocus] = useState<Focus>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const buttons = useRef(new Map<PmDraftKey, HostInstance>());
  const errors = useRef(new Map<PmDraftKey, HostInstance>());
  const { online, drafts, me, onLost } = data;

  const linked = { ...view, procedure_id: procedureId };
  const sections = pmDraftSections(linked, { me, online });
  const rows = sections.flatMap((s) => s.rows);
  const banner = pmDraftBanner(view);
  const approving = pmDraftApproving(view);
  const unresolved = unresolvedPmPartChoices(view);
  const partMessage =
    unresolved.length > 0
      ? pmPartChoiceCopy.remaining(unresolved.length)
      : null;
  const filled = approving.filled && partMessage === null;
  const safety = pmDraftSafety(linked, data.timeZone);
  const open = view.state === "ready" && view.may_decide;
  const may = open && online;
  const titleInBar = !ios && barShowsTitle(platform, fontScale);

  useEffect(() => {
    if (!focus) return;
    const target = (focus.to === "button" ? buttons : errors).current.get(
      focus.key,
    );
    if (!target) return;
    const content = scroll.current?.getInnerViewRef();
    if (focus.to === "error" && content)
      target.measureLayout(content, (_x, y) =>
        scroll.current?.scrollTo({ y, animated: false }),
      );
    AccessibilityInfo.sendAccessibilityEvent(target, "focus");
  }, [focus]);

  const leaveReview = useLeaveForm(!busy && open, null);
  const leave = () => {
    if (!busy) leaveReview(onClose);
  };
  useBack(leave);

  const refuse = async (refusal: ReviewRefusal, key: PmDraftKey | null) => {
    switch (refusal.kind) {
      case "lost":
        return onLost(refusal.error);
      case "gone":
        return onGone(refusal.message);
      case "field": {
        const at = refusal.key ?? key;
        if (editing && (at === null || at === editing.key))
          return setEditError(refusal.message);
        if (at === null) return setNotice(refusal.message);
        setFieldError({ key: at, message: refusal.message });
        return setFocus({ key: at, to: "error" });
      }
      case "note": {
        setNotice(refusal.message);
        if (!refusal.reload) return;
        const fresh = await drafts.detail(view.id);
        if (fresh.kind === "ok") setView(fresh.value);
      }
    }
  };

  const refreshParts = async (key: PmDraftKey | null, stale: string | null) => {
    const fresh = await drafts.detail(view.id);
    if (fresh.kind === "ok") setView(fresh.value);
    const pending =
      fresh.kind === "ok" ? unresolvedPmPartChoices(fresh.value) : unresolved;
    const at = key ?? pending[0];
    const message = stale ?? pmPartChoiceCopy.remaining(pending.length);
    if (!at) return setNotice(message);
    setFieldError((was) => ({
      key: at,
      message,
      invalidChoice: stale
        ? (was?.key === at ? (was.invalidChoice ?? 0) : 0) + 1
        : undefined,
    }));
    setFocus({ key: at, to: "error" });
  };

  const decide = async (
    key: PmDraftKey,
    body: ReturnType<typeof pmDraftActionBody> & { value?: unknown },
  ) => {
    setBusy(true);
    setNotice(null);
    const answer = await drafts.decide(view.id, body);
    if (answer.kind !== "ok") {
      if (answer.kind === "unreachable" && editing)
        setEditing((was) => was && { ...was, sent: editing.edit });
      const stale =
        answer.kind === "refused" &&
        "problem" in answer.error &&
        pmDraftPartRefusal(answer.error);
      if (stale) await refreshParts(key, stale);
      else await refuse(reviewRefusal(answer, view), key);
      setBusy(false);
      return answer.kind;
    }
    setBusy(false);
    setFieldError(null);
    setView(answer.value);
    const counts = pmDraftCountLine(answer.value.counts);
    if (counts) AccessibilityInfo.announceForAccessibility(counts);
    setFocus({ key, to: "button" });
    return answer.kind;
  };

  const act = (row: PmDraftRow, action: "confirm" | "clear" | "undo") =>
    void decide(row.key, pmDraftActionBody(view, row.key, action));

  const save = async (key: PmDraftKey, edit: FieldEdit) => {
    const current = view.fields.find((f) => f.key === key)?.value ?? null;
    const result = pmDraftSaveField(view, key, editedValue(key, edit, current));
    if (result.kind === "unchanged") return setEditing(null);
    if (result.kind === "invalid") return setEditError(draftsCopy.invalid);
    if ((await decide(key, result.body)) === "ok") setEditing(null);
  };

  const startEdit = (row: PmDraftRow) => {
    setEditError(null);
    setEditing({ key: row.key, edit: fieldEdit(row.key, row.value) });
  };

  const approve = async () => {
    const first = unresolved[0] ?? approving.missing[0];
    const problem = partMessage ?? approving.missingLine;
    if (first && problem) {
      setFieldError({ key: first, message: problem });
      return setFocus({ key: first, to: "error" });
    }
    setBusy(true);
    setNotice(null);
    setFieldError(null);
    const answer = await drafts.approve(
      view.id,
      pmDraftApproveBody(linked, {
        sub_type_id: form.sub_type_id,
        default_crew_id: form.default_crew_id,
        start_on: form.start_on,
        ...toleranceOf(
          pmSaveBody(form, { editTolerance: data.may.editTolerance }),
        ),
      }),
    );
    if (answer.kind === "refused" && "problem" in answer.error) {
      const error = answer.error;
      const stale = pmDraftPartRefusal(error);
      if (error.error === "pm_draft_part_unlinked" || stale) {
        await refreshParts(
          error.field ? refusedKey(view, error.field, error.index) : null,
          stale,
        );
        setBusy(false);
        return;
      }
    }
    const outcome = approveOutcome(answer, view);
    if (outcome.kind === "saved") return onSaved(outcome.detail);
    await refuse(outcome.refusal, null);
    setBusy(false);
  };

  const push = (page: ReviewPage) => setPages((was) => pushPage(was, page));
  const pop = () => setPages(popPage);
  const top = pages.at(-1);
  const editRow = editing ? rows.find((r) => r.key === editing.key) : null;

  const renderRow = (row: PmDraftRow) => (
    <DraftRow
      key={row.key}
      row={row}
      error={fieldError?.key === row.key ? fieldError.message : null}
      busy={busy}
      partControl={
        row.key.startsWith("parts.") && row.value !== null ? (
          <DraftPartChoice
            key={JSON.stringify([
              data.siteId,
              row.value,
              view.part_matches?.[row.key],
              fieldError?.key === row.key
                ? fieldError.invalidChoice
                : undefined,
            ])}
            row={row}
            view={view}
            data={data}
            may={may}
            busy={busy}
            onConfirm={(value) =>
              decide(row.key, {
                revision: view.revision,
                field: row.key,
                decision: "edit",
                value,
              })
            }
          />
        ) : undefined
      }
      linkable={view.source.kind === "document"}
      buttonRef={(node) => {
        if (node) buttons.current.set(row.key, node);
        else buttons.current.delete(row.key);
      }}
      errorRef={(node) => {
        if (node) errors.current.set(row.key, node);
        else errors.current.delete(row.key);
      }}
      onAct={(action) =>
        action === "edit" ? startEdit(row) : act(row, action)
      }
      onEdit={() => startEdit(row)}
      onSource={() => push({ kind: "source", key: row.key })}
    />
  );

  const foot = open ? (
    <PinnedActionBar>
      <View accessible style={styles.text}>
        <HumText type="body" color={colors.textSecondary}>
          {partMessage ?? approving.line}
        </HumText>
        {!partMessage && approving.missingLine ? (
          <HumText type="body" color={colors.textSecondary}>
            {approving.missingLine}
          </HumText>
        ) : null}
      </View>
      <View style={styles.buttons}>
        <RowButton
          label={pmDraftReviewCopy.reject}
          disabled={!may || busy}
          onPress={() => setRejecting(true)}
        />
      </View>
      <View style={styles.buttons}>
        <RowButton
          label={pmDraftReviewCopy.approve}
          filled={filled}
          leading={
            <Icon
              name="check"
              size={18}
              color={filled ? colors.ctaPrimaryFg : colors.textPrimary}
            />
          }
          disabled={!may || busy}
          onPress={() => void approve()}
        />
      </View>
    </PinnedActionBar>
  ) : null;

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={leave}
      style={[StyleSheet.absoluteFill, { backgroundColor: background }]}
    >
      <Layer covered={top !== undefined}>
        <ScreenBar
          kind="screen"
          title={titleInBar ? pmDraftReviewCopy.reviewTitleShort : null}
          back={{
            label: pmDraftReviewCopy.backToForm,
            disabled: busy,
            onPress: leave,
          }}
        />
        <PinnedBarScope bar={foot}>
          {(clearance) => (
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.body,
                {
                  paddingBottom: (clearance ?? bottomInset) + spacing["3xl"],
                },
              ]}
            >
              <View style={styles.text}>
                {titleInBar ? null : (
                  <LargeTitle
                    kind="record"
                    text={pmDraftReviewCopy.reviewTitleShort}
                  />
                )}
                <HumText type="body" color={colors.textSecondary}>
                  {pmDraftSubtitle(view, true)}
                </HumText>
              </View>
              {open && !online ? (
                <Note
                  tone="neutral"
                  icon="no-connection"
                  title={pmDraftReviewCopy.offlineTitle}
                  body={pmDraftReviewCopy.offlineBody}
                />
              ) : null}
              {view.may_decide ? null : (
                <Note tone="neutral" icon="info" body={draftsCopy.readOnly} />
              )}
              {notice ? <Note tone="amber" icon="alert" body={notice} /> : null}
              <DraftCard>
                <View accessible style={styles.text}>
                  <AiMark label={banner.chip} />
                  <HumText
                    type="title-section"
                    color={colors.textPrimary}
                    accessibilityRole="header"
                  >
                    {banner.titleShort}
                  </HumText>
                  <HumText type="body" color={colors.textSecondary}>
                    {banner.body}
                  </HumText>
                  {banner.counts ? (
                    <HumText type="body" color={colors.textSecondary}>
                      {banner.counts}
                    </HumText>
                  ) : null}
                </View>
              </DraftCard>
              {sections.map((section) => (
                <View key={section.id} style={styles.section}>
                  <SectionHead
                    title={section.title}
                    count={section.count}
                    note={section.note}
                  />
                  {section.rows.map(renderRow)}
                  {section.id === "schedule" ? (
                    <SafetyBlock
                      safety={safety}
                      may={may}
                      busy={busy}
                      choices={view.procedures.length}
                      onOpen={(documentId) =>
                        push({ kind: "procedure", documentId })
                      }
                      onRemove={() => setProcedureId(null)}
                      onPick={() => setPicking(true)}
                    />
                  ) : null}
                </View>
              ))}
            </ScrollView>
          )}
        </PinnedBarScope>
      </Layer>
      {pages.map((page, i) => (
        <Layer key={`${i}:${page.kind}`} covered={i < pages.length - 1}>
          {page.kind === "source" ? (
            <SourcePage
              view={view}
              me={me}
              at={page.key}
              onOpen={() => push({ kind: "document", key: page.key })}
              onBack={pop}
            />
          ) : (
            <DocumentPage
              online={online}
              target={documentOf(view, page)}
              onBack={pop}
            />
          )}
        </Layer>
      ))}
      {editing && editRow && editing.edit.kind === "mode" ? (
        <OptionSheet
          title={editRow.label}
          options={[
            { id: "fixed", label: pmCopy.fixed, detail: pmCopy.fixedLine },
            {
              id: "floating",
              label: pmCopy.floating,
              detail: pmCopy.floatingLine,
            },
          ]}
          selected={editing.edit.value}
          onPick={(id) =>
            void save(editing.key, {
              kind: "mode",
              value: id === "floating" ? "floating" : "fixed",
            })
          }
          onClose={() => setEditing(null)}
        />
      ) : editing && editRow && editing.edit.kind === "urgency" ? (
        <OptionSheet
          title={editRow.label}
          options={urgencies.map((u) => ({ id: u, label: urgencyLabels[u] }))}
          selected={editing.edit.value}
          onPick={(id) => {
            const value = urgencies.find((u) => u === id);
            if (value) void save(editing.key, { kind: "urgency", value });
          }}
          onClose={() => setEditing(null)}
        />
      ) : editing && editRow ? (
        <EditSheet
          row={editRow}
          edit={editing.edit}
          sent={editing.sent}
          error={editError}
          busy={busy}
          onChange={(edit) => {
            setEditError(null);
            setEditing({ ...editing, edit });
          }}
          onSave={() => void save(editing.key, editing.edit)}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {picking ? (
        <OptionSheet
          title={pmDraftReviewCopy.pickAnother}
          options={view.procedures.map((p) => ({
            id: p.document_id,
            label: p.title,
            detail:
              pmDraftSafety(
                { ...view, procedure_id: p.document_id },
                data.timeZone,
              ).version ?? undefined,
          }))}
          {...(procedureId !== null && { selected: procedureId })}
          onPick={(id) => {
            setProcedureId(id);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
      {rejecting ? (
        <RejectSheet
          online={online}
          onReject={async (reason) => {
            const answer = await drafts.reject(view.id, {
              revision: view.revision,
              reason,
            });
            if (answer.kind === "ok") return onClose();
            setRejecting(false);
            await refuse(reviewRefusal(answer, view), null);
          }}
          onClose={() => setRejecting(false)}
        />
      ) : null}
    </View>
  );
}

function documentOf(
  view: PmDraftView,
  page: Exclude<ReviewPage, { kind: "source" }>,
): { documentId: string; versionId: string | null } | null {
  if (page.kind === "procedure") {
    const procedure = view.procedures.find(
      (p) => p.document_id === page.documentId,
    );
    return {
      documentId: page.documentId,
      versionId: procedure?.version_id ?? null,
    };
  }
  return view.source.kind === "document" && view.source.document_id
    ? {
        documentId: view.source.document_id,
        versionId: view.source.version_id,
      }
    : null;
}

function SectionHead({
  title,
  count,
  note,
}: {
  title: string;
  count?: number;
  note?: string | null;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.text}>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {count === undefined
          ? title
          : `${title} · ${count.toLocaleString("en-US")}`}
      </HumText>
      {note ? (
        <HumText type="body" color={colors.textSecondary}>
          {note}
        </HumText>
      ) : null}
    </View>
  );
}

/** One field of the draft, as its state in DESIGN.md's table shows it. */
function DraftRow({
  row,
  partControl,
  error,
  busy,
  linkable,
  buttonRef,
  errorRef,
  onAct,
  onEdit,
  onSource,
}: {
  row: PmDraftRow;
  partControl?: ReactNode;
  error: string | null;
  busy: boolean;
  /** The source is a document, so a page link opens its text. */
  linkable: boolean;
  buttonRef: (node: HostInstance | null) => void;
  errorRef: (node: HostInstance | null) => void;
  onAct: (action: "confirm" | "edit" | "clear" | "undo") => void;
  onEdit: () => void;
  onSource: () => void;
}) {
  const { colors, fontScale } = useShell();
  const stacked = fontScale >= largeTextScale;
  const copy = pmDraftReviewCopy;
  const actions = partControl
    ? (["clear", "undo"] as const).filter(
        (action) =>
          row.actions.includes(action) || (action === "clear" && row.editable),
      )
    : row.actions;
  const look =
    row.state === "cleared"
      ? "struck"
      : row.state !== "ai" && row.shown === null
        ? "empty"
        : "plain";
  const text =
    row.state === "cleared"
      ? row.drafted
      : (row.shown ??
        (row.state === "no_support" ? row.hint : copy.noSupportHint));
  const spoken =
    row.state === "ai"
      ? `${row.accessibleName}, ${text}`
      : `${row.label}, ${text}`;
  const link = row.source;
  return (
    <DraftCard>
      <View style={stacked ? styles.headStack : styles.head}>
        <HumText
          type="body"
          color={colors.textPrimary}
          style={stacked ? styles.labelStack : styles.label}
        >
          {row.label}
        </HumText>
        {row.state === "ai" ? <AiMark label={copy.aiChip} /> : null}
        {row.state === "no_support" && row.decidedBy === null ? (
          <Tag label={copy.noSupportChip} />
        ) : null}
      </View>
      {partControl ?? (
        <DraftValue
          text={text}
          look={look}
          spoken={spoken}
          {...(row.editable && !busy && { onPress: onEdit })}
        />
      )}
      {link ? (
        <SourceLink
          text={link.text}
          {...(linkable && link.page !== null && { onPress: onSource })}
        />
      ) : null}
      {row.why ? (
        <HumText type="body" color={colors.textSecondary}>
          {row.why}
        </HumText>
      ) : null}
      {row.note ? (
        <HumText type="body" color={colors.textSecondary}>
          {row.note}
        </HumText>
      ) : null}
      {error ? (
        <HumText
          ref={errorRef}
          type="body"
          color={colors.redlineText}
          accessibilityLiveRegion="polite"
        >
          {error}
        </HumText>
      ) : null}
      {actions.length > 0 ? (
        <View style={styles.buttons}>
          {actions.map((action, i) => (
            <RowButton
              key={action}
              {...(i === 0 && { ref: buttonRef })}
              label={copy[action]}
              spoken={actionName(action, row.label)}
              disabled={busy}
              onPress={() => onAct(action)}
            />
          ))}
        </View>
      ) : null}
    </DraftCard>
  );
}

/**
 * The linked safety procedure, never drafted and never edited by Hum: open
 * it, remove the link, or pick another approved one.
 */
function SafetyBlock({
  safety,
  may,
  busy,
  choices,
  onOpen,
  onRemove,
  onPick,
}: {
  safety: ReturnType<typeof pmDraftSafety>;
  may: boolean;
  busy: boolean;
  /** Approved procedures there are to pick from. */
  choices: number;
  onOpen: (documentId: string) => void;
  onRemove: () => void;
  onPick: () => void;
}) {
  const { colors, fontScale } = useShell();
  const stacked = fontScale >= largeTextScale;
  const copy = pmDraftReviewCopy;
  const { procedure } = safety;
  const others = choices - (procedure ? 1 : 0);
  return (
    <View style={styles.section}>
      <SectionHead title={copy.safety} />
      <DraftCard>
        <View style={stacked ? styles.headStack : styles.head}>
          <View
            style={[styles.head, stacked ? styles.titleStack : styles.title]}
          >
            <Icon name="lock" size={18} color={colors.textSecondary} />
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.label}
            >
              {procedure ? procedure.title : copy.safety}
            </HumText>
          </View>
          <Tag label={copy.notDrafted} />
        </View>
        {safety.version ? (
          <HumText type="body" color={colors.textSecondary}>
            {safety.version}
          </HumText>
        ) : null}
        <HumText type="body" color={colors.textSecondary}>
          {safety.note}
        </HumText>
        {procedure ? (
          <View style={styles.buttons}>
            <RowButton
              label={copy.openProcedure}
              onPress={() => onOpen(procedure.document_id)}
            />
          </View>
        ) : null}
        {may && (procedure || others > 0) ? (
          <View style={styles.buttons}>
            {procedure ? (
              <RowButton
                label={copy.removeLink}
                disabled={busy}
                onPress={onRemove}
              />
            ) : null}
            {others > 0 ? (
              <RowButton
                label={copy.pickAnother}
                disabled={busy}
                onPress={onPick}
              />
            ) : null}
          </View>
        ) : null}
      </DraftCard>
    </View>
  );
}

/** A text, number or part field opened for typing. */
function EditSheet({
  row,
  edit,
  sent,
  error,
  busy,
  onChange,
  onSave,
  onClose,
}: {
  row: PmDraftRow;
  edit: FieldEdit;
  sent?: FieldEdit;
  error: string | null;
  busy: boolean;
  onChange: (edit: FieldEdit) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const [editAtOpen] = useState(edit);
  const leaveForm = useLeaveForm(
    JSON.stringify(edit) !== JSON.stringify(editAtOpen) &&
      JSON.stringify(edit) !== JSON.stringify(sent),
    row.label,
  );
  const close = () => leaveForm(onClose);
  const numeric = row.key === "interval_days" || row.key === "lead_days";
  return (
    <FormSheet
      title={row.label}
      confirm={{
        label: draftsCopy.save,
        disabled: busy,
        busy,
        onPress: onSave,
      }}
      onClose={busy ? () => {} : close}
    >
      <FieldGroup>
        {edit.kind === "part" ? (
          <>
            <Field
              label={pmCopy.partName}
              value={edit.name}
              onChangeText={(name) => onChange({ ...edit, name })}
              autoCapitalize="sentences"
              autoFocus
            />
            <Field
              label={pmCopy.quantity}
              value={edit.quantity}
              onChangeText={(quantity) => onChange({ ...edit, quantity })}
              keyboardType="decimal-pad"
              {...(error !== null && { error })}
            />
          </>
        ) : edit.kind === "text" ? (
          <Field
            label={row.label}
            value={edit.text}
            onChangeText={(text) => onChange({ kind: "text", text })}
            autoFocus
            {...(numeric
              ? { keyboardType: "number-pad" as const }
              : row.key === "estimated_hours"
                ? { keyboardType: "decimal-pad" as const }
                : { autoCapitalize: "sentences" as const, multiline: true })}
            {...(error !== null && { error })}
          />
        ) : null}
      </FieldGroup>
    </FormSheet>
  );
}

function RejectSheet({
  online,
  onReject,
  onClose,
}: {
  online: boolean;
  onReject: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const copy = pmDraftReviewCopy;
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const leaveForm = useLeaveForm(reason !== "", null);
  const motion = useSheetMotion();
  const close = () => leaveForm(() => motion.leave(onClose));
  const confirm = async () => {
    const typed = switchReason(reason);
    if (!typed.ok) return setProblem(reasonProblemText(typed.problem));
    setBusy(true);
    await onReject(typed.reason);
    setBusy(false);
  };
  return (
    <FormSheet
      title={copy.rejectTitle}
      bottom={motion}
      footer={
        <>
          <ActionButton
            label={copy.reject}
            tone="destructive"
            busy={busy}
            disabled={!online || reason.trim() === ""}
            onPress={() => void confirm()}
          />
          <TextButton
            label={copy.keepReviewing}
            align="stretch"
            disabled={busy}
            onPress={close}
          />
        </>
      }
      onClose={busy ? () => {} : close}
    >
      <View style={styles.sheet}>
        <HumText type="body" color={colors.textSecondary}>
          {copy.rejectBody}
        </HumText>
        <FieldGroup>
          <Field
            label={copy.rejectReason}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setProblem(null);
            }}
            editable={!busy}
            multiline
            autoFocus
            {...(problem !== null && { error: problem })}
          />
        </FieldGroup>
        {online ? null : (
          <Note tone="neutral" icon="no-connection" body={copy.offlineBody} />
        )}
      </View>
    </FormSheet>
  );
}

/**
 * The cited page pushed over the review, with Hum's quote marked. Back
 * returns to the field, where the review kept its place.
 */
function SourcePage({
  view,
  me,
  at,
  onOpen,
  onBack,
}: {
  view: PmDraftView;
  me: string;
  at: PmDraftKey;
  onOpen: () => void;
  onBack: () => void;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const plate = pmDraftSourcePlate(view, at, me);
  const announce = plate?.announce;
  useEffect(() => {
    if (announce) AccessibilityInfo.announceForAccessibility(announce);
  }, [announce]);
  const marked = plate?.marked;
  const canOpen =
    view.source.kind === "document" && view.source.document_id !== null;
  return (
    <PushedPage
      title={plate?.title ?? ""}
      {...(plate && { detail: plate.context })}
      back={{ label: pmDraftReviewCopy.backToReview, onPress: onBack }}
    >
      <View style={[styles.page, pad]}>
        {plate?.pageOf ? (
          <HumText type="meta" tabular color={colors.textSecondary}>
            {plate.pageOf}
          </HumText>
        ) : null}
        {marked ? (
          <HumText
            type="body"
            color={colors.textPrimary}
            accessibilityLabel={spokenText(
              [
                marked.before,
                draftsCopy.marked(marked.quote),
                marked.after,
              ].join(" "),
            )}
          >
            {marked.before}
            <HumText
              type="body"
              color={colors.textPrimary}
              style={{ backgroundColor: colors.focusBg }}
            >
              {marked.quote}
            </HumText>
            {marked.after}
          </HumText>
        ) : plate?.text ? (
          <HumText type="body" color={colors.textPrimary}>
            {plate.text}
          </HumText>
        ) : (
          <HumText type="body" color={colors.textSecondary}>
            {draftsCopy.noPageText}
          </HumText>
        )}
        {canOpen ? (
          <View style={styles.buttons}>
            <RowButton
              label={pmDraftReviewCopy.openDocument}
              onPress={onOpen}
            />
          </View>
        ) : null}
      </View>
    </PushedPage>
  );
}

/** A document opened from the review: the cited manual or the linked procedure. */
function DocumentPage({
  online,
  target,
  onBack,
}: {
  online: boolean;
  target: { documentId: string; versionId: string | null } | null;
  onBack: () => void;
}) {
  const access = useDocumentsAccess();
  const pad = usePad();
  const [file, setFile] = useState<
    { title: string; file: DocumentFile } | "loading" | "failed"
  >("loading");
  const [attempt, setAttempt] = useState(0);
  const api = access?.api;
  const documentId = target?.documentId;
  const versionId = target?.versionId ?? null;
  useEffect(() => {
    void attempt;
    if (!api || !documentId) return setFile("failed");
    let live = true;
    setFile("loading");
    void api.detail(documentId).then((answer) => {
      if (!live) return;
      const version =
        answer.kind === "ok"
          ? (answer.value.versions.find((v) => v.id === versionId) ??
            answer.value.versions[0])
          : undefined;
      setFile(
        answer.kind === "ok" && version
          ? { title: answer.value.title, file: version }
          : "failed",
      );
    });
    return () => {
      live = false;
    };
  }, [api, documentId, versionId, attempt]);
  const title = typeof file === "object" ? file.title : "";
  return (
    <PushedPage
      title={title}
      back={{ label: pmDraftReviewCopy.backToReview, onPress: onBack }}
    >
      <View style={[styles.viewer, pad]}>
        {file === "loading" ? (
          <SkeletonBars shape="document" label={draftsCopy.loadingDocument} />
        ) : file === "failed" || !api ? (
          <LoadFailedNote
            title={pmCopy.loadFailedTitle}
            body={pmCopy.loadFailedBody}
            action={{
              label: pmDraftReviewCopy.tryAgain,
              onPress: () => setAttempt((n) => n + 1),
            }}
          />
        ) : (
          <DocumentViewer
            key={file.file.id}
            api={api}
            online={online}
            file={file.file}
          />
        )}
      </View>
    </PushedPage>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  text: { gap: spacing.unit },
  section: { gap: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  label: { flex: 1, fontWeight: "600" },
  // At large text the badge goes under the name, which then has the whole width.
  headStack: { alignItems: "flex-start", gap: spacing.unit },
  labelStack: { fontWeight: "600" },
  title: { flex: 1 },
  titleStack: { alignSelf: "stretch" },
  buttons: { flexDirection: "row", gap: spacing.sm },
  sheet: { gap: spacing.lg },
  page: { gap: spacing.lg },
  viewer: { gap: spacing.lg },
});
