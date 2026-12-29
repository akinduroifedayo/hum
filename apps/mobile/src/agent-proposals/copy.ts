import { t } from "@hum/i18n/mobile";
import type { AgentProposalReturnedAs } from "@hum/session";

/**
 * The phone's words for outside agents' proposals (#572, DESIGN *Outside
 * agents: proposals and agent settings*). Lines shared with web, such as
 * `Only a Planner at D02 can confirm this.`, come from `@hum/session`.
 */

export const queueCopy = {
  title: t("mobile.agent-proposals.copy.queue.title"),
  sub: (site: string) => t("mobile.agent-proposals.copy.queue.subV2", { site }),
  newChip: t("mobile.agent-proposals.copy.queue.newChip"),
  newWorkOrder: (place: string) =>
    t("mobile.agent-proposals.copy.queue.newWorkOrder", { place }),
  newAsset: (place: string) =>
    t("mobile.agent-proposals.copy.queue.newAsset", { place }),
  newLocation: (place: string) =>
    t("mobile.agent-proposals.copy.queue.newLocation", { place }),
  newRequest: (place: string) =>
    t("mobile.agent-proposals.copy.queue.newRequest", { place }),
  meta: (agent: string, age: string) =>
    t("mobile.agent-proposals.copy.queue.meta", { agent, age }),
  emptyTitle: t("mobile.agent-proposals.copy.queue.emptyTitle"),
  emptyBody: t("mobile.agent-proposals.copy.queue.emptyBodyV2"),
  failed: t("mobile.agent-proposals.copy.queue.failed"),
  snackbar: t("mobile.agent-proposals.copy.queue.snackbar"),
  tryAgain: t("mobile.agent-proposals.copy.queue.tryAgain"),
};

/** What a proposed status move does, by its action. */
export const moveCopy: Readonly<Record<string, string>> = {
  plan: t("mobile.agent-proposals.copy.move.plan"),
  schedule: t("mobile.agent-proposals.copy.move.schedule"),
  start: t("mobile.agent-proposals.copy.move.start"),
  hold: t("mobile.agent-proposals.copy.move.hold"),
  resume: t("mobile.agent-proposals.copy.move.resume"),
  complete: t("mobile.agent-proposals.copy.move.complete"),
  close: t("mobile.agent-proposals.copy.move.close"),
  reopen: t("mobile.agent-proposals.copy.move.reopen"),
  back: t("mobile.agent-proposals.copy.move.back"),
  cancel: t("mobile.agent-proposals.copy.move.cancel"),
};

/** What a status move waits for, beside the buttons. */
export const waitCopy = {
  permit: t("mobile.agent-proposals.copy.wait.permit"),
  approval: t("mobile.agent-proposals.copy.wait.approval"),
  newApproval: t("mobile.agent-proposals.copy.wait.newApproval"),
  signoff: t("mobile.agent-proposals.copy.wait.signoff"),
  closeout: t("mobile.agent-proposals.copy.wait.closeout"),
  schedule: t("mobile.agent-proposals.copy.wait.schedule"),
  media: t("mobile.agent-proposals.copy.wait.media"),
  assignment: t("mobile.agent-proposals.copy.wait.assignment"),
  checkpoints: t("mobile.agent-proposals.copy.wait.checkpoints"),
  access: t("mobile.agent-proposals.copy.wait.access"),
  changed: t("mobile.agent-proposals.copy.wait.changed"),
  hold: t("mobile.agent-proposals.copy.wait.hold"),
  reason: t("mobile.agent-proposals.copy.wait.reason"),
  review: t("mobile.agent-proposals.copy.wait.review"),
};

