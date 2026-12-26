import { t } from "@hum/i18n/web";
import {
  type CommentMention,
  commentMentionQuery,
  type Mentionable,
  moveCommentMentions,
} from "@hum/session";
import {
  type ComponentProps,
  type Ref,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

export interface MentionFieldActions {
  /** Types an `@` at the end and puts the caret after it. */
  mention: () => void;
}

/** A comment's words, with the people and crews an `@` offers under them. */
export function MentionField({
  body,
  mentions,
  mentionable,
  canRead,
  onChange,
  actions,
  ...field
}: {
  body: string;
  mentions: CommentMention[];
  mentionable: readonly Mentionable[];
  /** Over the names: who can be mentioned, and why. */
  canRead: string;
  onChange: (body: string, mentions: CommentMention[]) => void;
  actions?: Ref<MentionFieldActions>;
} & Omit<ComponentProps<"textarea">, "value" | "onChange" | "onSelect">) {
  const [caret, setCaret] = useState(body.length);
  const text = useRef<HTMLTextAreaElement>(null);
  const change = (next: string, at: number) => {
    onChange(next, moveCommentMentions(body, next, mentions));
    setCaret(at);
  };
  useImperativeHandle(actions, () => ({
    mention: () => {
      const next = `${body}${body && !/\s$/.test(body) ? " " : ""}@`;
      change(next, next.length);
      text.current?.focus();
    },
  }));
  const candidate = commentMentionQuery(body, caret);
  const picks =
    candidate && !mentions.some((m) => m.at === candidate.start)
      ? mentionable
          .filter((m) =>
            m.name
              .toLocaleLowerCase()
              .includes(candidate.query.toLocaleLowerCase()),
          )
          .slice(0, 8)
      : [];
  return (
    <>
      <textarea
        placeholder={t("web.comments.write")}
        {...field}
        ref={text}
        value={body}
        onChange={(event) =>
          change(event.target.value, event.target.selectionStart)
        }
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
      />
      {candidate && picks.length ? (
        <div className="comment-picks">
          <p>{canRead}</p>
          {picks.map((pick) => (
            <button
              type="button"
              key={pick.id}
              onClick={() => {
                const token = `@${pick.name} `;
                const next =
                  body.slice(0, candidate.start) + token + body.slice(caret);
                const at = candidate.start + token.length;
                onChange(next, [
                  ...moveCommentMentions(body, next, mentions),
                  {
                    kind: pick.kind,
                    id: pick.id,
                    label: pick.name,
                    at: candidate.start,
                  },
                ]);
                setCaret(at);
                requestAnimationFrame(() => {
                  text.current?.focus();
                  text.current?.setSelectionRange(at, at);
                });
              }}
            >
              {pick.name}
              <small>{pick.detail}</small>
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
