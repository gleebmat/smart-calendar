/**
 * Runs the whole corpus and prints accuracy per field plus the first failures of each kind.
 * Every case must pass: a wrong field costs the user more time than typing it.
 */
import { describe, expect, it } from 'vitest';
import { parseEvent } from '../index';
import type { Case } from './generate';
import { generateCorpus } from './generate';
import { realistic } from './realistic';

const now = new Date(2026, 11, 3, 10, 0);
const pad = (n: number) => String(n).padStart(2, '0');
const at = (d: Date | null) =>
  d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : 'none';

type Field = 'title' | 'start' | 'end' | 'allDay' | 'location' | 'kind';

function check(c: Case) {
  const got = parseEvent(c.text, { now });
  const errors: { field: Field; got: string; want: string }[] = [];
  const cmp = (field: Field, g: string, w: string) => g !== w && errors.push({ field, got: g, want: w });
  cmp('title', got.title, c.want.title);
  cmp('start', at(got.start), c.want.start);
  if (c.want.end) cmp('end', at(got.end), c.want.end);
  cmp('allDay', String(got.allDay), String(c.want.allDay));
  cmp('location', got.location, c.want.location);
  cmp('kind', got.kind, c.want.kind);
  return errors;
}

function run(name: string, cases: Case[]) {
  it(`${name}: ${cases.length} cases`, () => {
    const failures: string[] = [];
    const byField = new Map<Field, number>();
    for (const c of cases) {
      const errs = check(c);
      for (const er of errs) byField.set(er.field, (byField.get(er.field) ?? 0) + 1);
      if (errs.length)
        failures.push(`${JSON.stringify(c.text)}\n    ${errs.map((x) => `${x.field}: got ${JSON.stringify(x.got)} want ${JSON.stringify(x.want)}`).join('\n    ')}`);
    }
    const summary = [...byField].map(([f, n]) => `${f} ${(100 - (n / cases.length) * 100).toFixed(1)}%`).join(', ');
    if (failures.length) {
      // Group by message so the report shows distinct problems, not 300 copies of one.
      const unique = [...new Set(failures)];
      throw new Error(
        `${failures.length}/${cases.length} failed (${summary})\n\n${unique.slice(0, Number((globalThis as { process?: { env: Record<string, string> } }).process?.env.SHOW ?? 25)).join('\n\n')}`,
      );
    }
    expect(failures).toHaveLength(0);
  });
}

describe('recognition corpus', () => {
  const all = generateCorpus();
  run('generated English', all.filter((c) => c.lang === 'en'));
  run('generated German', all.filter((c) => c.lang === 'de'));
  run('realistic text', realistic);
});
