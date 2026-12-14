import {
  type AssetDocuments,
  newPmDraft,
  type PmDraft,
  type PmDraftList,
  type PmDraftView,
  pmDraftCreateBody,
  pmDraftNoneText,
  pmDraftReading,
  pmDraftReviewCopy,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  ChoiceField,
  Field,
  FieldGroup,
  Footnote,
  Note,
  TextButton,
} from "../../auth/ui";
import { useDocumentsAccess } from "../../documents/DocumentsEntry";
import { Icon } from "../../shell/icons";
import { Radio, SheetButton, SheetSection } from "../../shell/SiteSheet";
import { SkeletonBars } from "../../shell/states";
import { HumText, useShell } from "../../shell/ui";
import type { PmDetail } from "../api.ts";
import { pmCopy } from "../copy.ts";
import { PushedPage, usePad } from "../PmPages";
import type { PhonePms } from "../PmsScreen";
import { draftsCopy } from "./copy.ts";
import { DraftReview } from "./DraftReview";
import {
  createOutcome,
  type DraftDocument,
  type Drafting,
  type DraftSource,
  sourceBody,
  technicalDocuments,
} from "./model.ts";
import { AiChip, DraftCard, RowButton } from "./ui";

type Load<T> =
  | { kind: "loading" }
  | { kind: "ready"; value: T }
  | { kind: "failed" };

/**
 * `Draft with Hum` on New PM (#525): the row on the form, the source page it
 * pushes, and the review over the form once Hum answers. The form stays
 * mounted under all of it, so Stop, a failure, Reject or Back leave it as it
 * was, with whatever the person typed while Hum drafted.
 */
