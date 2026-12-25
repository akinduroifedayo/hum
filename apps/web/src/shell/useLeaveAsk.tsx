import { t } from "@hum/i18n/web";
import { useState } from "react";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";

/**
 * Asks before a form with something unsaved in it goes away. `close` is for
 * its ×, Escape and Cancel; `question` goes beside the form.
 */
export function useLeaveAsk({
  dirty,
  intro = t("web.leaveAsk.entered"),
  onClose,
}: {
  dirty: boolean;
  /** What is lost, when the shared sentence doesn't fit. */
  intro?: string;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState(false);
  // Losing access can take the form away while the question is up.
  if (asking && !dirty) setAsking(false);
  return {
    close: () => (dirty ? setAsking(true) : onClose()),
    question: asking ? (
      <LeaveDialog
        intro={intro}
        onStay={() => setAsking(false)}
        onLeave={() => {
          setAsking(false);
          onClose();
        }}
      />
    ) : null,
  };
}
