import assert from "node:assert/strict";
import type pg from "pg";

/** A route's answer. Reading a field that is missing or of another type fails, naming the call and the field. */
export class Answer {
  readonly value: unknown;
  readonly #where: string;

  constructor(value: unknown, where: string) {
    this.value = value;
    this.#where = where;
  }

  /** A field of an object, or an entry of a list, where -1 is the last. */
  get(key: string | number): Answer {
    const { value } = this;
    let found: unknown;
    if (Array.isArray(value)) {
      if (typeof key === "number") found = value.at(key);
    } else if (typeof value === "object" && value !== null) {
      found = Reflect.get(value, key);
    }
    const where = `${this.#where}.${key}`;
    assert.ok(found !== undefined, `${where} is missing`);
    return new Answer(found, where);
  }

  text(): string {
    const { value } = this;
    assert.ok(typeof value === "string", `${this.#where} is not text`);
    return value;
  }

  number(): number {
    const { value } = this;
    assert.ok(typeof value === "number", `${this.#where} is not a number`);
    return value;
  }

  list(): Answer[] {
    const { value } = this;
    assert.ok(Array.isArray(value), `${this.#where} is not a list`);
    return value.map((_, index) => this.get(index));
  }

  entries(): [string, Answer][] {
    const { value } = this;
    assert.ok(
      typeof value === "object" && value !== null && !Array.isArray(value),
      `${this.#where} is not an object`,
    );
    return Object.keys(value).map((key) => [key, this.get(key)]);
  }
}

/** The install a phone's changes were queued for, as the phone app sends it (#1487). */
export async function installOf(pool: pg.Pool): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM sync_epoch",
  );
  assert.ok(rows[0]);
  return rows[0].id;
}
