import { TextButton } from "../src/auth/ui";
import { useWeekConflicts } from "../src/work-orders/useWeekConflicts";
import type { WeekApi } from "../src/work-orders/week-api";

/** Draws what the week would say about its conflicts, and nothing else. */
export function ConflictsParent(props: {
  api: WeekApi | null;
  weekStart: string;
  revision: number;
}) {
  const { note } = useWeekConflicts(props);
  return <TextButton label={note ?? "checked"} onPress={() => {}} />;
}
