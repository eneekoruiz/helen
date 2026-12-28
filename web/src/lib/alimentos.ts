/**
 * What there is in a dish and how it is served at home without a scale: the fourteen allergens of the European label, with
 * the foods and dishes they hide in, and the grams said in glasses, handfuls and pieces. Our own tables, written from
 * scratch. Finding nothing in a text never means that it has nothing: only what is found is said.
 */
import type { BodyPrefs, WatchedAllergen } from './contract.ts';

/** The same text without accents or signs and just as long, so that a place in one is the same place in the other. */
const flat = (text: string): string =>
  [...text.normalize('NFC').toLowerCase().replace(/[\u{10000}-\u{10FFFF}]/gu, ' ')].map((letter) => letter.normalize('NFD')[0]!).join('').replace(/[^a-z0-9]/g, ' ');

// ---------------------------------------------------------------- allergens

export const ALLERGENS = ['gluten', 'crustáceos', 'huevo', 'pescado', 'cacahuete', 'soja', 'leche', 'frutos secos', 'apio', 'mostaza', 'sésamo', 'sulfitos', 'altramuces', 'moluscos'] as const;
export type Allergen = (typeof ALLERGENS)[number];

/**
 * [how it is written, what it has, what it usually has]. In order: what is found is taken out before looking for the
 * next one, so the exact name goes before the general one («crema de cacahuete» is not milk, «tortitas de arroz» are not
 * pancakes).
 */