export const blockCopy = {
  now: t("mobile.agent-proposals.copy.block.now"),
  proposed: t("mobile.agent-proposals.copy.block.proposed"),
  basedOn: t("mobile.agent-proposals.copy.block.basedOn"),
  changed: t("mobile.agent-proposals.copy.block.changed"),
  notChanged: t("mobile.agent-proposals.copy.block.notChanged"),
  alreadyMatches: t("mobile.agent-proposals.copy.block.alreadyMatches"),
  keepFor: (field: string) =>
    t("mobile.agent-proposals.copy.block.keepFor", { field }),
  keepNow: (value: string) =>
    t("mobile.agent-proposals.copy.block.keepNow", { value }),
  keepProposed: (value: string) =>
    t("mobile.agent-proposals.copy.block.keepProposed", { value }),
  on: t("mobile.agent-proposals.copy.block.on"),
  meter: t("mobile.agent-proposals.copy.block.meter"),
  lastReading: t("mobile.agent-proposals.copy.block.lastReading"),
  newReading: t("mobile.agent-proposals.copy.block.newReading"),
  noConfirmedReading: t("mobile.meters.noConfirmed"),
  numberProblem: t("mobile.meters.numberError"),
  requestWordsProblem: (max: string) =>
    t("mobile.agent-proposals.copy.block.requestWordsProblem", { max }),
  ifFlagged: (flag: string, mayDecide: boolean) =>
    mayDecide
      ? t("mobile.agent-proposals.copy.block.ifFlagged", { flag })
      : t("mobile.agent-proposals.copy.block.ifFlaggedReader", { flag }),
  chooseStatus: t("mobile.agent-proposals.copy.block.chooseStatus"),
  chooseHold: t("mobile.agent-proposals.copy.block.chooseHold"),
  spokenMove: (field: string, now: string, proposed: string) =>
    t("mobile.agent-proposals.copy.block.spokenMove", { field, now, proposed }),
  canConfirm: t("mobile.agent-proposals.copy.block.canConfirm"),
  tells: t("mobile.agent-proposals.copy.block.tells"),
  tellsYou: (names: string) =>
    t("mobile.agent-proposals.copy.block.tellsYou", { names }),
  tellsOnce: (names: string) =>
    t("mobile.agent-proposals.copy.block.tellsOnce", { names }),
  confirmUntil: (time: string) =>
    t("mobile.agent-proposals.copy.block.confirmUntil", { time }),
  editedComment: t("mobile.agent-proposals.copy.block.editedComment"),
  commentBlank: t("mobile.agent-proposals.copy.block.commentBlank"),
  commentTooLong: t("mobile.agent-proposals.copy.block.commentTooLong"),
  noteTooLong: t("mobile.work-orders.HoldSection.PutOnHoldSheet.confirm.2"),
  noteLabel: t("mobile.work-orders.HoldSection.PutOnHoldSheet.5"),
  returned: {
    role_refused: t("mobile.agent-proposals.copy.block.returned.role"),
    mention_refused: t("mobile.agent-proposals.copy.block.returned.mention"),
    flag_changed: t("mobile.agent-proposals.copy.block.returned.flag"),
    not_saved: t("mobile.agent-proposals.copy.block.returned.notSaved"),
  } satisfies Record<AgentProposalReturnedAs, string>,
  why: t("mobile.agent-proposals.copy.block.why"),
  sources: (count: number, list: string) =>
    t("mobile.agent-proposals.copy.block.sources", { count, list }),
  noSources: t("mobile.agent-proposals.copy.block.noSources"),
  noSupport: t("mobile.agent-proposals.copy.block.noSupport"),
  noSupportReader: t("mobile.agent-proposals.copy.block.noSupportReader"),
  confirm: t("mobile.agent-proposals.copy.block.confirm"),
  confirmChoices: t("mobile.agent-proposals.copy.block.confirmChoices"),
  edit: t("mobile.agent-proposals.copy.block.edit"),
  reject: t("mobile.agent-proposals.copy.block.reject"),
  saveAndConfirm: t("mobile.agent-proposals.copy.block.saveAndConfirm"),
  cancel: t("mobile.agent-proposals.copy.block.cancel"),
  marker: t("mobile.agent-proposals.copy.block.marker"),
  offline: (time: string) =>
    t("mobile.agent-proposals.copy.block.offline", { time }),
  edited: (agent: string, value: string) =>
    t("mobile.agent-proposals.copy.block.edited", { agent, value }),
  empty: t("mobile.agent-proposals.copy.block.empty"),
  hours: (hours: string) =>
    t("mobile.agent-proposals.copy.block.hours", { hours }),
  priority: (p: number) =>
    t("mobile.agent-proposals.copy.block.priority", { p }),
  spokenRow: (field: string, now: string, proposed: string) =>
    t("mobile.agent-proposals.copy.block.spokenRow", { field, now, proposed }),
  spokenStale: (field: string, now: string, proposed: string, status: string) =>
    t("mobile.agent-proposals.copy.block.spokenStale", {
      field,
      now,
      proposed,
      status,
    }),
  failedTitle: t("mobile.agent-proposals.copy.block.failedTitle"),
  failedChange: (code: string) =>
    t("mobile.agent-proposals.copy.block.failedChange", { code }),
  failedCreate: t("mobile.agent-proposals.copy.block.failedCreate"),
  tryAgain: t("mobile.agent-proposals.copy.block.tryAgain"),
};

