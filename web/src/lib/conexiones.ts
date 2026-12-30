/** What she can be connected to. The card to do it is the same in the conversation and in Ajustes. */
export const CONNECTIONS = {
  google: 'Google',
  muse: 'Muse y otras IA',
  ordenadores: 'Tus ordenadores',
  siri: 'Siri en el iPhone',
  telegram: 'Telegram',
  echo: 'Echo',
  gestor: 'Gestor de contraseñas',
  meross: 'Meross',
  home_assistant: 'Home Assistant',
} as const;
export type ConnectionId = keyof typeof CONNECTIONS;
export const CONNECTION_IDS = Object.keys(CONNECTIONS) as [ConnectionId, ...ConnectionId[]];

/** Where he may be sent back to after giving permission somewhere else. */
export const BACK = ['/', '/settings'] as const;
export type Back = (typeof BACK)[number];
