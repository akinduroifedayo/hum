import type {
  CommentRecordRef,
  CommentVersionRow,
  CommentView,
} from "@hum/session";
import type { MediaItem, RefusedChange } from "@hum/sync/device";

/** What of a record's comments waits on this phone, beside what shows of them. */
export interface CommentThreadParts {
  ref: CommentRecordRef;
  viewer: { id: string; name: string };
  views: CommentView[];
  /** Each comment's sync words. */
  states: ReadonlyMap<string, string>;
  photos: ReadonlyMap<string, MediaItem>;
  refused: readonly RefusedChange[];
  /** Comments made here that Hum's copy doesn't hold yet. */
  made: ReadonlySet<string>;
  /** The newest unsent edit or withdrawal of each comment. */
  changes: ReadonlyMap<string, CommentVersionRow>;
}

/**
 * The comments of a record Hum says isn't available (#1701): what this phone
 * made and still has to send, or review, and nothing Hum had confirmed. A
 * change to a confirmed comment shows as the change alone. Only what shows is
 * less: the store keeps everything.
 */
export function localOnly(thread: CommentThreadParts): Pick<
  CommentThreadParts,
  "views"
> & {
  states: Map<string, string>;
  photos: Map<string, MediaItem>;
} {
  const photos = new Map(
    [...thread.photos].filter(
      ([, photo]) =>
        !photo.verified && (photo.path !== null || photo.refusal !== null),
    ),
  );
  const views = thread.views.flatMap((view): CommentView[] => {
    const own = view.photos.filter((photo) => photos.has(photo.id));
    const uploading = own.length > 0;
    // Where it came from is a request's, and Hum's.
    if (thread.made.has(view.id))
      return [
        {
          ...view,
          photos: own,
          uploading,
          carriedFrom: null,
          mayEdit: false,
          mayWithdraw: false,
        },
      ];
    const change = thread.changes.get(view.id);
    const refusal =
      view.record.id === thread.ref.id
        ? thread.refused.find(
            ({ change }) => change.fields.comment_id === view.id,
          )
        : undefined;
    const waits = own[0] && photos.get(own[0].id);
    if (!change && !refusal && !waits) return [];
    const made =
      change?.made_at ?? refusal?.change.made_at ?? waits?.data.created_at;
    return [
      {
        id: view.id,
        record: view.record,
        author: { id: thread.viewer.id, name: thread.viewer.name, role: null },
        madeAt: typeof made === "string" ? made : view.madeAt,
        reachedAt: null,
        madeOffline: false,
        body: change?.body ?? null,
        mentions: change?.mentions ?? [],
        withdrawn:
          change?.kind === "withdraw"
            ? { name: thread.viewer.name, at: change.made_at }
            : null,
        edited: false,
        history: null,
        editLeftMs: null,
        mayEdit: false,
        mayWithdraw: false,
        // Who the waiting words are for.
        toRequester: view.toRequester,
        carriedFrom: null,
        photos: own,
        uploading,
      },
    ];
  });
  const shown = new Set(views.map((view) => view.id));
  return {
    views,
    states: new Map([...thread.states].filter(([id]) => shown.has(id))),
    photos,
  };
}
