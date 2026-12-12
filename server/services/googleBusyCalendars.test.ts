import { describe, expect, it } from 'vitest';
import { googleCalendarsToRead } from './googleBusyCalendars';

describe('googleCalendarsToRead', () => {
  it('always reads the primary calendar, even with no list', () => {
    expect(googleCalendarsToRead([])).toEqual(['primary']);
  });

  it('reads shared and secondary calendars that are ticked', () => {
    expect(
      googleCalendarsToRead([
        { id: 'owner@legalnote.ai', primary: true, selected: true },
        { id: 'family123@group.calendar.google.com', selected: true },
        { id: 'partner@gmail.com', selected: true },
      ]),
    ).toEqual(['primary', 'family123@group.calendar.google.com', 'partner@gmail.com']);
  });

  it('treats a calendar with no selected flag as ticked', () => {
    expect(googleCalendarsToRead([{ id: 'other@gmail.com' }])).toEqual(['primary', 'other@gmail.com']);
  });

  it('skips unticked, hidden and deleted calendars', () => {
    expect(
      googleCalendarsToRead([
        { id: 'a@gmail.com', selected: false },
        { id: 'b@gmail.com', hidden: true },
        { id: 'c@gmail.com', deleted: true },
      ]),
    ).toEqual(['primary']);
  });

  it('skips Google holiday and birthday calendars', () => {
    expect(
      googleCalendarsToRead([
        { id: 'en.uk#holiday@group.v.calendar.google.com', selected: true },
        { id: 'addressbook#contacts@group.v.calendar.google.com', selected: true },
      ]),
    ).toEqual(['primary']);
  });
});
