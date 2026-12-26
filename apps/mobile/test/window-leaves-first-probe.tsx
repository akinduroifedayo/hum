import {
  type ReactNode,
  type RefObject,
  useImperativeHandle,
  useState,
} from "react";
import { PhoneCommentComposer } from "../src/comments/Thread";
import { ScanScreen } from "../src/labels/ScanScreen";
import { HumText, Press } from "../src/shell/ui";
import { Modal } from "../src/shell/window";
import {
  useTapInTheClear,
  useWindowLeave,
  type WindowHandle,
} from "../src/shell/window-leave";
import { useLeaveForm } from "../src/sites/leave-form.ts";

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

/** A form open under a pressed notification. */
function OpenForm({
  changed,
  editing,
  keep,
}: {
  changed: boolean;
  editing: string | null;
  keep?: () => void;
}) {
  useLeaveForm(changed, editing, keep);
  return null;
}
export function PressedOverForm({
  form,
  ...press
}: {
  form: Parameters<typeof OpenForm>[0] | null;
} & Parameters<typeof PressedTap>[0]) {
  return (
    <>
      <PressedTap {...press} />
      {form ? <OpenForm {...form} /> : null}
    </>
  );
}

/** The shell with a pressed notification, and windows one inside the other. */
export function PressedOver({
  windows,
  ...press
}: { windows: boolean[] } & Parameters<typeof PressedTap>[0]) {
  const stack = windows.reduceRight<ReactNode>(
    (inside, visible) => <Modal visible={visible}>{inside}</Modal>,
    null,
  );
  return (
    <>
      <PressedTap {...press} />
      {stack}
    </>
  );
}

/** A page being filled in, and the camera or list open in it. */
function Filling({ open }: { open: boolean }) {
  const [words, setWords] = useState("");
  return (
    <Modal>
      <HumText type="body">{words}</HumText>
      <Press label="Type" onPress={() => setWords("the belt slips")} />
      <Modal visible={open}>{null}</Modal>
    </Modal>
  );
}

/** The app's two places for a page over the shell, and what a press does. */
export function PagesUnderPress({
  tap,
  open,
  at,
  wired,
}: {
  tap: { opens: string } | null;
  open: boolean;
  at: "screen" | "labelScreen";
  wired: (sets: {
    setScreen: (to: null) => void;
    setLabelScreen: (to: null) => void;
  }) => { onPushTapDropped: () => void };
}) {
  const [screen, setScreen] = useState<string | null>(at);
  const [labelScreen, setLabelScreen] = useState<string | null>(at);
  const { onPushTapDropped } = wired({ setScreen, setLabelScreen });
  return (
    <>
      <PressedTap
        tap={tap}
        over={{ current: null }}
        onStays={onPushTapDropped}
      />
      {(at === "screen" ? screen : labelScreen) ? (
        <Filling open={open} />
      ) : null}
    </>
  );
}

/** A purchase opened from a work order: its window stands in the order's. */
export function NoticeInOrder({
  ref,
}: {
  ref: RefObject<WindowHandle | null>;
}) {
  const { leave, modal } = useWindowLeave(() => {});
  useImperativeHandle(ref, () => ({ dismiss: leave }));
  return (
    <Modal>
      <HumText type="body">the order</HumText>
      <Modal {...modal}>
        <HumText type="body">the purchase</HumText>
      </Modal>
    </Modal>
  );
}

/** A window that can be asked to leave, and the camera open in it. */
export function ScanOver({
  ref,
  open,
}: {
  ref: RefObject<WindowHandle | null>;
  open: boolean;
}) {
  const { leave, modal } = useWindowLeave(() => {});
  useImperativeHandle(ref, () => ({ dismiss: leave }));
  return (
    <Modal {...modal}>
      {open ? (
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
      )}
    </Modal>
  );
}

/** The sheet a comment is written in, as far as it is a window. */
export function DetentSheet({ children }: { children: ReactNode }) {
  return <Modal>{children}</Modal>;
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
  const { leave, modal } = useWindowLeave(() => {});
  useImperativeHandle(ref, () => ({ dismiss: leave }));
  return (
    <Modal {...modal}>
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
    </Modal>
  );
}
