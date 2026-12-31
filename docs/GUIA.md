# Guía de HELEN: qué hay, en qué se diferencia y cómo se usa

HELEN es un repositorio con **tres capas** más un **cerebro** que las conecta:

| Pieza | Qué es | Analogía | Dónde está |
|---|---|---|---|
| **Prompt** | Una instrucción para *una tarea concreta* (auditar SEO, pulir responsive...) | Una receta | `docs/prompts/<fase>/...` |
| **Flow** | Un prompt que encadena varios prompts y checkpoints en orden | Un menú completo | `docs/prompts/*/flow/...` |
| **Checkpoint** | Una puerta: si falla (build, tests, seguridad), no se avanza | Un control de calidad | `docs/prompts/*/checkpoint/...` |
| **Skill** | Conocimiento *permanente* que el agente carga solo cuando la tarea encaja (carpeta con `SKILL.md`) | La formación del cocinero | `skills/<nombre>/SKILL.md` |
| **Catálogo** | Herramientas y skills **de terceros** recomendadas, con comandos y avisos | La lista de proveedores | `skills/catalog.json` |
| **Playbook** | "Para conseguir X, haz estos pasos en este orden" (mezcla prompts, skills y herramientas) | El plan del día | `docs/prompts/playbooks.json` |
| **`helen apply`** | El cerebro: detecta la fase del proyecto y aplica el playbook que toque | El jefe de cocina | CLI y skill `helen-apply` |

**Diferencia clave.** Un *prompt* es una tarea que se ejecuta una vez y sigue una fase. Una *skill* es criterio que el agente reutiliza siempre que la tarea coincide (no tiene fase). Un *playbook* decide cuáles usar y en qué orden.

## 1. Dónde ver lo que hay

Para revisar cambios de scaffolding antes de ejecutarlos, usa `helen add quality
--preview --force`, `helen update --preview` o `helen init --preview`. La vista
previa muestra diferencias, dependencias y copias previstas sin escribir; admite
`--json`. El contenido de archivos de entorno y credenciales se oculta.

Las operaciones de módulos, generación, expulsión y rollback guardan un registro
antes de modificar archivos. Si se interrumpen, `helen recover` lista el comando
de recuperación; `helen recover <id> --dry-run` lo valida y `helen recover <id>`
restaura el estado anterior. Si hay ediciones posteriores, se detiene para
preservarlas. Los registros locales de `.helen/operations` se excluyen de Git y
se eliminan al completar la operación. La instalación de dependencias, `init-project`, setup,
skills y herramientas externas queda fuera de este registro de archivos.

| Quieres ver... | Comando |
|---|---|
| Todos los prompts, flows y checkpoints | `helen prompts list` (filtra con `--kind flow`) |
| Buscar por tema | `helen prompts search <texto>` |
| Leer uno | `helen prompts show <id>` (acepta id completo, id corto o alias antiguo) |
| Reglas comunes de todos los prompts | `helen prompts show rules` |
| Presupuesto de tokens y costes | `helen token-budget [meta]` (analiza coste en Gemini, Claude y GPT-4o) |
| Las skills propias de HELEN | `helen skills list` (con `--flows` incluye cada flow como skill) |
| Herramientas de terceros recomendadas | `helen skills catalog` (filtra con `--category design`) |
| Detalle y comandos de una herramienta | `helen skills external <id>` (solo muestra, no instala) |
| Qué skills tiene ya instaladas este proyecto | `helen skills installed` |
| Cómo va el plan en curso | `helen status` |
| Panel visual interactivo en HTML | `helen report` (abre con `--open` o vuelca con `--json`) |
| En qué fase estás y qué te conviene | `helen apply` (agrega `--auto` para avance semi-autónomo) |
| Servidor MCP nativo para agentes | `helen mcp` (stdio JSON-RPC para Antigravity, Claude, Cursor) |
| Validar toda la biblioteca | `helen lint` |
| Salud y auto-reparación del proyecto | `helen doctor` (agrega `--fix` para reparar hooks, dependabot y skills) |
| Actualizar las skills instaladas | `helen skills update` |
| Calidad medida de cada skill | [SKILLS_QUALITY.md](SKILLS_QUALITY.md) |

## 2. Cómo se instala

**HELEN (desde el repositorio):**

```bash
git clone https://github.com/eneekoruiz/helen && cd helen
npm ci && npm run build
node dist/cli.js --help      # o: npm link  y luego simplemente: helen --help
```

(`npx helen-cli ...` solo funciona si el paquete está publicado en npm; desde el clon siempre funciona.)

**Lo más fácil: un solo comando dentro o fuera del proyecto.**

