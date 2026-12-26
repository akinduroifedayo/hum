export const workTypes = [
  "breakdown",
  "corrective",
  "preventive",
  "inspection",
  "safety",
  "improvement",
] as const;
export type WorkType = (typeof workTypes)[number];

export function isWorkType(value: unknown): value is WorkType {
  return (workTypes as readonly unknown[]).includes(value);
}
