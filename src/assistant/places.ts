/**
 * Sitios y servicios habituales — modelo genérico (experimento, no final).
 *
 * Una sola forma para todo lo que suele ser "el mismo sitio": médico,
 * gimnasio, dentista, peluquería, taller, biblioteca, farmacia, veterinario…
 * Máxima apertura: categoría libre, varios sitios por categoría y por persona,
 * horarios semanales + excepciones, y vía de cita declarada sin guardar
 * credenciales ni identificadores sanitarios (TIS/DNI): solo qué hace falta
 * y dónde se introduce de forma segura cuando toque.
 */

export type BookingChannel =
  | "web" | "telefono" | "app" | "presencial" | "email" | "sin-cita" | "otro";

export interface OpeningHours {
  /** 0=domingo … 6=sábado, rangos "HH:MM-HH:MM" en hora local del sitio. */
  weekly: Partial<Record<number, string[]>>;
  /** Excepciones por fecha ISO: [] = cerrado ese día. */
  exceptions?: Record<string, string[]>;
  note?: string;
}

export interface BookingRoute {
  channel: BookingChannel;
  url?: string;
  phone?: string;
  /** Qué pedirá la vía (p. ej. "TIS o DNI + apellido + fecha de nacimiento").
   *  Solo la descripción: los valores nunca se guardan aquí. */
  requires?: string[];
  /** true si Helen puede preparar la cita y solo falta el sí final. */
  preparable?: boolean;
}

export interface HabitualPlace {
  id: string;
  /** Categoría libre: "medico", "gimnasio", "dentista", lo que sea. */
  category: string;
  name: string;
  /** De quién es este sitio si hay varias personas; ausente = persona dueña. */
  person?: string;
  address?: string;
  lat?: number;
  lon?: number;
  hours?: OpeningHours;
  booking?: BookingRoute;
  /** Preferido dentro de su categoría/persona. */
  preferred?: boolean;
  /** Cómo se aprendió: dicho por la persona, visto en una cita, importado… */
  learnedFrom?: string;
  updatedAt: string;
}

export interface PlacesMemory { places: HabitualPlace[] }

const SECRET_KEYS = /tis|dni|nie|password|contrasena|clave|token|cookie|secret/i;

/** Rechaza guardar credenciales/identificadores en la memoria de sitios. */
export function assertNoSecrets(place: HabitualPlace): void {
  for (const [k, v] of Object.entries(place)) {
    if (SECRET_KEYS.test(k) && typeof v === "string" && v.length > 0) {
      throw new Error(`places: campo sensible no permitido: ${k}`);
    }
  }
}

/** Aprende o actualiza un sitio cuando la persona lo dice. Idempotente por id. */
export function learnPlace(mem: PlacesMemory, place: HabitualPlace): PlacesMemory {
  assertNoSecrets(place);
  const rest = mem.places.filter((p) => p.id !== place.id);
  return { places: [...rest, { ...place, updatedAt: place.updatedAt ?? new Date().toISOString() }] };
}

export function placesFor(mem: PlacesMemory, category: string, person?: string): HabitualPlace[] {
  return mem.places
    .filter((p) => p.category === category && (person === undefined || (p.person ?? person) === person))
    .sort((a, b) => Number(b.preferred ?? false) - Number(a.preferred ?? false));
}

function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * El sitio a usar: preferido si está cerca; si la ubicación cambió y el
 * habitual queda lejos, el más cercano de la categoría. Sin coordenadas,
 * manda el preferido. `farKm` es el umbral de "ya no estoy en mi zona".
 */
export function resolvePlace(
  mem: PlacesMemory, category: string,
  at?: { lat: number; lon: number }, person?: string, farKm = 25,
): { place?: HabitualPlace; reason: string } {
  const candidates = placesFor(mem, category, person);
  if (candidates.length === 0) return { reason: "sin sitio aprendido para esta categoría" };
  const preferred = candidates[0];
  if (!at || preferred.lat === undefined || preferred.lon === undefined) {
    return { place: preferred, reason: "habitual/preferido" };
  }
  const dPref = haversineKm(at.lat, at.lon, preferred.lat, preferred.lon);
  if (dPref <= farKm) return { place: preferred, reason: `habitual a ${dPref.toFixed(1)} km` };
  const withCoords = candidates.filter((p) => p.lat !== undefined && p.lon !== undefined);
  if (withCoords.length === 0) return { place: preferred, reason: "habitual lejos y sin alternativas con coordenadas" };
  const nearest = withCoords
    .map((p) => ({ p, d: haversineKm(at.lat, at.lon, p.lat!, p.lon!) }))
    .sort((a, b) => a.d - b.d)[0];
  return { place: nearest.p, reason: `ubicación cambiada: habitual a ${dPref.toFixed(1)} km, este a ${nearest.d.toFixed(1)} km` };
}

/** ¿Abierto en ese momento? Hora local del sitio = hora del Date recibido. */
export function isOpenAt(place: HabitualPlace, when: Date): boolean | undefined {
  if (!place.hours) return undefined;
  const iso = when.toISOString().slice(0, 10);
  const ranges = place.hours.exceptions?.[iso] ?? place.hours.weekly[when.getDay()] ?? [];
  const mins = when.getHours() * 60 + when.getMinutes();
  return ranges.some((r) => {
    const [a, b] = r.split("-").map((t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; });
    return mins >= a && mins < b;
  });
}

/** Ejemplos genéricos de forma (sin datos de nadie). */
export const PLACE_EXAMPLES: HabitualPlace[] = [
  { id: "medico-1", category: "medico", name: "Centro de salud habitual", preferred: true,
    hours: { weekly: { 1: ["08:00-20:00"], 2: ["08:00-20:00"], 3: ["08:00-20:00"], 4: ["08:00-20:00"], 5: ["08:00-20:00"] } },
    booking: { channel: "web", requires: ["identificador sanitario o DNI", "apellido", "fecha de nacimiento"], preparable: true },
    learnedFrom: "ejemplo", updatedAt: "2026-01-01T00:00:00Z" },
  { id: "gimnasio-1", category: "gimnasio", name: "Gimnasio habitual", preferred: true,
    hours: { weekly: { 1: ["06:30-22:00"], 6: ["09:00-14:00"] }, exceptions: { "2027-01-01": [] } },
    booking: { channel: "sin-cita" }, learnedFrom: "ejemplo", updatedAt: "2026-01-01T00:00:00Z" },
  { id: "dentista-1", category: "dentista", name: "Dentista habitual",
    booking: { channel: "telefono", preparable: false }, learnedFrom: "ejemplo", updatedAt: "2026-01-01T00:00:00Z" },
  { id: "peluqueria-1", category: "peluqueria", name: "Peluquería habitual", person: "otra-persona",
    booking: { channel: "app", preparable: true }, learnedFrom: "ejemplo", updatedAt: "2026-01-01T00:00:00Z" },
];
