/**
 * What Muse, his other assistant, already does well with her accounts and this Helen could only do half way: through a
 * computer that has to be on, or paying for one more connector. None of it is offered here: he sees it as «Próximamente», with
 * what to do meanwhile, and Helen says the same when he asks her for it. With them goes what waits for something of his.
 */
export interface Coming {
  id: string;
  label: string;
  /** Muse does it today. Without it, what is missing is something of his. */
  muse: boolean;
  /** What to do until then. */
  meanwhile: string;
  /** The words, without accents, that ask for it. */
  words: RegExp;
}

export const PROXIMAMENTE: readonly Coming[] = [
  { id: 'whatsapp', label: 'Leer y mandar WhatsApp', muse: true, meanwhile: 'Lo hace Muse. Aquí te dejo escrito el mensaje y lo mandas tú con un toque.', words: /whats|wasap|guasap|\bme han? escrito\b|\b(?:contestad[oa]s?|contestar|respondid[oa]s?|responder|respuesta)\b/ },
  { id: 'llamadas', label: 'Llamar por teléfono', muse: true, meanwhile: 'Lo gestiona Muse. Aquí tienes el botón para llamar tú.', words: /\bllam(?:a|e|en|ar|arle|arme|ame|ada|adas)\b/ },
  { id: 'musica', label: 'Elegir la música en Spotify', muse: true, meanwhile: 'Lo hace Muse con tu cuenta. Aquí paras, saltas y cambias el volumen del ordenador.', words: /spotify|\b(?:pon|ponme|poner)\b.{0,20}\b(?:musica|cancion|disco|grupo|lista)/ },
  { id: 'instagram', label: 'Instagram y su resumen del año', muse: true, meanwhile: 'Lo lleva Muse.', words: /instagram|\binsta\b/ },
  { id: 'compras', label: 'Comprar y llenar el carro', muse: true, meanwhile: 'Lo hace Muse con tu sí. Aquí te busco ofertas, te las comparo y llevo la lista.', words: /\bcompra(?:lo|la|me|r|rlo|rla)\b|carrito|\bcarro\b|mercadona|amazon/ },
  { id: 'reservas', label: 'Reservar viajes, hoteles y restaurantes', muse: true, meanwhile: 'Lo hace Muse. Aquí te busco ofertas, te las comparo y llevo el itinerario.', words: /reserv|\bvuelos?\b|\bhotel|billete|alquil.{0,10}coche/ },
  { id: 'vuelos', label: 'Seguir un vuelo en directo', muse: true, meanwhile: 'Lo hace Muse.', words: /seguimiento|sigue (?:el|mi) vuelo|retras.{0,20}vuelo|vuelo.{0,20}retras/ },
  { id: 'tramites', label: 'Cancelar suscripciones y cambiar de tarifa o de seguro', muse: true, meanwhile: 'Lo tramita Muse. Aquí te digo qué pagas, qué te compensa y dónde se hace.', words: /cancel.{0,20}suscrip|suscrip.{0,20}cancel|date de baja|dame de baja|cambi.{0,15}(?:tarifa|compania|seguro)/ },
  { id: 'imagenes', label: 'Crear imágenes, vídeos y juegos con tu foto', muse: true, meanwhile: 'Lo hace Muse.', words: /\b(?:haz|hazme|crea|creame|genera|generame|dibuja|dibujame)\b.{0,25}(?:video|imagen|foto|dibujo|poster|cartel)|selfie/ },
  { id: 'navegador', label: 'Entrar en webs con tu usuario y rellenar formularios', muse: true, meanwhile: 'Lo hace Muse. Aquí leo los enlaces que me pases.', words: /formulario|rellena|entra en (?:la|esa|esta) (?:web|pagina)/ },
  { id: 'casa', label: 'Luces, enchufes y estufa', muse: false, meanwhile: 'Falta un Home Assistant en casa. Hasta entonces, la app de Casa o Alexa.', words: /\bluz\b|\bluces\b|enchufe|estufa|persiana/ },
  { id: 'iphone', label: 'App del iPhone con Recordatorios, Salud y Casa', muse: false, meanwhile: 'Está escrita y falta instalarla en tu iPhone.', words: /healthkit|homekit/ },
  { id: 'voces', label: 'Saber quién habla por la voz', muse: false, meanwhile: 'Falta un altavoz que lo haga sin mandar tu voz fuera.', words: /quien (?:ha|esta) habla|reconoce.{0,15}voz/ },
];

/** What he is asking for that Muse does, if anything. */
export const comingIn = (folded: string): Coming | undefined => PROXIMAMENTE.find(({ muse, words }) => muse && words.test(folded));