export function useDraftWithHum({
  data,
  form,
  enabled,
  onSaved,
  onGone,
}: {
  data: PhonePms;
  /** The New PM form as it is now. */
  form: PmDraft;
  /** New PM only: Edit PM has no `Draft with Hum`. */
  enabled: boolean;
  onSaved: (detail: PmDetail) => void;
  onGone: (message: string) => void;
}): { covers: boolean; entry: ReactNode; pages: ReactNode } {
  const { colors } = useShell();
  const access = useDocumentsAccess();
  const [list, setList] = useState<Load<PmDraftList>>({ kind: "loading" });
  const [documents, setDocuments] = useState<Load<AssetDocuments>>({
    kind: "loading",
  });
  const [choosing, setChoosing] = useState(false);
  const [source, setSource] = useState<DraftSource>(null);
  const [drafting, setDrafting] = useState<Drafting>({ kind: "idle" });
  const [review, setReview] = useState<PmDraftView | null>(null);
  const [aiOff, setAiOff] = useState(false);
  const running = useRef<AbortController | null>(null);
  const formNow = useRef(form);
  formNow.current = form;
  const { drafts, online, onLost } = data;
  const assetId = form.asset_id;

  useEffect(() => {
    if (!enabled || !online) return;
    let live = true;
    void drafts.list().then((answer) => {
      if (!live) return;
      if (answer.kind === "ok")
        return setList({ kind: "ready", value: answer.value });
      if (
        answer.kind === "refused" &&
        (answer.error.error === "signed_out" ||
          answer.error.error === "session_ended")
      )
        return onLost(answer.error.error);
      setList({ kind: "failed" });
    });
    return () => {
      live = false;
    };
  }, [enabled, online, drafts, onLost]);

  const documentsApi = access?.api;
  useEffect(() => {
    if (!choosing || !assetId || !online) return;
    if (!documentsApi) return setDocuments({ kind: "failed" });
    let live = true;
    setDocuments({ kind: "loading" });
    void documentsApi.asset(assetId).then((answer) => {
      if (live)
        setDocuments(
          answer.kind === "ok"
            ? { kind: "ready", value: answer.value }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [choosing, assetId, online, documentsApi]);

  // Leaving New PM while Hum drafts stops the call.
  useEffect(() => () => running.current?.abort(), []);

  const drafted = list.kind === "ready" ? list.value : null;
  const choices =
    documents.kind === "ready"
      ? technicalDocuments(documents.value, drafted)
      : null;

  const create = async (picked: DraftSource) => {
    const from = sourceBody(picked);
    if (!from || running.current) return;
    const chosen =
      picked?.kind === "document"
        ? choices?.find((d) => d.id === picked.id)
        : undefined;
    const controller = new AbortController();
    running.current = controller;
    setChoosing(false);
    setDrafting({
      kind: "drafting",
      title: chosen?.title ?? "",
      pages: chosen?.pages ?? null,
    });
    const now = formNow.current;
    const answer = await drafts.create(
      pmDraftCreateBody(now, from, newPmDraft(data.today, now.asset_id)),
      controller.signal,
    );
    if (running.current !== controller) return;
    running.current = null;
    const outcome = createOutcome(answer, controller.signal.aborted);
    switch (outcome.kind) {
      case "review":
        setDrafting({ kind: "idle" });
        setSource(null);
        return setReview(outcome.view);
      case "none":
        if (outcome.reason === "ai_off") {
          setAiOff(true);
          return setDrafting({ kind: "idle" });
        }
        return setDrafting({ kind: "none", reason: outcome.reason });
      case "failed":
        return setDrafting({ kind: "failed", message: outcome.message });
      case "idle":
        return setDrafting({ kind: "idle" });
      case "gone":
        return onGone(outcome.message);
      case "lost":
        return onLost(outcome.error);
    }
  };
  const stop = () => {
    running.current?.abort();
    running.current = null;
    setDrafting({ kind: "idle" });
  };
  const open = (next: DraftSource = source) => {
    setSource(next);
    setDrafting({ kind: "idle" });
    setChoosing(true);
  };

  const off = aiOff || drafted?.available === false;
  const entry = !enabled ? null : off ? (
    <HumText type="body" color={colors.textSecondary} style={styles.line}>
      {pmDraftNoneText("ai_off", data.siteName).body}
    </HumText>
  ) : (
    <EntryRow
      online={online}
      drafting={drafting}
      siteName={data.siteName}
      onOpen={() => open()}
      onStop={stop}
      onRetry={() => void create(source)}
      onWords={() => open({ kind: "words", text: "" })}
      onDismiss={() => setDrafting({ kind: "idle" })}
    />
  );

  const pages = !enabled ? null : review ? (
    <DraftReview
      data={data}
      initial={review}
      form={form}
      onClose={() => setReview(null)}
      onSaved={onSaved}
      onGone={onGone}
    />
  ) : choosing ? (
    <SourcePage
      online={online}
      assetPicked={assetId !== ""}
      documents={documents.kind === "ready" ? choices : documents.kind}
      source={source}
      onSource={setSource}
      onCreate={() => void create(source)}
      onClose={() => setChoosing(false)}
    />
  ) : null;

  return { covers: choosing || review !== null, entry, pages };
}

/** The row on New PM, and what it says while Hum drafts or when it can't. */
function EntryRow({
  online,
  drafting,
  siteName,
  onOpen,
  onStop,
  onRetry,
  onWords,
  onDismiss,
}: {
  online: boolean;
  drafting: Drafting;
  siteName: string;
  onOpen: () => void;
  onStop: () => void;
  onRetry: () => void;
  onWords: () => void;
  onDismiss: () => void;
}) {
  const { colors } = useShell();
  const copy = pmDraftReviewCopy;
  if (drafting.kind === "drafting")
    return (
      <DraftCard tinted>
        <View accessible accessibilityLiveRegion="polite" style={styles.text}>
          <AiChip label={copy.aiChip} />
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {copy.drafting}
          </HumText>
          {drafting.title ? (
            <HumText type="body" color={colors.textSecondary}>
              {pmDraftReading(drafting.title, drafting.pages)}
            </HumText>
          ) : null}
        </View>
        <View style={styles.buttons}>
          <RowButton label={copy.stopDrafting} onPress={onStop} />
        </View>
      </DraftCard>
    );
  if (drafting.kind === "failed")
    return (
      <Note
        tone="neutral"
        icon="alert"
        chip={copy.failedChip}
        title={copy.failedTitle}
        body={drafting.message ?? copy.failedBody}
        action={
          <View style={styles.actions}>
            {online ? (
              <TextButton
                align="start"
                label={copy.tryAgain}
                onPress={onRetry}
              />
            ) : null}
            <TextButton
              align="start"
              label={copy.dismiss}
              onPress={onDismiss}
            />
          </View>
        }
      />
    );
  if (drafting.kind === "none") {
    const none = pmDraftNoneText(drafting.reason, siteName);
    return (
      <Note
        tone="neutral"
        icon="info"
        title={none.title}
        body={none.body}
        action={
          <View style={styles.actions}>
            {none.offerWords && online ? (
              <TextButton
                align="start"
                label={copy.draftFromWords}
                onPress={onWords}
              />
            ) : null}
            <TextButton
              align="start"
              label={copy.dismiss}
              onPress={onDismiss}
            />
          </View>
        }
      />
    );
  }
  return (
    <FieldGroup>
      <ChoiceField
        label={copy.draftWithHum}
        value={online ? copy.entryHead : copy.offlineBody}
        stacked
        onPress={onOpen}
      />
    </FieldGroup>
  );
}

/**
 * The source choice, pushed over New PM: one of the asset's technical
 * documents, or the person's own words. Picking one clears the other.
 */
function SourcePage({
  online,
  assetPicked,
  documents,
  source,
  onSource,
  onCreate,
  onClose,
}: {
  online: boolean;
  assetPicked: boolean;
  documents: DraftDocument[] | null | "loading" | "failed";
  source: DraftSource;
  onSource: (source: DraftSource) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const pad = usePad();
  const copy = pmDraftReviewCopy;
  const words = source?.kind === "words" ? source.text : "";
  const ready = online && sourceBody(source) !== null;
  const list = Array.isArray(documents) ? documents : null;
  const say = (text: string) => (
    <View style={pad}>
      <HumText type="body" color={colors.textSecondary}>
        {text}
      </HumText>
    </View>
  );
  return (
    <PushedPage
      title={copy.draftWithHum}
      detail={copy.entryHead}
      back={{ label: pmCopy.newPm, onPress: onClose }}
    >
      {online ? null : (
        <View style={pad}>
          <Note
            tone="neutral"
            icon="no-connection"
            title={copy.offlineTitle}
            body={copy.offlineBody}
          />
        </View>
      )}
      {!assetPicked ? (
        <SheetSection title={copy.fromDocument} first>
          {say(copy.pickAsset)}
        </SheetSection>
      ) : documents === "loading" ? (
        <SkeletonBars shape="lines" label={draftsCopy.loadingDocuments} />
      ) : documents === "failed" ? (
        say(draftsCopy.documentsFailed)
      ) : list && list.length > 0 ? (
        <SheetSection title={copy.fromDocument} first radioGroup>
          {list.map((document) => {
            const chosen =
              source?.kind === "document" && source.id === document.id;
            return (
              <SheetButton
                key={document.id}
                label={document.title}
                detail={document.place}
                radio
                selected={chosen}
                chevron={false}
                trailing={
                  ios ? (
                    chosen ? (
                      <Icon name="check" size={22} color={colors.textPrimary} />
                    ) : null
                  ) : (
                    <Radio chosen={chosen} />
                  )
                }
                onPress={() => onSource({ kind: "document", id: document.id })}
              />
            );
          })}
        </SheetSection>
      ) : (
        <SheetSection title={copy.fromDocument} first>
          {say(copy.noDocuments)}
        </SheetSection>
      )}
      <View style={[styles.words, pad]}>
        <FieldGroup>
          <Field
            label={copy.fromWords}
            stacked
            wraps
            multiline
            value={words}
            placeholder={copy.wordsPlaceholder}
            autoCapitalize="sentences"
            onChangeText={(text) =>
              onSource(text === "" ? null : { kind: "words", text })
            }
          />
        </FieldGroup>
        <Footnote>{copy.entryFoot}</Footnote>
        <View style={styles.buttons}>
          <RowButton label={copy.cancel} onPress={onClose} />
          <RowButton
            label={copy.createDraft}
            leading={<AiChip label={copy.aiChip} />}
            disabled={!ready}
            onPress={onCreate}
          />
        </View>
      </View>
    </PushedPage>
  );
}

const styles = StyleSheet.create({
  line: { paddingVertical: spacing.sm },
  text: { gap: spacing.unit },
  strong: { fontWeight: "600" },
  actions: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg },
  buttons: { flexDirection: "row", gap: spacing.sm },
  words: { gap: spacing.lg, marginTop: spacing.lg },
});
