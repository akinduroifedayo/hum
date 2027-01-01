import {
  type CloseOut,
  type CloseOutChanges,
  type CloseOutValues,
  closeOutValueFields,
  type DraftEdits,
  type WorkOrderDetail,
} from "@hum/session";
import {
  type CloseOutForm,
  closeOutChanges,
  type PartOrigins,
  seenOf,
  unansweredSave,
} from "../close-out-model.ts";
import type { WorkOrdersApi, WorkOrdersFailure } from "../work-orders-api.ts";

export interface PriorSubmission {
  expected: CloseOutValues;
  origins: PartOrigins;
}

interface Completion {
  values: CloseOutValues;
  origins: PartOrigins;
  state: "preparing" | "pending" | "check";
}

interface Save {
  original?: CloseOutForm | undefined;
  prior: PriorSubmission[] | undefined;
  origins: PartOrigins;
  held: CloseOut | null;
  seen: CloseOutValues;
  changes: CloseOutChanges;
  expected: CloseOutValues;
  superseded: Set<keyof CloseOutChanges>;
  // Prior submissions are newest first. Once a field has reached B, an
  // older A appearing again is a new change, not evidence of a late save.
  rebased: Map<keyof CloseOutChanges, number>;
  pending?: { values: CloseOutValues; origins: PartOrigins };
  failure?: WorkOrdersFailure;
  saved?: true;
  from: object;
}

interface Editor {
  form: CloseOutForm;
  edits: DraftEdits;
  proposal: string | undefined;
  nextRow: number;
}

