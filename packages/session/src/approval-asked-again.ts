import {
  amountOrNull,
  codedOrNull,
  isObject,
  namedOrNull,
  object,
  SessionViewError,
} from "./parse.ts";
import { isWorkType, type WorkType } from "./work-types.ts";

/** What the rules read of a work order, with its places named as they were. */
export interface ApprovalWorkSeen {
  work_type: WorkType;
  estimated_cost: number | null;
  asset: { id: string; code: string | null; name: string } | null;
  location: { id: string; name: string } | null;
}

/** A fact a rule has a condition on. */
export type ApprovalFactRead = keyof ApprovalWorkSeen;

/**
 * Why work someone had decided on was asked about again: only the facts that
 * crossed a rule, each as it was before that edit and after it. It is kept as
 * the approval is asked, so nothing later changes it (Approval rule 9).
 */
export type ApprovalAskedAgain = {
  [F in ApprovalFactRead]?: {
    from: ApprovalWorkSeen[F];
    to: ApprovalWorkSeen[F];
  };
};

export function workTypeOf(value: unknown, path: string): WorkType {
  if (!isWorkType(value)) throw new SessionViewError(`${path} is not known`);
  return value;
}

function changeOf<T>(
  value: unknown,
  path: string,
  read: (value: unknown, path: string) => T,
): { from: T; to: T } {
  const sent = object(value, path);
  return {
    from: read(sent.from, `${path}.from`),
    to: read(sent.to, `${path}.to`),
  };
}

/**
 * Reads why it was asked again, or null where nothing says so. One this
 * version can't read is null too: the approval it came with still stands.
 */
export function askedAgainOf(value: unknown): ApprovalAskedAgain | null {
  if (!isObject(value)) return null;
  const { estimated_cost, work_type, asset, location } = value;
  try {
    const again: ApprovalAskedAgain = {
      ...(estimated_cost !== undefined && {
        estimated_cost: changeOf(
          estimated_cost,
          "estimated_cost",
          amountOrNull,
        ),
      }),
      ...(work_type !== undefined && {
        work_type: changeOf(work_type, "work_type", workTypeOf),
      }),
      ...(asset !== undefined && {
        asset: changeOf(asset, "asset", codedOrNull),
      }),
      ...(location !== undefined && {
        location: changeOf(location, "location", namedOrNull),
      }),
    };
    return Object.keys(again).length > 0 ? again : null;
  } catch (error) {
    if (error instanceof SessionViewError) return null;
    throw error;
  }
}
