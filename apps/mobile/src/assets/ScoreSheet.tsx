import {
  type AssetCommand,
  type CriticalityAnswers,
  criticalityQuestions,
  isCriticalityAnswers,
  sameAnswers,
} from "@hum/session";
import { selectionAsync } from "expo-haptics";
import { useState } from "react";
import { Platform } from "react-native";
import { CriticalityQuestions } from "../asset-types/CriticalitySheet";
import { critSummary } from "../asset-types/page.ts";
import { LevelBanner } from "../asset-types/TypeScreen";
import { FormHint, FormSheet } from "../asset-types/ui";
import { Note } from "../auth/ui";
import { useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { commandProblemText, criticalityCopy as words } from "./copy.ts";
import { draftOrigin, startLine } from "./criticality.ts";
import type { AssetCommandResult, AssetNode } from "./store.ts";

export function ScoreSheet({
  asset,
  personName,
  send,
  onClose,
  onSaved,
}: {
  asset: AssetNode;
  personName: string;
  send: (
    command: Extract<AssetCommand, { kind: "score" }>,
  ) => AssetCommandResult;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { platform } = useShell();
  const [original] = useState(() => asset);
  const [draft, setDraft] = useState<Partial<CriticalityAnswers>>(() => ({
    ...original.criticality,
  }));
  const [problem, setProblem] = useState<string | null>(null);
  const answers = isCriticalityAnswers(draft) ? draft : null;
  const summary = critSummary(answers);
  const stale = !sameAnswers(asset.criticality, original.criticality);
  const info = startLine(asset.name, original.criticality_source);
  const changed = criticalityQuestions.some(
    (q) => draft[q] !== original.criticality?.[q],
  );
  const leaveForm = useLeaveForm(changed, original.name);
  const close = () => leaveForm(onClose);
  const notice = stale ? words.scoredFirst : problem;
  return (
    <FormSheet
      title={platform === "ios" ? words.sheetTitle : words.scoreCriticality}
      confirm={{
        label: words.save,
        disabled: !answers || stale,
        busy: false,
        onPress: () => {
          if (!answers) return setProblem(words.answerAll);
          if (stale) return;
          const result = send({
            kind: "score",
            from: original.criticality,
            to: answers,
          });
          if (result.ok) onSaved();
          else setProblem(commandProblemText[result.problem]);
        },
      }}
      onClose={close}
    >
      {notice ? <Note tone="redline" icon="alert" body={notice} /> : null}
      {summary ? (
        <LevelBanner
          level={summary.level}
          body={summary.body}
          title={words.levelTitle(summary.level)}
        />
      ) : (
        <Note
          tone="neutral"
          title={words.unscoredTitle}
          body={words.answerAll}
        />
      )}
      {info ? <Note tone="neutral" icon="info" body={info} /> : null}
      <CriticalityQuestions
        draft={draft}
        setsLevel={summary?.question ?? null}
        onAnswer={(q, n) => {
          if (draft[q] === n) return;
          setDraft((d) => ({ ...d, [q]: n }));
          if (Platform.OS === "ios" || Platform.OS === "android") {
            void selectionAsync().catch(() => undefined);
          }
        }}
        origin={(q) => draftOrigin(original, draft, q, personName)}
      />
      <FormHint>{words.foot}</FormHint>
    </FormSheet>
  );
}
