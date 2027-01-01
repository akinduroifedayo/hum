/** SQL: a time as the database keeps it, which `Date` would cut to milliseconds. */
export const wholeTime = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
