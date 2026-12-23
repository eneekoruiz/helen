/**
 * A password, a PIN or a code inside what he says. The browser looks before anything leaves it, and the server does the
 * same with what comes from anywhere else, so it never reaches the model and is never kept. When in doubt, it is one.
 */

import type { Card, Turn } from './contract.ts';

export interface Secret extends Pick<Extract<Card, { kind: 'secret' }>, 'what' | 'service' | 'user'> {
  value: string;
}

export interface Found {
  secrets: Secret[];
  /** What else he said, or '' when there was nothing else. */
  rest: string;
  /** His words with dots where each value was. The same secrets are found in them, without their value. */
  covered: string;
}

export const DOTS = '••••••••';

/** "Una contraseña de Netflix": all that is kept of it. */
export const nameSecret = ({ what, service }: Pick<Secret, 'what' | 'service'>): string => `${what === 'contraseña' ? 'Una' : 'Un'} ${what}${service ? ` de ${service}` : ''}`;

/** The card of her last answer, while it waits for him to write in it. */
function openCard(turns: Turn[], now: Date) {
  const last = turns.at(-1);
  if (!last || now.getTime() - Date.parse(last.at) > 30 * 60_000) return undefined;
  return last.cards?.find((card): card is Extract<Card, { kind: 'secret' }> => card.kind === 'secret' && !card.saved);
}

const fold = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const set = (words: string): ReadonlySet<string> => new Set(words.split(' '));

const LINK = set(': es era sera seria sea son is');
const OF = set('de del para en');
const THE = set('la el los las lo mi mis tu tus su sus un una nuestro nuestra este esta ese esa');
const USER = set('usuario user username login nick alias correo email mail cuenta');
/** Something else begins after one of these. */
const JOIN = set('y e pero aunque porque que ah ademas tambien luego despues pues');
const AND = /^(?:y|e|pero|ah|luego|ademas|tambien)$/;
const ASK = /^(?:recuerda|compra|dime|manda|llama|busca|borra|quita|pide|avisa|abre|haz|escribe|cuanto|cuando|cuantos|como|donde|quien|he|tengo|hay|manana|hoy|ponme|ponle)(?:me|le|les|nos)?(?:lo|la)?$/;
/** Neither the name of a service nor part of it. */
const NOT_NAME = set('mejor a al por con sin se me te le les nos ha he han hay no si ya cada hasta desde hoy manana ayer antes cuando como donde ahora tiene tengo caduca funciona va vale pasa gracias porfa');
const NEW = /^(?:nuev[oa]|actual)$/;
/** «La contraseña es muy larga», «es la de siempre», «es de ocho letras»: talks about it, does not say it. */
const NOT_VALUE = set(
  'la el los las lo un una unos unas mi mis tu tus su sus nuestra nuestro este esta esto ese esa eso aquella otro otra mismo misma de del para por con sin en a al que cual quien donde cuando como cuanto porque si no ni ya aun todavia muy mas menos tan bastante demasiado poco algo nada igual siempre nunca hoy manana ayer ahora luego antes solo parecida distinta diferente diferentes facil dificil corta larga mala buena debil fuerte segura insegura incorrecta correcta erronea vieja antigua nueva importante necesaria obligatoria secreta privada publica personal compartida valida invalida temporal mia tuya suya imposible horrible complicada sencilla simple ridicula absurda unica caducada valido malo largo corto nuevo viejo secreto incorrecto correcto privado seguro obligatorio necesario',
);
/** What goes around a request and says nothing by itself. */
const FILLER = set(
  'apunta apuntame apuntalo apuntala apuntamela apuntate apuntar anota anotame anotar guarda guardame guardala guardamela guardar guardate registra mete meteme pon ponme ponle guardas apuntas anotas puedes podrias quieres partir toma oye mira helen elen ellen helena jelen hola buenas a ver vale venga bueno pues eh ah ok porfa por favor gracias que la el los las lo le les me te se nos mi mis tu un una de del en para con y e es era son he ha han has cambiado cambie cambia cambiar puesto puse creado hecho acabo tengo ya esta este esto eso esa ese nueva nuevo actual ahora tambien ademas luego si no cosa cosas mas nada tal recuerda recuerdame acuerdate acordarte sepas digo dado doy dejo paso sido va aqui ahi siguiente contrasena contrasenas clave pin codigo usuario correo cuenta gestor listo entonces',
);
const NOTE = /^(?:apunta|anota|guarda|registra|mete|pon)(?:me|te)?$/;
const DIGITS = 'cero uno dos tres cuatro cinco seis siete ocho nueve'.split(' ');
const UNITS = set('euro euros eur dia dias hora horas minuto minutos min semana semanas mes meses ano anos vez veces kg gramos km metros cifras digitos numeros caracteres letras por personas');
/** Codes with nothing to hide. */
const OPEN_CODE = /^(?:postal|penal|civil|qr|fuente|morse|abierto|promocional|de barras|de descuento|(?:de|del|de la|de mi) (?:reserva|pedido|asignatura|producto|cliente|vuelo|color|error|amigo|invitacion|referido|cupon|paquete|envio|seguimiento|localizacion|referencia|practica|articulo|curso)\b)/;
const SPOTS = /^(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{4}-\d\d-\d\d|\d{1,2}(?:[:.]\d\d)?h(?:\d\d)?|\d{1,2}:\d\d|\d+x\d+|\d+(?:[.,]\d+)?(?:€|eur|euros?|kg|gr?|mg|km|cm|m|mm|ml|cl|l|min|seg|s|gb|mb|tb|kcal|cal|k|w|v|p|%|º|ª|er|as?|os?)|covid19|mp[34])$/;
const KNOWN = /^(?:netflix|spotify|hbo|max|disney|prime|amazon|gmail|google|outlook|hotmail|icloud|apple|instagram|insta|facebook|tiktok|twitter|discord|steam|epic|xbox|playstation|nintendo|paypal|github|linkedin|dropbox|twitch|youtube|vinted|wallapop|aliexpress|egela|wi-?fi|router)$/;
const EMAIL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/;
const CLOSING: Record<string, string> = { '"': '"', "'": "'", '«': '»', '“': '”', '‘': '’', '`': '`' };