const FOODS: Array<[words: string, has: string, usual?: string]> = [
  // Not what they look like
  ['nuez moscada|trigo sarraceno|alforfon|mante(?:quilla|ca) de cacao|manteca de cerdo|cebollas? doradas?|pinchos? morunos?', ''],
  ['leche de tigre', 'pescado'],
  ['(?:leche|bebida|nata|crema|yogur|harina|aceite|azucar) de coco|agua de coco', ''],
  ['(?:leche|bebida|crema|yogur) de avena', '', 'gluten'],
  ['(?:leche|bebida|crema|mante(?:quilla|ca)|harina|pasta|yogur) de (?:almendras?|avellanas?|anacardos?|nuez|nueces|pistachos?)', 'frutos secos'],
  ['(?:leche|bebida|crema|nata|yogur|postre|batido) de soja|soja texturizada', 'soja'],
  ['(?:leche|bebida|nata|queso|yogur|crema|mantequilla) vegetal(?:es)?', '', 'soja, frutos secos, gluten'],
  ['(?:mante(?:quilla|ca)|crema) de (?:cacahuetes?|mani)', 'cacahuete'],
  ['pan de (?:maiz|arroz)', '', 'gluten'],
  ['(?:leche|bebida|harina|pasta|fideos|macarrones|espaguetis|tallarines|noodles|tortitas?|tortas|obleas?|vinagre) de arroz', ''],
  ['(?:harina|pasta|fideos|macarrones|espaguetis|tortitas?|tortillas?|copos|almidon) de (?:maiz|garbanzos?|lentejas?|quinoa|tapioca|patata)', ''],
  ['tortillas? de trigo|tortillas? integral(?:es)?|fajitas?|burritos?|wraps?', 'gluten'],
  ['tortillas? de camaron(?:es)?|tortillitas?', 'gluten, crustáceos'],
  ['quesadillas?', 'leche', 'gluten'],
  ['salsas? (?:worcester|worcestershire|perrins|de pescado)', 'pescado'],
  ['salsas? de ostras', 'moluscos', 'gluten, soja'],
  ['salsas? de soja|teriyaki', 'soja, gluten'],
  // Dishes
  ['croquetas?', 'gluten, leche', 'huevo'],
  ['albondigas?', '', 'gluten, huevo, leche'],
  ['hamburguesas?|burgers?', '', 'gluten, huevo, leche, sésamo'],
  ['rebozad[oa]s?|empanad[oa]s?|empanadillas?|a la romana|milanesas?|tempuras?|nuggets?|san jacobos?|flamenquin(?:es)?|cachopos?|escalopes?', 'gluten', 'huevo, leche'],
  ['lasanas?|canelones?|bechamel|besamel', 'gluten, leche', 'huevo'],
  ['carbonara', 'huevo, leche'],
  ['cesar', '', 'huevo, pescado, leche, gluten, mostaza'],
  ['pestos?', 'leche, frutos secos'],
  ['ensaladillas?(?: rusas?)?', 'huevo', 'pescado, mostaza'],
  ['mayonesas?|mahonesas?|salsas? rosas?|salsas? tartaras?|holandesa', 'huevo', 'mostaza'],
  ['alioli|ali oli', '', 'huevo'],
  ['romesco', 'frutos secos', 'gluten'],
  ['hummus|tahini?|tahina', 'sésamo'],
  ['falafel(?:es)?', '', 'gluten, sésamo'],
  ['kebabs?|durum|shawarmas?', 'gluten', 'leche, sésamo, huevo'],
  ['pizzas?', 'gluten', 'leche'],
  ['sushi|makis?|nigiris?|poke', '', 'pescado, soja, sésamo, gluten, crustáceos'],
  ['ramen|yakisoba|udon', 'gluten', 'soja, huevo, sésamo'],
  ['pad thai', '', 'cacahuete, huevo, soja, pescado, crustáceos'],
  ['satay|sate', 'cacahuete'],
  ['salmorejos?', 'gluten', 'huevo'],
  ['gazpachos?', '', 'gluten'],
  ['ajoblanco', 'frutos secos, gluten'],
  ['fideuas?', 'gluten', 'crustáceos, moluscos, pescado'],
  ['paellas?|arroz negro|arroz a banda', '', 'crustáceos, moluscos, pescado'],
  ['mariscos?|mariscadas?', 'crustáceos, moluscos'],
  ['marmitako', 'pescado'],
  ['surimi|palitos? de cangrejo|gulas?', 'pescado', 'huevo, gluten, crustáceos'],
  ['salchichas?|frankfurts?|mortadelas?|chopped|embutidos?|fiambres?|chorizos?', '', 'leche, soja, gluten'],
  ['caldos?|sopas?|avecrem', '', 'apio, gluten'],
  ['pures? de patatas?', '', 'leche'],
  ['curris?|currys?', '', 'mostaza'],
  // Sweet things
  ['tiramisus?|torrijas?', 'huevo, leche, gluten'],
  ['natillas?|flan(?:es)?|crema catalana', 'leche, huevo'],
  ['merengues?', 'huevo'],
  ['mousses?', '', 'huevo, leche'],
  ['helados?', 'leche', 'huevo, frutos secos'],
  ['turron(?:es)?', 'frutos secos', 'huevo'],
  ['nutella|nocilla|crema de cacao', 'frutos secos, leche', 'soja'],
  ['mazapan(?:es)?|praline', 'frutos secos'],
  ['chocolates?|bombon(?:es)?', '', 'leche, soja, frutos secos'],
  ['gofres?|waffles?|crepes?|filloas?|tortitas?|pancakes?', '', 'gluten, huevo, leche'],
  ['tartas?|bizcochos?|magdalenas?|muffins?|brownies?|cookies?|galletas?|croissants?|cruasan(?:es)?|donuts?|rosquillas?|ensaimadas?|napolitanas?|bollos?|bolleria|pastel(?:es)?|hojaldres?|coulants?|goxua', 'gluten', 'huevo, leche, frutos secos'],
  ['churros?|porras?', 'gluten'],
  ['muesli|granola', 'gluten', 'frutos secos, leche'],
  ['cereales?|copos de maiz', '', 'gluten'],
  ['barritas? (?:de proteinas?|de cereales|de avena|proteicas?|energeticas?)', '', 'gluten, leche, frutos secos, soja, cacahuete'],
  ['(?:batidos?|polvo) (?:de )?protein(?:as?|icos?)|proteinas? en polvo', '', 'leche, soja'],
  // The things themselves
  ['pastas? (?:al huevo|frescas?)', 'gluten, huevo'],
  ['gluten|trigo|cebada|centeno|espelta|kamut|malta|semolas?|bulgur|cuscus|seitan|harinas?|pan(?:es|ecillos?)?|tostadas?|bocadillos?|bocatas?|sandwich(?:es)?|montaditos?|baguettes?|chapatas?|focaccias?|pitas?|picatostes?|pastas?|macarron(?:es)?|espaguetis?|spaghettis?|tallarin(?:es)?|fideos?|raviolis?|tortellinis?|noquis?|gnocchis?|noodles?|masa madre|cervezas?', 'gluten'],
  ['avena|pintxos?|pinchos?', '', 'gluten'],
  ['crustaceos?|gambas?|gambon(?:es)?|langostinos?|langostas?|bogavantes?|cigalas?|cangrejos?|buey(?:es)? de mar|centollos?|txangurro|necoras?|percebes?|carabineros?|camaron(?:es)?|quisquillas?', 'crustáceos'],
  ['huevos?|claras?|yemas?|revueltos?|tortillas?', 'huevo'],
  ['pescados?|pescaditos?|merluzas?|salmon(?:es)?|atun(?:es)?|bacalaos?|sardinas?|anchoas?|boqueron(?:es)?|lubinas?|doradas?|rapes?|truchas?|caballas?|jureles?|lenguados?|rodaballos?|mero|pez espada|emperador|panga|fletan|gallos?|bonitos?|ventrescas?|kokotxas?|txitxarros?|chicharros?|arenques?|caviar|huevas?', 'pescado'],
  ['cacahuetes?|mani(?:es|s)?|panchitos?', 'cacahuete'],
  ['soja|tofu|edamames?|tempeh|miso', 'soja'],
  ['leches?|lacteos?|lactosa|quesos?|quesitos?|yogur(?:es|t|ts)?|mantequillas?|natas?|requeson|cuajadas?|kefir|skyr|quark|mozzarellas?|mozarellas?|parmesano|feta|cheddar|emmental|gouda|brie|camembert|burratas?|ricotta|mascarpone|manchego|idiazabal|cabrales|roquefort|gorgonzola|whey|suero|caseina|cortados?|capuchinos?', 'leche'],
  ['batidos?', '', 'leche'],
  ['frutos? secos?|almendras?|nuez|nueces|avellanas?|anacardos?|pistachos?|pinon(?:es)?|macadamias?|pacanas?|pecanas?', 'frutos secos'],
  ['castanas?', '', 'frutos secos'],
  ['apio|apionabo', 'apio'],
  ['mostazas?', 'mostaza'],
  ['sesamo|ajonjoli', 'sésamo'],
  ['sulfitos?|vinos?|cavas?|champan|sidras?|txakolis?|sangrias?|vinagres?|orejones|pasas', 'sulfitos'],
  ['altramuz|altramuces|chochos?', 'altramuces'],
  ['moluscos?|mejillon(?:es)?|almejas?|berberechos?|chirlas?|ostras?|calamar(?:es)?|pulpos?|sepias?|chipiron(?:es)?|txipiron(?:es)?|vieiras?|navajas?|caracol(?:es)?|zamburinas?|rabas?', 'moluscos'],
];
const list = (names = ''): Allergen[] => names.split(', ').filter(Boolean) as Allergen[];
const TABLE = FOODS.map(([words, has, usual]) => ({ words: new RegExp(`\\b(?:${words})\\b`, 'g'), has: list(has), usual: list(usual) }));