```bash
helen init-project mi-proyecto   # adopta/crea carpeta, setup de agentes, guardrails de seguridad y primer apply con track
helen init-project --dry-run     # ver qué haría sin tocar nada
```

`helen init-project` es idempotente: puedes lanzarlo dos veces sobre el mismo proyecto sin romper nada.

**Paso a paso o en un proyecto existente:**

```bash
helen setup                     # skills para Claude, Codex y Antigravity + instrucciones en AGENTS.md y CLAUDE.md
helen setup --agents claude     # solo para un agente
helen setup --dry-run           # ver qué haría sin escribir
```

`helen setup` instala las skills y añade un bloque corto entre marcas `HELEN:START/END` en `AGENTS.md` (y `CLAUDE.md`) que enseña a cualquier IA a usar HELEN. Es repetible: solo reescribe su bloque y respeta el resto del archivo. Con eso, cualquier agente que lea `AGENTS.md` sabe qué hacer aunque no cargue skills.

**Control fino de las skills:**

```bash
helen skills install --target claude codex antigravity   # todas las skills propias
helen skills install helen-apply helen-router --target claude   # solo algunas
helen skills install --target custom --dir <carpeta>     # cualquier otro agente, con su carpeta
helen skills install --target claude --flows             # además, cada flow como skill (helen-flow-<id>)
helen skills installed                                   # comprobar
```

| Agente | Carpeta de skills del proyecto | Fuente |
|---|---|---|
| Claude Code | `.claude/skills/` | convención de Claude Code |
| Codex | `.agents/skills/` | documentación de Codex |
| Antigravity | `.agents/skills/` (la misma que Codex) | codelab oficial de Google Antigravity; en Antigravity las skills globales van en `~/.gemini/config/skills/` |

Material antiguo de Antigravity habla de `.agent/skills/`: si tu versión lo usa, `--target custom --dir .agent/skills`. Añade `--dry-run` para ver qué haría; no pisa archivos existentes salvo con `--force`.

**Herramientas de terceros:** HELEN **nunca** las instala por ti. `helen skills external <id>` te enseña los comandos oficiales; los ejecutas tú después de revisarlos (ver secciones 7 y 8).

## 3. Uso básico: tres formas, de más a menos automática

**A) Con tu IA (lo más cómodo).** Instala `helen-apply` en el proyecto y di:

- "Usa HELEN: analiza en qué punto está el proyecto y dime qué aplicarías."
- "Usa HELEN y aplica todas las mejoras de diseño."
- "Usa HELEN para dejar esto listo para publicar."

La IA detecta la fase, elige la meta, sigue el playbook, usa las skills pertinentes y **te pide permiso antes de instalar nada externo**.

**B) Con el CLI.**

```bash
helen apply                    # fase detectada + metas sugeridas
helen apply design             # plan de diseño: pasos, skills, herramientas
helen apply "mejora el diseño" # también entiende frases (español o inglés)
helen apply design --install   # instala las skills propias que falten
helen apply design --brief     # texto listo para pegar en cualquier IA
helen apply design --track     # seguir el plan paso a paso (ver abajo)
```

**Seguimiento paso a paso (`--track`)**: guarda el progreso en `.helen/progress.json`.

| Comando | Qué hace |
|---|---|
| `helen next` | Muestra el paso actual con todo lo necesario (texto del prompt, o comandos y avisos si es una herramienta externa) |
| `helen done "qué hice"` | Marca el paso como hecho y avanza |
| `helen skip "motivo"` | Salta el paso y guarda el motivo |
| `helen check` | Ejecuta `typecheck`, `lint`, `test` y `build` del proyecto (los que existan) |
| `helen status` | Muestra el avance |

Los pasos de tipo *checkpoint* no se pueden dar por hechos hasta que `helen check` pase (salvo `--force` con nota). Una IA puede llevar todo el proceso solo con `helen next` / `helen done`.

### Salida global `--json` para agentes

Todos los comandos soportan `--json`. La salida en `stdout` es estrictamente un JSON válido (los logs informativos van a `stderr`):

```json
{
  "ok": true,
  "command": "apply",
  "data": { ... },
  "warnings": [],
  "errors": []
}
```

Códigos de salida estándar:
- `0`: Éxito (`ok: true`).
- `1`: Error de ejecución o validación (`ok: false`).
- `2`: Completado con advertencias (`warnings` no vacío).
- `3`: Fallo de comprobación o puerta de calidad (ej. checkpoint bloqueante).

En modo `--json` se desactivan los menús interactivos: si falta información requerida, el comando falla de inmediato con código 1 y un error explícito.

