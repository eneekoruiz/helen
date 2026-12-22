/** Appointments: the tasks of his event lists in Recordatorios, and Google Calendar when it is connected. */
import type { CalendarItem, TaskItem } from '../lib/contract.ts';
import { NO_GOOGLE } from './google/auth.ts';
import { addGoogleEvent, googleEvents } from './google/calendar.ts';
import { ApiError } from './http.ts';
import type { StoreTasks } from './tasks.ts';
import { DAY, HOUR, MINUTE } from './time.ts';
import type { Calendar, Docs, EventInput } from './tool.ts';

export class StoreCalendar implements Calendar {
  private readonly tasks: StoreTasks;
  private readonly google?: { docs: Docs; timeZone: string };
  /** `google` is left out in the demo: nothing there leaves the server. */
  constructor(tasks: StoreTasks, google?: { docs: Docs; timeZone: string }) {
    this.tasks = tasks;
    this.google = google;
  }

  private get connected() {
    return this.google && this.google.docs.read('google', NO_GOOGLE).refresh ? this.google : undefined;
  }

  async between(from: Date, to: Date): Promise<CalendarItem[]> {
    const mine = this.tasks
      .all()
      .filter((task) => task.due && !task.done && this.tasks.kind(task.listId) === 'events')
      .map((task) => this.event(task))
      .filter((event) => new Date(event.start) < to && new Date(event.end) > from);
    const google = this.connected;
    return [...mine, ...(google ? await this.fromGoogle(google, from, to, mine) : [])].sort((a, b) => a.start.localeCompare(b.start));
  }

  /** When Google fails, the day is not shown as free: an entry says what is missing. */
  private async fromGoogle({ docs, timeZone }: { docs: Docs; timeZone: string }, from: Date, to: Date, mine: CalendarItem[]): Promise<CalendarItem[]> {
    try {
      const there = await googleEvents(docs, from, to, timeZone);
      // The same appointment written in both places is one.
      return there.filter((event) => !mine.some((other) => other.title === event.title && other.start === event.start));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return [{ id: 'google:error', title: 'No he podido leer Google Calendar', start: from.toISOString(), end: to.toISOString(), allDay: true }];
    }
  }

  async add(event: EventInput): Promise<CalendarItem> {
    const google = this.connected;
    if (google) return addGoogleEvent(google.docs, event, google.timeZone);
    const { title, start, end, allDay, location, notes } = event;
    const list = this.tasks.lists().find(({ kind }) => kind === 'events');
    const [task] = await this.tasks.add([{ title, due: start, allDay, list: list?.id, notes: [location && `Lugar: ${location}`, notes].filter(Boolean).join('\n') || undefined }]);
    return { ...this.event(task!), ...(end ? { end } : {}), ...(location ? { location } : {}) };
  }

  private event(task: TaskItem): CalendarItem {
    const raw = this.tasks.raw(task.id);
    const start = new Date(task.due!);
    const length = task.allDay ? DAY : raw?.duration > 0 ? raw!.duration * MINUTE : HOUR;
    const location = raw?.locationName ?? raw?.location?.address ?? /^Lugar: (.+)$/m.exec(task.notes ?? '')?.[1];
    return { id: task.id, title: task.title, start: task.due!, end: new Date(start.getTime() + length).toISOString(), ...(task.allDay ? { allDay: true } : {}), ...(location ? { location } : {}) };
  }
}
