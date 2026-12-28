/** The part of an iOS path that names one install of the app; an update changes it. */
const CONTAINER =
  /\/Application\/[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\//i;

function isFileName(encoded: string): boolean {
  let name: string;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    return false;
  }
  return !/^\.{0,2}$|[/\\]/.test(name) && !/[?#]/.test(encoded);
}

/**
 * Where a queued photo or recording is now, if an iOS update moved the app
 * after its full path was saved (#1487). `folder` is the person's media folder
 * today. Null for a path that is already current, or that never was a file
 * directly in this folder. Android's folder names no install, so it never moves.
 */
export function movedMediaUri(saved: string, folder: string): string | null {
  const place = (uri: string) => uri.replace(CONTAINER, "/Application/*/");
  const root = `${folder.replace(/\/$/, "")}/`;
  if (!CONTAINER.test(root) || saved.startsWith(root)) return null;
  const from = place(saved);
  const name = from.slice(place(root).length);
  return from.startsWith(place(root)) && isFileName(name) ? root + name : null;
}
