import { type RefObject, useImperativeHandle } from "react";
import { PhoneCommentComposer } from "../src/comments/Thread";
import { ScanScreen } from "../src/labels/ScanScreen";
import { HumText } from "../src/shell/ui";
import {
  useTapInTheClear,
  useWindowLeave,
  type WindowHandle,
} from "../src/shell/window-leave";

/** Says which pressed notification may open now. */
export function PressedTap({
  tap,
  over,
  onStays,
}: {
  tap: { opens: string } | null;
  over: RefObject<WindowHandle | null>;
  onStays: () => void;
}) {
  const clear = useTapInTheClear(tap, over, onStays);
  return <HumText type="body">{clear?.opens ?? "nothing"}</HumText>;
}

/** A window that can be asked to leave, and the camera open in it. */
export function ScanOver({
  ref,
  open,
}: {
  ref: RefObject<WindowHandle | null>;
  open: boolean;
}) {
  const { leave } = useWindowLeave(() => {});
  useImperativeHandle(ref, () => ({ dismiss: leave }));
  return open ? (
    <ScanScreen
      siteName="Riverside plant"
      resolve={async () => ({ outcome: "unknown" })}
      matches={() => []}
      decide={() => ({ outcome: "unknown" })}
      nameOfSite={() => ""}
      opening={null}
      onClearOpening={() => {}}
      onOpen={() => {}}
      onSwitch={() => {}}
      onClose={() => {}}
    />
  ) : (
    <HumText type="body">the transfer</HumText>
  );
}

/** A window that can be asked to leave, and a comment being written over it. */
export function CommentOver({
  ref,
  open,
  thread,
}: {
  ref: RefObject<WindowHandle | null>;
  open: boolean;
  thread: Parameters<typeof PhoneCommentComposer>[0]["thread"];
}) {
  const { leave } = useWindowLeave(() => {});
  useImperativeHandle(ref, () => ({ dismiss: leave }));
  return (
    <PhoneCommentComposer
      thread={thread}
      label="PO-0005"
      controls={{
        editing: open ? { comment: null } : null,
        start: () => {},
        edit: () => {},
        close: () => {},
      }}
    />
  );
}
