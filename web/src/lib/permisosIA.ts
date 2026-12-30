/** What he lets another assistant do in here, in his words. The key he makes by hand and the «Permitir» page give the same. */
export interface May {
  id: string;
  name: string;
  does: string;
  scopes: string[];
  /** Ticked from the start. */
  on: boolean;
}
export const MAY: readonly May[] = [
  { id: 'hacer', name: 'Apuntar y cambiar', does: 'Tareas, compra, comidas, entrenos, cuentas. Todo sale en tu historial y se deshace.', scopes: ['reminders:write', 'tools:write', 'jobs:write', 'local:write', 'failures:write', 'tasks:create', 'ask'], on: true },
  { id: 'ia', name: 'Contestar a tus IA', does: 'Te propone la respuesta y sale solo con tu sí.', scopes: ['sessions:respond'], on: true },
  { id: 'pc', name: 'Usar tus ordenadores', does: 'Encender, volumen, música, avisos y buscarte un archivo. Apagar y capturar te lo pregunta.', scopes: ['devices:control'], on: true },
  { id: 'casa', name: 'Controlar la casa', does: 'Luces, persianas y la estufa, sin preguntar; lo que calienta se apaga solo. Enchufes, puertas y garaje, con tu sí.', scopes: ['home:control'], on: false },
  { id: 'galeria', name: 'Revisar tu galería', does: 'Encarga y lee el repaso de fotos. No borra ninguna.', scopes: ['gallery:review'], on: false },
];
/** These always go, and with them the right to renew itself. */
export const LOOKS = ['capabilities:read', 'tools:read', 'tasks:read', 'reminders:read', 'jobs:read', 'local:read', 'failures:read', 'home:read', 'sessions:monitor', 'keys:renew'];

export const scopesOf = (may: ReadonlySet<string>): string[] => [...LOOKS, ...MAY.filter(({ id }) => may.has(id)).flatMap(({ scopes }) => scopes)];