interface Word {
  raw: string;
  /** Lower case, without accents or the signs around it. */
  flat: string;
  from: number;
  to: number;
  /** A sentence ends here. */
  ends: boolean;
  /** The line ends here. */
  line: boolean;
  /** "usuario:" */
  colon: boolean;
  used: boolean;
}

/** Without the signs of the sentence around it. An exclamation mark stays: many passwords end in one. */
const trim = (raw: string): string => raw.replace(/^[("'«“‘¿¡`]+|[.,;:)"'»”’?…`]+$/g, '');

/** Letters and numbers together, or a sign in the middle: nobody talks like that. */
function odd(raw: string, least = 4): boolean {
  const text = trim(raw);
  const flat = fold(text);
  if (text.includes(DOTS)) return true;
  if (text.length < least || EMAIL.test(text) || /^(?:https?:|www\.)|\.(?:com|es|net|org|eus|io|app)(?:\/|$)/.test(flat) || SPOTS.test(flat)) return false;
  return (/\d/.test(text) && /\p{L}/u.test(text)) || (/[\p{L}\d][!@#$%&*_+=^~|<>{}\\]+[\p{L}\d]|\d[!@#$%&*_+=^~|<>{}\\]|[!@#$%&*_+=^~|<>{}\\]\d/u.test(text) && !/^[\d.,€$%+=*]+$/.test(text));
}

function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  const add = (raw: string, from: number, start: boolean): void => {
    // "contraseña:perro123", "ane@example.com:perro123", "netflix:perro123"
    const [head] = /^[^\s:=]+[:=](?!\/\/)(?=.)/.exec(raw) ?? [];
    const name = head && fold(trim(head.slice(0, -1)));
    if (head && (KEYS.some(([, word]) => word.test(name!)) || USER.has(name!) || EMAIL.test(name!) || (start && /^\p{L}+$/u.test(name!)))) {
      add(head, from, start);
      return add(raw.slice(head.length), from + head.length, false);
    }
    const sign = /^[:=→>–—|-]+$/.test(raw) || (raw === '/' && EMAIL.test(trim(words.at(-1)?.raw ?? '')));
    words.push({ raw, flat: sign ? ':' : fold(raw).replace(/^[^a-z0-9•]+|[^a-z0-9•]+$/g, ''), from, to: from + raw.length, ends: /[.;!?…]["'»”)]*$/.test(raw) && !/^\d+[.]$/.test(raw) && !(/[!?]$/.test(raw) && odd(raw)), line: false, colon: !sign && /[:=]$/.test(raw), used: false });
  };
  for (const { 0: raw, index } of text.matchAll(/\S+/g)) add(raw, index, index === 0 || /\n\s*$/.test(text.slice(0, index)));
  for (const [i, word] of words.entries()) word.line = /\n/.test(text.slice(word.to, words[i + 1]?.from ?? word.to));
  return words;
}

const KEYS: Array<[Secret['what'], RegExp]> = [
  ['contraseña', /^(?:contrasen[iy]?as?|pas(?:s)?words?|passwd|pass|pwd|claves?|contras?)$/],
  ['PIN', /^(?:pin|puk)$/],
  ['código', /^(?:codigos?|combinacion|cvv|cvc)$/],
];

interface Value {
  value: string;
  /** Where it is in the text, and the first word after it. */
  from: number;
  to: number;
  next: number;
}

interface Hit extends Secret {
  /** Words of the sentence that gives it, the last one not included. */
  first: number;
  last: number;
  from: number;
  to: number;
}

class Reader {
  readonly words: Word[];
  readonly hits: Hit[] = [];
  private readonly text: string;
  constructor(text: string) {
    this.text = text;
    this.words = wordsOf(text);
  }

  private flat(i: number): string {
    const word = this.words[i];
    return word && !word.used ? word.flat : '';
  }

  private key(i: number): Secret['what'] | null {
    const flat = this.flat(i);
    const what = flat && KEYS.find(([, word]) => word.test(flat))?.[0];
    if (!what) return null;
    const [before, after] = [this.flat(i - 1), this.flat(i + 1)];
    if (/^contras?$/.test(flat) && (!/^(?:la|mi|una|tu|su|de|nueva|las|mis)$/.test(before) || THE.has(after))) return null;
    if (/^claves?$/.test(flat) && /^(?:palabras?|puntos?|conceptos?|fechas?|momentos?|datos?|piezas?|ideas?|frases?|personas?|en)$/.test(before)) return null;
    if (/^contrasen/.test(flat) && before === 'de' && /^(?:gestor|administrador|app|aplicacion|programa|caja|boveda)$/.test(this.flat(i - 2))) return null;
    if (flat === 'pass' && /^(?:game|season|battle)$/.test(before)) return null;
    if (/^codigos?$/.test(flat) && OPEN_CODE.test([1, 2, 3].map((n) => this.flat(i + n)).join(' '))) return null;
    return what;
  }

  /** The value that begins at a word. `linked`: after «es» or a colon, where even plain words are one. */
  private value(i: number, what: Secret['what'], { linked = false, digits = linked, plain = false, least = 4 }: { linked?: boolean; digits?: boolean; plain?: boolean; least?: number } = {}): Value | null {
    const word = this.words[i];
    if (!word || word.used) return null;
    const close = CLOSING[word.raw[0]!];
    if (close) {
      const end = this.text.indexOf(close, word.from + 1);
      const next = this.words.findIndex(({ to }) => to > end);
      if (end > word.from + 1 && end - word.from < 80 && (linked || plain || odd(this.text.slice(word.from, end)))) return { value: this.text.slice(word.from + 1, end), next: next + 1, from: word.from + 1, to: end };
    }
    const take = (next: number, value?: string) => {
      const from = word.from + word.raw.indexOf(trim(word.raw));
      const last = this.words[next - 1]!;
      const end = trim(last.raw);
      const to = last.from + last.raw.lastIndexOf(end) + end.length - Number(end.endsWith('!') && this.text.slice(0, last.from).includes('¡'));
      return { value: value ?? this.text.slice(from, to), next, from, to };
    };
    const run = (test: (flat: string) => boolean): number => {
      let next = i;
      while (test(this.flat(next)) && (next === i || !this.stops(next - 1))) next += 1;
      return next;
    };
    const numbers = run((flat) => /^\d[\d-]*$/.test(flat));
    if (digits && numbers > i) {
      const value = this.words.slice(i, numbers).map(({ flat }) => flat).join('');
      const year = numbers === i + 1 && /^(?:19|20)\d\d$/.test(value) && /^(?:en|de|del|el|hasta|desde|a|las)$/.test(this.flat(i - 1));
      if (value.length >= 3 && value.length <= 16 && !year && !UNITS.has(this.flat(numbers)) && !/[€%]$/.test(this.words[numbers - 1]!.raw)) return take(numbers, value);
    }
    if (odd(word.raw, least)) return take(i + 1);
    if (digits) {
      // «el pin es cuatro ocho dos uno»
      const spoken = run((flat) => DIGITS.includes(flat));
      if (spoken - i >= 3) return take(spoken, this.words.slice(i, spoken).map(({ flat }) => DIGITS.indexOf(flat)).join(''));
    }
    if (!plain || what !== 'contraseña' || !/[a-z]/.test(word.flat) || NOT_VALUE.has(word.flat)) return null;
    let next = i + 1;
    while (next < this.words.length && next - i < 8 && !this.stops(next - 1) && !/,$/.test(this.words[next - 1]!.raw) && this.flat(next) && !JOIN.has(this.flat(next)) && !OF.has(this.flat(next)) && !USER.has(this.flat(next)) && !FILLER.has(this.flat(next)) && !ASK.test(this.flat(next))) next += 1;
    return take(next);
  }

  private stops(i: number): boolean {
    const word = this.words[i];
    return !word || word.used || word.ends || word.line;
  }

  /** A name from a word: «la web de la uni», «Netflix». An address is his user there. */
  private name(i: number, what: Secret['what']): { service?: string; user?: string; next: number } | null {
    while (THE.has(this.flat(i)) || (/^(?:entrar|acceder|iniciar|desbloquear|abrir)$/.test(this.flat(i)) && this.flat(i + 1))) i += OF.has(this.flat(i + 1)) && !THE.has(this.flat(i)) ? 2 : 1;
    const address = this.address(i);
    if (address) return { service: address.service, user: address.user, next: i + 1 };
    if (/^(?:usuario|user|login)$/.test(this.flat(i))) return this.user(i);
    if (this.flat(i) === 'cuenta' && OF.has(this.flat(i + 1))) return this.name(i + 2, what);
    let end = i;
    for (let at = i; at < this.words.length && at - i < 6; at += 1) {
      const flat = this.flat(at);
      if (!flat || LINK.has(flat) || JOIN.has(flat) || NOT_NAME.has(flat) || this.key(at) || this.address(at) || (at > i && (USER.has(flat) || ASK.test(flat) || this.value(at, what, { digits: true })))) break;
      if (at > i && (OF.has(flat) || THE.has(flat) || NEW.test(flat))) continue;
      if (!/^[\p{L}\d]/u.test(trim(this.words[at]!.raw))) break;
      end = at + 1;
      if (this.stops(at) || /[,:=]$/.test(this.words[at]!.raw)) break;
    }
    if (end === i) return null;
    const words = this.words.slice(i, end).map(({ raw }) => trim(raw));
    const text = words.join(' ').slice(0, 80);
    return { service: /\p{Lu}/u.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1), next: end };
  }

  private address(i: number): { user: string; service?: string } | null {
    const raw = this.words[i]?.used ? '' : trim(this.words[i]?.raw ?? '');
    if (!EMAIL.test(raw)) return null;
    const host = raw.split('@')[1]!.split('.').at(-2)!;
    return { user: raw, service: host.charAt(0).toUpperCase() + host.slice(1) };
  }

  /** From «usuario»: whose it is, and where when it says so: «mi usuario de Netflix es ane». */
  private user(i: number): { service?: string; user?: string; next: number } | null {
    if (!USER.has(this.flat(i))) return null;
    let at = i + 1;
    let service: string | undefined;
    if (OF.has(this.flat(at))) {
      const place = this.name(at + 1, 'contraseña');
      service = place?.service;
      if (place) at = place.next;
    }
    while (LINK.has(this.flat(at)) || /^(?:el|la|con|mi)$/.test(this.flat(at))) at += 1;
    const raw = trim(this.words[at]?.used ? '' : (this.words[at]?.raw ?? ''));
    if (!raw || this.key(at) || JOIN.has(this.flat(at)) || OF.has(this.flat(at))) return service ? { service, next: at } : null;
    return { user: raw, ...(service ? { service } : {}), next: at + 1 };
  }

  /** What the words after a value add to it: «para Netflix», «con el usuario ane». */
  private more(hit: Hit): Hit {
    let at = hit.last;
    while (!this.stops(at - 1)) {
      const skip = /^(?:y|con|mi|el)$/.test(this.flat(at)) ? (THE.has(this.flat(at + 1)) ? 2 : 1) : 0;
      const user = hit.user ? null : this.user(at + skip);
      const address = hit.user ? null : this.address(at + skip);
      const of = /^(?:la|el|es)$/.test(this.flat(at)) ? at + 1 : at;
      const named = !user && !address && !hit.service && (OF.has(this.flat(of)) || this.flat(of) === 'a') ? this.name(of + 1, hit.what) : null;
      // «…, la de Spotify es gato456» is the next one.
      const place = named && !LINK.has(this.flat(named.next)) && !this.value(named.next, hit.what) ? named : null;
      const got = user ?? (address && { ...address, next: at + skip + 1 }) ?? place;
      if (!got || (!got.user && !got.service)) break;
      hit = { ...hit, user: hit.user ?? got.user, service: hit.service ?? got.service };
      at = got.next;
    }
    // «…que me la ha dado Ane», «…por si se me olvida»
    if (!this.stops(at - 1) && /^(?:que|por|porque|todo|con)$/.test(this.flat(at)) && !this.key(at + 1)) while (at < this.words.length && !this.stops(at - 1) && this.flat(at) && (!JOIN.has(this.flat(at)) || this.flat(at) === 'que') && !/,$/.test(this.words[at - 1]!.raw)) at += 1;
    return { ...hit, last: at };
  }

  /** What the words before it say, and where the sentence that gives it begins. */
  private back(hit: Hit): Hit {
    let { first, service, user } = hit;
    const open = (at: number) => at >= 0 && !this.words[at]!.used && !this.words[at]!.ends;
    let at = first - 1;
    while (open(at) && (THE.has(this.flat(at)) || /^(?:y|con|nueva|nuevo|de)$/.test(this.flat(at)))) at -= 1;
    // «mi usuario de Netflix es ane y la contraseña…», «ane@example.com, …»
    for (let from = at; from >= Math.max(0, at - 8) && open(from); from -= 1) {
      const said = [1, 2, 3, 4, 5, 6].map((n) => from - n).find((i) => open(i) && this.user(i)?.next === from + 1);
      if (said !== undefined) from = said;
      const address = said === undefined ? this.address(from) : null;
      const got = address ? { ...address, next: from + 1 } : this.user(from);
      if (!got || got.next < at + 1 || (!got.user && !got.service)) continue;
      if (this.words.slice(got.next, hit.first).some((word) => word.ends)) break;
      user ??= got.user;
      // The name written before says more than the company of the mail.
      if (!address) service ??= got.service;
      first = from;
      at = from - 1;
      while (open(at) && THE.has(this.flat(at))) at -= 1;
      if (address) {
        const before = this.place(at, hit.what);
        service ??= before?.service ?? address.service;
        if (before) first = before.first;
      }
      break;
    }
    if (!service) {
      // «en Netflix he puesto de contraseña…»
      while (open(at) && FILLER.has(this.flat(at)) && !JOIN.has(this.flat(at))) at -= 1;
      const before = this.place(at, hit.what);
      if (before) ({ service, first } = before);
    }
    // «me ha dicho Ane que la contraseña…»: all of it is about this.
    at = first - 1;
    while (open(at) && FILLER.has(this.flat(at)) && !JOIN.has(this.flat(at))) first = at--;
    if (open(at) && this.flat(at) === 'que') {
      first = at--;
      while (open(at) && !this.words[at]!.line && !/,$/.test(this.words[at]!.raw) && !AND.test(this.flat(at))) first = at--;
    }
    return { ...hit, first, service, user };
  }

  /** A service named right before: «en la web de la uni, …», «Netflix: …». */
  private place(at: number, what: Secret['what']): { service: string; first: number } | null {
    let from = at + 1;
    const open = (i: number) => i >= 0 && !this.words[i]!.used && !JOIN.has(this.flat(i)) && !(i < at && (this.stops(i) || /[,:=]$/.test(this.words[i]!.raw)));
    while (at - from < 6 && open(from - 1)) from -= 1;
    const reach = (i: number) => {
      const name = this.name(i, what);
      return name?.service && name.next === at + 1 && !FILLER.has(fold(name.service)) ? name.service : null;
    };
    for (let i = from; i <= at; i += 1) {
      const service = OF.has(this.flat(i)) || this.flat(i) === 'a' ? reach(i + 1) : null;
      if (service) return { service, first: i };
    }
    while (from < at && FILLER.has(this.flat(from))) from += 1;
    const service = at - from < 3 && from <= at ? reach(from) : null;
    return service ? { service, first: from } : null;
  }

  /** The secret that a word like «contraseña» or «pin» announces. */
  private announced(k: number): Hit | null {
    const what = this.key(k);
    if (!what) return null;
    const flat = this.flat(k);
    const his = /^(?:mi|tu|su)$/.test(this.flat(k - 1)) || Array.from({ length: 4 }, (_, n) => this.flat(k - 1 - n)).some((word) => NOTE.test(word));
    let hit: Pick<Hit, 'service' | 'user'> = {};
    let gap: number[] = [];
    let named = k;
    for (let at = k + 1; at < this.words.length && at - k < 24; ) {
      const word = this.words[at]!;
      const before = this.words[at - 1]!;
      const linked = LINK.has(this.flat(at));
      const over = (before.ends && at - 1 > k) || (before.line && !before.colon && at - 1 !== k);
      const alone = odd(word.raw) && (this.stops(at) || at === this.words.length - 1);
      if (word.used || (over && !linked && !alone)) break;
      if (linked || before.colon) {
        // «La clave del éxito es trabajar» is not one.
        const plain = !over && (!/^claves?$/.test(flat) || his || /wi-?fi|router|movil|portatil|ordenador|banco/i.test(fold(hit.service ?? '')));
        let start = linked ? at + 1 : at;
        while (LINK.has(this.flat(start))) start += 1;
        // «contraseñas: Netflix, perro123»
        const listed = before.colon && !hit.service && !odd(word.raw) ? this.name(at, what) : null;
        const inside = listed && (/s$/.test(flat) || /,$/.test(this.words[listed.next - 1]!.raw)) ? this.oddAfter(listed.next, what) : null;
        if (inside) hit = { ...hit, service: listed!.service };
        const value = inside ?? this.value(start, what, { linked: true, plain });
        if (value) return this.around({ what, ...hit, ...this.gapName(hit.service, gap, what) }, value, k);
        if (over) break;
        if (linked) {
          at += 1;
          continue;
        }
      }
      if (OF.has(this.flat(at)) && !hit.service) {
        const got = this.name(at + 1, what);
        if (got) {
          hit = { service: got.service, user: got.user ?? hit.user };
          named = at = got.next;
          continue;
        }
      }
      const user = hit.user ? null : this.user(at);
      const address = hit.user ? null : this.address(at);
      if (user?.user || address) {
        hit = { service: hit.service ?? user?.service, user: user?.user ?? address!.user };
        named = at = user?.next ?? at + 1;
        continue;
      }
      if (AND.test(this.flat(at)) && ASK.test(this.flat(at + 1)) && this.flat(at + 1) !== 'he') break;
      // Right after the word or the name, a number alone is enough.
      const value = this.value(at, what, { digits: at === k + 1 || at === named || (gap.length === 1 && gap[0] === at - 1) });
      if (value && !(what === 'contraseña' && /^\d{1,3}$/.test(value.value))) return this.around({ what, ...hit, ...this.gapName(hit.service, gap, what) }, value, k);
      gap = [...gap, at];
      if (gap.length > 9) break;
      at += 1;
    }
    // «perro123 es la contraseña de Netflix», «pon perro123 de contraseña»
    let at = k - 1;
    let said = false;
    while (at >= 0 && (THE.has(this.flat(at)) || /^(?:es|como|de|nueva|nuevo|sera)$/.test(this.flat(at)))) said = !THE.has(this.flat(at--)) || said;
    const value = said ? this.value(at, what) : null;
    return value && !this.user(at - 1)?.user ? this.around({ what, ...hit }, { ...value, next: Math.max(named, k + 1) }, at) : null;
  }

  /** Something odd a few words after, in the same breath. */
  private oddAfter(i: number, what: Secret['what']): Value | null {
    for (let at = i; at < i + 4 && !this.stops(at - 1) && !JOIN.has(this.flat(at)) && !THE.has(this.flat(at)); at += 1) if (odd(this.words[at]?.raw ?? '')) return this.value(at, what);
    return null;
  }

  /** «contraseña netflix perro123»: what is in between is the name. */
  private gapName(service: string | undefined, gap: number[], what: Secret['what']): { service?: string } {
    const [first] = service ? [] : gap.filter((at) => !FILLER.has(this.flat(at)) && !LINK.has(this.flat(at)));
    const got = first === undefined ? null : this.name(first, what);
    return got?.service ? { service: got.service } : {};
  }

  private around(hit: Pick<Hit, 'what' | 'service' | 'user'>, { value, from, to, next }: Value, first: number): Hit {
    return this.back(this.more({ ...hit, value, from, to, first, last: next }));
  }

  /** «la de Netflix es perro123»: nobody says «contraseña», and it can only be that. */
  private implied(i: number): Hit | null {
    const own = /^wi-?fi$/.test(this.flat(i + 1));
    if (!/^(?:la|el|lo|mi)$/.test(this.flat(i)) || !(own || /^del?$/.test(this.flat(i + 1)))) return null;
    const got = this.name(own ? i + 1 : i + 2, 'contraseña');
    if (!got) return null;
    const chained = this.hits.length > 0;
    let at = got.next;
    while (/^(?:ahora|nueva|nuevo)$/.test(this.flat(at))) at += 1;
    const linked = LINK.has(this.flat(at)) || this.words[at - 1]!.colon;
    if (!linked && !chained) return null;
    const wifi = /wi-?fi|router/i.test(got.service ?? '');
    const value = this.value(LINK.has(this.flat(at)) ? at + 1 : at, this.hits.at(-1)?.what ?? 'contraseña', { linked: chained, digits: chained || wifi, least: chained ? 4 : 6 });
    if (!value || (wifi && !chained && /^\d{1,5}$/.test(value.value))) return null;
    return this.around({ what: this.hits.at(-1)?.what ?? 'contraseña', service: got.service, user: got.user }, value, i);
  }

  /** «apunta netflix perro123»: a place where he has an account and something odd right after. */
  private known(i: number): Hit | null {
    if (!KNOWN.test(this.flat(i)) || !(i === 0 || this.stops(i - 1) || NOTE.test(this.flat(i - 1)))) return null;
    const got = this.name(i, 'contraseña');
    const at = got && this.flat(got.next) === ':' ? got.next + 1 : got?.next;
    const value = at ? this.value(at, 'contraseña', { least: 6 }) : null;
    return value ? this.around({ what: 'contraseña', service: got!.service }, value, i) : null;
  }

  /** «ane@example.com perro123» */
  private paired(i: number): Hit | null {
    const address = this.address(i);
    if (!address) return null;
    let at = i + 1;
    while (this.flat(at) === ':' || this.flat(at) === 'y') at += 1;
    const value = this.value(at, 'contraseña', { least: 6 });
    return value ? this.around({ what: 'contraseña', user: address.user }, value, i) : null;
  }

  /** The browser has already covered it: whatever is around, it is one. */
  private dotted(i: number): Hit | null {
    const value = this.words[i]!.raw.includes(DOTS) ? this.value(i, 'contraseña') : null;
    return value && this.around({ what: 'contraseña' }, value, i);
  }

  /** With the card open: «ponle mejor perro123 y apunta leche», «la nueva es 4321». */
  private awaited(i: number): Hit | null {
    const value = this.value(i, 'contraseña', { digits: LINK.has(this.flat(i - 1)) || THE.has(this.flat(i - 1)) });
    return value && value.value.length >= 4 ? this.around({ what: 'contraseña' }, value, i) : null;
  }

  next(expected = false): Hit | null {
    for (const look of [this.announced, this.implied, this.paired, this.known, this.dotted, ...(expected ? [this.awaited] : [])])
      for (let i = 0; i < this.words.length; i += 1) {
        const hit = this.words[i]!.used ? null : look.call(this, i);
        if (!hit) continue;
        for (let at = hit.first; at < hit.last; at += 1) this.words[at]!.used = true;
        this.hits.push(hit);
        return hit;
      }
    return null;
  }

  /** What he said besides, with its own words. */
  rest(): string {
    const parts: string[] = [];
    for (let i = 0; i < this.words.length; i += 1) {
      if (this.words[i]!.used) continue;
      let end = i;
      while (this.words[end + 1] && !this.words[end + 1]!.used) end += 1;
      let [first, last] = [i, end];
      i = end;
      while (first <= last && /^(?:y|e|ah|ademas|)$/.test(this.flat(first))) first += 1;
      while (first <= last && /^(?:y|e|que|ah|)$/.test(this.flat(last))) last -= 1;
      if (this.words.slice(first, last + 1).every(({ flat }) => !flat || FILLER.has(flat))) continue;
      const said = this.text.slice(this.words[first]!.from, this.words[last]!.to).replace(/[,;:]+$/, '');
      // «apunta que la de Netflix es perro123, y leche»: the milk also has to be noted.
      const cut = this.hits.find((hit) => hit.last === i - (end - first) || hit.last <= first);
      const verb = cut && this.words.slice(cut.first, cut.last).find(({ flat }) => NOTE.test(flat));
      parts.push(verb && !ASK.test(this.flat(first)) && !/^(?:que|la|el|si|no|me|te|se|le)$/.test(this.flat(first)) && last - first < 6 ? `${trim(verb.raw).toLowerCase()} ${said}` : said);
    }
    if (!parts.length) return '';
    return parts.reduce((all, part) => `${all}${/[.!?…]$/.test(all) ? ' ' : ', '}${part}`);
  }
}

/** Words that answer something and are not a password, however alone they are. */
const REPLY = set(
  'si no vale ok okay okey gracias hecho hecha listo lista ya bien perfecto genial claro venga dale nada dejalo dejala cancela cancelar cancelalo espera adios hola helen guarda guardar guardala guardalo guardada guardado copia copiar copiada copiado genera generar generala borra borrar borralo borrala quita quitala abre abrir abrelo abrela deshazlo otra otro repite ayuda luego despues manana hoy ahora nunca que como cual quien donde cuando por para mensaje larga largo corta corto facil dificil segura seguro fuerte sencilla cualquiera ninguna',
);

/** What he answers to an open card without any other word: «perro123», «es perro 123». */
function loose(text: string): (Value & Pick<Secret, 'user'>) | null {
  const [lead, user] = /^\s*(?:(?:es|pon|ponle|que sea|mejor|pues|venga|vale|a ver)[\s,:]+)*(?:([\w.+-]+@[\w.-]+)[\s,:/]+)?/i.exec(text)!;
  const value = text.slice(lead.length).trim();
  const words = value.split(/\s+/);
  const [only, last] = [fold(trim(value)), fold(trim(words.at(-1)!))];
  if (value.length < 4 || words.length > 3 || EMAIL.test(value) || /[?¿]/.test(value)) return null;
  const one = words.length === 1 && !REPLY.has(only) && !KNOWN.test(only) && !SPOTS.test(only);
  const several = words.length > 1 && /\d/.test(last) && !SPOTS.test(last) && !USER.has(fold(words[0]!)) && !THE.has(fold(words[0]!)) && !OF.has(fold(words[0]!)) && fold(words[0]!) !== 'a';
  return one || several ? { value, from: lead.length, to: lead.length + value.length, next: 0, ...(user ? { user } : {}) } : null;
}

/** What he gives away in a message, or null. `expected`: the card to write one is on the screen, so a loose word may be it. */
export function secretIn(text: string, expected = false): Found | null {
  const reader = new Reader(text);
  while (reader.hits.length < 10 && reader.next());
  const alone = expected && !reader.hits.length ? loose(text) : null;
  while (expected && !alone && reader.hits.length < 10 && reader.next(true));
  const hits: Array<Secret & Pick<Value, 'from' | 'to'>> = alone ? [{ what: 'contraseña', ...alone }] : reader.hits.sort((a, b) => a.from - b.from);
  if (!hits.length) return null;
  const rest = alone ? '' : reader.rest();
  return {
    secrets: hits.map(({ what, value, service, user }) => ({ what, value, ...(service ? { service } : {}), ...(user ? { user } : {}) })),
    // «para Netflix es perro123»: what is left of an answer to the card is not another request.
    rest: expected && rest.split(' ').length < 5 && !rest.split(' ').some((word) => ASK.test(fold(word)) || NOTE.test(fold(word))) ? '' : rest,
    covered: hits.reduceRight((all, { from, to }) => all.slice(0, from) + DOTS + all.slice(to), text),
  };
}

const NAMES = new Intl.ListFormat('es');

/** The same, seen from the conversation. With the card open, what he writes is what goes in it. */
export function secretSaid(text: string, turns: Turn[], now = new Date()): (Found & { kept: string; open?: string }) | null {
  const open = openCard(turns, now);
  const found = secretIn(text, Boolean(open));
  if (!found) return null;
  const [one, more] = found.secrets;
  const same = open && !more && (!one!.service || one!.service === open.service) ? open : undefined;
  const secrets = same ? [{ ...one!, what: same.what, service: same.service, user: one!.user ?? same.user }] : found.secrets;
  const names = NAMES.format(secrets.map((secret, i) => (i ? nameSecret(secret).replace(/^U/, 'u') : nameSecret(secret))));
  return { ...found, secrets, kept: found.rest ? found.covered : names, ...(same ? { open: same.id } : {}) };
}
