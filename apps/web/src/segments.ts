/**
 * The choice a SegmentedControl reports: its selection holds the one key the
 * person picked (the control can't be emptied, so none means nothing to do).
 */
export function onChoice<T extends string>(choose: (key: T) => void) {
  return (keys: ReadonlySet<string | number>) => {
    const [key] = keys;
    if (key !== undefined) choose(String(key) as T);
  };
}