export const decisionCopy = {
  confirmed: (count: number, code: string) =>
    t("mobile.agent-proposals.copy.decision.confirmed", { count, code }),
  confirmedReading: (meter: string, code: string) =>
    t("mobile.agent-proposals.copy.decision.confirmedReading", { meter, code }),
  confirmedComment: (agent: string, code: string) =>
    t("mobile.agent-proposals.copy.decision.confirmedComment", { agent, code }),
  confirmedCommentEdit: (agent: string, code: string) =>
    t("mobile.agent-proposals.copy.decision.confirmedCommentEdit", {
      agent,
      code,
    }),
  mentionRefused: t("mobile.agent-proposals.copy.decision.mentionRefused"),
  notSigned: t("mobile.agent-proposals.copy.decision.notSigned"),
  waitingApproval: t("mobile.agent-proposals.copy.decision.waitingApproval"),
  approvalRejected: t("mobile.agent-proposals.copy.decision.approvalRejected"),
  requestSent: t("mobile.agent-proposals.copy.decision.requestSent"),
  openRequest: t("mobile.agent-proposals.copy.decision.openRequest"),
  requestPaused: t("mobile.agent-proposals.copy.decision.requestPaused"),
  requestPlaceGone: t("mobile.agent-proposals.copy.decision.requestPlaceGone"),
  returned: (reason: AgentProposalReturnedAs, name: string, agent: string) => {
    switch (reason) {
      case "role_refused":
        return t("mobile.agent-proposals.copy.decision.returned.role", {
          name,
          agent,
        });
      case "flag_changed":
        return t("mobile.agent-proposals.copy.decision.returned.flag", {
          name,
          agent,
        });
      case "mention_refused":
        return t("mobile.agent-proposals.copy.decision.returned.mention", {
          name,
          agent,
        });
      case "not_saved":
        return t("mobile.agent-proposals.copy.decision.returned.notSaved", {
          name,
          agent,
        });
    }
  },
  rejected: (agent: string) =>
    t("mobile.agent-proposals.copy.decision.rejected", { agent }),
  created: (code: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.created", { code, agent }),
  open: (code: string) =>
    t("mobile.agent-proposals.copy.decision.open", { code }),
  undo: t("mobile.agent-proposals.copy.decision.undo"),
  newWorkOrder: t("mobile.agent-proposals.copy.decision.newWorkOrder"),
  newAsset: t("mobile.agent-proposals.copy.decision.newAsset"),
  newLocation: t("mobile.agent-proposals.copy.decision.newLocation"),
  newRequest: t("mobile.agent-proposals.copy.decision.newRequest"),
  /** Said once the proposal has left the screen, so each names it. */
  lateNotSaved: (name: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.lateNotSaved", { name, agent }),
  lateGone: (name: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.lateGone", { name, agent }),
  lateUnsure: (name: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.lateUnsure", { name, agent }),
  roleRefused: t("mobile.agent-proposals.copy.decision.roleRefused"),
  undoRefused: (name: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.undoRefused", { name, agent }),
  undoTooLate: (name: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.undoTooLate", { name, agent }),
  undoUnsure: (name: string, agent: string) =>
    t("mobile.agent-proposals.copy.decision.undoUnsure", { name, agent }),
};

export const rejectCopy = {
  title: (agent: string) =>
    t("mobile.agent-proposals.copy.reject.title", { agent }),
  reason: (agent: string) =>
    t("mobile.agent-proposals.copy.reject.reason", { agent }),
  count: (length: number, max: number) =>
    t("mobile.agent-proposals.copy.reject.count", { length, max }),
  keep: t("mobile.agent-proposals.copy.reject.keep"),
  reject: t("mobile.agent-proposals.copy.reject.reject"),
  barReject: t("mobile.agent-proposals.copy.reject.barReject"),
};

export const createCopy = {
  suggests: (agent: string, urgency: string) =>
    t("mobile.agent-proposals.copy.create.suggests", { agent, urgency }),
  priority: t("mobile.agent-proposals.copy.create.priority"),
  priorityUnset: t("mobile.agent-proposals.copy.create.priorityUnset"),
  prioritySaved: t("mobile.agent-proposals.copy.create.prioritySaved"),
};

/** A request's triage proposal (#575). */
export const triageCopy = {
  words: (agent: string) =>
    t("mobile.agent-proposals.copy.triage.words", { agent }),
  waiting: t("mobile.agent-proposals.copy.triage.waiting"),
  approved: (code: string, request: string, p: number) =>
    t("mobile.agent-proposals.copy.triage.approved", { code, request, p }),
};

export const provenanceCopy = {
  confirmed: (agent: string, name: string) =>
    t("mobile.agent-proposals.copy.provenance.confirmed", { agent, name }),
  edited: (agent: string, name: string) =>
    t("mobile.agent-proposals.copy.provenance.edited", { agent, name }),
  someone: t("mobile.agent-proposals.copy.provenance.someone"),
};
