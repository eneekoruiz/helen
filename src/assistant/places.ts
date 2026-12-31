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

/* ------------------------------------------------------------------ */
/* Reservas genéricas: cualquier cosa reservable/confirmable con web.  */
/* Cine, teatro, restaurante, transporte, hotel, eventos, clases…     */
/* Flujo: preparar todo hasta pago/confirmación final de la persona.   */
/* Helen nunca paga ni confirma sin el sí explícito a esa reserva.     */
/* ------------------------------------------------------------------ */

/** Categoría abierta: "cine", "teatro", "restaurante", "tren", "hotel"… */
export type ReservationCategory = string;

export type PaymentMode =
  | "sin-pago"            // gratis o sin coste
  | "pago-en-sitio"       // se paga al llegar
  | "pago-online"         // exige pagar en la web para confirmar
  | "senal-online"        // señal/fianza online, resto en sitio
  | "desconocido";

export type ReservationState =
  | "borrador"            // faltan datos
  | "preparada"           // todo elegido, falta el sí final
  | "esperando-pago"      // sí dado, pago lo hace la persona
  | "confirmada"          // solo tras sí explícito (+ pago si tocaba)
  | "cancelada"
  | "caducada";           // la retención/opción expiró

export interface ReservationOption {
  label: string;                       // "20:30, fila 8, butacas 5-6"
  startsAt?: string;                   // ISO
  endsAt?: string;
  priceEur?: number;                   // total estimado, no cobrado
  seats?: string;
  detail?: string;
}

export interface PreparedReservation {
  id: string;
  category: ReservationCategory;
  placeId?: string;                    // sitio habitual si lo hay
  provider: string;                    // cine, restaurante, compañía…
  title: string;                       // película, obra, trayecto, clase…
  partySize?: number;
  person?: string;
  option?: ReservationOption;          // opción elegida/preparada
  alternatives?: ReservationOption[];
  payment: PaymentMode;
  /** URL donde queda todo preparado para el último paso. */
  checkoutUrl?: string;
  /** Hasta cuándo aguanta la retención/opción, si consta. */
  holdExpiresAt?: string;
  cancellation?: string;               // política en una línea
  requires?: string[];                 // qué pedirá (descripción, sin valores)
  state: ReservationState;
  /** Qué tiene que hacer la persona para cerrar: "pagar 16 €", "dar el sí". */
  nextStepForPerson: string;
  updatedAt: string;
}

const PAYMENT_KEYS = /tarjeta|card|cvv|iban|bizum|paypal/i;

/** Prepara una reserva: valida y deja estado "preparada". Nunca confirma. */
export function prepareReservation(r: PreparedReservation): PreparedReservation {
  for (const k of Object.keys(r)) {
    if (SECRET_KEYS.test(k) || PAYMENT_KEYS.test(k)) {
      throw new Error(`reservas: campo sensible no permitido: ${k}`);
    }
  }
  if (!r.option) return { ...r, state: "borrador", nextStepForPerson: "elegir opción" };
  const next = r.payment === "pago-online" || r.payment === "senal-online"
    ? `dar el sí y pagar${r.option.priceEur !== undefined ? ` ${r.option.priceEur} €` : ""} en la web preparada`
    : "dar el sí a esta reserva";
  return { ...r, state: "preparada", nextStepForPerson: next };
}

/**
 * Confirmar exige sí explícito a ESTA reserva. Sin él, error: preparar
 * no es reservar y pagar nunca lo hace Helen por su cuenta.
 */
export function confirmReservation(
  r: PreparedReservation, explicitYes: boolean, paidByPerson = false,
): PreparedReservation {
  if (!explicitYes) throw new Error("reservas: falta el sí explícito de la persona");
  if (r.state !== "preparada" && r.state !== "esperando-pago") {
    throw new Error(`reservas: no se puede confirmar desde ${r.state}`);
  }
  if ((r.payment === "pago-online" || r.payment === "senal-online") && !paidByPerson) {
    return { ...r, state: "esperando-pago", nextStepForPerson: "pagar en la web preparada" };
  }
  return { ...r, state: "confirmada", nextStepForPerson: "nada: reserva confirmada" };
}

export function isHoldExpired(r: PreparedReservation, now = new Date()): boolean {
  return r.holdExpiresAt !== undefined && new Date(r.holdExpiresAt) <= now
    && r.state !== "confirmada";
}

/** Ejemplos de forma, muchos sectores (sin datos de nadie). */
export const RESERVATION_EXAMPLES: PreparedReservation[] = [
  ["cine", "Cine habitual", "Película elegida", "pago-online", "20:30, fila 8"],
  ["teatro", "Teatro habitual", "Obra elegida", "pago-online", "19:00, patio"],
  ["restaurante", "Restaurante habitual", "Mesa para 2", "sin-pago", "21:00"],
  ["tren", "Compañía de tren", "Trayecto ida", "pago-online", "09:15, asiento ventana"],
  ["autobus", "Compañía de autobús", "Trayecto ida", "pago-online", "08:00"],
  ["vuelo", "Aerolínea", "Vuelo ida y vuelta", "pago-online", "salida 07:40"],
  ["hotel", "Hotel elegido", "2 noches, doble", "senal-online", "entrada viernes"],
  ["evento", "Recinto de conciertos", "Concierto elegido", "pago-online", "pista"],
  ["clase", "Academia habitual", "Clase suelta", "pago-en-sitio", "18:00"],
  ["museo", "Museo", "Entrada con hora", "pago-online", "11:00"],
  ["escape-room", "Escape room", "Sala elegida, 4 personas", "senal-online", "17:30"],
  ["pista-deporte", "Polideportivo habitual", "Pista 1 hora", "pago-en-sitio", "19:00"],
  ["biblioteca-sala", "Biblioteca habitual", "Sala de grupo", "sin-pago", "15:30-20:20"],
  ["taller-itv", "Taller/ITV habitual", "Revisión/ITV", "pago-en-sitio", "10:15"],
  ["peluqueria", "Peluquería habitual", "Corte", "pago-en-sitio", "12:00"],
  ["medico", "Centro de salud habitual", "Cita presencial", "sin-pago", "09:40"],
].map(([category, provider, title, payment, label], i) => prepareReservation({
  id: `reserva-ejemplo-${i + 1}`, category, provider, title,
  payment: payment as PaymentMode,
  option: { label }, state: "borrador", nextStepForPerson: "",
  updatedAt: "2026-01-01T00:00:00Z",
}));
