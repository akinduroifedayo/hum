import { useEffect, useState } from "react";
import { BackHandler } from "react-native";
import { createBackStack } from "./back.ts";

// The app's one BackHandler listener; screens reach it only through useBack.
const stack = createBackStack();
let listening = false;

/** A window hears Back in place of the app: this hands it to the screen on top. */
export const goBack = () => {
  stack.back();
};

/**
 * Android Back runs `onBack` while `enabled` and this screen is the top one
 * answering Back (see `back.ts`). A screen opened over this one takes Back
 * first, so a parent never needs to turn its handler off for a child.
 */
export function useBack(onBack: () => void, enabled = true) {
  const [place] = useState(stack.place);
  useEffect(() => {
    if (!enabled) return;
    if (!listening) {
      BackHandler.addEventListener("hardwareBackPress", stack.back);
      listening = true;
    }
    return stack.open(place, onBack);
  }, [place, enabled, onBack]);
}
