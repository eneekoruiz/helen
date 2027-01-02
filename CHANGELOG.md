# Changelog

## Unreleased

### Added
- **Team of agents** (`helen team`, skill `helen-team`, MCP `helen_team_*`): a work graph with parallel read-only waves; claims with leases, path scopes and secret tokens (MCP sessions must present them); handoffs between agents or roles; an event log; and `helen team run`, which drives a plan to the end with worker agents (`--agent claude` or any `--command`), verifies checkpoints with the project's own scripts, shares a plan with other runs, and gives claims back on Ctrl-C. See `docs/ORCHESTRATION.md`.
- **Quality loops** (`helen loop`): rubric scoring (general, design, code, copy, security, release) with evidence rules, verdicts (continue, stalled, exhausted, converged) and an independent final score.
- **Design directions and template check** (`helen design direction`, `helen design check`): seeded, distinct directions over seven curated axes with WCAG-checked palettes, and a deterministic detector of template tells.
- **Personal assistant** (skill `helen-assistant`): memory, reminders, lists and agenda in `~/.helen`; Spanish and English dates (recurrence, DST, hours in words); a scheduler with desktop, ntfy/webhook and Telegram delivery and a daily briefing; `helen ask` and `helen chat`; `helen assistant serve` with a chat page, a token API, a Telegram bot and an Alexa endpoint with Amazon's request verification and native Echo reminders; an optional model (a local command or the Claude API with HELEN's tools); privacy rules for credentials and private items; MCP tools for coding agents. See `docs/ASSISTANT.md` and `docs/ALEXA.md`.
- Skill `helen-debug`: reproduce, narrow down (git bisect), prove the root cause, fix it at the cause and lock it with a regression test.
- Eval suite: <!--fact:evalCases-->142<!--/fact--> cases across the bundled skills, with negative (must-not-trigger) cases for each.
- `npm run docs:check` / `docs:sync`: numbers, file references and links in the documentation are checked against the repository in CI.
- Release pipeline for real: release-please and npm trusted publishing with provenance (`release.yml`), a packaging check, a Docker image job and a portability matrix (Linux on Node 20, 22 and 24, Windows on Node 22).

### Fixed
- Documentation claims that did not match the repository (missing workflows, counts, links) were corrected and are now enforced.
- The MCP server confines tools to its allowed roots and refuses `force` unless the user enables it.
- Git hooks come from one source, keep their executable bit, and `helen doctor --fix` repairs them.
- Coordination hardening after an independent review: locks are only broken when their holder is gone, two runs never take the same item, claims cannot be completed or released by naming their holder, rotation cannot empty an inbox, notes cannot forge sections of `STATE.md`, and the runner never writes through symbolic links.

- Feature workspace (`helen work`, MCP `helen_work_*`): feature dossiers, tasks with checkpoints, and verification gates whose receipts are signed with a per-user key kept outside the project; detached background jobs (`helen job`, MCP `helen_job_*`, which MCP clients may only use when the user sets `HELEN_MCP_ALLOW_JOBS=1`); outcomes, repository and specialty evals, `verify-package`, and a durable operations journal with crash recovery.
- The assistant understands moving a reminder ("cambia el recordatorio de mamá a las 10"), deleting by name ("borra lo de la leche"), the time before the verb ("todos los lunes a las 8 recuérdame…"), and questions about notes ("dónde dejé las llaves").

### Fixed (second audit, after the assistant grew)
- Mail is never sent in one step from Alexa or Telegram: those channels always show the preview first. A corrupt Gmail link file no longer blocks disconnecting.
- Restoring a backup keeps this installation's channels, allow-lists, privacy, Alexa, server, model command and mail links; only data and preferences come from the file.
- Alexa: replayed signed requests are refused, the certificate download does not follow redirects, and unauthenticated traffic to `/alexa` is bounded.
- Dates: "el 31" / "the 31st" mean the next date with that day (they used to fire today), "02:30" stays 24-hour, and impossible hours such as 25:00 are refused instead of replaced.
- "cancela vitaminas" cancels by name, "qué tengo pendiente" counts reminders, and `notify-send` no longer reads reminder text as options.
- CI no longer skips runs for shipped Markdown (skills, templates, docs).
- Dependencies: every open advisory rated high or critical (vite, ws, cross-spawn) is fixed in one go. They used to arrive in separate pull requests that the audit gate kept red because of each other; Dependabot now groups them.
- The Claude API client moves to SDK v1, which sends the key as `Authorization: Bearer`. A custom `provider.baseUrl` that only reads `X-Api-Key` needs updating.

### Fixed (audit of the workspace and operations layers)
- Project scripts run by `helen check` no longer inherit the MCP stdout/stdin and are killed after ten minutes.
- Operation journals are authenticated, so a journal planted in a repository is never replayed, and targets inside `.git` are refused.
- A checkpoint task cannot be downgraded through the record tool.
- Tests use the real temporary path so macOS symlinks do not break path comparisons.

### Changed
- Preserve personal and modified skills during uninstall using per-file ownership hashes and conservative legacy cleanup.
- Resume evaluation cases without discarding completed observations; archive evidence before explicit replacement.
- Generate self-contained React testing configuration, including automatic JSX for Next-style TypeScript projects.
- Diagnose current Antigravity MCP configuration, include continuity helpers in skill updates, and migrate only exact legacy design rules.
- Add regressions for these workflows and atomic uninstall updates that preserve hardlinked personal files.
- Recognize exact legacy continuity helpers, prune verified empty skill directories, and retain unowned empty directories and nested personal notes.
- Prevent overlapping live evaluation runs from duplicating provider calls or overwriting evidence; align this repository's commit hook with staged-blob protection.
- Add the optional project `setup --preset efficient` with additive MCP configuration and six native tracking skills for Codex, Claude Code and Antigravity.
- Align setup and documentation with optional cost-aware delegation, verifiable acceptance and latency-conscious execution.
- Clarify catalog versus installed skills, native question-based reprompting and partial versus full verification gates.
- Bound test workers and exercise crash recovery through compiled JavaScript to avoid unnecessary loader processes in CI verification.


## [2.2.0](https://github.com/eneekoruiz/helen/compare/helen-cli-v2.1.0...helen-cli-v2.2.0) (2027-01-02)


### Features

