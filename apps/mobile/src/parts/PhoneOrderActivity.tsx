import { type PurchaseOrderDispatch, purchaseCopy as w } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { View } from "react-native";
import {
  PhoneCommentComposer,
  PhoneCommentRow,
  usePhoneCommentControls,
  usePhoneComments,
} from "../comments/Thread.tsx";
import { HumText, useShell } from "../shell/ui";
import { PhoneDispatchEntry } from "./PhoneDispatchEntry.tsx";
import { PurchaseChoice } from "./PurchaseFixtureScreen.tsx";
import { VendorNote as Note } from "./vendor-controls.tsx";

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
  const { colors } = useShell();
  const [show, setShow] = useState(comments?.commentId !== undefined);
  const thread = usePhoneComments(
    comments ? { table: "purchase_order", id: comments.id } : null,
    comments ? { siteId: comments.siteId, id: comments.id } : undefined,
  );
  const controls = usePhoneCommentControls(comments?.id ?? "");
  if (!thread && !dispatch) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <HumText
        accessibilityRole="header"
        type="title-section"
        color={colors.textPrimary}
      >
        {w.activity}
      </HumText>
      {dispatch && <PhoneDispatchEntry dispatch={dispatch} zone={timeZone} />}
      {thread && comments && (
        <PurchaseChoice
          label={w.comments}
          selected={show}
          choose={() => setShow(!show)}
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
          {thread.views.length === 0 && <Note>{w.empty}</Note>}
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
