import { describe, expect, it } from 'vitest';
import type { CopyBackend, CopyDoc, CopyState, Device } from './cloudCopy';
import { mergeCopy, syncCopy } from './cloudCopy';
import type { CalendarEvent } from './model';

const ev = (id: string, updatedAt: string, title = id): CalendarEvent => ({
  id,
  title,
  start: '2026-12-10T10:00:00.000Z',
  end: '2026-12-10T11:00:00.000Z',
  allDay: false,
  kind: 'event',
  location: '',
  description: '',
  color: 'blue',
  source: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt,
});

/** The account's storage: one file, a version number, and a conditional write. */
class FakeCloud implements CopyBackend {
  text: string | null = null;
  version = 0;
  writes = 0;
  async peek() {
    return this.text === null ? null : { fileId: 'f1', tag: String(this.version) };
  }
  async read() {
    return { doc: this.text ? (JSON.parse(this.text) as CopyDoc) : null, fileId: this.text === null ? null : 'f1', tag: this.text === null ? null : String(this.version) };
  }
  async write(doc: CopyDoc, _fileId: string | null, ifTag: string | null) {
    if (ifTag !== null && ifTag !== String(this.version)) return null;
    this.text = JSON.stringify(doc);
    this.version++;
    this.writes++;
    return { fileId: 'f1', tag: String(this.version) };
  }
}

/** A device: its events and its sync state. */
class Phone implements Device {
  events = new Map<string, CalendarEvent>();
  state: CopyState = { base: {} };
  async own() {
    return [...this.events.values()];
  }
  async apply(put: CalendarEvent[], remove: string[]) {
    for (const id of remove) this.events.delete(id);
    for (const e of put) this.events.set(e.id, e);
  }
  add(e: CalendarEvent) {
    this.events.set(e.id, e);
  }
  async sync(cloud: FakeCloud, at = '2026-12-05T12:00:00.000Z') {
    this.state = await syncCopy(cloud, this, this.state, () => new Date(at));
  }
  titles() {
    return [...this.events.values()].map((e) => e.title).sort();
  }
}

describe('SMAC copy in the account (laptop and phone)', () => {
  it('an event made on the laptop appears on the phone', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    const phone = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z', 'Dentist'));
    await laptop.sync(cloud);
    await phone.sync(cloud);
    expect(phone.titles()).toEqual(['Dentist']);
  });

  it('events made on both before signing in are kept, none lost', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    const phone = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z', 'Dentist'));
    phone.add(ev('b', '2026-12-01T09:05:00.000Z', 'Gym'));
    await laptop.sync(cloud);
    await phone.sync(cloud);
    await laptop.sync(cloud);
    expect(laptop.titles()).toEqual(['Dentist', 'Gym']);
    expect(phone.titles()).toEqual(['Dentist', 'Gym']);
  });

  it('the newer edit wins', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    const phone = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z', 'Dentist'));
    await laptop.sync(cloud);
    await phone.sync(cloud);
    laptop.add(ev('a', '2026-12-02T09:00:00.000Z', 'Dentist 15:00'));
    phone.add(ev('a', '2026-12-02T10:00:00.000Z', 'Dentist 16:00'));
    await laptop.sync(cloud);
    await phone.sync(cloud);
    await laptop.sync(cloud);
    expect(laptop.titles()).toEqual(['Dentist 16:00']);
    expect(phone.titles()).toEqual(['Dentist 16:00']);
  });

  it('a deletion on one device reaches the other', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    const phone = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z', 'Dentist'));
    laptop.add(ev('b', '2026-12-01T09:00:00.000Z', 'Gym'));
    await laptop.sync(cloud);
    await phone.sync(cloud);
    phone.events.delete('a');
    await phone.sync(cloud);
    await laptop.sync(cloud);
    expect(laptop.titles()).toEqual(['Gym']);
  });

  it('an edit after a deletion elsewhere brings the event back', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    const phone = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z', 'Dentist'));
    await laptop.sync(cloud);
    await phone.sync(cloud);
    phone.events.delete('a');
    await phone.sync(cloud, '2026-12-03T09:00:00.000Z');
    laptop.add(ev('a', '2026-12-04T09:00:00.000Z', 'Dentist moved'));
    await laptop.sync(cloud, '2026-12-04T10:00:00.000Z');
    await phone.sync(cloud, '2026-12-04T11:00:00.000Z');
    expect(phone.titles()).toEqual(['Dentist moved']);
  });

  it('nothing changed: no download, no write', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z'));
    await laptop.sync(cloud);
    const writes = cloud.writes;
    await laptop.sync(cloud);
    await laptop.sync(cloud);
    expect(cloud.writes).toBe(writes);
  });

  it('a write in between is merged, not overwritten', async () => {
    const cloud = new FakeCloud();
    const laptop = new Phone();
    const phone = new Phone();
    laptop.add(ev('a', '2026-12-01T09:00:00.000Z', 'Dentist'));
    await laptop.sync(cloud);
    // The phone writes while the laptop is between reading and writing.
    const realWrite = cloud.write.bind(cloud);
    let once = true;
    cloud.write = async (doc, fileId, ifTag) => {
      if (once) {
        once = false;
        phone.add(ev('b', '2026-12-02T09:00:00.000Z', 'Gym'));
        await phone.sync(Object.assign(new FakeCloud(), cloud, { write: realWrite, peek: cloud.peek.bind(cloud), read: cloud.read.bind(cloud) }));
      }
      return realWrite(doc, fileId, ifTag);
    };
    laptop.add(ev('c', '2026-12-02T10:00:00.000Z', 'Call'));
    await laptop.sync(cloud);
    expect(laptop.titles()).toEqual(['Call', 'Dentist', 'Gym']);
  });

  it('an empty or broken file never deletes events here', () => {
    const local = [ev('a', '2026-12-01T09:00:00.000Z')];
    const m = mergeCopy(local, null, {}, new Date('2026-12-05T00:00:00Z'));
    expect(m.remove).toEqual([]);
    expect(m.doc.events.map((e) => e.id)).toEqual(['a']);
  });

  it('old tombstones are dropped after a while', () => {
    const doc: CopyDoc = { app: 'smac', version: 1, savedAt: '', events: [], deleted: { old: '2026-01-01T00:00:00.000Z', fresh: '2026-12-01T00:00:00.000Z' } };
    const m = mergeCopy([], doc, {}, new Date('2026-12-05T00:00:00Z'));
    expect(Object.keys(m.doc.deleted)).toEqual(['fresh']);
  });
});