/** What each one is called when he says that something does not have it, or asks to have it watched. */
const NAMES: Array<[RegExp, Allergen[]]> = [
  [/\b(?:gluten|trigo|celiac\w*|celiaq\w*)\b/, ['gluten']],
  [/\bcrustaceos?\b/, ['crustáceos']],
  [/\bmoluscos?\b/, ['moluscos']],
  [/\bmariscos?\b/, ['crustáceos', 'moluscos']],
  [/\bhuevos?\b/, ['huevo']],
  [/\bpescados?\b/, ['pescado']],
  [/\bcacahuetes?\b/, ['cacahuete']],
  [/\bsoja\b/, ['soja']],
  [/\b(?:leche|lacteos?)\b/, ['leche']],
  [/\bfrutos? (?:secos?|de cascara)\b/, ['frutos secos']],
  [/\bapio\b/, ['apio']],
  [/\bmostaza\b/, ['mostaza']],
  [/\bsesamo\b/, ['sésamo']],
  [/\bsulfitos?\b/, ['sulfitos']],
  [/\baltramu(?:z|ces)\b/, ['altramuces']],
  [/\balergenos?\b/, [...ALLERGENS]],
];
const named = (said: string): Allergen[] => NAMES.flatMap(([words, names]) => (words.test(said) ? names : []));
const VEGAN: readonly Allergen[] = ['leche', 'huevo', 'pescado', 'crustáceos', 'moluscos'];

