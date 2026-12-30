/**
 * Echo/Alexa, dicho como es: la skill que existe es Custom y de entrada
 * (Eneko habla con Helen desde el Echo). No es una Smart Home skill con
 * account linking, así que no controla dispositivos de la cuenta de Amazon
 * ni puede hacer sonar el Echo sin que él hable primero. Este estado es el
 * que enseñan la herramienta `altavoz` y la API: qué hay configurado en el
 * servidor, qué falta y el paso exacto que sigue. Configurado en el
 * servidor no es probado en el Echo, y así se dice.
 */
import { env } from './env.ts';

export interface AlexaCustomInput {
  skillIds: string[];
  /** Canales sin navegador: sin esto la skill no puede leer sus datos. */
  channels: boolean;
  /** Dirección pública de esta Helen, si el servidor la sabe. */
  address?: string;
}

export function alexaCustomEstado(input: AlexaCustomInput = { skillIds: env.alexaSkills, channels: env.unattended, address: env.address }) {
  const endpoint = `${input.address ?? 'https://<tu web>'}/api/alexa`;
  const pasos = [
    'En https://developer.amazon.com/alexa/console/ask, con la cuenta de Amazon de tu Echo, crea una skill: español (ES), «Custom» y «Provision your own».',
    'Build → Interaction Model → JSON Editor: pega web/data/alexa-es.json del repo, guarda y pulsa Build. La invocación es «asistente helen».',
    `Build → Endpoint: HTTPS, ${endpoint}, certificado «sub-domain of a domain that has a wildcard certificate».`,
    'Copia el Skill ID (amzn1.ask.skill…) en ALEXA_SKILL_ID en Vercel y despliega.',
    'En Test elige Development y en el Echo di: «Alexa, abre asistente helen». Hasta oír «Dime.» no está probada en el Echo.',
  ];
  const estado = !input.skillIds.length ? 'sin_skill_id' : !input.channels ? 'sin_canales' : 'configurada_en_servidor';
  return {
    tipo: 'custom' as const,
    invocacion: 'asistente helen',
    endpoint,
    estado,
    // El Skill ID en sí no sale: basta saber si hay uno puesto.
    skill_id_puesto: input.skillIds.length > 0,
    canales_puestos: input.channels,
    probada_en_echo: 'no consta: el servidor no puede saber si la skill responde en tu Echo hasta que le hables',
    puede: ['Escucharte desde el Echo cuando la invocas y contestarte por el Echo', 'Seguir la misma conversación que en la web y el móvil'],
    no_puede: [
      'Controlar luces, estufa ni ningún dispositivo de tu cuenta de Amazon: eso exige una Smart Home skill con account linking, que no existe; el adaptador Alexa de casa responde adapter_unavailable',
      'Anunciar ni hacer sonar el Echo sin que hables tú primero',
      'Cambiar la palabra de activación: sigue siendo «Alexa»',
    ],
    paso_exacto:
      estado === 'sin_skill_id'
        ? pasos[0]
        : estado === 'sin_canales'
          ? 'La skill tiene Skill ID pero faltan los canales en el servidor (RECORDATORIOS_EMAIL y RECORDATORIOS_PASSWORD en Vercel): sin ellos Helen no puede leer tus datos desde el Echo. Ponlos, despliega y di «Alexa, abre asistente helen».'
          : 'En el Echo di: «Alexa, abre asistente helen». Si no contesta «Dime.», en la consola de Alexa revisa Test → Development y que el Endpoint sea ' + endpoint + '.',
    pasos_activacion: pasos,
  };
}
