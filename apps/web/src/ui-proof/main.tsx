// The parts proof page (#881): a dev-only entry, never reached from
// `src/main.tsx`. It loads Hum's global CSS in the shipped order, so the
// parts meet every unlayered Hum rule a screen would put beside them, then the
// Tailwind theme map and the page's own layout.
import "../fonts.css";
import "@hum/tokens/tokens.css";
import "../primitives.css";
import "../shell.css";
import "../auth.css";
import "../sites.css";
import "../people.css";
import "../locations.css";
import "../asset-types.css";
import "../assets.css";
import "../meters.css";
import "../audit.css";
import "../labels.css";
import "../conflicts.css";
import "../notifications.css";
import "../flags.css";
import "../work-orders.css";
import "../cost.css";
import "../documents.css";
import "../ai.css";
import "../mail-service.css";
import "../requests.css";
import "../nameplate.css";
import "../planner-week.css";
import "../week.css";
import "../schedule.css";
import "../close-out.css";
import "../checklist.css";
import "../guest.css";
import "../states.css";
import "../ui/theme.css";
import "./proof.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SheetDrag } from "@/sheet-drag.tsx";
import { SheetDragSource } from "@/sheet-drag-slot.tsx";
import { ProofPage } from "./ProofPage.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from ui-proof.html");

createRoot(root).render(
  <StrictMode>
    <SheetDragSource.Provider value={SheetDrag}>
      <ProofPage />
    </SheetDragSource.Provider>
  </StrictMode>,
);