export interface AllergenHit {
  allergen: Allergen;
  /** The word that gives it away, as it was written. */
  word: string;
  /** False when that dish usually has it and it is not certain. */
  sure: boolean;
}
interface Found extends AllergenHit {
  /** Milk without lactose is still milk. */
  noLactose?: true;
}

const LACKS = /\b(?:sin|libres? de|no (?:lleva|contiene|tiene)n?)\b/;
/** Each thing of the dish, with what is said that it does not have: «pan sin gluten y queso» is not a cheese without gluten. */
function search(text: string): Found[] {
  const things: Array<{ said: string; low: string; lacks: string }> = [];
  for (const said of text.replace(/[^\S\n]+/g, ' ').split(/[,;:+/()\n]|\.\s|\s(?:y|e|con|más|o|u)\s/i)) {
    const low = flat(said);
    if (!low.trim()) continue;
    const at = low.search(LACKS);
    const lacks = at < 0 ? '' : low.slice(at).replace(LACKS, '');
    const before = at < 0 ? low : low.slice(0, at);
    // «Pasta con tomate, todo sin gluten» talks about what has been said before.
    if (lacks && /^\s*(?:tod[oa]s?\s*)?$/.test(before)) for (const thing of /tod/.test(before) ? things : things.slice(-1)) thing.lacks += lacks;
    else things.push({ said, low: before, lacks });
  }
  return things.flatMap(({ said, low, lacks }) => {
    const free = new Set<Allergen>([...named(lacks), ...(/\bvegan[oa]s?\b/.test(low) ? VEGAN : [])]);
    let left = low;
    return TABLE.flatMap(({ words, has, usual }): Found[] => {
      const found: Found[] = [];
      left = left.replace(words, (match: string, ...rest: unknown[]) => {
        const at = rest.find((one) => typeof one === 'number') as number;
        const word = said.slice(at, at + match.length).trim();
        for (const [names, sure] of [[has, true], [usual, false]] as const)
          for (const allergen of names) if (!free.has(allergen)) found.push({ allergen, word, sure, ...(/lactosa/.test(lacks) ? { noLactose: true as const } : {}) });
        return ' '.repeat(match.length);
      });
      return found;
    });
  });
}
/** One line for each, the certain ones before the ones that are only usual. */
const once = (all: Found[]): Found[] => ALLERGENS.flatMap((allergen) => all.filter((one) => one.allergen === allergen).sort((a, b) => Number(b.sure) - Number(a.sure)).slice(0, 1));

/** The allergens that show in a text, each with the word that gives it away. */
export const allergensIn = (text: string): AllergenHit[] => once(search(text)).map(({ allergen, word, sure }) => ({ allergen, word, sure }));

/** One of the ones he asked to have watched. */
export interface WatchedHit {
  /** As he calls it. */
  name: string;
  /** What it has: «frutos secos» for somebody who watches walnuts. */
  has: string;
  word: string;
  sure: boolean;
}
/** What he watches out for in a text. What is not one of the fourteen, like kiwi, is looked for by its name. */
export function watchedIn(text: string, watched: WatchedAllergen[]): WatchedHit[] {
  const all = search(text);
  return watched.flatMap(({ name }): WatchedHit[] => {
    const said = flat(name).trim();
    if (/\blactosa\b/.test(said)) {
      const [hit] = once(all.filter((one) => one.allergen === 'leche' && !one.noLactose));
      return hit ? [{ name, has: 'lactosa', word: hit.word, sure: hit.sure }] : [];
    }
    const names = named(said).length ? named(said) : allergensIn(name).filter(({ sure }) => sure).map(({ allergen }) => allergen);
    if (names.length) return once(all.filter(({ allergen }) => names.includes(allergen))).map(({ allergen, word, sure }) => ({ name, has: allergen, word, sure }));
    const stem = said.replace(/(?:es|s)$/, '');
    const at = stem ? flat(text).search(new RegExp(`(?<!\\b(?:sin|no lleva|no contiene) )\\b${stem}(?:e?s)?\\b`)) : -1;
    return at < 0 ? [] : [{ name, has: name, word: name, sure: true }];
  });
}

