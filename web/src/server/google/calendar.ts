/** His Google Calendar, the primary one. */
import type { CalendarItem } from '../../lib/contract.ts';
import { addDays, dayOf, HOUR, startOfDay } from '../time.ts';
import type { Docs, EventInput } from '../tool.ts';
import { google } from './auth.ts';

const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

/** Google gives whole days as dates, with the end the day after the last one. */
function item(raw: any, timeZone: string): CalendarItem {
  const allDay = Boolean(raw.start?.date);
  const at = (side: any) => (side.date ? startOfDay(side.date, timeZone) : new Date(side.dateTime)).toISOString();
  return { id: `google:${raw.id}`, title: raw.summary || '(sin título)', start: at(raw.start), end: at(raw.end), ...(allDay ? { allDay } : {}), ...(raw.location ? { location: raw.location } : {}) };
}

/** `q`: only the ones that mention it. */
export async function googleEvents(docs: Docs, from: Date, to: Date, timeZone: string, q = ''): Promise<CalendarItem[]> {
  const query = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: from.toISOString(), timeMax: to.toISOString(), maxResults: '250', ...(q ? { q } : {}) });
  const found = await google(docs, `${EVENTS}?${query}`);
  return (found.items ?? []).filter((raw: any) => raw.status !== 'cancelled' && raw.start).map((raw: any) => item(raw, timeZone));
}

export async function addGoogleEvent(docs: Docs, { title, start, end, allDay, location, notes }: EventInput, timeZone: string): Promise<CalendarItem> {
  const from = new Date(start);
  const day = (at: Date) => ({ date: dayOf(at, timeZone) });
  const when = allDay
    ? { start: day(from), end: { date: addDays(dayOf(end ? new Date(Date.parse(end) - 1) : from, timeZone), 1) } }
    : { start: { dateTime: start, timeZone }, end: { dateTime: end ?? new Date(from.getTime() + HOUR).toISOString(), timeZone } };
  return item(await google(docs, EVENTS, { summary: title, ...when, ...(location ? { location } : {}), ...(notes ? { description: notes } : {}) }), timeZone);
}
