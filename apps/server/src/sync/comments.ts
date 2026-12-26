import {
  commentId,
  commentOwner,
  latestCommentVersion,
  programFields,
} from "../comments.ts";
import { GUEST_ASSIGNED, guestCreatesOn, idField } from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

/** A comment to the Requester on their own request (#287). */
const requesterComments = (
  alias: string,
) => `${alias}.to_requester AND EXISTS (SELECT 1 FROM request r
    WHERE r.id = ${alias}.request_id AND r.deleted_at IS NULL AND r.created_by = $5::text)`;

export const COMMENT_ADAPTERS = {
  comment: defineTableAdapter("comment", {
    pull: {
      where: (sql) =>
        ` AND (x.purchase_order_id IS NULL OR x.purchase_order_id = ANY(${sql.purchaseOrders}::uuid[]))`,
      more: () => ` || ${programFields("x")}`,
      guest: {
        where: `x.site_id = $1 AND x.work_order_id IN ${GUEST_ASSIGNED}`,
        row: programFields("x"),
      },
      requester: { where: `x.site_id = $1 AND ${requesterComments("x")}` },
    },
    access: { guestWorkOrder: guestCreatesOn },
    push: { exactReplay: (change) => change.fields.photos !== undefined },
    review: { late: true },
    inbox: {
      purchaseOrderSql:
        "lower(sent.payload -> 'fields' ->> 'purchase_order_id')",
    },
  }),
  comment_version: defineTableAdapter("comment_version", {
    pull: {
      where: (sql) =>
        ` AND (${sql.commentHistory}::boolean OR ${latestCommentVersion("x")}) AND EXISTS (SELECT 1 FROM comment c WHERE c.id = x.comment_id
                       AND (c.purchase_order_id IS NULL OR c.purchase_order_id = ANY(${sql.purchaseOrders}::uuid[])))`,
      more: (sql) =>
        ` || jsonb_build_object('comment_current', NOT ${sql.commentHistory}::boolean) || ${programFields("x", true)}`,
      guest: {
        where: `x.site_id = $1 AND EXISTS (SELECT 1 FROM comment c
    WHERE c.id = x.comment_id AND c.work_order_id IN ${GUEST_ASSIGNED})
    AND ${latestCommentVersion("x")}`,
        row: `jsonb_build_object('comment_current', true) || ${programFields("x", true)}`,
      },
      // Send the body-free latest withdrawal too, to clear a previously cached message.
      requester: {
        where: `x.site_id = $1 AND EXISTS (SELECT 1 FROM comment c
      WHERE c.id = x.comment_id AND ${requesterComments("c")})
      AND ${latestCommentVersion("x")}`,
        row: `jsonb_build_object('comment_current', true, 'requester_update_id', (
          SELECT e.id FROM hum_event e JOIN comment c ON c.id = x.comment_id
          WHERE e.site_id = x.site_id AND e.record_id = c.request_id
            AND e.kind = 'requester_message' AND e.payload->>'version_id' = x.id::text
          ORDER BY e.created_at DESC, e.id DESC LIMIT 1))`,
      },
    },
    access: {
      // The guest's own comment, on the work order it is on.
      guestWorkOrder: async (tx, change, person) => {
        const id = idField(change, "comment_id");
        if (change.op !== "create" || !id) return null;
        const parent = await commentOwner(tx.client, id);
        return parent?.created_by === person &&
          parent.site_id === change.site_id
          ? parent.work_order_id
          : null;
      },
      // Or the work order of their own comment still waiting in review.
      endedGuestWorkOrder: async (tx, change, who) => {
        const id = commentId(change.fields.comment_id);
        const prior =
          id &&
          (
            await tx.client.query<{ work_order_id: string }>(
              `SELECT payload -> 'fields' ->> 'work_order_id' AS work_order_id
         FROM sync_change WHERE table_name = 'comment' AND record_id = $1
           AND site_id = $2 AND person_id = $3 AND outcome = 'late'
         ORDER BY sync_seq DESC LIMIT 1`,
              [id, who.site_id, who.person_id],
            )
          ).rows[0]?.work_order_id;
        return commentId(prior);
      },
    },
    review: { late: true },
    inbox: {
      purchaseOrderSql: `coalesce(
      (SELECT c.purchase_order_id::text FROM comment c
       WHERE c.id::text = lower(sent.payload -> 'fields' ->> 'comment_id')
         AND c.site_id = sent.site_id),
      (SELECT lower(post.payload -> 'fields' ->> 'purchase_order_id')
       FROM sync_change post
       WHERE post.table_name = 'comment' AND post.outcome = 'late'
         AND post.record_id::text = lower(sent.payload -> 'fields' ->> 'comment_id')
         AND post.site_id = sent.site_id AND post.person_id = sent.person_id
       ORDER BY post.sync_seq DESC LIMIT 1))`,
    },
  }),
} satisfies Partial<TableAdapterMap>;
