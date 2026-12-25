import { type ComponentProps, useState } from "react";
import { View } from "react-native";
import { InboxTab } from "../src/inbox/InboxTab";
import { useBack } from "../src/shell/back-handler.ts";
import { Press } from "../src/shell/ui";
import { leaveForm } from "../src/sites/leave-form.ts";

/** The Inbox with the two ways out its page holds, as PhoneShell wires them. */
export function InboxPage({
  onClose,
  ...inbox
}: Omit<ComponentProps<typeof InboxTab>, "onChanged" | "leave"> & {
  onClose: () => void;
}) {
  const [changed, setChanged] = useState(false);
  const leave = (onLeave: () => void) => leaveForm(changed, null, onLeave);
  const back = () => leave(onClose);
  useBack(back);
  return (
    <View>
      <Press label="Back to Inbox" onPress={back} />
      <InboxTab {...inbox} onChanged={setChanged} leave={leave} />
    </View>
  );
}
