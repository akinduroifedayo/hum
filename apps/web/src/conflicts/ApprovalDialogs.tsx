import { t } from "@hum/i18n/web";
import type { ApprovalItem } from "@hum/session";
import { useState } from "react";
import { Select } from "@/select.tsx";
import {
  reassignWords,
  rejectIntro,
  rejectProblem,
} from "../approvals-model.ts";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";

/** Asks for the reason. The page keeps what is typed, so nothing here can lose it. */
export function RejectApproval({
  item,
  personId,
  reason,
  busy,
  online,
  onReason,
  onClose,
  onReject,
}: {
  item: ApprovalItem;
  personId: string;
  reason: string;
  busy: boolean;
  online: boolean;
  onReason: (reason: string) => void;
  onClose: () => void;
  onReject: () => void;
}) {
  const check = useFieldCheck({ reason: rejectProblem(reason) ?? undefined });
  return (
    <Modal
      width={560}
      className="at-confirm-sheet"
      title={t("web.approvals.rejectTitle")}
      intro={rejectIntro(item, personId)}
      busy={busy}
      onClose={onClose}
      onSubmit={() => {
        if (!check.askAll() && online) onReject();
      }}
      body={
        <Row
          label={t("web.approvals.reason")}
          help={t("web.approvals.reasonHelp")}
          error={check.problems.reason ?? null}
        >
          {(control) => (
            <textarea
              {...control}
              className="hum-input apv-reason-input"
              rows={4}
              required
              readOnly={busy}
              value={reason}
              onChange={(e) => onReason(e.target.value)}
            />
          )}
        </Row>
      }
      note={online ? null : t("web.approvals.offline")}
      actions={
        <>
          <Secondary
            busy={busy}
            label={t("web.approvals.goBack")}
            onClick={onClose}
          />
          <Primary
            busy={busy}
            online={online}
            label={t("web.approvals.reject")}
            busyLabel={t("web.approvals.rejecting")}
          />
        </>
      }
    />
  );
}

/** An Admin gives a waiting approval to someone else. */
export function ReassignApproval({
  item,
  siteName,
  problem,
  busy,
  online,
  onPicked,
  onClose,
  onReassign,
}: {
  item: ApprovalItem;
  siteName: string;
  /** Why the server refused the person picked. */
  problem: string | null;
  busy: boolean;
  online: boolean;
  onPicked: () => void;
  onClose: () => void;
  onReassign: (personId: string) => void;
}) {
  const [chosen, setPerson] = useState("");
  const people = item.reassign?.people ?? [];
  // The list is read again while this is open, and may have lost the choice.
  const person = people.some(({ id }) => id === chosen) ? chosen : "";
  const words = reassignWords(item, siteName);
  const check = useFieldCheck({
    person: person ? undefined : t("web.approvals.personNeeded"),
  });
  return (
    <Modal
      width={560}
      className="at-confirm-sheet"
      title={t("web.approvals.reassignTitle")}
      intro={words.intro}
      busy={busy}
      onClose={onClose}
      onSubmit={() => {
        if (!check.askAll() && online) onReassign(person);
      }}
      body={
        <>
          <Row
            label={t("web.approvals.newApprover")}
            help={
              people.length === 0
                ? t("web.approvals.nobodyToChoose")
                : words.alreadyDecides
            }
            error={problem ?? check.problems.person ?? null}
          >
            {(control) => (
              <Select
                {...control}
                className="hum-input"
                value={person}
                disabled={busy || people.length === 0}
                onChange={(e) => {
                  setPerson(e.target.value);
                  onPicked();
                }}
              >
                <option value="">{t("web.approvals.choosePerson")}</option>
                {people.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          {words.stays ? <p className="apv-quiet">{words.stays}</p> : null}
        </>
      }
      note={online ? null : t("web.approvals.offline")}
      actions={
        <>
          <Secondary
            busy={busy}
            label={words.keep ?? t("web.approvals.goBack")}
            onClick={onClose}
          />
          <Primary
            busy={busy}
            online={online}
            disabled={people.length === 0}
            label={t("web.approvals.reassign")}
            busyLabel={t("web.approvals.reassigning")}
          />
        </>
      }
    />
  );
}
