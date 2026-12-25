'use client';

/** Everything of his that can be written by hand, each with its fields. What they save is what she would do if he asked for it. */
import type { Automation, CalendarItem, Contact, Fact, Repeats, TaskItem, Watch, When } from '@/lib/contract';
import { localValue } from '@/lib/dates';

import { useData } from '../HelenProvider';
import EditSheet, { type Field } from './EditSheet';
import Lives from './Lives';

interface Sheet {
  onClose(): void;
}
/** The instant of a day and an hour of here. Without the hour, the beginning of the day. */
const instantOf = (day: string, hour = '00:00'): string => new Date(`${day}T${hour}`).toISOString();

const REPEATS = [['', 'No se repite'], ['day', 'Cada día'], ['week', 'Cada semana'], ['month', 'Cada mes'], ['year', 'Cada año']] as const;

export function TaskForm({ task, onClose }: Sheet & { task?: TaskItem }) {
  const { act, state } = useData();
  const before = task?.due ? localValue(task.due) : '';
  const [day, hour] = [before.slice(0, 10), task?.allDay ? '' : before.slice(11)];
  const lists = state?.lists ?? [];
  const fields: Field[] = [
    { name: 'title', label: 'Qué', value: task?.title, max: 300, required: true },
    { name: 'day', label: 'Día', kind: 'date', value: day },
    { name: 'hour', label: 'Hora, si la tiene', kind: 'time', value: hour },
    { name: 'list', label: 'Lista', kind: 'select', value: task?.listId ?? lists[0]?.id, options: lists.map(({ id, name }) => [id, name] as const) },
    { name: 'repeats', label: 'Se repite', kind: 'select', value: task?.repeats ?? '', options: REPEATS },
    { name: 'priority', label: 'Prioridad', kind: 'select', value: task?.priority ?? 'normal', options: [['high', 'Alta'], ['normal', 'Normal'], ['low', 'Baja']] },
    { name: 'notes', label: 'Notas', kind: 'area', value: task?.notes, max: 2000 },
  ];
  return (
    <EditSheet
      title={task ? 'Cambiar' : 'Nueva tarea'}
      fields={fields}
      onClose={onClose}
      save={(values, tell) => {
        const moved = values.day !== day || values.hour !== hour;
        // Only what he has changed: the app may know more of a date or of how it repeats than there is room for here.
        const change = {
          ...(values.title !== task?.title ? { title: values.title! } : {}),
          ...(values.list && values.list !== task?.listId ? { list: values.list } : {}),
          ...(moved ? { due: values.day ? instantOf(values.day, values.hour || undefined) : null, allDay: !values.hour } : {}),
          ...(values.repeats !== (task?.repeats ?? '') ? { repeats: (values.repeats || null) as Repeats | null } : {}),
          ...(values.priority !== (task?.priority ?? 'normal') ? { priority: values.priority as TaskItem['priority'] } : {}),
          ...(values.notes !== (task?.notes ?? '') ? { notes: values.notes! } : {}),
        };
        return act({ action: 'saveTask', task: { ...(task ? { id: task.id } : {}), ...change } }, undefined, tell);
      }}
      remove={task && { label: 'Borrar', run: (tell) => act({ action: 'delete', id: task.id }, undefined, tell) }}
    />
  );
}

export function EventForm({ event, onClose }: Sheet & { event?: CalendarItem }) {
  const { act } = useData();
  const google = event?.id.startsWith('google:');
  const [start, end] = [event?.start, event?.end].map((at) => (at ? localValue(at) : ''));
  const fields: Field[] = [
    { name: 'title', label: 'Qué', value: event?.title, max: 300, required: true },
    { name: 'day', label: 'Día', kind: 'date', value: start!.slice(0, 10), required: true },
    { name: 'from', label: 'Empieza a las (vacío: todo el día)', kind: 'time', value: event?.allDay ? '' : start!.slice(11) },
    // In Recordatorios an appointment has no end of its own.
    ...(event && !google ? [] : [{ name: 'to', label: 'Termina a las', kind: 'time' as const, value: event?.allDay ? '' : end!.slice(11) }]),
    { name: 'location', label: 'Dónde', value: event?.location, max: 200 },
  ];
  return (
    <EditSheet
      title={event ? 'Cambiar la cita' : 'Nueva cita'}
      fields={fields}
      onClose={onClose}
      save={({ title, day, from, to, location }, tell) => {
        const at = instantOf(day!, from || undefined);
        // One that ends after midnight ends the day after.
        const until = from && to ? new Date(Date.parse(instantOf(day!, to)) + (to <= from ? 86_400_000 : 0)).toISOString() : undefined;
        return act({ action: 'saveEvent', event: { ...(event ? { id: event.id } : {}), title: title!, start: at, ...(until ? { end: until } : {}), allDay: !from, location: location! } }, undefined, tell);
      }}
      remove={event && { label: 'Borrar', ...(google ? { sure: '¿La borro de tu Google Calendar? Desde aquí no se puede recuperar.' } : {}), run: (tell) => act({ action: 'deleteEvent', id: event.id }, undefined, tell) }}
    />
  );
}

