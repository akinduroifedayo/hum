import type { RequestRaisedBy, WorkOrder } from "@hum/session";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { requestViewCopy as words } from "../request-view-copy.ts";
import { raisedLine } from "../request-view-model.ts";

/** In a list row (#1475): `Raised by`, the program's glyph, its name. */
export function RaisedByRow({ by }: { by: RequestRaisedBy }) {
  return (
    <span className="wo-card-meta">
      {words.raisedBy} <WordsBy by={by} labelled />
    </span>
  );
}

/** Beside the words themselves (#1475): `Raised by`, badge, name, time, who confirmed it. */
export function RaisedByLine({
  by,
  at,
  timeZone,
}: {
  by: RequestRaisedBy;
  at: string;
  timeZone: string;
}) {
  return (
    <>
      {words.raisedBy} <ProgramName kind={by.kind} name={by.agent_name} />
      {" · "}
      {raisedLine(by, at, timeZone)}
    </>
  );
}

/** The same line under a work order's description, while it is still a program's words. */
export function ProblemRaisedByLine({
  order,
  timeZone,
}: {
  order: Pick<WorkOrder, "request_raised_by">;
  timeZone: string;
}) {
  const by = order.request_raised_by;
  return by ? (
    <p className="wo-row-meta">
      <RaisedByLine by={by} at={by.raised_at} timeZone={timeZone} />
    </p>
  ) : null;
}
