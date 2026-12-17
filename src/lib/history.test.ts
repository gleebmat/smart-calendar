import { beforeEach, describe, expect, it } from 'vitest';
import type { CalendarEvent, EventDraft } from './model';
import type { EventStore } from './store';
import { duplicates, labelNext, loadHistory, withHistory } from './history';

const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) },
  window: { addEventListener() {}, removeEventListener() {} },
});

let n = 0;
function fake(): EventStore {
  let list: CalendarEvent[] = [];
  const stamp = (d: EventDraft): CalendarEvent =>
    ({ ...d, id: d.id ?? `e${++n}`, createdAt: `2026-01-01T00:00:0${n % 10}Z`, updatedAt: `t${++n}` }) as CalendarEvent;
  return {
    all: async () => [...list],
    save: async (d) => { const e = stamp(d); list = [...list.filter((x) => x.id !== e.id), e]; return e; },
    saveMany: async (ds) => { list = [...list, ...ds.map(stamp)]; return ds.length; },
    remove: async (id) => { list = list.filter((x) => x.id !== id); },
    putMany: async (ds) => { for (const d of ds) { const e = stamp(d); list = [...list.filter((x) => x.id !== e.id), e]; } return ds.length; },
    removeSeries: async () => 0,
    replaceSource: async () => 0,
    applyRemote: async (put, rm) => { list = [...list.filter((x) => !rm.includes(x.id) && !put.some((p) => p.id === x.id)), ...put]; },
  };
}
const draft = (title: string, h = 9): EventDraft =>
  ({ title, start: `2026-12-08T0${h}:00:00Z`, end: `2026-12-08T0${h + 1}:00:00Z`, allDay: false, kind: 'event', location: '', description: '', color: 'blue', source: 'manual' }) as unknown as EventDraft;

describe('history', () => {
  beforeEach(() => mem.clear());

  it('undoes an import', async () => {
    const s = withHistory(fake());
    await s.save(draft('Kept'));
    await new Promise((r) => setTimeout(r, 1600)); // a separate action
    labelNext('Imported 2 events from a file');
    await s.saveMany([draft('A'), draft('B', 7)]);
    const last = loadHistory().at(-1)!;
    expect(last.label).toBe('Imported 2 events from a file');
    await s.undo(last.id);
    expect((await s.all()).map((e) => e.title)).toEqual(['Kept']);
  });

  it('brings back what was deleted and how it was before an edit', async () => {
    const s = withHistory(fake());
    const e = await s.save(draft('Old'));
    mem.clear();
    await s.save({ ...draft('New'), id: e.id });
    expect(loadHistory()[0].label).toBe('Changed “Old”');
    await s.undo(loadHistory()[0].id);
    expect((await s.all())[0].title).toBe('Old');
    mem.clear();
    await s.remove(e.id);
    await s.undo(loadHistory()[0].id);
    expect((await s.all())[0].title).toBe('Old');
  });

  it('finds the extra copies: keeps the connected calendar one, then the oldest', () => {
    const mk = (id: string, created: string, title = 'Gym', src?: string) =>
      ({ ...draft(title), id, createdAt: created, updatedAt: created, externalSource: src }) as CalendarEvent;
    const own = (e: CalendarEvent) => !e.externalSource || e.externalSource === 'ics';
    const plan = duplicates(
      [mk('b', '2026-02'), mk('a', '2026-01'), mk('c', '2026-03', ' gym ', 'ics'), mk('d', '2026-01', 'Other'),
       mk('s', '2026-05', 'Other', 'sub:x'),
       ...[1, 2, 3].flatMap((i) => [mk(`p${i}`, '2026-01', `L${i}`, 'sub:p'), mk(`q${i}`, '2026-01', `L${i}`, 'sub:q')])],
      own,
    );
    expect(plan.remove.map((e) => e.id).sort()).toEqual(['a', 'b', 'c', 'd'].filter((x) => x !== 'a').sort());
    expect(plan.sameCalendars).toEqual([{ of: 'sub:p', source: 'sub:q', copies: 3 }]);
  });
});