/** "14/3" or "14/3/1999" for him; "03-14" or "1999-03-14" where it is kept. */
const birthdaySaid = (kept = ''): string => kept.split('-').reverse().map((part) => String(Number(part))).join('/').replace(/^0$/, '');
function birthdayKept(said: string): string | null {
  if (!said) return '';
  const [, day, month, year] = /^(\d{1,2})[/\-. ](\d{1,2})(?:[/\-. ](\d{4}))?$/.exec(said) ?? [];
  if (!day || Number(day) < 1 || Number(day) > 31 || Number(month) < 1 || Number(month) > 12) return null;
  return [year, month!.padStart(2, '0'), day.padStart(2, '0')].filter(Boolean).join('-');
}

export function ContactForm({ contact, onClose }: Sheet & { contact?: Contact }) {
  const { act } = useData();
  const fields: Field[] = [
    { name: 'name', label: 'Nombre', value: contact?.name, max: 80, required: true },
    { name: 'role', label: 'Qué es para ti', value: contact?.role, max: 60, placeholder: 'Peluquero, dentista, mi madre…' },
    { name: 'phone', label: 'Teléfono', kind: 'tel', value: contact?.phone },
    { name: 'whatsapp', label: 'Tiene WhatsApp', kind: 'switch', value: contact?.whatsapp },
    { name: 'email', label: 'Correo', kind: 'email', value: contact?.email, max: 200 },
    { name: 'birthday', label: 'Cumpleaños', value: contact?.birthday && birthdaySaid(contact.birthday), placeholder: '14/3 o 14/3/1999' },
    { name: 'notes', label: 'Notas', kind: 'area', value: contact?.notes, max: 500 },
  ];
  return (
    <EditSheet
      title={contact?.name ?? 'Nuevo contacto'}
      fields={fields}
      onClose={onClose}
      save={async ({ name, role, phone, whatsapp, email, birthday, notes }, tell) => {
        const born = birthdayKept(birthday!);
        if (born === null) {
          tell('El cumpleaños va así: 14/3 o 14/3/1999.');
          return null;
        }
        return act({ action: 'saveContact', contact: { ...(contact ? { id: contact.id } : {}), name: name!, role: role!, phone: phone!, whatsapp: whatsapp === 'on', email: email!, birthday: born, notes: notes! } }, undefined, tell);
      }}
      remove={contact && { label: 'Borrar', run: (tell) => act({ action: 'forgetContact', id: contact.id }, undefined, tell) }}
    >
      {contact && <Lives who={contact.name} />}
    </EditSheet>
  );
}

export function WatchForm({ watch, onClose }: Sheet & { watch?: Watch }) {
  const { act } = useData();
  const fields: Field[] = [
    { name: 'what', label: 'Qué esperas', value: watch?.what, max: 200, required: true, placeholder: 'Que salgan las notas de Redes' },
    { name: 'url', label: 'En qué página', kind: 'url', value: watch?.url, max: 1000, required: true, placeholder: 'https://…' },
    { name: 'below', label: 'Avisarme si baja de (en euros)', kind: 'number', value: watch?.below, min: 0 },
    { name: 'every', label: 'Cada cuánto la miro', kind: 'select', value: watch?.every ?? 'hour', options: [['hour', 'Cada hora'], ['day', 'Cada día']] },
  ];
  return (
    <EditSheet
      title={watch ? 'Lo que vigilo' : 'Vigilar una web'}
      fields={fields}
      onClose={onClose}
      save={({ what, url, below, every }, tell) => act({ action: 'saveWatch', watch: { ...(watch ? { id: watch.id } : {}), what: what!, url: url!, every: every as Watch['every'], ...(below ? { below: Number(below) } : {}) } }, undefined, tell)}
      remove={watch && { label: 'Dejarlo', run: (tell) => act({ action: 'unwatch', id: watch.id }, undefined, tell) }}
    />
  );
}