**C) Manual.** Elige un prompt con `helen prompts list` o las "Quick decisions" del README de la fase y ejecútalo con `helen prompts show <id>`.

## 4. Las fases del proyecto

| Fase | Para qué | Metas típicas |
|---|---|---|
| 01-start-project | Empezar, riesgos, mercado, base visual | strategy, design |
| 02-building | Construir con calidad | quality, security, data, autonomy |
| 03-finish-features | Pulir UX, visual, motion | design, copy, motion, quality |
| 04-before-production | QA, escala, privacidad | qa, security, seo-legal |
| 05-final-audit | Auditoría final | quality, seo-legal, knowledge |
| 06-release | Release candidate y publicar | release, deploy |
| 07-client-handoff | Entrega al cliente | handoff, copy |
| 08-maintenance | Mantener la biblioteca y las skills | knowledge, safe-install |
| 09-future-knowledge | Que el proyecto sobreviva a ti | knowledge |

La fase detectada por `helen apply` es una **estimación** basada en archivos (package.json, tests, CI, CHANGELOG, despliegue). Confírmala.

**Idioma.** Los prompts están en inglés (menos tokens y mejor comprensión por cualquier modelo); puedes hablar a la IA en español y las metas entienden frases en español. Las reglas comunes están en `docs/prompts/RULES.md` y el formato obligatorio en `docs/prompts/CONTRACT.md`: cada prompt tiene `Goal`, `Use when`, `Steps` o `Requirements`, `Limits` y `Output`.

## 5. Metas (lo que puedes pedir)

`design`, `copy`, `motion`, `quality`, `security`, `seo-legal`, `qa`, `release`, `deploy`, `handoff`, `strategy`, `data`, `knowledge`, `autonomy`, `connect-tools`, `safe-install`. Cada una está definida en `docs/prompts/playbooks.json` con sus pasos.

## 6. Skills propias incluidas

| Skill | Sirve para |
|---|---|
| helen-apply | Punto de entrada: detecta fase y aplica la meta |
| helen-router | Solo saber en qué fase estás |
| helen-audit | Calidad, refactor seguro, QA, rendimiento y observabilidad |
| helen-design | Diseño, accesibilidad, animación, scroll y 3D |
| helen-copy | Textos, claims y conversión |
| helen-security | Secretos, inyecciones, dependencias |
| helen-release | Release candidate, SEO, privacidad y entrega a cliente |
| helen-strategy | Benchmark, roadmap, ROI |
| helen-backend | Contratos de API y modelo de datos |
| helen-knowledge | ADRs, contexto para IA, runbook |
| helen-implementa | Implementación autónoma con verificación |
| helen-reprompt | Aclarar y mejorar una petición antes de ejecutarla |
| helen-debug | Encontrar la causa raíz de un fallo con evidencia y blindarlo con un test |
| helen-team | Varios agentes sobre el mismo plan sin pisarse |
| helen-assistant | Tu memoria, recordatorios, listas y agenda |

## 7. Herramientas de terceros (catálogo) y seguridad

`helen skills catalog` lista, entre otras: taste-skill, impeccable, ui-ux-pro-max, image-to-code (diseño); web-design-guidelines (calidad); humanizer, cro-optimization (textos); scroll-craft, transitions-dev, 21st-dev, animos-app (motion y componentes); playwright-cli (que el agente vea la página); google-design-md, awesome-design-md, godly, deck-gallery, inspiration-sources (referencias); gsd-core, ralph-loop, coderabbit (flujo de agente); ecc y agentshield (arnés de agente y escáner de seguridad de la configuración); seo; portfolio-references (portfolios de referencia); github-cli y hosting (publicar).

**ECC (Everything Claude Code)** es un arnés completo para agentes (MIT): decenas de agentes, cientos de skills, hooks y comandos, más **AgentShield**, un escáner de seguridad de tu configuración (`CLAUDE.md`, MCP, hooks, permisos). Está como `caution` porque se solapa con HELEN: instala solo un perfil mínimo y sin hooks (`helen skills external ecc`), y usa `agentshield` (`npx ecc-agentshield@<versión> scan`) como comprobación de seguridad; no hace falta instalar ECC entero para usarlo.

Cada entrada tiene **estado**: `active`, `caution` (léelo antes) o `discontinued` (no instalar, p. ej. Roo Code).

Reglas:

