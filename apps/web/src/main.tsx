import "./fonts.css";
import "@hum/tokens/tokens.css";
import "./primitives.css";
import "./shell.css";
import { sampleSession, withRole } from "@hum/session";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Shell } from "./shell/Shell.tsx";
import { roleFromSearch } from "./shell-model.ts";
import { TokensSample } from "./TokensSample.tsx";
import { pageForPath } from "./tokens-sample.ts";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

const previewRole = roleFromSearch(window.location.search, import.meta.env.DEV);
const session = previewRole
  ? withRole(sampleSession, previewRole)
  : sampleSession;

const pages = {
  shell: () => <Shell session={session} sync={{ kind: "synced" }} />,
  tokens: () => <TokensSample />,
  health: () => <App />,
};
const Page = pages[pageForPath(window.location.pathname)];

createRoot(root).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
