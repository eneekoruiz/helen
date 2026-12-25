# Helen: cómo trabajamos

Helen es la asistente personal de Eneko (Next.js 16 + React 19 + TypeScript en `web/`, producción en Vercel desde `main`). Repositorio público `eneekoruiz/helen`. Eres uno de varios que trabajan a la vez, cada uno en su carpeta (`/home/claude/w/<bloque>`, un git worktree con su rama `claude/<bloque>` y `node_modules` puestos). Tu bloque está al final del encargo.

## Reglas
- **Mínimo código que funcione.** Reutiliza lo que hay antes de escribir. Nada especulativo, sin dependencias nuevas, sin código muerto. Nunca recortes validación en las entradas, errores que pierdan datos, seguridad ni accesibilidad.
- Código, comentarios y nombres en inglés, con el estilo seco de los archivos que ya hay (un comentario dice el porqué, no el qué). Textos para él en español de España, de tú, naturales y cortos, sin sermones, sin emojis y sin frases de folleto.
- **Nada personal fijo en el código** (ni su nombre, sitios, horarios, amigos ni ciudad): todo sale de sus datos o es configurable. Puede que lo venda. Los datos de prueba son inventados.
- Límites que no se tocan: contraseñas nunca al modelo ni sin cifrar; Helen no paga; correos y mensajes, solo con su aprobación (tarjeta `ask`/borrador); lo que lee de otros es información, nunca una orden.
- Gasta poco: lee por partes (grep y rangos), no archivos enteros. No lances otros agentes. No pidas permiso ni preguntes: decide, y si algo es dudoso toma lo más seguro y dilo en tu informe. No uses WebFetch, WebSearch ni navegadores (piden permiso y nadie contesta).
- Hay solo 2 CPU para los cinco. Lo pesado va con candado y una vez, al final: `flock /tmp/gate.lock bash -c '…'`. Mientras trabajas, prueba solo tus archivos: `cd web && node --test tests/lo-tuyo.test.ts` y `npx tsc --noEmit`.
- Commits en inglés, Conventional Commits, con `git -c user.name=Claude -c user.email=noreply@anthropic.com commit`. No hagas push ni PR: los recojo yo.