/** A request owns its reply. A verified visit owns the latest local edits. */
export function guestSaves() {
  const sent = new Set<string>();
  const completions = new Map<string, Completion>();
  const saves = new Map<string, Save>();
  const proposals = new Map<string, Pick<Editor, "proposal" | "edits">>();
  const editors = new Map<string, Editor>();
  // A reply can change the open dialog’s status, never its scope.
  const listeners = new Set<() => void>();
  function subscribe(notify: () => void) {
    listeners.add(notify);
    return () => listeners.delete(notify);
  }
  function pendingChanged() {
    for (const notify of listeners) notify();
  }
  function clear(id: string) {
    sent.delete(id);
    saves.delete(id);
    editors.delete(id);
    proposals.delete(id);
    completions.delete(id);
    pendingChanged();
  }
  return {
    subscribePending: subscribe,
    end: () => {
      sent.clear();
      completions.clear();
      saves.clear();
      editors.clear();
      proposals.clear();
    },
    visit(
      id: string,
      open: () => boolean,
      reread: (
        answer?: Awaited<ReturnType<WorkOrdersApi["editCloseOut"]>>,
      ) => void,
    ) {
      const visit = {};
      let original: CloseOutForm | undefined;
      const pendingSave = () => !!saves.get(id)?.pending;
      const completion = () => {
        const move = completions.get(id);
        return move?.state === "preparing" ? undefined : move;
      };
      const canSubmit = () => open() && !pendingSave() && !completion();
      const forget = (keep?: Save) => {
        if (!open()) return;
        // Discard owns the unsent edits even while the submitted answers
        // still belong to a pending request.
        proposals.delete(id);
        editors.delete(id);
        if (!pendingSave() && saves.get(id) !== keep) saves.delete(id);
      };
      return {
        canSubmit,
        hasSent: () => sent.has(id),
        // Bind the promise of recovery to the exact request at opening.
        // Never put a deleted or superseded request back into the map.
        prepareDiscard(closeOut: boolean) {
          const request = saves.get(id);
          const keep = closeOut && request?.pending ? request : undefined;
          return {
            current: () =>
              open() && (!saves.has(id) || saves.get(id) === request),
            status() {
              if (!keep) return null;
              if (keep.saved) return "saved";
              if (saves.get(id) !== keep) return "ended";
              return keep.pending ? "pending" : "failed";
            },
            discard: () => forget(keep),
          };
        },
        completion,
        subscribe,
        // Only a GET begun after this particular loss can release the editor.
        checked(move: Completion | undefined) {
          if (!open() || move?.state !== "check" || completion() !== move)
            return;
          completions.delete(id);
          pendingChanged();
        },
        async move(
          values: CloseOutValues | undefined,
          send: () => ReturnType<WorkOrdersApi["move"]>,
        ) {
          const press = completions.get(id);
          // Retry may have cleared memory before Hum accepted the preceding
          // steps. Only the same visit can then start tracking the final move.
          // A response arriving after withdrawal cannot recreate this entry.
          if (
            !values ||
            (press
              ? press.state !== "preparing" || press.values !== values
              : !open())
          )
            return {
              ok: false,
              error: { error: "work_order_status_changed" },
            } as const;
          const pending: Completion = {
            values,
            origins: press?.origins ?? [],
            state: "pending",
          };
          completions.set(id, pending);
          pendingChanged();
          const answer = await send();
          if (completions.get(id) !== pending) return answer;
          if (answer.ok && open()) return answer;
          if (answer.ok || unansweredSave(answer.error)) {
            // The open page joins its own success immediately. A different
            // visit needs its own authorized read even after a late success.
            completions.set(id, { ...pending, state: "check" });
            if (answer.ok && !open()) reread();
          } else completions.delete(id);
          pendingChanged();
          return answer;
        },
        begin(
          form: CloseOutForm,
          move?: Pick<Completion, "values" | "origins">,
        ) {
          if (!canSubmit()) return;
          sent.add(id);
          if (move) completions.set(id, { ...move, state: "preparing" });
          else completions.delete(id);
          original = form;
          editors.delete(id);
          saves.delete(id);
        },
        proposal: () => (open() ? proposals.get(id) : undefined),
        resume: () => (open() ? editors.get(id) : undefined),
        remember(editor: Editor | undefined) {
          if (!open()) return;
          if (editor?.proposal && Object.keys(editor.edits).length)
            proposals.set(id, {
              proposal: editor.proposal,
              edits: editor.edits,
            });
          else proposals.delete(id);
          if (!canSubmit()) return;
          const request = saves.get(id);
          if (request && !request.failure) return;
          if (editor) editors.set(id, editor);
          else {
            editors.delete(id);
            saves.delete(id);
          }
        },
        forget,
        invalidate() {
          if (open()) clear(id);
        },
        recover(detail: WorkOrderDetail) {
          const save = saves.get(id);
          if (!open()) return;
          if (detail.work_order.status !== "in_progress") {
            clear(id);
            return;
          }
          if (!save || editors.has(id)) return;
          // Pending reads can update the page, but cannot retire any part
          // of the submission. Compare against the baseline on settlement.
          if (save.pending && save.from !== visit)
            return { pending: save.pending };
          // A read can reflect an earlier submission in one field while
          // staff edited another. Restore later typing over that field only.
          // Never turn a partial match into a new alternative for the PATCH.
          const latest = seenOf(detail.closeout);
          const changed = closeOutChanges(save.held, latest);
          const remaining = closeOutChanges(save.expected, latest);
          for (const key of closeOutValueFields) {
            if (!(key in changed) || !(key in save.changes)) continue;
            const limit = save.rebased.get(key) ?? Infinity;
            const index =
              save.prior?.findIndex(
                (entry, i) =>
                  i < limit &&
                  !(key in closeOutChanges(entry.expected, latest)),
              ) ?? -1;
            const prior = save.prior?.[index];
            if (!prior || !(key in remaining)) {
              save.superseded.add(key);
              continue;
            }
            save.rebased.set(key, index);
            if (key === "parts_used") save.origins = prior.origins;
          }
          save.held = detail.closeout;
          if (save.failure && save.from !== visit) {
            const changes = { ...save.changes };
            for (const key of save.superseded) delete changes[key];
            return {
              original: [...save.superseded].some((k) => k in remaining)
                ? save.original
                : undefined,
              expected: save.expected,
              seen: save.seen,
              rebased: new Set(save.rebased.keys()),
              changes,
              origins: save.origins,
              failure: save.failure,
            };
          }
        },
        async track(
          held: CloseOut | null,
          changes: CloseOutChanges,
          call: ReturnType<WorkOrdersApi["editCloseOut"]>,
          saveForLater: boolean,
          origins: PartOrigins,
          seen = seenOf(held),
          expected = { ...seen, ...changes },
          prior?: PriorSubmission[],
        ) {
          if (!open()) return;
          const save: Save = {
            original: saveForLater ? original : undefined,
            prior,
            origins,
            held,
            changes: { ...changes },
            expected,
            superseded: new Set(),
            rebased: new Map(),
            from: visit,
            seen,
            // Keep the submitted view separate from the fields still recoverable
            // after other writes. Only Save for later owns a reopened editor.
            ...(saveForLater && {
              pending: { values: { ...seen, ...changes }, origins },
            }),
          };
          original = undefined;
          saves.set(id, save);
          if (saveForLater) pendingChanged();
          const got = await call;
          if (saves.get(id) !== save) return;
          delete save.pending;
          if (
            got.ok ||
            ["not_found", "work_order_not_assigned", "role_refused"].includes(
              got.error.error,
            )
          ) {
            if (got.ok) {
              save.saved = true;
              saves.delete(id);
            } else clear(id);
          } else save.failure = got.error;
          if (saveForLater) pendingChanged();
          // Complete's failure notice already asks the reopened page to read.
          if (!open() && (saveForLater || got.ok))
            reread(saveForLater ? got : undefined);
        },
      };
    },
  };
}
export type GuestSaves = ReturnType<ReturnType<typeof guestSaves>["visit"]>;
