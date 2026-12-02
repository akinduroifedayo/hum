import "@hum/tokens/tokens.css";
import "./primitives.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { TokensSample } from "./TokensSample.tsx";
import { pageForPath } from "./tokens-sample.ts";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

createRoot(root).render(
  <StrictMode>
    {pageForPath(window.location.pathname) === "tokens" ? (
      <TokensSample />
    ) : (
      <App />
    )}
  </StrictMode>,
);