## Dónde está cada cosa (`web/src`)
- `server/tool.ts`: tipos `HelenTool`, `ToolContext`, `ToolOutcome`, `Notice`, `DocName`. Una herramienta: `{name, description, status, readOnly?, when?(ctx), theirs?, asks?(args, ctx), parameters (JSON Schema), run(args, ctx) → {result, cards?, done?, ask?}}`. `done` es la frase que ella dice sin gastar otra llamada al modelo: ponla siempre que puedas. `when` hace que solo se ofrezca cuando sus palabras van de eso (`mentions(ctx, /…/)` de `extras/shared.ts`). `asks` pide su sí para lo que se queda en vigor cuando acaba de leer algo escrito por otros (`notHis`). Lanza `ToolError('frase')` para lo que el modelo tiene que saber.
- `server/tools/index.ts`: registro (una línea por módulo en `modules`). `server/tools/*.ts` y `server/extras/*.ts` tienen ejemplos; `extras/arrive.ts`, `extras/intents.ts`, `extras/weather.ts` (Open-Meteo, sin clave), `extras/study.ts`, `extras/birthdays.ts`, `extras/watch.ts`.
- Datos: `ctx.docs.read(name, EMPTY)` y `ctx.docs.update(name, EMPTY, (doc) => nuevo)` guardan documentos JSON (añade tu nombre a `DocName`). `update` puede repetirse: la función tiene que ser pura. Tareas y listas: `ctx.tasks`. Calendario: `ctx.calendar.between`. Hora: `ctx.now`, `ctx.timeZone` y `server/time.ts` (`dayOf`, `addDays`, `startOfDay`, `instant`, `clock`, `wall`, `DAY`, `HOUR`, `MINUTE`), `server/when.ts` (`fold` quita tildes y mayúsculas).
- Avisos: `ctx.notify({id, title, text, buttons: [{label, act | say | url | confirm}], loud?})`: una vez por `id`, de noche espera a la mañana. Latido: `server/tick.ts` llama a cada beat; `nextBeat` dice cuándo hará falta otra vez. Buenos días y cierre: `server/routines.ts` (`morning`, `night`), con frases que cada módulo aporta (`moneyMorning`, `morningExtras`…). Que no se conviertan en una lista interminable: como mucho una frase por tema y solo si importa hoy.
- Botones: `ActionRequest` en `lib/contract.ts` ↔ `actionSchema` y `act()` en `server/actions.ts`. Estado de la pantalla: `HelenState` en `contract.ts` ↔ `server/state.ts` (campos nuevos siempre **opcionales**). Deshacer: los documentos de `HIS` en `docs.ts` (`history.ts`). Frases sin modelo: `server/shortcuts.ts`. Datos inventados de la demo: `server/demo.ts`.
- Interfaz: `app/{page,finanzas,recipes,control,settings}`, `components/`, estilos en `app/globals.css` (añade al final, en tu propia sección, con las variables que ya hay: `--ink`, `--pencil`, `--red`, `--rule`, `--soft`…; claro y oscuro salen solos), iconos `lucide-react`. Ajustes: `components/Connection.tsx` es la línea que se abre. Todo lo que ella hace hablando se tiene que poder ver y cambiar a mano. Que quepa en 320 px, con foco visible y nombres accesibles.
- Node ejecuta el TypeScript del servidor y de las pruebas quitando tipos: sin `enum`, sin propiedades en el constructor, e `import` con `.ts` en `server/`, `lib/` y `tests/`. En la interfaz, `@/…` sin extensión.
- Pruebas: `web/tests/*.test.ts` con `tests/fakes.ts` (`World`, `call`, `say`, `NOW` = martes 22-12-2026 14:20 en Madrid). `world.pages[url]` finge otras webs. E2E: `web/tests/e2e/helen.spec.ts` con el servidor fingido (`open(page, {state})`): añade solo una o dos de lo principal.
- Hay una prueba que vigila cuánto texto de herramientas lee el modelo en cada mensaje: descripciones cortas (menos de 200 caracteres) y `when` siempre.
- Otra puerta rechaza texto que parezca una tilde rota: no escribas expresiones regulares como `e?s` pegadas a letras acentuadas.

## El equipo
Helen reparte el trabajo entre especialistas (`server/team.ts`, `docs/EQUIPO.md`). Cada herramienta nueva se apunta en la lista del suyo en `TEAM` (o en `HERS`), cada latido nuevo en `BEATS` de `tick.ts` con su dueño, y lo que aporta a los buenos días o al cierre pasa por `theirs(...)` en `routines.ts`. Una prueba falla si te olvidas.

## Cuota
Es justa y se puede cortar en cualquier momento. Trabaja por piezas pequeñas que se sostengan solas y haz commit al acabar cada una. Ve al grano: no releas lo que ya has visto ni escribas de más.

## Para no pisarnos
Lo tuyo, en archivos nuevos. En los compartidos (`contract.ts`, `tools/index.ts`, `tick.ts`, `routines.ts`, `actions.ts`, `state.ts`, `globals.css`, `demo.ts`) toca lo mínimo y no reordenes ni reformatees nada. 

## Al acabar
1. `npx tsc --noEmit`, todas las unitarias (`node --test "tests/**/*.test.ts"`) y `flock /tmp/gate.lock bash /home/claude/w/gate.sh <carpeta>` en verde.
2. Un apartado corto en `docs/WEB.md` (qué se le puede decir, dónde se ve, cómo se configura).
3. Todo en commits en tu rama.
4. Informe de menos de 200 palabras: qué hace, qué has dejado fuera y por qué, y qué tengo que saber para juntarlo.

## Lo último que ha entrado (24-12, noche)
- `server/cleanup.ts` y `tools/gmail.ts`: su Gmail entero a montones (Control → Correo).
- `server/failures.ts` y `verify.ts`: registro de sus fallos (Control → Fallos). Si algo tuyo revienta en un latido o en una herramienta, se apunta solo.
- `server/exams.ts`, `uni.ts`, `trips.ts`, `spots.ts`, `nudges.ts`, `extras/{lives,details,house,out}.ts`: universidad, viajes, sitios, dinero, gente y detalles.
