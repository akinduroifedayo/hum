import { type PurchaseOrderDispatch, purchaseCopy as w } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { View } from "react-native";
import { SectionTitle } from "../asset-types/ui";
import {
  PhoneCommentComposer,
  PhoneCommentRow,
  usePhoneCommentControls,
  usePhoneComments,
} from "../comments/Thread.tsx";
import { ActionButton } from "../shell/action-button";
import { PhoneDispatchEntry } from "./PhoneDispatchEntry.tsx";
import { PurchaseWords } from "./PurchaseParts.tsx";

/** Shared phone order Activity section used by single and combined orders. */
export function PhoneOrderActivity({
  dispatch,
  timeZone,
  comments,
}: {
  dispatch?: PurchaseOrderDispatch | undefined;
  timeZone: string;
  comments?:
    | {
        id: string;
        siteId: string;
        label: string;
        commentId?: string | undefined;
      }
    | undefined;
}) {
  const [show, setShow] = useState(comments?.commentId !== undefined);
  const thread = usePhoneComments(
    comments ? { table: "purchase_order", id: comments.id } : null,
    comments ? { siteId: comments.siteId, id: comments.id } : undefined,
  );
  const controls = usePhoneCommentControls(comments?.id ?? "");
  if (!thread && !dispatch) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <SectionTitle title={w.activity} />
      {dispatch && <PhoneDispatchEntry dispatch={dispatch} zone={timeZone} />}
      {thread && comments && (
        <ActionButton
          size="list"
          tone="secondary"
          label={w.comments}
          expanded={show}
          onPress={() => setShow(!show)}
        />
      )}
      {thread && comments && show && (
        <>
          {thread.views.map((comment) => (
            <PhoneCommentRow
              key={comment.id}
              thread={thread}
              comment={comment}
              controls={controls}
              focused={comment.id === comments.commentId}
            />
          ))}
          {thread.views.length === 0 && (
            <PurchaseWords>{w.empty}</PurchaseWords>
          )}
          <PhoneCommentComposer
            label={comments.label}
            thread={thread}
            controls={controls}
          />
        </>
      )}
    </View>
  );
}
