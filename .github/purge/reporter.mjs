// Temporary: one line per finished test, so ten runs can be compared.
import { relative } from 'node:path';
export default async function* (source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const row = [
      type === 'test:fail' ? 'F' : data.skip !== undefined ? 'S' : 'P',
      data.details?.type === 'suite' ? 'suite' : 'test',
      data.nesting,
      Math.round(data.details?.duration_ms * 100) / 100,
      data.file ? relative(process.env.GITHUB_WORKSPACE ?? process.cwd(), data.file) : '?',
      data.line ?? 0,
      data.name,
    ];
    yield `@@${JSON.stringify(row)}\n`;
    if (type === 'test:fail') {
      const e = data.details?.error;
      yield `!!${JSON.stringify([data.name, String(e?.cause?.stack ?? e?.message ?? e).slice(0, 3000)])}\n`;
    }
  }
}
