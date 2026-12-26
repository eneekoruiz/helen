# Búnker de emergencia, puzles entre ordenadores y PC nocturno silencioso

## Lo que ya había (auditoría 2026-12-26)

- **Agente local** en `src/assistant/`: cada ordenador recoge encargos por polling
  contra la nube (`POST /api/pc`, informe `PcReport` cada minuto aprox.), con
  estado, carga, cuotas, sesiones de Claude/Codex/Antigravity y acciones cerradas.
- **Puzles entre ordenadores**: carpeta compartida `~/Helen/Compartido` por
  Syncthing (`src/assistant/pcShare.ts`), sesiones de agentes visibles desde la
  nube y relevo por cuota (commit + ficha de relevo). La conversación de Helen
  vive en la nube, así que no depende de un ordenador concreto.
- **Copias**: copia automática diaria (máx. 3) y exportación descargable
  (`docs/COPIAS.md`). Protegen datos, pero no eran un «seguir esta conversación
  crítica ahora mismo desde otro sitio».
- **Modo tranquilo** de avisos configurable; no había reglas nocturnas para el PC.

## Lo añadido

- **Búnker** (`web/src/lib/bunker.ts`, `web/src/server/bunker.ts`): checkpoint
  frecuente y acotado —últimos 40 mensajes, sesiones en curso y qué queda por
  hacer— en el documento oculto `bunker`, cifrado como el resto de documentos.
  Se conservan 5. `restoreBrief` genera el texto de relevo para retomar en otro
  dispositivo diciendo desde cuándo y desde qué equipo se guardó.
- **Heartbeat**: frescura del último informe de cada PC (`online` ≤3 min,
  `stale` ≤15 min, `offline` después) para que la orquestadora sepa quién cayó.
- **Modo silencioso nocturno** (23:00–08:00 Europe/Madrid por defecto): sin
  sonido, sin pantalla, sin trabajo pesado y tope de CPU del 25 % en segundo
  plano para que el ventilador no ruja mientras Eneko duerme.

## Pendiente honesto

- Guardar el checkpoint automáticamente en cada turno crítico y ofrecer el
  brief al abrir la conversación en otro dispositivo: la pieza de datos está,
  falta engancharla al tick del chat y a la interfaz.
- La API de agente del PR #126 aún no está en esta rama; cuando se fusione, el
  heartbeat y el brief del búnker deben exponerse en `capabilities` con scopes.
- Configurar el PC de casa: prompt listo para AntiGravity en
  `prompt-antigravity-pc-helen.md` (entregado a Eneko); Eneko solo instala y pega.

## Conversaciones entre dispositivos y Orca handoff (auditoría)

- La conversación con Helen vive en la nube (documento `chat`), no en un
  ordenador: cambiar de aparato no debería perder mensajes. El relevo Orca
  (`docs/ORCA-BRIDGE.md`, `src/assistant/orcaBridge.ts`) es otra cosa: cola de
  tareas de agentes en el PC, solo lectura salvo por `orca-queue.ps1`; no
  llevaba el estado de la conversación, por eso el relevo se sentía roto.
- Arreglo: `mergeConversation` fusiona mensajes de dos dispositivos por id sin
  perder ninguno, y el búnker guarda el checkpoint con sesiones y pendientes
  para retomar con contexto. Falta engancharlo al abrir el chat en otro aparato.
- **Portapapeles compartido** PC↔móvil en el documento cifrado `bunker`:
  caducidad de 30 minutos, máximo 10 elementos, y rechazo de contraseñas,
  tokens y claves detectados. Falta la interfaz (botón pegar/copiar en la app).
- **Rendimiento según presencia**: fuera de casa, pleno (CPU 100 %, trabajo
  pesado sí); en casa de día, equilibrado (70 %); en casa de noche, silencioso
  (25 %, sin sonido ni pantalla). Interruptor manual que manda sobre la
  geolocalización. Sin ubicación fiable se asume en casa. La geolocalización
  del móvil aún no llega a Helen: hay que conectarla (app Capacitor/PWA) y
  hasta entonces manda el interruptor manual o el horario.

## Inventario de conexión entre dispositivos

Ya hay: cerebro en la nube (Vercel) siempre encendido, agente local por polling
en cada PC con heartbeat, app Capacitor iOS/Android envolviendo la web, PWA de
recordatorios, carpeta compartida Syncthing `~/Helen/Compartido`, sesiones de
agentes visibles y Wake-on-LAN entre dispositivos de la misma red.
Falta: geolocalización del móvil hacia Helen, interfaz de portapapeles,
checkpoint automático del búnker en cada turno crítico, brief de relevo al
abrir en otro aparato y exponer heartbeat/búnker en la API de agente (#126).
