/**
 * When an answer would count as "sure", fixed before any result. It looks at
 * the trials alone: not at the truth, and not at what the model says of itself.
 */
export const RULE = {
  version: 1,
  /** How many trials a run needs. More is allowed, and all must agree. */
  trials_at_least: 3,
  sure_when:
    "every trial gave the identical value, none abstained or failed, and Hum showed it every time",
  tuned_on: null,
  /** Of the sure answers, in whole numbers: correct * 100 >= sure * percent. */
  precision_percent: 98,
  confidence_percent: 95,
  /** Sure answers without a mistake that show 98% at one-sided 95%, if each is independent. */
  sure_answers_for_the_bound: 149,
  coverage_target: "awaits Ife after the first measurement",
} as const;

export const meetsBar = (correct: number, sure: number): boolean =>
  sure > 0 && correct * 100 >= sure * RULE.precision_percent;

/**
 * The exact one-sided 95% lower bound on a share (Clopper-Pearson), or null
 * with nothing to go on: the share at which this many right answers or more
 * would still come up one time in twenty.
 */
export function lowerBound(correct: number, count: number): number | null {
  if (count === 0) return null;
  if (correct === 0) return 0;
  const miss = 1 - RULE.confidence_percent / 100;
  const chanceOfAtLeast = (share: number): number => {
    let term = 0;
    for (let i = 0; i < correct; i++)
      term += Math.log(count - i) - Math.log(i + 1);
    let total = 0;
    for (let k = correct; k <= count; k++) {
      const rest = count - k === 0 ? 0 : (count - k) * Math.log1p(-share);
      total += Math.exp(term + k * Math.log(share) + rest);
      term += Math.log(count - k) - Math.log(k + 1);
    }
    return total;
  };
  let [low, high] = [0, 1];
  for (let step = 0; step < 60; step++) {
    const middle = (low + high) / 2;
    if (chanceOfAtLeast(middle) < miss) low = middle;
    else high = middle;
  }
  return low;
}
