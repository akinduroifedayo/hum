/**
 * How much ordinary plant life surrounds the planted records. Both profiles
 * plant the same ones, so every question has the same answer in each.
 */
export const profiles = {
  small: {
    assets: 60,
    jobs: 240,
    parts: 20,
    stops: 30,
    from: "2024-12-02",
  },
  "multi-year": {
    assets: 3200,
    jobs: 14_000,
    parts: 400,
    stops: 1200,
    from: "2020-12-07",
  },
} as const;

export type ProfileName = keyof typeof profiles;
export const isProfile = (name: string): name is ProfileName =>
  Object.hasOwn(profiles, name);
