import { describe, expect, it } from 'vitest';
import { fromOutlook } from './accounts';

describe('Outlook events (Microsoft Graph, times in UTC)', () => {
  it('a timed event keeps its moment', () => {
    const d = fromOutlook(
      {
        id: 'AAMk1',
        subject: 'Team sync',
        start: { dateTime: '2026-12-08T13:30:00.0000000', timeZone: 'UTC' },
        end: { dateTime: '2026-12-08T14:00:00.0000000', timeZone: 'UTC' },
        isAllDay: false,
        location: { displayName: 'Room 4.12' },
        bodyPreview: 'Agenda in the doc ',
      },
      'green',
    )!;
    expect(d.start).toBe('2026-12-08T13:30:00.000Z');
    expect(d.end).toBe('2026-12-08T14:00:00.000Z');
    expect(d.location).toBe('Room 4.12');
    expect(d.description).toBe('Agenda in the doc');
    expect(d.color).toBe('green');
  });

  it('an all-day event is that local day, its end inclusive', () => {
    const d = fromOutlook(
      { id: 'x', subject: 'Holiday', isAllDay: true, start: { dateTime: '2026-12-24T00:00:00.0000000' }, end: { dateTime: '2026-12-26T00:00:00.0000000' } },
      'violet',
    )!;
    expect(new Date(d.start).getDate()).toBe(24);
    expect(new Date(d.end).getDate()).toBe(25);
    expect(d.allDay).toBe(true);
  });

  it('cancelled events and events without times are left out', () => {
    expect(fromOutlook({ id: 'c', isCancelled: true, start: { dateTime: '2026-12-08T10:00:00' }, end: { dateTime: '2026-12-08T11:00:00' } }, 'blue')).toBeNull();
    expect(fromOutlook({ id: 'd', subject: 'x' }, 'blue')).toBeNull();
  });
});
