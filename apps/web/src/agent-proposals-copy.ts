import { t } from "@hum/i18n/web";
import type { AgentKind, AgentProposalReturnedAs } from "@hum/session";

/** Every word the web shows for outside agents' proposals (DESIGN.md "Outside agents: proposals and agent settings"). */
export const proposalsCopy = {
  segment: t("web.agent-proposals-copy.proposalsCopy.segment"),
  intro: (site: string) =>
    t("web.agent-proposals-copy.proposalsCopy.introV2", { site }),
  from: t("web.agent-proposals-copy.proposalsCopy.from"),
  fromEveryone: t("web.agent-proposals-copy.proposalsCopy.fromEveryone"),
  fromProgram: (agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.fromProgram", { agent }),
  confirmedReading: (meter: string, code: string) =>
    t("web.agent-proposals-copy.proposalsCopy.confirmedReading", {
      meter,
      code,
    }),
  meter: t("web.agent-proposals-copy.proposalsCopy.meter"),
  lastReading: t("web.agent-proposals-copy.proposalsCopy.lastReading"),
  newReading: t("web.agent-proposals-copy.proposalsCopy.newReading"),
  ifFlagged: (flag: string, mayDecide: boolean) =>
    mayDecide
      ? t("web.agent-proposals-copy.proposalsCopy.ifFlagged", { flag })
      : t("web.agent-proposals-copy.proposalsCopy.ifFlaggedReader", { flag }),
  returned: {
    role_refused: t("web.agent-proposals-copy.proposalsCopy.returned.role"),
    flag_changed: t("web.agent-proposals-copy.proposalsCopy.returned.flag"),
    mention_refused: t(
      "web.agent-proposals-copy.proposalsCopy.returned.mention",
    ),
    not_saved: t("web.agent-proposals-copy.proposalsCopy.returned.notSaved"),
  },
  returnedToast: (
    reason: AgentProposalReturnedAs,
    name: string,
    agent: string,
  ) => {
    switch (reason) {
      case "role_refused":
        return t("web.agent-proposals-copy.proposalsCopy.returnedToast.role", {
          name,
          agent,
        });
      case "flag_changed":
        return t("web.agent-proposals-copy.proposalsCopy.returnedToast.flag", {
          name,
          agent,
        });
      case "mention_refused":
        return t(
          "web.agent-proposals-copy.proposalsCopy.returnedToast.mention",
          { name, agent },
        );
      case "not_saved":
        return t(
          "web.agent-proposals-copy.proposalsCopy.returnedToast.notSaved",
          { name, agent },
        );
    }
  },
  newChip: t("web.agent-proposals-copy.proposalsCopy.newChip"),
  newWorkOrder: t("web.agent-proposals-copy.proposalsCopy.newWorkOrder"),
  newWorkOrderAt: (place: string) =>
    t("web.agent-proposals-copy.proposalsCopy.newWorkOrderAt", { place }),
  openWorkOrder: t("web.agent-proposals-copy.proposalsCopy.openWorkOrder"),
  newAsset: t("web.agent-proposals-copy.proposalsCopy.newAsset"),
  newAssetAt: (place: string) =>
    t("web.agent-proposals-copy.proposalsCopy.newAssetAt", { place }),
  newLocation: t("web.agent-proposals-copy.proposalsCopy.newLocation"),
  newLocationAt: (place: string) =>
    t("web.agent-proposals-copy.proposalsCopy.newLocationAt", { place }),
  newRequest: t("web.agent-proposals-copy.proposalsCopy.newRequest"),
  newRequestOn: (place: string) =>
    t("web.agent-proposals-copy.proposalsCopy.newRequestOn", { place }),
  on: t("web.agent-proposals-copy.proposalsCopy.on"),
  requestSent: t("web.agent-proposals-copy.proposalsCopy.requestSent"),
  requestPaused: t("web.agent-proposals-copy.proposalsCopy.requestPaused"),
  requestPlaceGone: t(
    "web.agent-proposals-copy.proposalsCopy.requestPlaceGone",
  ),
  requestWordsProblem: (max: number) =>
    t("web.agent-proposals-copy.proposalsCopy.requestWordsProblem", {
      max: max.toLocaleString("en-GB"),
    }),
  openAsset: t("web.agent-proposals-copy.proposalsCopy.openAsset"),
  openLocation: t("web.agent-proposals-copy.proposalsCopy.openLocation"),
  openRequest: t("web.agent-proposals-copy.proposalsCopy.openRequest"),
  proposalWaiting: t("web.agent-proposals-copy.proposalsCopy.proposalWaiting"),
  agentsWords: (agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.agentsWords", { agent }),
  about: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("web.agent-proposals-copy.proposalsCopy.aboutIntegration")
      : t("web.agent-proposals-copy.proposalsCopy.aboutAgent"),
  role: t("web.agent-proposals-copy.proposalsCopy.role"),
  roleAt: (role: string, site: string) =>
    t("web.agent-proposals-copy.proposalsCopy.roleAt", { role, site }),
  canWrite: t("web.agent-proposals-copy.proposalsCopy.canWrite"),
  proposalsOnly: t("web.agent-proposals-copy.proposalsCopy.proposalsOnly"),
  key: t("web.agent-proposals-copy.proposalsCopy.key"),
  keyEnding: (ending: string) =>
    t("web.agent-proposals-copy.proposalsCopy.keyEnding", { ending }),
  earlier: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("web.agent-proposals-copy.proposalsCopy.earlierIntegration")
      : t("web.agent-proposals-copy.proposalsCopy.earlier"),
  confirmedWord: t("web.agent-proposals-copy.proposalsCopy.confirmedWord"),
  editedWord: t("web.agent-proposals-copy.proposalsCopy.editedWord"),
  rejectedWord: t("web.agent-proposals-copy.proposalsCopy.rejectedWord"),
  keyConfirm: t("web.agent-proposals-copy.proposalsCopy.keyConfirm"),
  keyEdit: t("web.agent-proposals-copy.proposalsCopy.keyEdit"),
  field: t("web.agent-proposals-copy.proposalsCopy.field"),
  now: t("web.agent-proposals-copy.proposalsCopy.now"),
  proposed: t("web.agent-proposals-copy.proposalsCopy.proposed"),
  basedOn: t("web.agent-proposals-copy.proposalsCopy.basedOn"),
  changed: t("web.agent-proposals-copy.proposalsCopy.changed"),
  notChanged: t("web.agent-proposals-copy.proposalsCopy.notChanged"),
  alreadyMatches: t("web.agent-proposals-copy.proposalsCopy.alreadyMatches"),
  keepFor: (field: string) =>
    t("web.agent-proposals-copy.proposalsCopy.keepFor", { field }),
  keepNow: (value: string) =>
    t("web.agent-proposals-copy.proposalsCopy.keepNow", { value }),
  keepProposed: (value: string) =>
    t("web.agent-proposals-copy.proposalsCopy.keepProposed", { value }),
  why: t("web.agent-proposals-copy.proposalsCopy.why"),
  noSources: t("web.agent-proposals-copy.proposalsCopy.noSources"),
  noSupport: t("web.agent-proposals-copy.proposalsCopy.noSupport"),
  noSupportReader: t("web.agent-proposals-copy.proposalsCopy.noSupportReader"),
  confirm: t("web.agent-proposals-copy.proposalsCopy.confirm"),
  confirmChoices: t("web.agent-proposals-copy.proposalsCopy.confirmChoices"),
  edit: t("web.agent-proposals-copy.proposalsCopy.edit"),
  reject: t("web.agent-proposals-copy.proposalsCopy.reject"),
  nothingSaved: t("web.agent-proposals-copy.proposalsCopy.nothingSaved"),
  saveAndConfirm: t("web.agent-proposals-copy.proposalsCopy.saveAndConfirm"),
  cancel: t("web.agent-proposals-copy.proposalsCopy.cancel"),
  editedNote: (agent: string, value: string) =>
    t("web.agent-proposals-copy.proposalsCopy.editedNote", { agent, value }),
  urgency: t("web.agent-proposals-copy.proposalsCopy.urgency"),
  suggests: (agent: string, urgency: string) =>
    t("web.agent-proposals-copy.proposalsCopy.suggests", { agent, urgency }),
  setFromUrgency: t("web.agent-proposals-copy.proposalsCopy.setFromUrgency"),
  prioritySaved: t("web.agent-proposals-copy.proposalsCopy.prioritySaved"),
  offline: (time: string) =>
    t("web.agent-proposals-copy.proposalsCopy.offline", { time }),
  confirmedToast: (count: number, code: string) =>
    t("web.agent-proposals-copy.proposalsCopy.confirmedToast", { count, code }),
  commentConfirmedToast: (agent: string, code: string) =>
    t("web.agent-proposals-copy.proposalsCopy.commentConfirmedToast", {
      agent,
      code,
    }),
  commentEditConfirmedToast: (agent: string, code: string) =>
    t("web.agent-proposals-copy.proposalsCopy.commentEditConfirmedToast", {
      agent,
      code,
    }),
  tells: t("web.agent-proposals-copy.proposalsCopy.tells"),
  tellsYou: (names: string) =>
    t("web.agent-proposals-copy.proposalsCopy.tellsYou", { names }),
  tellsOnce: (names: string) =>
    t("web.agent-proposals-copy.proposalsCopy.tellsOnce", { names }),
  confirmUntil: (time: string) =>
    t("web.agent-proposals-copy.proposalsCopy.confirmUntil", { time }),
  editedComment: t("web.agent-proposals-copy.proposalsCopy.editedComment"),
  commentTooLong: t("web.agent-proposals-copy.proposalsCopy.commentTooLong"),
  mentionRefused: t("web.agent-proposals-copy.proposalsCopy.mentionRefused"),
  rejectedToast: (agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.rejectedToast", { agent }),
  createdToast: (code: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.createdToast", { code, agent }),
  openCode: (code: string) =>
    t("web.agent-proposals-copy.proposalsCopy.openCode", { code }),
  rejectTitle: (agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.rejectTitle", { agent }),
  rejectReason: (agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.rejectReason", { agent }),
  rejectTooLong: t("web.agent-proposals-copy.proposalsCopy.rejectTooLong"),
  reasonCount: (count: number, max: number) => `${count} / ${max}`,
  rejectFailed: t("web.agent-proposals-copy.proposalsCopy.rejectFailed"),
  roleRefused: t("web.agent-proposals-copy.proposalsCopy.roleRefused"),
  gone: t("web.agent-proposals-copy.proposalsCopy.gone"),
  lateNotSaved: (name: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.lateNotSaved", { name, agent }),
  lateGone: (name: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.lateGone", { name, agent }),
  lateUnsure: (name: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.lateUnsure", { name, agent }),
  undoRefused: (name: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.undoRefused", { name, agent }),
  undoTooLate: (name: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.undoTooLate", { name, agent }),
  undoUnsure: (name: string, agent: string) =>
    t("web.agent-proposals-copy.proposalsCopy.undoUnsure", { name, agent }),
  keepProposal: t("web.agent-proposals-copy.proposalsCopy.keepProposal"),
  rejectProposal: t("web.agent-proposals-copy.proposalsCopy.rejectProposal"),
  emptyTitle: t("web.agent-proposals-copy.proposalsCopy.emptyTitle"),
  emptyBody: t("web.agent-proposals-copy.proposalsCopy.emptyBodyV2"),
  queueFailed: t("web.agent-proposals-copy.proposalsCopy.queueFailed"),
  tryAgain: t("web.agent-proposals-copy.proposalsCopy.tryAgain"),
  oneFailed: t("web.agent-proposals-copy.proposalsCopy.oneFailed"),
  oneFailedRecord: (code: string) =>
    t("web.agent-proposals-copy.proposalsCopy.oneFailedRecord", { code }),
  oneFailedCreate: t("web.agent-proposals-copy.proposalsCopy.oneFailedCreate"),
  confirmedBy: (agent: string, name: string) =>
    t("web.agent-proposals-copy.proposalsCopy.confirmedBy", { agent, name }),
  editedBy: (agent: string, name: string) =>
    t("web.agent-proposals-copy.proposalsCopy.editedBy", { agent, name }),
  someone: t("web.agent-proposals-copy.proposalsCopy.someone"),
} as const;
