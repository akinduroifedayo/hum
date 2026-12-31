/** A comment, edit or withdrawal Hum took, until a later read holds it. */
export interface CommentWrite<Rows> {
  /** The comment's or the version's own id. */
  id: string;
  /** Hum's answer to it: the thread as it was then. */
  rows: Rows;
  /** The last ask given out when it was answered. */
  landed: number;
}

export type Row = Readonly<Record<string, unknown>>;
interface Thread {
  comments: Row[];
  versions: Row[];
  media: Row[];
}

/**
 * The thread with every write it can't be sure to hold (#1701). Which of two
 * overlapping answers Hum put together last can't be told from their asks;
 * only a read asked for after a write was answered is sure to be later.
 */
export function withWrites<Rows extends Thread>(
  rows: Rows,
  asked: number,
  writes: readonly CommentWrite<Rows>[],
): Rows {
  let { comments, versions, media } = rows;
  const add = (to: Row[], from: Row[]) => {
    const missing = from.filter((row) => !to.some((r) => r?.id === row.id));
    return missing.length > 0 ? [...to, ...missing] : to;
  };
  for (const { id, rows: said, landed } of writes) {
    if (asked > landed) continue;
    comments = add(
      comments,
      said.comments.filter((c) => c?.id === id),
    );
    versions = add(
      versions,
      said.versions.filter((v) => v?.id === id),
    );
    media = add(
      media,
      said.media.filter((m) => m?.comment_id === id),
    );
  }
  return { ...rows, comments, versions, media };
}

/** Whether a read holds the comment or version with this id. */
export function holdsWrite(rows: Thread, id: string): boolean {
  return [...rows.comments, ...rows.versions].some((row) => row?.id === id);
}
