import {
  type PmDraftPlanKey,
  pmDraftLabel,
  pmDraftPlanKeys,
  pmDraftReviewCopy,
  pmDraftValueText,
  pmPartLine,
  pmSavedProvenance,
} from "@hum/session";
import { InfoRow, Section } from "../../asset-types/ui";
import type { PmDetail } from "../api.ts";
import { draftsCopy } from "./copy.ts";

/**
 * Where each field of a PM Hum drafted came from (DESIGN.md, AI PM drafts ›
 * The saved PM): plain rows with no AI chip or tint, and the procedures the
 * draft linked. A hand-built PM shows nothing.
 */
export function SavedProvenance({
  detail,
  timeZone,
}: {
  detail: PmDetail;
  timeZone: string;
}) {
  const { pm, ai_drafted: marks } = detail;
  if (!marks) return null;
  const checklist = pm.checklist ?? [];
  const parts = pm.parts ?? [];
  const notes = pmSavedProvenance(marks, { checklist, parts }, timeZone);
  const planValue = (at: PmDraftPlanKey) =>
    pmDraftValueText(at, at === "mode" ? pm.mode : pm[at]);
  const plan = pmDraftPlanKeys.flatMap((at) => {
    const note = notes.plan[at];
    const value = planValue(at);
    return note && value ? [{ at, value, note }] : [];
  });
  return (
    <Section foldable title={draftsCopy.savedTitle} foot={notes.foot}>
      {notes.plate ? <InfoRow label={notes.plate} plain /> : null}
      {plan.map((row) => (
        <InfoRow
          key={row.at}
          label={pmDraftLabel(row.at)}
          value={row.value}
          detail={row.note}
          plain
        />
      ))}
      {checklist.map((step, i) => {
        const note = notes.checklist[i];
        return note ? (
          <InfoRow key={`step-${i}`} label={step.title} detail={note} plain />
        ) : null;
      })}
      {parts.map((part, i) => {
        const note = notes.parts[i];
        return note ? (
          <InfoRow
            key={`part-${i}`}
            label={pmPartLine(part)}
            detail={note}
            plain
          />
        ) : null;
      })}
      {detail.linked_procedures.map((id) => (
        <InfoRow
          key={id}
          label={
            detail.instructions.find((d) => d.document_id === id)?.title ??
            pmDraftReviewCopy.safety
          }
          detail={notes.procedure}
          plain
        />
      ))}
    </Section>
  );
}
