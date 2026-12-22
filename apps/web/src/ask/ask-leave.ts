import { type Asked, type AskNow, askedStillStands } from "./ask-model.ts";

/** The open leave prompt for something Ask Hum wants to show. */
export interface AskLeaving {
  intro: string;
  asked: Asked;
  /** The person chose to leave, and Hum is asking the server again. */
  checking: boolean;
}

export interface AskLeaveRuns {
  now: AskNow;
  show: (asked: Asked) => void;
  refuse: (asked: Asked) => void;
}

/**
 * Keeps the prompt over the page until the server answers, so nothing can be
 * typed into edits about to go. `latest` is read after the check, not before.
 */
export function askLeave(draw: (leaving: AskLeaving | null) => void) {
  let checking: Asked | null = null;
  const cancel = () => {
    checking = null;
    draw(null);
  };
  return {
    cancel,
    async leave(
      intro: string,
      asked: Asked,
      latest: () => AskLeaveRuns,
    ): Promise<void> {
      if (checking === asked) return;
      checking = asked;
      draw({ intro, asked, checking: true });
      const stands = await askedStillStands(asked, () => latest().now);
      if (checking !== asked) return;
      cancel();
      if (stands) latest().show(asked);
      else latest().refuse(asked);
    },
  };
}
