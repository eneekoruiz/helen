/** His diet, what he has eaten and how the two compare, as the sheets of an Excel. For the button and for the copy in his Drive. */
import { clock, dayOf, mondayOf } from '../server/time.ts';
import { capital, dietOn, eatenAt, lookAt, MOMENTS, momentOf, ORDER, sumUp, WEEK, weekday, type DayLook, type Food } from './diet.ts';
import { listed } from './money.ts';
import type { Cell, Sheet } from './xlsx.ts';

const date = (day: string): Cell => ({ value: day, as: 'date' });
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** The days in groups, each one with its name, in the order they come. */
function grouped(days: DayLook[], name: (day: string) => string): Array<[string, DayLook[]]> {
  const groups = new Map<string, DayLook[]>();
  for (const day of days) groups.set(name(day.day), [...(groups.get(name(day.day)) ?? []), day]);
  return [...groups];
}

export function dietSheets(food: Food, now: Date, timeZone: string): Sheet[] {
  const { day: today } = eatenAt(now, timeZone);
  const diet = dietOn(food.diets, today) ?? food.diets.at(-1);
  const dishes = [...(diet?.meals ?? [])].sort((a, b) => ORDER.indexOf(a.moment) - ORDER.indexOf(b.moment));
  const meals = [...food.meals].sort((a, b) => a.at.localeCompare(b.at));
  const days = meals[0] ? lookAt(eatenAt(meals[0].at, timeZone).day, today, food, timeZone).filter(({ noted }) => noted) : [];
  const short = (day: string) => `${Number(day.slice(8))} de ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
  const summary = ([name, group]: [string, DayLook[]]): Cell[] => {
    const { noted, whole, ate, plan, over, under } = sumUp(group);
    const [kcal, planned] = [Math.round(ate.kcal), plan && Math.round(plan.kcal)];
    return [name, noted, whole.length, kcal, planned, planned === null ? null : kcal - planned, Math.round(ate.protein), over, under];
  };
  return [
    {
      name: 'Dieta',
      head: ['Día', 'Momento', 'Qué', 'Kcal', 'Proteína (g)'],
      rows: WEEK.flatMap((name, i) => dishes.filter(({ days: on }) => !on.length || on.includes(i + 1)).map((meal): Cell[] => [capital(name), MOMENTS[meal.moment].name, meal.text, meal.kcal, meal.protein])),
    },
    {
      name: 'Comidas',
      head: ['Fecha', 'Hora', 'Momento', 'Qué', 'Kcal', 'Proteína (g)', 'Aproximado'],
      rows: meals.map((meal) => [date(dayOf(meal.at, timeZone)), clock(new Date(meal.at), timeZone), MOMENTS[momentOf(meal, timeZone)].name, meal.text, meal.kcal, meal.protein, meal.about ? 'sí' : meal.kcal === undefined ? '' : 'no']),
    },
    {
      name: 'Comparación',
      head: ['Día', 'Día de la semana', 'Previsto', 'Comido', 'Diferencia', 'Falta por apuntar'],
      rows: days.flatMap(({ day, fair, missing }) => {
        if (!fair) return [];
        const [planned, eaten] = [Math.round(fair.plan.kcal), Math.round(fair.ate.kcal)];
        return [[date(day), WEEK[weekday(day) - 1], planned, eaten, eaten - planned, listed(missing.map((moment) => MOMENTS[moment].name.toLowerCase()))]];
      }),
    },
    {
      name: 'Resumen',
      head: ['Periodo', 'Días con algo', 'Días completos', 'Kcal al día', 'Previsto al día', 'Diferencia', 'Proteína al día (g)', 'Días por encima', 'Días por debajo'],
      rows: [
        ...grouped(days, (day) => `${capital(MONTHS[Number(day.slice(5, 7)) - 1]!)} de ${day.slice(0, 4)}`).reverse().map(summary),
        ...grouped(days, (day) => `Semana del ${short(mondayOf(day))}`).reverse().map(summary),
      ],
    },
  ].filter(({ rows }) => rows.length);
}
