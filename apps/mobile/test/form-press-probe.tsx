import { View } from "react-native";
import { leaveOpenForms } from "../src/sites/leave-form.ts";

/** Hands a test what a pressed notification asks the open forms. */
export function PressForms({
  press,
}: {
  press: { now: typeof leaveOpenForms | null };
}) {
  press.now = leaveOpenForms;
  return <View />;
}
