// Before all code that may sort.
import "./src/to-sorted";
// First, so a push that wakes the app headless finds its task (#414).
import "./src/push/phone";
import { registerRootComponent } from "expo";
import { App } from "./App";

registerRootComponent(App);