export const WHEN: Record<When['on'], string> = { sitio: 'Al llegar a', tema: 'Al hablar de', ia: 'Al terminar una IA', mensaje: 'Al escribirme' };

export function WhenForm({ item, onClose }: Sheet & { item?: When }) {
  const { act } = useData();
  const fields: Field[] = [
    { name: 'on', label: 'Cuándo', kind: 'select', value: item?.on ?? 'sitio', options: Object.entries(WHEN) },
    { name: 'about', label: 'Dónde, de qué o quién', value: item?.about, max: 60, required: true, placeholder: 'Casa, el TFG, Claude, Javi…' },
    { name: 'what', label: 'Qué te digo', kind: 'area', value: item?.what, max: 300, required: true },
    { name: 'always', label: 'No solo la próxima vez', kind: 'switch', value: item?.always },
  ];
  return (
    <EditSheet
      title={item ? 'Cambiar' : 'Cuando pase algo'}
      fields={fields}
      onClose={onClose}
      save={({ on, about, what, always }, tell) => act({ action: 'saveWhen', when: { ...(item ? { id: item.id } : {}), on: on as When['on'], about: about!, what: what!, ...(always ? { always: true as const } : {}) } }, undefined, tell)}
      remove={item && { label: 'Borrar', run: (tell) => act({ action: 'deleteWhen', id: item.id }, undefined, tell) }}
    />
  );
}

const DAYS: ReadonlyArray<readonly [string, string]> = [['', 'Todos los días'], ['1,2,3,4,5', 'De lunes a viernes'], ['6,7', 'Los fines de semana'], ...['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'].map((day, i) => [String(i + 1), `Los ${day}`] as const)];

export function RoutineForm({ onClose }: Sheet) {
  const { act } = useData();
  const fields: Field[] = [
    { name: 'name', label: 'Nombre', max: 40, required: true, placeholder: 'La semana' },
    { name: 'what', label: 'Qué hago', kind: 'area', max: 500, required: true, placeholder: 'Dime qué tengo esta semana y qué me falta por comprar' },
    { name: 'at', label: 'A qué hora', kind: 'time', value: '09:00', required: true },
    { name: 'days', label: 'Qué días', kind: 'select', options: DAYS },
  ];
  return (
    <EditSheet
      title="Nueva rutina"
      fields={fields}
      onClose={onClose}
      save={({ name, what, at, days }, tell) => act({ action: 'saveAutomation', automation: { kind: 'orden', name: name!, what: what!, on: true, at: at!, days: days ? days.split(',').map(Number) : [] } satisfies Omit<Automation, 'id' | 'lastAt' | 'nextAt'> }, undefined, tell)}
    />
  );
}

export function TimerForm({ onClose }: Sheet) {
  const { act } = useData();
  return (
    <EditSheet
      title="Temporizador"
      fields={[
        { name: 'minutes', label: 'Minutos', kind: 'number', min: 1, max: 1440, required: true },
        { name: 'label', label: 'Para qué', max: 40, placeholder: 'La pasta' },
      ]}
      onClose={onClose}
      said="En marcha"
      save={({ minutes, label }, tell) => act({ action: 'startTimer', minutes: Number(minutes), label: label || `${minutes} minutos` }, undefined, tell)}
    />
  );
}

export function FactForm({ fact, onClose, onSaved }: Sheet & { fact?: Fact; onSaved(): void }) {
  const { act } = useData();
  const after = async (done: Promise<unknown>) => {
    const ok = await done;
    if (ok) onSaved();
    return ok;
  };
  return (
    <EditSheet
      title={fact ? 'Lo que sé de ti' : 'Que sepa algo'}
      fields={[
        { name: 'text', label: 'En una frase', kind: 'area', value: fact?.text, max: 200, required: true, placeholder: 'Soy alérgico a los frutos secos' },
        { name: 'by', label: '¿Quién lo dijo?', value: fact?.by, max: 60, placeholder: 'Eneko, mi madre, el entrenador…' },
      ]}
      onClose={onClose}
      save={({ text, by }, tell) => after(act({ action: 'saveFact', fact: { ...(fact ? { id: fact.id } : {}), text: text!, by: by ?? '' } }, undefined, tell))}
      remove={fact && { label: 'Olvidarlo', run: (tell) => after(act({ action: 'deleteFact', id: fact.id }, undefined, tell)) }}
    />
  );
}
