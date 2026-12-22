/** Appointments: the tasks of his event lists in Recordatorios. Google Calendar joins them when it is connected. */
import type { CalendarItem, TaskItem } from '../lib/contract.ts';
import type { StoreTasks } from './tasks.ts';
import { DAY, HOUR, MINUTE } from './time.ts';
import type { Calendar, EventInput } from './tool.ts';

export class StoreCalendar implements Calendar {
  private readonly tasks: StoreTasks;
  constructor(tasks: StoreTasks) {
    this.tasks = tasks;
  }

  async between(from: Date, to: Date): Promise<CalendarItem[]> {
    return this.tasks
      .all()
      .filter((task) => task.due && !task.done && this.tasks.kind(task.listId) === 'events')
      .map((task) => this.event(task))
      .filter((event) => new Date(event.start) < to && new Date(event.end) > from)
      .sort((a, b) => a.start.localeCompare(b.start));
  }

  async add({ title, start, end, allDay, location, notes }: EventInput): Promise<CalendarItem> {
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