* a workflow that wakes Helen up every quarter of an hour, and the guide to her channels ([249a642](https://github.com/eneekoruiz/helen/commit/249a6425ad7a2557af2bda65d0fd048614e496f5))
* **agentes:** una sola puerta, tu bandeja de aprobaciones y ver tus conversaciones de IA ([034870e](https://github.com/eneekoruiz/helen/commit/034870e727219d8f964c8557e4f0fc2b7434840c))
* **api:** capacidades v2, cola #lo_hace_helen, casa segura y fallos sin botón ([54aec1d](https://github.com/eneekoruiz/helen/commit/54aec1d3a8071ff066acdc949d014dd13b104a3c))
* **api:** capacidades v2, cola #lo_hace_helen, casa segura y fallos sin botón ([f410b70](https://github.com/eneekoruiz/helen/commit/f410b70d1679c235c302cb5f7c89ac52b9e3b944))
* **api:** delegación Smart Gallery con scope gallery:review ([077431e](https://github.com/eneekoruiz/helen/commit/077431e902e32165c68c41823a148f7a8cac7f80))
* **api:** delegación Smart Gallery con scope gallery:review ([2c49280](https://github.com/eneekoruiz/helen/commit/2c49280a418b01eb32afffdf166fe94e20926401))
* **api:** pedidos individuales de tarjetas con clave por persona (finance:request) ([687f4cf](https://github.com/eneekoruiz/helen/commit/687f4cff3c1b84f7705bcce1fef653422da5287f))
* **api:** pedidos individuales de tarjetas con clave por persona (finance:request) ([11668d6](https://github.com/eneekoruiz/helen/commit/11668d64ecda5be802a2e9e73452e8e7c9846ac3))
* **app:** Capacitor projects for iPhone and Android ([84a378b](https://github.com/eneekoruiz/helen/commit/84a378b55905b0916c7ee532654c943ae9e66363))
* **app:** her page inside an app for the iPhone and Android, opened with his face ([592ad82](https://github.com/eneekoruiz/helen/commit/592ad82bd0650432a1a27ae3b04c14020453ea95))
* **app:** tells his Helen when he gets to his places, where he parks and the steps of each day ([60e396d](https://github.com/eneekoruiz/helen/commit/60e396d8546bb1a0aa3c7402a94719e7497141c5))
* **app:** the hour and the battery can be read over her blue and over paper ([a7a8121](https://github.com/eneekoruiz/helen/commit/a7a8121c5a4affb5903ca63f2c18736bd95b85f8))
* **assistant:** "Oye Helen" on Windows and Antigravity requests left ready ([2a0ac5a](https://github.com/eneekoruiz/helen/commit/2a0ac5a7ae47c3253a671f5bd3facf52a6c5b60d))
* **assistant:** add agent.schedule intent for natural language AI scheduling ([7fa74df](https://github.com/eneekoruiz/helen/commit/7fa74df984970fd3ffaa282900fa25d1f63c9338))
* **assistant:** add private readonly Google Calendar OAuth and queries ([ff42aff](https://github.com/eneekoruiz/helen/commit/ff42aff988340f22c84d9a8b933246c23b31ac82))
* **assistant:** add private workflows and Telegram task bridge ([24df139](https://github.com/eneekoruiz/helen/commit/24df139489ab4e99c0cc154ae12a20172ce2dc7a))
* **assistant:** add remote agent bridge, watchdog supervisor and latency caching ([469d30c](https://github.com/eneekoruiz/helen/commit/469d30c361fd72f7e29db6decc42c029becbf6ac))
* **assistant:** cloud link with Helen on the web and agent conversation reader ([d9cef3b](https://github.com/eneekoruiz/helen/commit/d9cef3bd5f45ccb55afe7e76b228373b32f83579))
* **assistant:** daily rituals, codex bridge, app modes, recordatorios and telegram voice bot ([da0a135](https://github.com/eneekoruiz/helen/commit/da0a13544f2723bb0553d4c1c8060d8f703a11af))
* **assistant:** daily rituals, codex bridge, capabilities engine and telegram interactive actions ([469e1b0](https://github.com/eneekoruiz/helen/commit/469e1b02c427987da16ec9bafbf9f9aa881781a7))
* **assistant:** errands in the browser and WhatsApp from the owner's account ([819951d](https://github.com/eneekoruiz/helen/commit/819951d3740aebf475325f1b31bfa3138221d122))
* **assistant:** gate private Observer requests with exact approval ([5327c56](https://github.com/eneekoruiz/helen/commit/5327c56408855aae83c0110023eea755e313e973))
* **assistant:** helen conectar sets a computer up in one command ([544c54c](https://github.com/eneekoruiz/helen/commit/544c54c6420534e25acb9477a014469ba4d37dd0))
* **assistant:** private Gmail, voice capture and reliable life workflows ([7a46ef4](https://github.com/eneekoruiz/helen/commit/7a46ef4a41476229f0220f04440e55a4ad577998))
* **assistant:** queue by project name, cancel handwritten ids and tell about AI conversations ([075447d](https://github.com/eneekoruiz/helen/commit/075447d115659e46238fcbb33a80c17644c8fb1a))
* **assistant:** report, cancel and queue Orca automations from Telegram ([62f9039](https://github.com/eneekoruiz/helen/commit/62f9039dbf6e93dcbaca5f1863e5b34d0d7580da))
* **assistant:** seasonal app modes, shopping aisles, weekly rituals and recordatorios bridge ([3fe3a83](https://github.com/eneekoruiz/helen/commit/3fe3a836f2b60823861820a0048a59e7c1d72e68))
* **assistant:** several computers, file jobs, shared folder and the cloud commands ([7febf16](https://github.com/eneekoruiz/helen/commit/7febf164c99fcc8c793fb50031c2a99c0976d3e7))
* **assistant:** several computers, Orca from anywhere and "Oye Helen" ([#60](https://github.com/eneekoruiz/helen/issues/60)) ([c049bb1](https://github.com/eneekoruiz/helen/commit/c049bb1c6b40450d865f2f0be0e23228329eb0db))
* **assistant:** the buttons that pay do nothing in Helen's browser ([172f6e5](https://github.com/eneekoruiz/helen/commit/172f6e5d22cba8de93f30662fa3e7989fca19745))
* **assistant:** ver, cancelar y programar automatizaciones de Orca desde Telegram ([c049bb1](https://github.com/eneekoruiz/helen/commit/c049bb1c6b40450d865f2f0be0e23228329eb0db))
* **assistant:** web sync push notifications, productivity engine and telegram voice assistant example ([bf28186](https://github.com/eneekoruiz/helen/commit/bf2818644995d3127bb563d73b079f587d268361))
* **auditoria:** nombres equipo, espejo roto&gt;48h, estado breve, cierre jobs, Duolingo taskId, ver_tareas por_secciones ([492bd14](https://github.com/eneekoruiz/helen/commit/492bd14cbc7e5f97e8b7baf8c2a993133d9eeb39))
* **auditoria:** nombres equipo, espejo roto&gt;48h, estado breve, cierre jobs, Duolingo taskId, ver_tareas por_secciones ([1d3af93](https://github.com/eneekoruiz/helen/commit/1d3af930fd7baf86ef00a665a8ebf964c7b0d593))
* **avisos:** un solo aviso al llegar a casa y «luego» en lo que espera por él ([fd6eed2](https://github.com/eneekoruiz/helen/commit/fd6eed21d946d1f0ca6ca60bb47bdb97c4271485))
* **base-propia:** documentos ocultos y diario de Helen en Turso, Recordatorios como integración ([bceb6c7](https://github.com/eneekoruiz/helen/commit/bceb6c7fda1bdb8e80765ebc38d12f8653b7172f))
* **base-propia:** Helen con base propia en Turso ([#169](https://github.com/eneekoruiz/helen/issues/169)) ([2077b0b](https://github.com/eneekoruiz/helen/commit/2077b0b3c09902ed60312f4242a0f9a927560030))
* **base-propia:** Helen con base propia en Turso, Recordatorios como integración ([2077b0b](https://github.com/eneekoruiz/helen/commit/2077b0b3c09902ed60312f4242a0f9a927560030))
* cadena completa 102 puntos ([#127](https://github.com/eneekoruiz/helen/issues/127)-[#138](https://github.com/eneekoruiz/helen/issues/138)) sobre API de agente ([7d62a59](https://github.com/eneekoruiz/helen/commit/7d62a5930a4d60c14ece6ebc318e045515930059))
* cadena completa del plan de 102 puntos ([#127](https://github.com/eneekoruiz/helen/issues/127)-[#138](https://github.com/eneekoruiz/helen/issues/138)) sobre la API de agente ([#126](https://github.com/eneekoruiz/helen/issues/126)), conflictos resueltos conservando scopes y contexto recortado ([bb2a9af](https://github.com/eneekoruiz/helen/commit/bb2a9af0a5de2fc2aed157668d885ba19e0eb577))
* **cara:** un animal para cada momento, y cada especialista contesta con el suyo ([1851540](https://github.com/eneekoruiz/helen/commit/1851540f6d6d5fbd54af95665fa4d048c7bbcf32))
* cards for where he is and the car, settings for places and the day, e2e and docs ([c6917ca](https://github.com/eneekoruiz/helen/commit/c6917cac1cab330a301b3650355d2716b27715e8))
* **casa:** adaptador Meross directo, sin Home Assistant ([a95640b](https://github.com/eneekoruiz/helen/commit/a95640bf618c5f88cfbbbf529ae8275d3fed9322))
* **casa:** adaptador Meross directo, sin Home Assistant ([593b7a1](https://github.com/eneekoruiz/helen/commit/593b7a101fbd13281b54d58b3964392ab644cac2))
* **casa:** la tablet habla y suena solo en su habitación, y el agua por periodos ([b2684c0](https://github.com/eneekoruiz/helen/commit/b2684c0702f6d1ed709e45f589fd7f0243f3e6e9))
* **catalog:** add 25 reviewed skills, tools and MCP servers ([ddd2028](https://github.com/eneekoruiz/helen/commit/ddd20280b434ec73730e283a5dd17c81a24cb6fa))
* **checklist:** helen checklist, its MCP tools and skill, and prompts that point to it ([cbf578e](https://github.com/eneekoruiz/helen/commit/cbf578e6532968b581ef053fe13e4c33c29b7e04))
* **cierres:** el gimnasio se cierra solo al salir, la semana pregunta por lo que falta y una IA sin cupo puede seguir sola ([94eff59](https://github.com/eneekoruiz/helen/commit/94eff592dfbf712ab1fe8676d037ecda09d159f6))
* **coach:** lo que Coach hacía y aquí faltaba ([d5bd5de](https://github.com/eneekoruiz/helen/commit/d5bd5dec0da8c7035de3fb21133ac20012b82ea9))
* **coach:** lo que Coach hacía y aquí faltaba ([4438929](https://github.com/eneekoruiz/helen/commit/443892917f69c9a02acbf0d9f0cf958a2f250cb2))
* conectar con un toque, sus propios ajustes y los buenos días al despertar ([66d4d28](https://github.com/eneekoruiz/helen/commit/66d4d28c0bd7c56db970c09f78f7154c299307d2))
* conectar con un toque, sus propios ajustes y los buenos días al despertar ([71a649b](https://github.com/eneekoruiz/helen/commit/71a649babb1e48331371e3c3ffe48ea83fc21bb8))
* **contras:** herramienta MCP de cuentas verificadas con buzon cifrado ([#173](https://github.com/eneekoruiz/helen/issues/173)) ([d0a8c52](https://github.com/eneekoruiz/helen/commit/d0a8c520c73c408eabeeb92987a905bf882dd26a))
* **decidir:** todo lo que espera por él, en un solo sitio y de cinco en cinco ([b467e70](https://github.com/eneekoruiz/helen/commit/b467e70bff578c8681c78621185cba794c69d6d4))
* **desacople:** identidad y claves propias de Helen en Turso, sin Recordatorios ([#172](https://github.com/eneekoruiz/helen/issues/172)) ([37ec1a1](https://github.com/eneekoruiz/helen/commit/37ec1a18dbf8da97a61c159c19d6cc7504c5ab7e))
* **duolingo:** racha publica sin contrasena y tarea diaria marcada sola ([#185](https://github.com/eneekoruiz/helen/issues/185)) ([17d9735](https://github.com/eneekoruiz/helen/commit/17d9735510a63c7af4d384f79e4fe8689d0dce68))
* **echo:** estado Alexa Custom y conexion Contras con paso exacto ([#180](https://github.com/eneekoruiz/helen/issues/180)) ([5c456a3](https://github.com/eneekoruiz/helen/commit/5c456a31c740b71dac9c5906a5a62b2f0664ba8c))
* everything can be added, changed and deleted by hand, and computers join with a code ([1efdc6f](https://github.com/eneekoruiz/helen/commit/1efdc6ff9b28e28dc8010aa68482ba96986aedf1))
* fuera el WhatsApp experimental; lo lleva Helen de Muse ([28ecb0d](https://github.com/eneekoruiz/helen/commit/28ecb0d49958ec8f1409f330772bbad7166422f9))
* fuera el WhatsApp experimental; lo lleva Helen de Muse ([097bf69](https://github.com/eneekoruiz/helen/commit/097bf693a5fe19edef489f674f960c74596d5647))
* **gimnasio:** cuánto ha costado cada serie y qué peso toca la próxima vez ([#151](https://github.com/eneekoruiz/helen/issues/151)) ([7a07e76](https://github.com/eneekoruiz/helen/commit/7a07e7669b80ac321c9ec4221e20a337b1ec4a2e))
* Helen en todas partes: ordenadores, Telegram, Echo, Siri, Google, gestiones y voz en directo ([3f99530](https://github.com/eneekoruiz/helen/commit/3f99530bdbba495d645ef83c9baf4ca2093a6e8e))
* Helen para Muse, conversaciones de IA, avisos por lugar, pantalla nueva y arreglos de la auditoría ([39cb817](https://github.com/eneekoruiz/helen/commit/39cb81753bdcc7c4a73975f5d5712f176bf56228))
* Helen, una sola asistente con avatar 3D, voz, gestiones y panel de control ([8fa3307](https://github.com/eneekoruiz/helen/commit/8fa330719db3cc45c9797f3feafe25f67fa72bfd))
* Helen, una sola asistente con avatar 3D, voz, gestiones y panel de control ([#88](https://github.com/eneekoruiz/helen/issues/88)) ([8fa3307](https://github.com/eneekoruiz/helen/commit/8fa330719db3cc45c9797f3feafe25f67fa72bfd))
* **iphone:** cuenta si te mueves, y tus Recordatorios y los de Helen dicen lo mismo ([4e4777c](https://github.com/eneekoruiz/helen/commit/4e4777c63dd1401011ab1e7f0fd3382a87a21798))
* las conversaciones de las IAs, con su estado real y respuesta desde el móvil ([ecaefcc](https://github.com/eneekoruiz/helen/commit/ecaefcc81271ffe8bf2ef00534bca8f3b469b24a))
* lo que hace Muse sale como «próximamente» y lo demás funciona de verdad ([d3d1328](https://github.com/eneekoruiz/helen/commit/d3d132872f65a746060f972bfe05b2ac4c12f539))
* **mcp:** lote idempotente con refs, paginacion breve y cambios por tarea ([a0f38a4](https://github.com/eneekoruiz/helen/commit/a0f38a45cafbb4576651062d116939027122f60f))
* **mcp:** lote idempotente con refs, paginación breve y cambios por tarea ([40c5b77](https://github.com/eneekoruiz/helen/commit/40c5b770e1387ec2afa443f22691e7ddd0e6e68f))
* **mcp:** Muse puede usar Helen entera desde un conector ([75e45a3](https://github.com/eneekoruiz/helen/commit/75e45a32c0c0384fe9f2df4855f981f5a153b17e))
* **mcp:** recurrencePattern en apuntar y cambiar_tareas ([719b26d](https://github.com/eneekoruiz/helen/commit/719b26d4450af9daa7ec125b786e11b026822a47))
* **mcp:** recurrencePattern en apuntar y cambiar_tareas ([1a67248](https://github.com/eneekoruiz/helen/commit/1a672481c3f053bc93a864c50b1a46e1b840fbb9))
* **meross:** conectar Meross desde Helen, sin claves en Vercel ([#175](https://github.com/eneekoruiz/helen/issues/175)) ([27c4516](https://github.com/eneekoruiz/helen/commit/27c45161a2b8950d8c1fc568b8f44c0e8c02f376))
* **ordenadores:** seguir una conversación en otro sitio y ritmo según dónde está ([c2b7890](https://github.com/eneekoruiz/helen/commit/c2b7890c4ea7b803e38910666cd045249b5eb472))
* **ordenador:** herramienta MCP directa con ver, ritmo honesto y despertar con vía ([#179](https://github.com/eneekoruiz/helen/issues/179)) ([a0d9885](https://github.com/eneekoruiz/helen/commit/a0d9885f5392966043dd3e8dcdfb9e44b34028a4))
* otro modelo contesta si el primero tarda, y arreglos de usarla ([7c67bea](https://github.com/eneekoruiz/helen/commit/7c67bea071c2ac262c56a62e9cb939d696bf67a9))
* **pantalla:** el chat manda y Helen va en un círculo ([8ad26e5](https://github.com/eneekoruiz/helen/commit/8ad26e5a9f1a36b27a167ff2aa93709df371252a))
* **pantalla:** el micrófono en el centro, Casa de Apple y los avisos por lugar con el mismo aspecto ([b5bf687](https://github.com/eneekoruiz/helen/commit/b5bf68783447631ff0faefb13678d4f5d7199748))
* **pc:** acuse de recibo del ritmo, leido de vuelta por el propio PC ([#182](https://github.com/eneekoruiz/helen/issues/182)) ([67973d7](https://github.com/eneekoruiz/helen/commit/67973d74491f8ea45439f0a215103ffd7a101ffb))
* **pc:** apagar el PC de casa al llegar a casa de verdad, verificado por desconexión ([78b6cf5](https://github.com/eneekoruiz/helen/commit/78b6cf51b9b172d53d11b92859483bc5dec0a9c9))
* **pc:** apagar el PC de casa al llegar a casa de verdad, verificado por desconexión ([ce16ebc](https://github.com/eneekoruiz/helen/commit/ce16ebcd5d19629a29aeb222b09df9f86c8752ad))
* **pc:** conectar sin Recordatorios, terminal saliente y OpenCode ([#181](https://github.com/eneekoruiz/helen/issues/181)) ([c558c7d](https://github.com/eneekoruiz/helen/commit/c558c7dec595426124008b3909c9478497f0ab8e))
* **philips:** Philips Air+ real (AC0650): OTP/PKCE, MQTT WSS NCP, geovalla ([5a9b7da](https://github.com/eneekoruiz/helen/commit/5a9b7daae85f3416020bef0b2f40464b57574c1a))
* **philips:** Philips Air+ real (AC0650): OTP/PKCE, MQTT WSS NCP, geovalla ([#193](https://github.com/eneekoruiz/helen/issues/193)) ([5a9b7da](https://github.com/eneekoruiz/helen/commit/5a9b7daae85f3416020bef0b2f40464b57574c1a))
* **philips:** Philips Air+ real, OTP/PKCE, MQTT WSS NCP, geovalla ([c66cf89](https://github.com/eneekoruiz/helen/commit/c66cf897c064c4c21cd707c9eb100a4b03290ad1))
* places, the car, Health, far from home and the balance of the day, with POST /api/aqui ([41c4103](https://github.com/eneekoruiz/helen/commit/41c4103b676edd48d85cefadd3e7c1755d14e9e9))
* **reglas:** lavadora, levantarse y horario del gimnasio según dónde está ([#149](https://github.com/eneekoruiz/helen/issues/149), [#150](https://github.com/eneekoruiz/helen/issues/150), [#152](https://github.com/eneekoruiz/helen/issues/152)) ([1441f78](https://github.com/eneekoruiz/helen/commit/1441f783bfd577d1b896f91d8088363fe61b099f))
* **rules:** add orca multi-agent orchestration and ponytail guidelines ([781abd5](https://github.com/eneekoruiz/helen/commit/781abd51fe2a2ac271ebd74807fec6ba0dacfde1))
* sin funciones falsas, proactivo, clave de agente desacoplada y autorrenovable ([659ba74](https://github.com/eneekoruiz/helen/commit/659ba741f9c99d60d5ec969249a784bbada791ff))
* **sitios:** los sitios que repite se proponen solos y se guardan con un toque ([e9a9887](https://github.com/eneekoruiz/helen/commit/e9a98876c4c5f9538ae8e0a16a3eee29f906386b))
* **skills:** search the catalog by what you want to do ([23d5524](https://github.com/eneekoruiz/helen/commit/23d552406768fd8700f45bb0f93f6330983c41ec))
* todo desde la interfaz, historial con deshacer y ordenadores con código ([cecaf94](https://github.com/eneekoruiz/helen/commit/cecaf9498fac76734252879018f2e711f9ffdb71))
* **web:** a history of what she has changed, with the way back of each thing ([c5ba557](https://github.com/eneekoruiz/helen/commit/c5ba5575de858a404430d3a64fb94ba2f6212d8e))
* **web:** a message counts from when he said it, and never twice ([4f6f2b5](https://github.com/eneekoruiz/helen/commit/4f6f2b50ba5581411c93d710cd591be3816b5c2b))
* **web:** a message with many things is taken apart, and each one is done on its own ([e32c9df](https://github.com/eneekoruiz/helen/commit/e32c9dfb2d9983cb7605a77de5cfb2730d2af00e))
* **web:** a password he writes to her is taken out before anyone reads it ([66c88f0](https://github.com/eneekoruiz/helen/commit/66c88f0eff6b40068a9c33192927faddc64a8353))
* **web:** a password, a PIN or a code is recognised in whatever way he gives it ([af14035](https://github.com/eneekoruiz/helen/commit/af140355020ee2070fd388e24565381ee7d82063))
* **web:** a tray with what his mail asks him to decide ([b9f426b](https://github.com/eneekoruiz/helen/commit/b9f426b689a6f236edd5b0182a8fcb09dc721549))
* **web:** accounts not saved on screen and in Control, with their card already filled ([8e745b2](https://github.com/eneekoruiz/helen/commit/8e745b251e1b9d39091db6d48004912e64d29863))
* **web:** accounts opened are seen in his mail and checked against his password manager ([71d3200](https://github.com/eneekoruiz/helen/commit/71d3200fbf2087fb6daf4e29fc79b7bf75325259))
* **web:** add unified Helen Web companion dashboard ([2db5700](https://github.com/eneekoruiz/helen/commit/2db570073f44b02c9959f4be6814a19e9ae4bbaa))
* **web:** add unified Helen Web companion dashboard ([2db5700](https://github.com/eneekoruiz/helen/commit/2db570073f44b02c9959f4be6814a19e9ae4bbaa))
* **web:** add unified Helen Web dashboard companion ([f6382af](https://github.com/eneekoruiz/helen/commit/f6382afd2df6040d11d81519eff6316a6eb09908))
* **web:** any agent can take a job, repositories carry their alerts ([345726f](https://github.com/eneekoruiz/helen/commit/345726fab7889c99da62a2c680966ab862b1b4b3))
* **web:** app icons, favicon, social image and fallback picture drawn from Helen herself ([6d3c2b2](https://github.com/eneekoruiz/helen/commit/6d3c2b2f0b4e4cdf3864ecc5c312926b42f5fee0))
* **web:** automations, timers, device controls and agent policy in the contract ([35e39ac](https://github.com/eneekoruiz/helen/commit/35e39ac0b121fada24ebfd6da129192bcda394ef))
* **web:** bring back what was deleted, and a question that survives a reload ([35d8a2e](https://github.com/eneekoruiz/helen/commit/35d8a2e3b01a07b0e1e21e2e1e50f33545881c9c))
* **web:** búnker de emergencia, heartbeat, portapapeles y rendimiento según presencia ([67428da](https://github.com/eneekoruiz/helen/commit/67428dada60a0e3a450ea229ba02e7ae2af5f236))
* **web:** búnker, heartbeat, portapapeles y rendimiento según presencia ([5587aba](https://github.com/eneekoruiz/helen/commit/5587aba22a737a0b6038f7ac9180cc255f661b06))
* **web:** choose who and from which account on the card, contacts of the phone, Google keys in Ajustes, and more room with Gemini ([f9a3406](https://github.com/eneekoruiz/helen/commit/f9a34063d7dc01df33b879e9c4b69c015b9069b2))
* **web:** cleaner lips and hair roots, formatted avatar code, refreshed artwork ([fe9fd1b](https://github.com/eneekoruiz/helen/commit/fe9fd1b4d7feee0bc6e1748d5f21a873e1378494))
* **web:** comida en la conversación y se llama Helen ([2d3f470](https://github.com/eneekoruiz/helen/commit/2d3f47003abe090cf6560323ac9b2d77cbbf15cd))
* **web:** comida en la conversación y se llama Helen ([b0b565a](https://github.com/eneekoruiz/helen/commit/b0b565a1aec4bc8d2269de3cf91102262f410750))
* **web:** contraseñas y papeles, a su gestor ([5b357fc](https://github.com/eneekoruiz/helen/commit/5b357fcee121ef9d69f29f5acc70f3e9537683c9))
* **web:** Control is a list that says how each thing is, instead of thirteen tabs ([f949e7d](https://github.com/eneekoruiz/helen/commit/f949e7dfe04fb0f16fb7c2bd50899bfb9099c927))
* **web:** dates in everyday Spanish resolved by code ([f2d0897](https://github.com/eneekoruiz/helen/commit/f2d08973cd7365be2f4fb6744eb0ddc8312ac8b8))
* **web:** errands instead of a second task list ([694dbf7](https://github.com/eneekoruiz/helen/commit/694dbf70dae846c9092f4a087cc18185197767b1))
* **web:** errands: contacts, free slots, appointments, calls, groceries and websites ([c9db2eb](https://github.com/eneekoruiz/helen/commit/c9db2eb6d56f41f20f1959b43a6626e2cb674e9f))
* **web:** Excel files without a library, and the tools can reach what he attaches ([f53e0ef](https://github.com/eneekoruiz/helen/commit/f53e0ef561aa0ff389ee6dfc499fb18fc8a16493))
* **web:** extras: web watches, study plan, expenses, birthdays, weather, arrival and event reminders ([01d2db0](https://github.com/eneekoruiz/helen/commit/01d2db0181dc0403c4aa96f1f15048ba00ee1bfb))
* **web:** finances with their own section: cards, debts, savings, expenses and a dated history ([bdad085](https://github.com/eneekoruiz/helen/commit/bdad085c6c923f922915bdf372abf8d811889682))
* **web:** finer questions about the accounts, and the same sale sent twice is noted once ([716e56e](https://github.com/eneekoruiz/helen/commit/716e56e5d21cb6c64cc730222bddf81ecd64f97a))
* **web:** get the whole Gmail up to date in piles, to the bin and with undo ([1e5809f](https://github.com/eneekoruiz/helen/commit/1e5809f27a7b988af3831af8ab6e8449a0f4f79b))
* **web:** Google calendar and mail, drafts with a send button, web search and the repository round ([a982759](https://github.com/eneekoruiz/helen/commit/a982759d32eced98e5376e072c21389daa96b5c7))
* **web:** grades and what he needs to pass, exams from mail, questions from his notes and trips ([2b2db66](https://github.com/eneekoruiz/helen/commit/2b2db665322e82b4312daa2a16731ad1b73aeae0))
* **web:** Helen as the boss of a team of specialists: one that breaks rests, and the others go on ([6fc143f](https://github.com/eneekoruiz/helen/commit/6fc143f1c55c12fe9d328628cf36404e8be5e9fc))
* **web:** Helen in Telegram, Alexa, Siri and the terminal ([579bc36](https://github.com/eneekoruiz/helen/commit/579bc36922c65ae9f627ca372950b0203d340177))
* **web:** Helen writes down her own mistakes and checks whether they are mended ([b8fd388](https://github.com/eneekoruiz/helen/commit/b8fd3884e35d5a42afadd9499c3c96accde06509))
* **web:** Helen3D component with the agreed API, live canvas and picture fallback ([52499cc](https://github.com/eneekoruiz/helen/commit/52499cc7e9729f435f90282d0128caa673416039))
* **web:** his accounts as a whole Excel, on his phone or in Drive when he asks ([ec378e1](https://github.com/eneekoruiz/helen/commit/ec378e163b2ef5b591fa3f4665a0c48ce272f2db))
* **web:** his computers share the work, and things happen at their hour ([ba502c9](https://github.com/eneekoruiz/helen/commit/ba502c987979886ac4e0290c0dd25aa1068cac16))
* **web:** his data locked, his face to open her, and everything closed at once ([8c0cd2d](https://github.com/eneekoruiz/helen/commit/8c0cd2d39b3e40d0c6b258cb87c511872eb5a0ed))
* **web:** his Google Drive: find, read, make, keep and share, and the spreadsheets that stay up to date ([dd55fad](https://github.com/eneekoruiz/helen/commit/dd55faded296b211f7b78f13b71cab89e158be82))
* **web:** his gym by voice: every set in its exercise, what comes next and how it is going ([c38bc50](https://github.com/eneekoruiz/helen/commit/c38bc506c827aed2fd07e3b69e6be434886abb04))
* **web:** his meals always with their kcal, and a diet of his own to compare them with ([1a442b7](https://github.com/eneekoruiz/helen/commit/1a442b7f4a14aa819301ca188a0bd34d15b1a7ee))
* **web:** his passwords and papers go to his manager, and none reaches the model ([6b5e05c](https://github.com/eneekoruiz/helen/commit/6b5e05c46a50b31937f9339fce96b98df7886c27))
* **web:** his Recordatorios opens inside Helen, already signed in and where it has to ([ac4af8e](https://github.com/eneekoruiz/helen/commit/ac4af8ec7ee7832fa26fe5b6607340a4d9bab30c))
* **web:** his series, films and books by voice, and everything they say is remembered ([3d088a6](https://github.com/eneekoruiz/helen/commit/3d088a6e4d04797330c593121240d7f9c1ce6dd6))
* **web:** his week, his month and his year, one thing per page ([7f9fa0e](https://github.com/eneekoruiz/helen/commit/7f9fa0ee907b783eded08f5e9975329dcc2e5529))
* **web:** his weight, his measures and how he is, in the same journal his app shows ([f23fdce](https://github.com/eneekoruiz/helen/commit/f23fdce237ead28ec12f6bde1b23f002366aa73a))
* **web:** keep the pencil clear of the corner buttons and the whole head in the upper 80% ([837c4db](https://github.com/eneekoruiz/helen/commit/837c4db17c4e8c0c4a8459839e4a915e120b8ed5))
* **web:** la bandeja del correo ([75c931e](https://github.com/eneekoruiz/helen/commit/75c931efa2f5de0d730c55d82fa2f4303106f672))
* **web:** la página se actualiza sola y las frases que fallaban ([5610ded](https://github.com/eneekoruiz/helen/commit/5610ded64c5741e3dda5d4623348f41002273731))
* **web:** let the contract cover PC actions and Siri ([56ac272](https://github.com/eneekoruiz/helen/commit/56ac272c0f7022c15c92dab751b832c417bf9c5e))
* **web:** let the contract cover people, errands, the PC browser and live voice ([f970a6b](https://github.com/eneekoruiz/helen/commit/f970a6b294dc31e566340f97e1ac6edf33d34b70))
* **web:** loose ends on screen, under each task and in Control ([c9b8404](https://github.com/eneekoruiz/helen/commit/c9b8404e3e06837074eadac38171060cf819902c))
* **web:** money and people notices, what he can spend a day and what fits in his time ([6504de8](https://github.com/eneekoruiz/helen/commit/6504de8bb6f0d1a117e74c1bb997e3bcdaae2e69))
* **web:** natural blinks, spontaneous gestures and tighter bust framing for Helen ([a3403ca](https://github.com/eneekoruiz/helen/commit/a3403ca8f48a3331be0fe6575c3b91df25699ba5))
* **web:** new Helen sculpt with a real bun, roll neck, combed hair and expressive face ([7a4715e](https://github.com/eneekoruiz/helen/commit/7a4715e95e4dfffc4d9b1c9b281fd43b6e4caea4))
* **web:** new interface for Helen: stage, conversation, tasks, food and control ([a2ee936](https://github.com/eneekoruiz/helen/commit/a2ee9362bffe29a80012f8776119160a9283d7cf))
* **web:** notebooks to keep track of anything: columns, sums, goals and streaks by voice ([1f464b4](https://github.com/eneekoruiz/helen/commit/1f464b4495bc4cbb00ba86a63c3d6a66a52837cf))
* **web:** one command to connect a computer, and Oye Helen can call her again ([bfb6dca](https://github.com/eneekoruiz/helen/commit/bfb6dcadd922eb4628f8ae6ca84c5866ce3138b8))
* **web:** real-time voice over the Gemini Live API, server and browser client ([e754301](https://github.com/eneekoruiz/helen/commit/e754301fdca8f7b5dd1ec5676446b342f73daed7))
* **web:** Recordatorios dentro de Helen, memoria larga, gimnasio, peso y biblioteca ([3f54999](https://github.com/eneekoruiz/helen/commit/3f54999b89e2761dfb9b3e5d548ed18692c22233))
* **web:** rediseño completo de la interfaz de Helen ([97416be](https://github.com/eneekoruiz/helen/commit/97416be3a9a244dfb13488e846ddef508d506822))
* **web:** relevo entre ordenadores por la carpeta privada de Drive ([cfbe291](https://github.com/eneekoruiz/helen/commit/cfbe2914ac2fd3a3149806ce51897c23482e7307))
* **web:** relevo entre ordenadores por la carpeta privada de Drive ([277021d](https://github.com/eneekoruiz/helen/commit/277021dc12c31ee21c210a414ece2daed84a46dd))
* **web:** scoped agent API with read-only turns and tasks ([b697af7](https://github.com/eneekoruiz/helen/commit/b697af7c448bbb36aeb8b32f8fb6d3e50afdd1c3))
* **web:** scoped agent API with read-only turns and tasks ([049a82f](https://github.com/eneekoruiz/helen/commit/049a82f4101574524f54a33d36b9c67929e7f363))
* **web:** sculptor and WebGL2 stage for the Helen avatar (work in progress) ([c8dacc5](https://github.com/eneekoruiz/helen/commit/c8dacc5bcd0a6ed14070cc9741b562da977041fe))
* **web:** security headers, and the avatar cached for a day ([602a7b4](https://github.com/eneekoruiz/helen/commit/602a7b413eb9e7b1ccf9a815b85b71e35b6f8570))
* **web:** see and switch off the small warnings in the settings ([5e1c4c9](https://github.com/eneekoruiz/helen/commit/5e1c4c988a574f0ae393eacc14d085725ad21c81))
* **web:** server foundations: config, sealed values, errors, dates and the reminders account ([8ee9e11](https://github.com/eneekoruiz/helen/commit/8ee9e116cfb9b689511ea6a25e05db3e894efc17))
* **web:** session, state, chat and actions endpoints with a full demo ([8dbc76a](https://github.com/eneekoruiz/helen/commit/8dbc76a09016cd63ebce9ac1b9a5269d1c347899))
* **web:** several computers, drafts to send in one tap, photos, watches and expenses in the contract ([5de3e8d](https://github.com/eneekoruiz/helen/commit/5de3e8dc491f5b07de31749b2ab1d84ad3f3b608))
* **web:** several mail accounts, and nobody's address is made up ([3f4fd2d](https://github.com/eneekoruiz/helen/commit/3f4fd2d87a735f3c9f5b69789715824afa2d11b2))
* **web:** several mail accounts, contacts, Google keys in Ajustes and more room with Gemini ([d998656](https://github.com/eneekoruiz/helen/commit/d99865647444f48cc80210a4dfd42f2bd29353a7))
* **web:** shared contract between the browser, the channels and the PC ([28c9ba9](https://github.com/eneekoruiz/helen/commit/28c9ba9968952504edf05045c61b137e2a512293))
* **web:** she answers general questions, reads what he photographs and knows when nothing else matters ([03bccb9](https://github.com/eneekoruiz/helen/commit/03bccb9fc38e400f8f1f8622ba05617146dd25a5))
* **web:** she answers with another model when the first is slow, and a few things found by using her ([b6e5092](https://github.com/eneekoruiz/helen/commit/b6e50921c5da883b392b1186cab96c9d79591f4b))
* **web:** she learns from what she got wrong, and keeps only the lessons that mend it and break nothing ([46fbca3](https://github.com/eneekoruiz/helen/commit/46fbca349d569fcb5fb272e92dbbe868c2a042fe))
* **web:** she remembers what they talk about, and one search looks in everything of his ([43aa69d](https://github.com/eneekoruiz/helen/commit/43aa69de705126ee1a3fbf4e6fc4748bf7e6f564))
* **web:** she ties what reaches him with what he has open, and closes it ([cd6baa6](https://github.com/eneekoruiz/helen/commit/cd6baa6e549e5684e0e809ed48b512071e632c1c))
* **web:** she works without connection, and other apps can share with her ([7f41d44](https://github.com/eneekoruiz/helen/commit/7f41d444541cfafe5d5b033707c6339f27b59327))
* **web:** sin cobertura y compartir desde el móvil ([2b367b1](https://github.com/eneekoruiz/helen/commit/2b367b1ba8d002b93ae6722a68854dc7a453a04c))
* **web:** small timely warnings about the weather, going out and the house ([a5298a1](https://github.com/eneekoruiz/helen/commit/a5298a1d1c229ba0ee1d3081749256e92cf2e8e2))
* **web:** steadier frame pacing and a body that fills very tall screens ([bd33ecc](https://github.com/eneekoruiz/helen/commit/bd33eccdb5e3ccf17fe56b92e5ba986dd2d71a04))
* **web:** talk with Helen in real time, and tell a message on its way from one sent ([303f67f](https://github.com/eneekoruiz/helen/commit/303f67f2492919e6b4525a1581c64d6b23a601d0))
* **web:** tasks, cleaning plan, computers, settings, demo, model with fallback and conversation engine ([6bf4609](https://github.com/eneekoruiz/helen/commit/6bf460900b4ec1725b3220dae5de32229b61a0e7))
* **web:** tell the screen when a spoken question has been answered ([11a11b4](https://github.com/eneekoruiz/helen/commit/11a11b4493542836faf0983bf6284b17930c09b1))
* **web:** the accounts tool understands more ways of saying the same, and short requests take one call ([5380f36](https://github.com/eneekoruiz/helen/commit/5380f3669afd81b9d51336271230283a1d866169))
* **web:** the card to write a password in, and the connection with his manager in the settings ([38156dc](https://github.com/eneekoruiz/helen/commit/38156dc7caa4e98ea5d98fc7f3f1d5caf081cbd5))
* **web:** the diet and the meals in an Excel, and browser tests of the food page ([3716326](https://github.com/eneekoruiz/helen/commit/3716326af78b9e470f16246bfeb83827b0fae3c6))
* **web:** the Fallos tab, the button under each answer, screen errors and tests of the record ([408daa6](https://github.com/eneekoruiz/helen/commit/408daa69f8ba9b1c6d378aee04625fecce412aea))
* **web:** the food page has its day, how it goes against the diet, and the diet itself ([f71764f](https://github.com/eneekoruiz/helen/commit/f71764f30d75b679b29d4ce1a9f5edb24fad5a1e))
* **web:** the good morning is told without the specialist that breaks ([e263fcd](https://github.com/eneekoruiz/helen/commit/e263fcd439f6dca48a0d88bb5b4c72594bbc6b9a))
* **web:** the hooks of extras, Google and the live voice ([3727cbd](https://github.com/eneekoruiz/helen/commit/3727cbd5bc8619f271cea63da94aea028c440023))
* **web:** the locked screen, the security settings and a page that only talks to her ([073213d](https://github.com/eneekoruiz/helen/commit/073213dda1c62b38f913e6fb995664660a4f5954))
* **web:** the mail tab says first what it proposes, and each pile has one thing to tap ([a122dca](https://github.com/eneekoruiz/helen/commit/a122dcad8c392645acce4fdfa7ec35ea495d794f))
* **web:** the mail up to date on screen, in the demo and in the docs ([8bd98bf](https://github.com/eneekoruiz/helen/commit/8bd98bfea7ba8807f08367c74dca8a373b5da840))
* **web:** the notebooks have their own pages in Control, with a chart, forms and Excel ([662f407](https://github.com/eneekoruiz/helen/commit/662f407fe7d2bffa36f82a296a33856959416a63))
* **web:** the page moves to each new version by itself, and the phrases that went wrong ([9dc3598](https://github.com/eneekoruiz/helen/commit/9dc3598bdfe90a1664c5afb2fb333ff5b689d27a))
* **web:** the password tool, that only knows what it is about, and no other tool takes one ([1c37a24](https://github.com/eneekoruiz/helen/commit/1c37a24a056ab13e5599055ade3880080c9d2ad7))
* **web:** the university and trips tabs in Control, with their docs ([93658c5](https://github.com/eneekoruiz/helen/commit/93658c54a3e39eb92bced56684f634a9c2a94df0))
* **web:** tool interface shared by the chat, the channels and the live voice ([2efb2d9](https://github.com/eneekoruiz/helen/commit/2efb2d9705b3db9d9020d948c824f59a42c53a7a))
* **web:** warmer face, freckles, smooth shadows and cleaner hair for Helen ([d69e7dc](https://github.com/eneekoruiz/helen/commit/d69e7dc2939ca1a746afa83591853b1f8dceae11))
* **web:** what he saves for his password manager waits locked until it comes for it ([8130f02](https://github.com/eneekoruiz/helen/commit/8130f02e961830e2eb98e7daea3d47860d1b9462))
* **web:** what repeats is noted by itself, goals to save for, and more ways of saying it ([472a108](https://github.com/eneekoruiz/helen/commit/472a10825f475cab24150cbf809adcb1ee29adde))
* **web:** what the recap says of his notebooks, and where to open it ([3bb5531](https://github.com/eneekoruiz/helen/commit/3bb55311d5302da95145cd5d570c5b9cae02d390))
* **web:** what there is to eat today is answered without the model, and told in the good morning and at the end of the day ([2655e01](https://github.com/eneekoruiz/helen/commit/2655e0169a29f1755147356e39bbde6f73729f80))
* what each AI conversation waits for, answered from the phone ([ad10b06](https://github.com/eneekoruiz/helen/commit/ad10b065a9e1ad7543655290e6893c1427cbfbb4))
* what the app does by itself, switched on and off in the settings, with Siri and timers on the iPhone ([fa165f1](https://github.com/eneekoruiz/helen/commit/fa165f1f4a69684425f83c473dc0d6582d35308c))
* WhatsApp inside Helen: whom to write to, their answers and who he has left waiting ([8954d28](https://github.com/eneekoruiz/helen/commit/8954d28bbbff5cf1d7b24843ade93262bab3a29b))


### Bug Fixes

* **ajustes:** la conexión de Muse se ve siempre ([8e962e6](https://github.com/eneekoruiz/helen/commit/8e962e67c9b0470805a8860802e72d43f4737f2d))
* **ajustes:** la conexión de Muse se ve siempre ([f2fd071](https://github.com/eneekoruiz/helen/commit/f2fd0718c051f6967a536e58afa3884d28700fd7))
* **alarmas:** suenan a su hora, se repiten sin tocar nada y se pueden quitar ([317665f](https://github.com/eneekoruiz/helen/commit/317665f230909c279b39c6b68213d0bd868cbfaf))
* **app:** what it reports goes with its key and without his session ([58e85d9](https://github.com/eneekoruiz/helen/commit/58e85d9db564e10b246e6ef8bf2b80d1c7d9108f))
* **assistant:** back up a copy of the cached config instead of stripping the live one ([921964b](https://github.com/eneekoruiz/helen/commit/921964b6eef4094ba3d18aa913717c3a3b33f9f2))
* **assistant:** cancel by name, count reminders as pending, and record the second audit ([04cfd45](https://github.com/eneekoruiz/helen/commit/04cfd4535b46bc7ad8655a2cf0af6800ab0bf59e))
* **assistant:** close sync races and preserve weekly habit evidence ([ef54e62](https://github.com/eneekoruiz/helen/commit/ef54e6232cf4c92e58f64874307345a939b435d0))
* **assistant:** confirm mail before sending on voice channels and allow disconnecting a corrupt Gmail link ([38a3d75](https://github.com/eneekoruiz/helen/commit/38a3d757604f2fd31a1cf04f53dca2842cdc3226))
* **assistant:** construct mail queries without ambiguous text encoding ([3e48acd](https://github.com/eneekoruiz/helen/commit/3e48acdcae6fa3d04df68284f31fe32b46580e6d))
* **assistant:** count acknowledged task completion once ([66180db](https://github.com/eneekoruiz/helen/commit/66180db66dd357e05b31dec61415bc93165e430a))
* **assistant:** keep this installation's channels, privacy and links when restoring a backup ([5bb52b1](https://github.com/eneekoruiz/helen/commit/5bb52b10878478bee55c81387a1bb8da720cdeb0))
* **assistant:** lint, encoding check and Windows paths in the queue tests ([6d0445d](https://github.com/eneekoruiz/helen/commit/6d0445d28896105568592b68517f29f2a2974286))
* **assistant:** parse a bare day of the month, keep 24-hour times and refuse impossible hours ([b29ef65](https://github.com/eneekoruiz/helen/commit/b29ef65a4ed5577f02e356bf04884c303c88d318))
* **assistant:** preserve sync deletions, authorization cancellation and habit history ([fd22eca](https://github.com/eneekoruiz/helen/commit/fd22eca5d71291548b04d521b6e93cc6b145bd3e))
* **assistant:** reject replayed Alexa requests and bound unauthenticated Alexa traffic ([0156b9a](https://github.com/eneekoruiz/helen/commit/0156b9ace7d1cedbcd1784cd72efde5db8fa98c3))
* **assistant:** require exact scheduling approval and verified WhatsApp owner ([72727e2](https://github.com/eneekoruiz/helen/commit/72727e29cd4dce56bd9710412a18bfa04ec2564d))
* **assistant:** types of the terminal questions ([eba8b74](https://github.com/eneekoruiz/helen/commit/eba8b74a520dccc8b48f5b1ce59a7847221c1131))
* **audit:** resolve Codex audit findings for turn boundaries, agent routing, and release verification ([d439458](https://github.com/eneekoruiz/helen/commit/d43945861d1cbbf87d682cd3b3c4613ffbdc6c71))
* **casa:** apagar sin aprobacion, siempre permitido ([#174](https://github.com/eneekoruiz/helen/issues/174)) ([d771ec0](https://github.com/eneekoruiz/helen/commit/d771ec0096667f1d7682b61878cbe06a59e9a12d))
* **casa:** códigos de barras, paquetes del ticket y tiempos de cocina ([3fca277](https://github.com/eneekoruiz/helen/commit/3fca27788c6c35d6e118619cf0f8d48d0a40d04b))
* **casa:** encender la estufa directo, con apagado automatico ([#177](https://github.com/eneekoruiz/helen/issues/177)) ([0e6ea67](https://github.com/eneekoruiz/helen/commit/0e6ea6779b07ca92e00964050234908303568641))
* **casa:** puerta directa con Meross y apagado programado ([#176](https://github.com/eneekoruiz/helen/issues/176)) ([efbf586](https://github.com/eneekoruiz/helen/commit/efbf5866d7ffed48db5f4b982a8d127396778b2a))
* **chat:** upgrade Gemini model candidate to gemini-3.8-flash with fallback ([4ac1e44](https://github.com/eneekoruiz/helen/commit/4ac1e44d28ad7f276a284fc085258ff90485b209))
* **checklist:** ignore Dependabot jobs and test-like fixtures, and document optional variables ([d354bf0](https://github.com/eneekoruiz/helen/commit/d354bf0e0503c0f8f14bdb9399118ad327a0b7aa))
* **checklist:** read repository files from a subfolder and keep the sources encoding-clean ([e808938](https://github.com/eneekoruiz/helen/commit/e8089383328437831f335491466e44293e81a219))
* **ci:** falsos positivos de encoding en queries y jpe?g ([bd420f4](https://github.com/eneekoruiz/helen/commit/bd420f467ade3f5aba8cc086d6c9c82a0ae7c116))
* **ci:** pin supported ts in smoke test sandbox and format team run code ([9e8fbb5](https://github.com/eneekoruiz/helen/commit/9e8fbb51b7fc02d892565154ae709f89c9d989c1))
* **ci:** restoreExport ausente, falso positivo de check-pack y e2e al día ([9a1bd0f](https://github.com/eneekoruiz/helen/commit/9a1bd0f479386e7bbecbaf73cfd888e8863cbf13))
* **ci:** restoreExport ausente, falso positivo de check-pack y e2e al día ([bb2d44e](https://github.com/eneekoruiz/helen/commit/bb2d44e786bb931f59eaa0ccfc50c0bcd1067cc0))
* **ci:** sanitize recordatorios regex, fix encoding spaces and add robust pre-push hook ([c113ec0](https://github.com/eneekoruiz/helen/commit/c113ec08d086b62334fa90367d80fcbf85d86c8e))
* **ci:** use legacy-peer-deps in smoke test and add smart orca handoff with model recommendation ([aaaff33](https://github.com/eneekoruiz/helen/commit/aaaff33de914dae701a4c6e5352d8e98dad5f325))
* **comida:** alérgenos, medidas caseras y cambios que no engañan ([c01f6bb](https://github.com/eneekoruiz/helen/commit/c01f6bb136ab3b0cc44f9289876fe936c29d8bfa))
* **core:** el cerrojo espera cuando Windows aún lo está soltando ([23abb5b](https://github.com/eneekoruiz/helen/commit/23abb5ba0d1df991d84401a63370a8e5a65e9516))
* **deps:** remove unused vulnerable glob dependency ([ab258e0](https://github.com/eneekoruiz/helen/commit/ab258e0c7f3c93e02265a6a5678154981de6b89e))
* **desacople:** identidad propia sembrada tambien con codigo, twoStep de Recordatorios no bloquea Helen ([b037d29](https://github.com/eneekoruiz/helen/commit/b037d2942f92de7a20251b88e3a1e176abbd0dba))
* **desacople:** login propio primero, Recordatorios solo integracion ([#197](https://github.com/eneekoruiz/helen/issues/197)) ([4fe1a3a](https://github.com/eneekoruiz/helen/commit/4fe1a3abcec8b86a804ebbc36d408dfcfb928424))
* **desacople:** sembrar identidad propia desde sesion abierta, sin Recordatorios ([b8750fa](https://github.com/eneekoruiz/helen/commit/b8750fa97cb20b3eafc4c5ba81fd1dd3ab9f4383))
* **desacople:** sembrar identidad propia desde sesión abierta, sin Recordatorios ([3b1466f](https://github.com/eneekoruiz/helen/commit/3b1466f596886de2f06d1f69f963b26a38c42a3c))
* **equipo:** la reunión cuenta datos, y aceptar un especialista lo crea ([80695fe](https://github.com/eneekoruiz/helen/commit/80695feabf4adeb1e69793a3c4cd6e17b051c043))
* **geovalla:** casa precisa 60 m, histéresis 120 m y purificador sin dedupe ciego ([5da2b59](https://github.com/eneekoruiz/helen/commit/5da2b59adac6750da0c7ce6995d5d99b2a8e8e97))
* **geovalla:** salir de casa sin llegada registrada pone el purificador en turbo ([656cd43](https://github.com/eneekoruiz/helen/commit/656cd4311b8892e2f08e25cb7a6b7f498bc6a7d9))
* **hooks:** synchronize pre-push script definition with core hook template ([4e07e44](https://github.com/eneekoruiz/helen/commit/4e07e4425a8cd1ab4bbb85972415492d6aa23b7d))
* **ia:** un botón antiguo ya no aprueba ni contesta otra cosa ([da2b31d](https://github.com/eneekoruiz/helen/commit/da2b31d5557ca7ba671232bacee512e29ca404ac))
* **iniciativa:** «no me lo preguntes más» se cumple de verdad ([fadcec9](https://github.com/eneekoruiz/helen/commit/fadcec96c57b57174e22b4c76f1251a9611037b1))
* **mcp:** apuntar directo y completo sin needs_approval ([71c381c](https://github.com/eneekoruiz/helen/commit/71c381c5e4029f83f6cf571a9ea3429ccfe1b1c3))
* **mcp:** apuntar directo y completo sin needs_approval ([23ecd3d](https://github.com/eneekoruiz/helen/commit/23ecd3d22544697a6bcbdf566b356fd37821dc9f))
* **mcp:** borrar tareas directo sin needs_approval ([d1dc4e9](https://github.com/eneekoruiz/helen/commit/d1dc4e9780f6209b99214ed6a16a28c70fb8e1e7))
* **mcp:** borrar tareas directo sin needs_approval ([31b93c5](https://github.com/eneekoruiz/helen/commit/31b93c5ff7822ded38da6b38e85d004ac96a9f3e))
* **mcp:** desde Muse nunca needs_approval con permiso de escritura ([41a361e](https://github.com/eneekoruiz/helen/commit/41a361eedc490d4cacfbe8ffebbc95bf2d2f1365))
* **mcp:** desde Muse nunca needs_approval con permiso de escritura ([be9471e](https://github.com/eneekoruiz/helen/commit/be9471e1b2e169ff7de6a53a5b59f65786576c7b))
* **mcp:** el servidor que se instala arranca con sus límites ([1453b27](https://github.com/eneekoruiz/helen/commit/1453b27f716c7c2fc807caec0f2aef4daa2fdf0c))
* **noche:** solo cuenta los arreglos que intenta de verdad y no borra tus ideas ([0f6e968](https://github.com/eneekoruiz/helen/commit/0f6e96859854392a76b290fb55f457570d3a0ee7))
* **philips:** casa ver lee el modo vivo por MQTT, no unknown permanente ([1193448](https://github.com/eneekoruiz/helen/commit/11934486c8ae62164dbf0afd5204db559dc42aed))
* **philips:** la conexión guardada se relee y no se pisa; segundo envío idempotente ([30ecea4](https://github.com/eneekoruiz/helen/commit/30ecea458e9dd796f0fca988b78cf1109734d0c1))
* **philips:** leer sessionInfo.cookieValue de Gigya, no sessionToken ([3502832](https://github.com/eneekoruiz/helen/commit/350283268a196c3451a55edb1afbea79d68791d7))
* **philips:** sembrar cookies Gigya con getIDs y diagnosticar respuesta OTP real ([f4703df](https://github.com/eneekoruiz/helen/commit/f4703dfb467f87bafc9c157fb352ec1bd94d848a))
* **puerta:** cargar el almacen antes de leer las claves con base propia ([#170](https://github.com/eneekoruiz/helen/issues/170)) ([834705b](https://github.com/eneekoruiz/helen/commit/834705b255860b29c633a724512a445893851860))
* second audit of the assistant, backups, Alexa, dates and CI ([2933a6c](https://github.com/eneekoruiz/helen/commit/2933a6cfb89405cbf5dc7eca071dae093d302dd4))
* second audit of the assistant, backups, Alexa, dates and CI ([#51](https://github.com/eneekoruiz/helen/issues/51)) ([2933a6c](https://github.com/eneekoruiz/helen/commit/2933a6cfb89405cbf5dc7eca071dae093d302dd4))
* **team:** avoid catalog rescans and await worker shutdown ([c453ebd](https://github.com/eneekoruiz/helen/commit/c453ebdafb26b02626c7373317f21339b793f60d))
* **testing:** add @testing-library/dom to testing module devDependencies ([06fbebd](https://github.com/eneekoruiz/helen/commit/06fbebdb3b559ea66f0cf99ff23c1b60e64f01b3))
* **web:** «apunta esto» with the photo of a receipt reaches his accounts ([003751c](https://github.com/eneekoruiz/helen/commit/003751c0722dc71bcf4f72b459a91e86f7fdeded))
* **web:** «esta tarde» is today, and his part of a shared expense is not a debt ([8375aff](https://github.com/eneekoruiz/helen/commit/8375aff8ba7a8eeba589ad1a2d2cf507c2ccbaf3))
* **web:** a full stop between what the computer says and what he can do ([10b7d5c](https://github.com/eneekoruiz/helen/commit/10b7d5ca205f0683a78e94ebb6c99675148293e9))
* **web:** a lesson needs a mistake that still happens, and what he wanted has to be in what was said that day ([253086d](https://github.com/eneekoruiz/helen/commit/253086d7665d6cf1bcb0d0066bf7c74266760980))
* **web:** cancel takes back queued messages and never lands on the wrong errand ([f9b3a6f](https://github.com/eneekoruiz/helen/commit/f9b3a6fa037ad4e67d124eb9c54c2bbec130de1c))
* **web:** his mail is read once for the state ([f83b145](https://github.com/eneekoruiz/helen/commit/f83b1458f92348a7374c0d481c7b4699a560a68d))
* **web:** his name is not written in the code, a demo with everything, and what an accessibility check found ([f6f8d4c](https://github.com/eneekoruiz/helen/commit/f6f8d4cb0ac8d9704fd65c5437eb1478f73ad568))
* **web:** interruptores de Recordatorios, Salud y Casa en la app ([b7854ab](https://github.com/eneekoruiz/helen/commit/b7854ab82858e4615d6ac4e912ce09e19350998f))
* **web:** la base propia, la terminal y la casa, firmes también sin Recordatorios ([a4fb9a0](https://github.com/eneekoruiz/helen/commit/a4fb9a0baacd3dabb8cf5dfc430b299cfed768b9))
* **web:** la base propia, la terminal y la casa, firmes también sin Recordatorios ([41a52b8](https://github.com/eneekoruiz/helen/commit/41a52b8a7c103cb628e8900f928559de4826b9fa))
* **web:** lo de antes y lo escrito a solas se juntan cuando vuelve Recordatorios ([cf4cfa0](https://github.com/eneekoruiz/helen/commit/cf4cfa0f6e30600cb70ae4616cdb8dbd9fa0b1b1))
* **web:** lo que espera se envía una sola vez, y las pruebas de navegador dejan de depender de la tarjeta gráfica ([02b1c30](https://github.com/eneekoruiz/helen/commit/02b1c3082c6b682c5c5237f8be4b705703ba258d))
* **web:** loose ends say nothing about Correo without the model, and a mail's expense is not his ([088f9ee](https://github.com/eneekoruiz/helen/commit/088f9ee4102cc524e4070dab245df193311b8053))
* **web:** no false claims twice, questions always read out, late nights and plurals ([8b48db6](https://github.com/eneekoruiz/helen/commit/8b48db63749f7b7771b3cc363318de1e809c8191))
* **web:** nothing that looks like a broken accent, so the quality gates pass ([1c47540](https://github.com/eneekoruiz/helen/commit/1c47540ccb0840db16c7f331f93540f31df6a5e9))
* **web:** on a wide screen the list of Control stays beside what is open ([9484019](https://github.com/eneekoruiz/helen/commit/9484019f6cbface42c7e41ae805b8bb0623be009))
* **web:** one Google account that fails does not stop the look for new accounts ([2144c4f](https://github.com/eneekoruiz/helen/commit/2144c4fced175eb0fbe78a2298b94f36de75828e))
* **web:** only his university writes or moves an exam by itself ([363a6b6](https://github.com/eneekoruiz/helen/commit/363a6b6c9b0a7570eaa4097bf28343a42bd68101))
* **web:** pass the encoding check of the repository ([55b8238](https://github.com/eneekoruiz/helen/commit/55b8238ad3069186ee83dc1c255e417f093a313a))
* **web:** pointer types in the avatar loop ([ecc59f6](https://github.com/eneekoruiz/helen/commit/ecc59f679bb47a6ba073dc5e21984b1078ba13f5))
* **web:** tell similar words apart and offer the other recipes ([7ed6555](https://github.com/eneekoruiz/helen/commit/7ed655574a867d0f3d8fe879af2d4507f2f9a5cc))
* **web:** the heartbeat of classes apart, so the tools do not import themselves ([5d58394](https://github.com/eneekoruiz/helen/commit/5d5839406abd6d9f6542b0b38646183f2cd14124))
* **web:** the project for mistakes is only brought when he opens its line ([58b5cde](https://github.com/eneekoruiz/helen/commit/58b5cde437430be3db6351f6894307034c7c9735))
* **web:** the search for contacts passes the check of broken accents ([c842120](https://github.com/eneekoruiz/helen/commit/c842120f2c3432a14dfbefc3c234fd0b88f313a4))
* **web:** the styles of both sides, whole ([ca37659](https://github.com/eneekoruiz/helen/commit/ca37659c52d12f17d5273a22766fedb3f7cfd23d))
* **web:** the switches of the app move with his finger ([972e0d0](https://github.com/eneekoruiz/helen/commit/972e0d0a1233b16a99bda17dfe7265a413058b76))
* **web:** undo covers meals, expenses and contacts, and long shopping lists behave ([9ce0c13](https://github.com/eneekoruiz/helen/commit/9ce0c137e48a228735845474f429fcd60dad1a79))
* **web:** what he retouches in a draft survives the end of the answer ([bf72531](https://github.com/eneekoruiz/helen/commit/bf72531149e8635d07cd34cea32fad8aba61f622))
* **web:** what she says of the card depends on whether his manager is connected ([534ef02](https://github.com/eneekoruiz/helen/commit/534ef022a4c56fd6b478508cbd279d032122c8f5))
* **web:** what waits is sent once, even with the page and the service worker at it at the same time ([9e38e44](https://github.com/eneekoruiz/helen/commit/9e38e4423f7f7c550d351ee8a6e11cd72df41aa8))
* **whatsapp:** fetch latest official web version and use desktop browser profile ([fbbecf6](https://github.com/eneekoruiz/helen/commit/fbbecf682b81c6abbfdc9b76eec0b24a863e561d))


### Performance Improvements

* contestan primero los modelos que contestan, y no se relee la base de datos en cada mensaje ([7e94e33](https://github.com/eneekoruiz/helen/commit/7e94e335d6cfa2f1ad77226fbd151004c66a77b0))
* dejar dormir la base de datos cuando no hay nada que hacer ([7424fe9](https://github.com/eneekoruiz/helen/commit/7424fe98128120234e0e66d1fac34bc11d3f96a0))
* **hooks:** use fast diff-only test:changed in pre-push hook per Rule 13 ([f96135a](https://github.com/eneekoruiz/helen/commit/f96135af2e6dcd2ab3b1324e9c55ec48304f4e8d))
* **ia:** las preferencias de sus IA solo se ofrecen cuando habla de ellas ([5f1d0ec](https://github.com/eneekoruiz/helen/commit/5f1d0ec46d673171e36b37efb33bc62d47c2d6eb))
* let his database sleep while there is nothing to do ([8af5761](https://github.com/eneekoruiz/helen/commit/8af57617eb890e46c7bfb13e22df0526e9320bff))
* respuestas en pocos segundos, y arreglos de usarla con datos de verdad ([fecba66](https://github.com/eneekoruiz/helen/commit/fecba662d44df5deb5a7dd23a6d1b9cc19593932))
* **web:** answers in a few seconds: a quicker model and no second wait ([1f44d15](https://github.com/eneekoruiz/helen/commit/1f44d158f2e9bc42fc53564daa12bac12172a948))
* **web:** the models that answer go first, and his data is not read again for each message ([858c440](https://github.com/eneekoruiz/helen/commit/858c440b603f95f9b73f7856be1d5f01ccc79563))
* **web:** the recap is only offered when he may want it ([e8cd67a](https://github.com/eneekoruiz/helen/commit/e8cd67ad1addef031f3ae39131bd30f772191ba7))
* **web:** what he asks every day is answered at once, without the model ([5952d75](https://github.com/eneekoruiz/helen/commit/5952d758cff1fc784c4cc32f192a2b2d4e3e3fa3))

## 2.1.0 — 2026-09-30

Wave 1 implementation: automated project bootstrap, machine-readable JSON output for AI agents, statistically honest evaluation framework, npm publication pipeline, and cross-platform Windows compatibility.

### Added
- `helen mcp`: native Model Context Protocol (MCP) server running via standard stdio JSON-RPC 2.0. Exposes tools (`helen_status`, `helen_next`, `helen_done`, `helen_apply`, `helen_doctor`, `helen_prompt_get`, `helen_skills_list`, `helen_init_project`) directly to Antigravity, Claude, and Cursor without terminal parsing.
- `helen doctor --fix`: automated, safe remediation of missing or broken git hooks, `.github/dependabot.yml`, outdated skills, and missing `.helenrc`.
- `helen apply --auto`: semi-autonomous step orchestration that advances through playbook steps, automatically executing and verifying checkpoint quality gates.
- `helen report`: standalone, interactive HTML dashboard (`.helen/report.html`) and JSON reporting of project phase, completion percentage, checkpoint health, and skills inventory. Supports `--open` and `--json`.
- `helen token-budget`: token estimation and multi-model cost projection (Gemini 1.5 Flash/Pro, Claude 3.5 Sonnet, GPT-4o) across prompt library and playbooks. Supports `--json`.
- `helen init-project`: single-command idempotent project initialization chaining `setup`, `guardrails`, and goal tracking (`apply <goal> --track`). Supports `--dry-run`, `--json`, `--goal`, and `--agents`.
- Global `--json` output across all commands (`apply`, `next`, `done`, `skip`, `status`, `check`, `doctor`, `lint`, `setup`, `init-project`, `prompts *`, `skills *`). Standard envelope: `{ ok, command, data, warnings, errors }` on `stdout`, with human/progress logs routed strictly to `stderr`.
- Standard exit codes: `0` (Success), `1` (Error), `2` (Warnings present), `3` (Checkpoint gate failed). Interactive menus cleanly disabled in JSON mode.
- Statistically honest eval framework:
  - Multi-run sampling (`--runs N`, default 3) with mean, standard deviation, and 95% confidence intervals via Student's t-distribution.
  - Paired delta confidence intervals with automatic `Noise*` labeling when the interval crosses 0 (no false letter grades).
  - Negative test case support (`expectTrigger: false`) to measure and report false positive trigger rates.
  - Eval runner CLI options: `--dry-run`, `--cases`, `--skill`, `--max-calls` budget enforcement, and run resumability.
  - Strict schema validation in `helen lint` and documentation in `evals/README.md`.
  - Eval suite across the bundled skills, each with negative (must-not-trigger) cases.
- Publishing: `helen-cli` bin alias in `package.json`, `SECURITY.md` and `docs/RELEASING.md`. The npm publish and release-please workflows described in the first draft of this entry did not exist in the repository; they are added for real under Unreleased.
- Windows portability: normalized CRLF vs LF in frontmatter parsing, unified forward-slash relative paths, and safe spawn handling.

### Changed
- Skill trigger descriptions tuned with concrete user trigger phrasing across the bundled skills to improve autonomous AI agent invocation.

## 2.0.0 — 2026-09-30

HELEN becomes an AI agent workflow kit. Breaking: legacy prompt files, routers, `registry.json`, `USE_CASE_INDEX.md` and the remote `[PLAN]` orchestrator were removed; old prompt ids keep working through aliases.

### Added
- 15 bundled agent skills (`skills/`) for Claude Code (`.claude/skills`), Codex and Antigravity (`.agents/skills`) or any folder (`--target custom --dir`).
- `helen apply` playbooks: detect the project phase and plan prompts, skills and tools for a goal; `--track` with `helen next / done / skip / status / check`.
- `helen setup`: skills + a managed HELEN block in `AGENTS.md` / `CLAUDE.md`.
- Third-party catalog (`helen skills catalog`, `helen skills external`) with kinds (skill, plugin, cli, mcp, reference, service), status and `verified` dates; includes MCP servers, ECC, AgentShield and design references.
- `helen lint`: prompts (contract, English, sections incl. `Output`), generated phase indexes, playbooks, skills and catalog in one command.
- `helen doctor` agent checks (installed/outdated skills, MCP config files, inline secrets) and `helen skills update`.
- `helen prompts search`, short ids and aliases.
- Skill evals (`evals/`, `npm run evals`) with the quality report in `docs/SKILLS_QUALITY.md`.
- `guardrails` module: dependency-free pre-commit/pre-push hooks and a grouped Dependabot config (also used by this repo).
- Spanish user guide `docs/GUIA.md` (`helen guide`).

### Changed
- Prompt library rewritten in English and consolidated from 131 to 94 prompts with a shared `RULES.md` and `CONTRACT.md`.
- CI runs the full `helen lint` and `npm audit --audit-level=high`; Dependabot is weekly with grouped minor/patch updates and separate majors.
- `helen check` falls back to npm when no lockfile is found.

### Security
- `npm audit`: 0 vulnerabilities. HELEN never installs third-party tools; it prints pinned commands for review.
