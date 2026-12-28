import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ExpoSqliteDatabase } from "../src/sync/expo-sqlite-driver.ts";

// Stands in for expo-file-system and expo-sqlite over a real temporary folder,
// so a test can move the app's container the way an iOS update does.

type Part = string | { uri: string };
const join = (parts: Part[]) =>
  parts
    .map((part) => (typeof part === "string" ? part : part.uri))
    .map((part, i) => (i < parts.length - 1 ? part.replace(/\/$/, "") : part))
    .join("/");

export const FileMode = { ReadOnly: "r" };
export const Paths = { document: { uri: "" } };

export class Directory {
  uri: string;
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  create() {
    fs.mkdirSync(fileURLToPath(this.uri), { recursive: true });
  }
}

export class File {
  uri: string;
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  private get at() {
    return fileURLToPath(this.uri);
  }
  get name() {
    return path.basename(this.at);
  }
  get exists() {
    return fs.existsSync(this.at);
  }
  get size() {
    return this.exists ? fs.statSync(this.at).size : 0;
  }
  copySync(to: File) {
    fs.copyFileSync(this.at, to.at, fs.constants.COPYFILE_EXCL);
  }
  async copy(to: File) {
    this.copySync(to);
  }
  moveSync(to: File) {
    fs.renameSync(this.at, to.at);
    this.uri = to.uri;
  }
  delete() {
    fs.unlinkSync(this.at);
  }
  open() {
    const fd = fs.openSync(this.at, "r");
    return {
      offset: 0,
      async readBytes(length: number) {
        const out = new Uint8Array(length);
        return out.subarray(0, fs.readSync(fd, out, 0, length, this.offset));
      },
      close: () => fs.closeSync(fd),
    };
  }
}

export function openDatabaseSync(name: string): ExpoSqliteDatabase {
  const db = new DatabaseSync(
    path.join(fileURLToPath(Paths.document.uri), name),
  );
  return {
    execSync: (source) => db.exec(source),
    runSync: (source, params) => db.prepare(source).run(...params),
    getFirstSync: <T>(source: string, params: (string | number | null)[]) =>
      (db.prepare(source).get(...params) as T | undefined) ?? null,
    getAllSync: <T>(source: string, params: (string | number | null)[]) =>
      db.prepare(source).all(...params) as T[],
    withTransactionSync(task) {
      db.exec("BEGIN");
      try {
        task();
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    closeSync: () => db.close(),
  };
}

/** Installs the app in a new container, moving what an earlier install kept. */
export function installAt(applications: string, container: string) {
  const documents = path.join(applications, container, "Documents");
  if (Paths.document.uri)
    fs.renameSync(
      path.dirname(fileURLToPath(Paths.document.uri)),
      path.dirname(documents),
    );
  else fs.mkdirSync(documents, { recursive: true });
  Paths.document.uri = `${pathToFileURL(documents).href}/`;
}
