import "./fonts.css";
import "@hum/tokens/tokens.css";
import "./primitives.css";
import "./shell.css";
import "./parts.css";
import { purchaseFixture } from "@hum/session";
import { createRoot } from "react-dom/client";
import { Purchases } from "./Purchases.tsx";

const root = document.getElementById("root");
if (import.meta.env.DEV && root) {
  createRoot(root).render(<Purchases client={purchaseFixture()} />);
}
