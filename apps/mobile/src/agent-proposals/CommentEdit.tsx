import { t } from "@hum/i18n/mobile";
import { type CommentMention, moveCommentMentions } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Field } from "../auth/ui";
import { MentionPicks, usePhoneComments } from "../comments/Thread";

/** A proposed comment's words in Edit, and whom they mention. */
export function CommentEdit({
  workOrder,
  label,
  body,
  mentions,
  problem,
  busy,
  onChange,
}: {
  workOrder: { id: string; code: string };
  label: string;
  body: string;
  mentions: readonly CommentMention[];
  /** What blocks the typed words, said once the person leaves the field. */
  problem: string | null;
  busy: boolean;
  onChange: (body: string, mentions: readonly CommentMention[]) => void;
}) {
  const thread = usePhoneComments({ table: "work_order", id: workOrder.id });
  const [caret, setCaret] = useState(body.length);
  const [left, setLeft] = useState(false);
  return (
    <View style={styles.field}>
      <Field
        label={label}
        value={body}
        multiline
        editable={!busy}
        error={left && problem ? problem : undefined}
        onBlur={() => setLeft(true)}
        onChangeText={(next) => {
          setCaret(next.length);
          onChange(next, moveCommentMentions(body, next, mentions));
        }}
        onSelectionChange={(event) => setCaret(event.nativeEvent.selection.end)}
      />
      {busy ? null : (
        <MentionPicks
          people={thread?.people ?? []}
          body={body}
          caret={caret}
          mentions={mentions}
          heading={t("mobile.comments.canRead", { record: workOrder.code })}
          onPick={(next) => {
            setCaret(next.caret);
            onChange(next.body, next.mentions);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ field: { gap: spacing.sm } });