const listed = (parts: string[]): string => new Intl.ListFormat('es', { type: 'conjunction' }).format(parts);
/** Nothing found is nothing said: she never tells him that a dish is safe. */
export function allergenWarning(hits: WatchedHit[]): string {
  if (!hits.length) return '';
  const say = ({ has, word }: WatchedHit) => (flat(has) === flat(word) ? has : `${has} (por «${word}»)`);
  const [sure, usual] = [hits.filter((hit) => hit.sure), hits.filter((hit) => !hit.sure)];
  const parts = [sure.length ? `lleva ${listed(sure.map(say))}` : '', usual.length ? `suele llevar ${listed(usual.map(say))}` : ''].filter(Boolean);
  return `Ojo: ${parts.join(', y ')}. Me pediste vigilarlo${usual.length ? ': mira la etiqueta o pregunta' : ''}.`;
}

// ---------------------------------------------------------------- at home, without a scale

type Unit = [one: string, many: string, grams: number];
const glass = (grams: number): Unit => ['vaso', 'vasos', grams];
const handful = (grams: number): Unit => ['puñado', 'puñados', grams];
const spoon = (grams: number): Unit => ['cucharada', 'cucharadas', grams];
const teaspoon = (grams: number): Unit => ['cucharadita', 'cucharaditas', grams];