1. Una skill ejecuta instrucciones y a veces scripts con tus permisos: revísala con el prompt `audit-third-party-tools-and-mcp` antes de instalarla.
2. Usa **una sola** skill de diseño principal (taste-skill, impeccable o ui-ux-pro-max).
3. Instala solo la skill que necesitas, no repositorios enteros; evita `curl ... | sh` a ciegas.
4. Los comandos del catálogo salen del README de cada proyecto en el momento de la verificación: compruébalos antes de ejecutarlos.

## 8. Servidores MCP (conectar herramientas a la IA)

Un **servidor MCP** es un programa o servicio remoto que da a tu IA herramientas reales: abrir un navegador, leer tu GitHub, ver logs de Vercel, consultar tu base de datos. Diferencias:

| | Skill | Servidor MCP |
|---|---|---|
| Qué aporta | Conocimiento e instrucciones | Herramientas que actúan |
| Riesgo | Instrucciones y scripts que lee la IA | Acceso real a tus cuentas y tokens |
| Dónde se ve en HELEN | `helen skills list` | `helen skills catalog --kind mcp` |

Incluidos en el catálogo: `playwright-mcp` y `chrome-devtools-mcp` (ver y medir la web), `context7` (documentación actual), `github-mcp`, `vercel-mcp` y `supabase-mcp`. `helen skills external <id>` muestra los comandos oficiales y sus avisos.

Reglas por defecto: endpoint oficial, permisos mínimos, **solo lectura** cuando solo necesites mirar, base de datos y hosting de **desarrollo** (no producción), tokens fuera del repositorio, y confirmación humana para escribir, desplegar o gastar. La meta `helen apply connect-tools` empieza por el prompt `audit-third-party-tools-and-mcp`.

## 9. Salud, actualizaciones y calidad

- `helen doctor`: además del proyecto, revisa tus agentes: skills de HELEN instaladas y desactualizadas, archivos de configuración MCP y **secretos escritos a mano** en ellos (los señala sin imprimirlos).
- `helen skills update`: reinstala las skills de HELEN ya instaladas con su última versión (`--dry-run` para ver qué cambia).
- `npm run evals` (desde el repositorio de HELEN, requiere el CLI `claude`): cada caso de `evals/<skill>.json` se evalúa mediante múltiples ejecuciones (`--runs 3` por defecto) en proyectos temporales limpios **sin** la skill y **con** ella. Un juez evalúa cada criterio. El informe en [SKILLS_QUALITY.md](SKILLS_QUALITY.md) calcula medias, desviaciones típicas e intervalos de confianza al 95% (t de Student). Si el intervalo del delta cruza el 0, se clasifica como *ruido estadístico* y no se le asigna nota A/B/C. También evalúa casos negativos (`expectTrigger: false`) para medir la tasa de falsos positivos. Soporta `--dry-run`, `--cases`, `--skill` y `--max-calls`.

## 10. Protecciones listas para cualquier proyecto

`helen add guardrails` deja preparado, sin instalar dependencias:

- `.githooks/pre-commit`: bloquea archivos `.env`, secretos probables (sin mostrarlos), marcas de conflicto y archivos de más de 5 MB. Solo mira lo que vas a commitear, así que es instantáneo.
- `.githooks/pre-push`: ejecuta los scripts `typecheck`, `lint`, `test` y `build` que tenga el proyecto; si alguno falla, no se sube.
- `.github/dependabot.yml`: actualizaciones semanales de npm y GitHub Actions, con menores y parches agrupados en un solo PR y las versiones mayores en PRs separados para revisarlas.
- Un script `prepare` que activa los hooks al hacer `npm install` (o actívalos a mano con `git config core.hooksPath .githooks`).

Si ya usas husky o lefthook, quédate con uno solo. Los hooks se pueden saltar con `--no-verify`: el CI sigue siendo la puerta real.

## 11. Mantener y ampliar HELEN

- **Nuevo prompt**: crea el archivo en su fase siguiendo `docs/prompts/CONTRACT.md` (en inglés) y ejecuta `helen prompts index`; el índice de la fase se genera solo.
- **Nueva skill**: carpeta `skills/<nombre>/SKILL.md` con `name` (igual que la carpeta) y `description`.
- **Nueva meta o paso**: edita `docs/prompts/playbooks.json`.
- **Nueva herramienta externa**: entrada en `skills/catalog.json` con `source`, `install`, `license`, `status`.
- **Nueva skill**: añade también `evals/<nombre>.json` con 3 casos y criterios verificables.
- Después ejecuta `helen lint` y `npm test`: validan frontmatter, secciones obligatorias, idioma, enlaces, índices, playbooks, skills y catálogo (avisa si una herramienta lleva más de 180 días sin verificar).

## 12. Varios agentes a la vez y calidad que no se queda en "aceptable"