/** Each food by what is used to serve it, the easiest first. `sizes`: small, medium and large. `upTo`: with more grams it is something else. */
const SERVED: Array<{ words: RegExp; upTo?: number; units?: Unit[]; cooked?: Unit[]; sizes?: [one: string, many: string, end: 'a' | 'o', small: number, medium: number, large: number] }> = [
  { words: /aceite/, units: [spoon(10), teaspoon(5)] },
  { words: /(?:crema|mantequilla|manteca) de (?:cacahuete|almendra|avellana|anacardo|mani)/, units: [spoon(16), teaspoon(6)] },
  { words: /\b(?:miel|mermelada|sirope)\b/, units: [spoon(20), teaspoon(7)] },
  { words: /\b(?:semillas?|chia|lino|sesamo)\b/, units: [spoon(10), teaspoon(4)] },
  { words: /\b(?:whey|proteinas? en polvo|polvo de proteina|suero)\b/, units: [['cazo', 'cazos', 30]] },
  { words: /tortitas? de (?:arroz|maiz)/, units: [['tortita', 'tortitas', 8]] },
  { words: /\b(?:espaguetis?|spaghettis?|tallarin(?:es)?)\b/, units: [['manojo', 'manojos', 90]], cooked: [['plato', 'platos', 250], glass(115)] },
  { words: /\b(?:pasta|macarron(?:es)?|fideos?|espirales|penne|fusilli)\b/, units: [glass(95), handful(38)], cooked: [['plato', 'platos', 250], glass(115)] },
  { words: /\barroz\b/, units: [glass(175), handful(30), spoon(18)], cooked: [glass(150)] },
  { words: /\b(?:lentejas?|garbanzos?|alubias?|judiones|frijoles|legumbres?)\b/, units: [glass(170), handful(40)], cooked: [['bote', 'botes', 250], glass(150)] },
  { words: /\b(?:avena|muesli|cereales|copos)\b/, units: [glass(75), spoon(10)] },
  { words: /\bclaras?\b/, units: [['clara', 'claras', 33]] },
  { words: /\bhuevos?\b/, units: [['huevo', 'huevos', 60]] },
  { words: /\b(?:yogur(?:es|t)?|skyr)\b/, units: [['yogur', 'yogures', 125]] },
  { words: /\bmozz?arell?as?\b/, units: [['bola', 'bolas', 125]] },
  { words: /\bqueso\b(?! (?:fresco )?batido| crema| de untar)/, units: [['loncha', 'lonchas', 20]] },
  { words: /\bjamon (?:serrano|iberico)|\bcecina\b|\blomo embuchado\b/, units: [['loncha', 'lonchas', 12]] },
  { words: /\bjamon (?:cocido|york|dulce)|\bfiambre\b|\b(?:pavo|pollo) en lonchas|\blonchas? de (?:pavo|pollo)/, units: [['loncha', 'lonchas', 20]] },
  { words: /\b(?:pan|tostadas?)\b/, units: [['rebanada', 'rebanadas', 30]] },
  { words: /\b(?:atun|bonito|caballa|sardinas)\b/, upTo: 120, units: [['lata', 'latas', 55]] },
  { words: /\b(?:gambas?|langostinos?)\b/, units: [['pieza', 'piezas', 9]] },
  { words: /\b(?:almendras?|nuez|nueces|anacardos?|avellanas?|pistachos?|frutos secos|cacahuetes?)\b/, units: [handful(30)] },
  { words: /\bgalletas?\b/, units: [['galleta', 'galletas', 7]] },
  { words: /\b(?:salmon|merluza|bacalao|atun|bonito|lubina|dorada|pescado|trucha|emperador|lenguado|rape)\b/, sizes: ['lomo', 'lomos', 'o', 100, 130, 180] },
  { words: /\b(?:pollo|pechugas?|pavo|ternera|cerdo|lomo|filetes?|solomillo|carne|conejo)\b(?! picada)/, sizes: ['filete', 'filetes', 'o', 100, 130, 170] },
  { words: /\b(?:patatas?|boniatos?|batatas?)\b/, sizes: ['pieza', 'piezas', 'a', 100, 150, 220] },
  { words: /\bplatanos?\b/, sizes: ['pieza', 'piezas', 'a', 90, 120, 150] },
  { words: /\baguacates?\b/, sizes: ['pieza', 'piezas', 'a', 100, 150, 200] },
  { words: /\b(?:kiwis?|mandarinas?|ciruelas?)\b/, sizes: ['pieza', 'piezas', 'a', 60, 80, 100] },
  { words: /\b(?:manzanas?|peras?|naranjas?|melocoton(?:es)?|fruta|nectarinas?)\b/, sizes: ['pieza', 'piezas', 'a', 120, 170, 220] },
  { words: /\b(?:verduras?|brocoli|espinacas|judias verdes|calabacin|coliflor|menestra|ensalada|champinones)\b/, units: [['plato', 'platos', 220]] },
];
const COOKED = /\b(?:cocid[oa]s?|hervid[oa]s?|escurrid[oa]s?|de bote|en conserva)\b/;
const RAW = /\b(?:crud[oa]s?|en seco|sec[oa]s?)\b/;
/** Beyond this a glass of raw rice is no longer one plate: he may be talking about it cooked, and it is three times as much. */
const RAW_AT_MOST = 130;

const PARTS: Record<number, string> = { 0: '', 25: '¼', 50: '½', 75: '¾' };
const amount = (value: number): string => `${Math.floor(value) || (value % 1 ? '' : 0)}${PARTS[Math.round((value % 1) * 100)]}`;
/** To the nearest quarter below one and the nearest half above it: nobody serves two glasses and a quarter. */
const near = (value: number): number => (value < 1 ? Math.max(0.25, Math.round(value * 4) / 4) : Math.round(value * 2) / 2);