Detalle completo en [ORCHESTRATION.md](ORCHESTRATION.md) (en inglés).

- `helen team graph`: el plan en **oleadas**. Los pasos de solo lectura seguidos van en paralelo; un paso que escribe, o un checkpoint, va solo y espera al anterior.
- **Reclamar antes de trabajar**: `helen team claim --agent claude-1` da un *lease* (30 min, se renueva con `heartbeat`) y un token. Quien escribe declara sus rutas (`--paths src/api/**`) y HELEN rechaza solapes. Por MCP hace falta el token para completar, liberar o saltar: el nombre de otro agente no basta.
- **Handoffs**: `helen team handoff --to role:reviewer --message "..."` deja contexto a otro agente o rol; `helen team inbox` lo lee.
- **Que lo haga solo**: `helen team run launch --agent claude` (o `--command "<programa>"`; mira antes con `--dry-run`). Reclama, entrega a cada trabajador un brief completo, guarda su resultado para la siguiente oleada y verifica los checkpoints con los scripts del proyecto. Se para ante lo que requiere tu aprobación. Varias ejecuciones pueden compartir el plan, y Ctrl-C devuelve los claims.
- **Bucles de calidad**: `helen loop start design --subject "landing"` y `helen loop score <id>` puntúan cada criterio de una rúbrica (0-5) **con evidencia concreta**. Hasta que otro agente lo confirma, no se da por terminado.
- **Contra los diseños iguales**: `helen design direction --brief "panadería en Bilbao" --count 3` propone direcciones distintas y reproducibles, y `helen design check` detecta tics de plantilla (degradados morados, tres tarjetas, emojis como iconos, contraste bajo...).

## 13. Tu asistente personal: memoria, recordatorios, Telegram y Alexa

HELEN también puede ser **tu** asistente y tu memoria. Todo vive en `~/.helen` (o `HELEN_HOME`), con permisos solo para ti, nunca dentro de un proyecto. Guía completa en [ASSISTANT.md](ASSISTANT.md) y, para el Echo, en [ALEXA.md](ALEXA.md) (en inglés).

```bash
helen assistant config init --owner TuNombre        # detecta tu zona horaria
helen remember "El wifi de casa se llama Casa_5G"
helen remind llamar a mamá mañana a las 9
helen todo --list compra leche, huevos y pan
helen agenda mañana
helen ask "¿qué tengo hoy?"                       # cualquier frase, como en un chat
helen chat
```

- **Entiende español e inglés corrientes**: "recuérdame los martes y jueves a las 21 sacar la basura", "el viernes por la tarde", "en 2 horas", "a las nueve y media", "pospónlo 10 minutos", "ya he comprado la leche", "¿cuándo es el dentista?". Si falta la hora, te la pregunta.
- **Te avisa solo**: `helen assistant serve` entrega cada recordatorio una vez, avisa si llega tarde porque HELEN estaba apagado, y manda un resumen diario si configuras `briefing.time`. Los avisos llegan por terminal, escritorio, el móvil (ntfy), Slack, Discord o Telegram. `helen assistant service` explica cómo arrancarlo al iniciar sesión.
- **Chat desde cualquier sitio**: página de chat en `http://127.0.0.1:8787` (con token), bot de Telegram propio (`helen assistant telegram setup`) y tu **Echo Dot** (`helen assistant alexa setup`): "Alexa, pídele a asistente helen que me recuerde mañana a las nueve llamar a mamá". El recordatorio suena también en el propio Echo.
- **Modelo opcional** para preguntas libres: un comando local (`claude -p`) o la API de Claude con el modelo que elijas. Las reglas resuelven lo cotidiano sin modelo, al instante y sin conexión.
- **Privacidad**: no guarda contraseñas ni claves (ni dichas con palabras: "la contraseña es..."). Lo privado (DNI, IBAN, códigos de puerta...) nunca se dice en voz alta, no se envía a un modelo salvo que lo permitas y no se muestra en canales que no autorices. Tus agentes de código solo ven las notas que compartas con `--agents`.

## 14. Qué NO hace HELEN

- No instala herramientas de terceros por ti (tampoco túneles ni bots: te da los comandos).
- No garantiza que la fase detectada sea correcta: la propone con evidencia.
- No sustituye la revisión humana ni los tests.
- En tus proyectos no ejecuta un modelo de IA por su cuenta: prepara, ordena y verifica, y `helen team run` lanza el agente que tú elijas. El asistente solo consulta un modelo si tú configuras uno.
- No envía datos fuera de tu equipo salvo por los canales que configures (Telegram, Alexa, webhooks o un proveedor de modelo).