/** «80 g» of rice the way he can serve it: «½ vaso en crudo». Null when it is not known what it is or it would be misleading. */
export function homeMeasure(food: string, grams: number, prefs: BodyPrefs = {}): string | null {
  const said = flat(food);
  const served = SERVED.find(({ words, upTo }) => words.test(said) && grams <= (upTo ?? Infinity));
  if (!served || !(grams > 0)) return null;
  if (served.sizes) {
    const [one, many, end, small, medium, large] = served.sizes;
    const [best] = ([[medium, `median${end}`], [small, `pequeñ${end}`], [large, 'grande']] as Array<[number, string]>)
      .map(([weight, size]) => {
        const count = near(grams / weight);
        // A whole piece is easier than one and a half, even if it is not so close.
        return { count, size, off: Math.abs((count * weight) / grams - 1) + (count % 1 ? 0.15 : 0) };
      })
      .sort((x, y) => x.off - y.off);
    const { count, size } = best!;
    return `${amount(count)} ${count > 1 ? many : one} ${size}${count > 1 ? 's' : ''}`;
  }
  const cooked = Boolean(served.cooked) && COOKED.test(said);
  if (served.cooked && !cooked && !RAW.test(said) && grams > RAW_AT_MOST) return null;
  const scale: Record<string, number> = { vaso: (prefs.glassMl || 200) / 200, cucharada: (prefs.spoonG || 15) / 15, cucharadita: (prefs.teaspoonG || 5) / 5, puñado: (prefs.handfulG || 30) / 30 };
  const options = (cooked ? served.cooked! : served.units!).map(([one, many, weight]) => {
    const exact = grams / (weight * (scale[one] ?? 1));
    const value = near(exact);
    return { text: `${amount(value)} ${value > 1 ? many : one}`, off: Math.abs(value / exact - 1), exact };
  });
  const best = options.find(({ off, exact }) => off <= 0.12 && exact >= 0.4) ?? options.reduce((a, b) => (b.off < a.off ? b : a));
  return best.off > 0.3 ? null : `${best.text}${served.cooked && !cooked ? ' en crudo' : ''}`;
}

const DRINK = /\b(?:leche|agua|zumo|bebida|caldo|kefir|batido|vino|cerveza|cafe|infusion|te)\b/;
/** Millilitres are the same for anything that is drunk. */
function poured(food: string, ml: number, prefs: BodyPrefs): string | null {
  const said = flat(food);
  if (/aceite/.test(said)) return homeMeasure('aceite', ml, prefs);
  if (!DRINK.test(said)) return null;
  const value = near(ml / (prefs.glassMl || 200));
  return `${amount(value)} ${value > 1 ? 'vasos' : 'vaso'}`;
}

const SERVED_ALREADY = /\b(?:vasos?|tazas?|cucharad(?:it)?as?|punados?|rebanadas?|lonchas?|latas?|cazos?|filetes?|piezas?|unidad(?:es)?|platos?|botes?|\d+ (?:huevos?|claras?|yogures|galletas?))\b/;
/** The grams of a dish with their home measure beside them: «Arroz (80 g, ½ vaso en crudo) con leche (200 ml, 1 vaso)». */
export function withHomeMeasures(text: string, prefs: BodyPrefs = {}): string {
  return text
    .split(/([,;:+\n]|\.\s|\s(?:y|e|con|más)\s)/i)
    .map((part) => {
      const all = [...part.matchAll(/(\d+(?:[.,]\d+)?)\s*(gr?|gramos|ml)\b\.?/gi)];
      if (!all.length || SERVED_ALREADY.test(flat(part))) return part;
      /** «80 g de arroz, 200 g de pollo» or «arroz 80 g, pollo 200 g»: the food goes always on the same side. */
      const first = !flat(part.slice(0, all[0]!.index)).trim();
      let out = '';
      let last = 0;
      all.forEach((found, i) => {
        const [whole, figure, unit] = found as unknown as [string, string, string];
        const [start, end] = [found.index!, found.index! + whole.length];
        const after = part.slice(end, all[i + 1]?.index);
        const food = first || /^\)?\s*de\s/i.test(after) ? after : part.slice(i ? all[i - 1]!.index! + all[i - 1]![0].length : 0, start);
        const value = Number(figure!.replace(',', '.'));
        const measure = unit!.toLowerCase() === 'ml' ? poured(food, value, prefs) : homeMeasure(food, value, prefs);
        const inside = /\(\s*$/.test(part.slice(0, start)) && /^\s*\)/.test(part.slice(end));
        out += part.slice(last, end) + (measure ? (inside ? `, ${measure}` : ` (${measure})`) : '');
        last = end;
      });
      return out + part.slice(last);
    })
    .join('');
}
