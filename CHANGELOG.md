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


## [2.2.0](https://github.com/eneekoruiz/helen/compare/helen-cli-v2.1.0...helen-cli-v2.2.0) (2026-12-26)


### Features

* a workflow that wakes Helen up every quarter of an hour, and the guide to her channels ([249a642](https://github.com/eneekoruiz/helen/commit/249a6425ad7a2557af2bda65d0fd048614e496f5))
* add --html flag to status command and test:json script ([adc4376](https://github.com/eneekoruiz/helen/commit/adc43768cae6f27a4ea737505ce34f4355924dba))
* add Dependabot and automated release workflow prompts ([d836f19](https://github.com/eneekoruiz/helen/commit/d836f19fb4172595a974517869517a32eeb811ad))
* add ENHANCE-simplify-document prompt — surgical readability pass with KISS and DRY ([3338f22](https://github.com/eneekoruiz/helen/commit/3338f22df8118a3822e4b9ab87ebc2ceff4f6ef9))
* add mandatory CI emulation gate, autonomous convergence loop, and English token economics across skills and prompts ([f9de22d](https://github.com/eneekoruiz/helen/commit/f9de22d669e00fb7d89cf677786777b5297caaa2))
* add safe reusable agent preset and native tracking skills ([8d74ac7](https://github.com/eneekoruiz/helen/commit/8d74ac78564a6f7f31662d2130bbaa59696f15a5))
* **antigravity:** add hierarchical rules and integration audit script ([43493bd](https://github.com/eneekoruiz/helen/commit/43493bd6c13477f9c094ce574dee6e9e002ddc6a))
* **app:** Capacitor projects for iPhone and Android ([84a378b](https://github.com/eneekoruiz/helen/commit/84a378b55905b0916c7ee532654c943ae9e66363))
* **app:** her page inside an app for the iPhone and Android, opened with his face ([592ad82](https://github.com/eneekoruiz/helen/commit/592ad82bd0650432a1a27ae3b04c14020453ea95))
* **app:** tells his Helen when he gets to his places, where he parks and the steps of each day ([60e396d](https://github.com/eneekoruiz/helen/commit/60e396d8546bb1a0aa3c7402a94719e7497141c5))
* **app:** the hour and the battery can be read over her blue and over paper ([a7a8121](https://github.com/eneekoruiz/helen/commit/a7a8121c5a4affb5903ca63f2c18736bd95b85f8))
* **art:** level-100 cinematic engine — 11-stage compositor with naturalness pass ([e3ba424](https://github.com/eneekoruiz/helen/commit/e3ba42474d18a7271715f154eeee66983d3d338c))
* **art:** replace rigid torus knot with organic flowing ribbon ([99877cf](https://github.com/eneekoruiz/helen/commit/99877cf70b2b7ba46d3469718028b6d342d2b290))
* **assistant:** "Oye Helen" on Windows and Antigravity requests left ready ([2a0ac5a](https://github.com/eneekoruiz/helen/commit/2a0ac5a7ae47c3253a671f5bd3facf52a6c5b60d))
* **assistant:** add agent.schedule intent for natural language AI scheduling ([7fa74df](https://github.com/eneekoruiz/helen/commit/7fa74df984970fd3ffaa282900fa25d1f63c9338))
* **assistant:** add contextual conversations and reliable personal workflows ([f431433](https://github.com/eneekoruiz/helen/commit/f431433b841361835ab74881a5bf2e4144eae76e))
* **assistant:** add interruptible turns and reviewed conversation regressions ([e903ad5](https://github.com/eneekoruiz/helen/commit/e903ad5062ad9bf2093ac9a90e4127455b43cf1c))
* **assistant:** add private readonly Google Calendar OAuth and queries ([ff42aff](https://github.com/eneekoruiz/helen/commit/ff42aff988340f22c84d9a8b933246c23b31ac82))
* **assistant:** add private workflows and Telegram task bridge ([24df139](https://github.com/eneekoruiz/helen/commit/24df139489ab4e99c0cc154ae12a20172ce2dc7a))
* **assistant:** add remote agent bridge, watchdog supervisor and latency caching ([469d30c](https://github.com/eneekoruiz/helen/commit/469d30c361fd72f7e29db6decc42c029becbf6ac))
* **assistant:** cloud link with Helen on the web and agent conversation reader ([d9cef3b](https://github.com/eneekoruiz/helen/commit/d9cef3bd5f45ccb55afe7e76b228373b32f83579))
* **assistant:** connect private life workflows and Gmail follow-ups ([badc2f5](https://github.com/eneekoruiz/helen/commit/badc2f566555c627c788de67c52f3531870741b8))
* **assistant:** daily rituals, codex bridge, app modes, recordatorios and telegram voice bot ([da0a135](https://github.com/eneekoruiz/helen/commit/da0a13544f2723bb0553d4c1c8060d8f703a11af))
* **assistant:** daily rituals, codex bridge, capabilities engine and telegram interactive actions ([469e1b0](https://github.com/eneekoruiz/helen/commit/469e1b02c427987da16ec9bafbf9f9aa881781a7))
* **assistant:** enable bounded subscription tools and browser QA ([239e079](https://github.com/eneekoruiz/helen/commit/239e079dc1f13417c215797b6e59995f48156486))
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
* **audit:** add helen-impeccable and helen-anti-slop skills and audit prompts ([47e2b82](https://github.com/eneekoruiz/helen/commit/47e2b8290750a4f0e99b2d7e826efded24dbe83f))
* cards for where he is and the car, settings for places and the day, e2e and docs ([c6917ca](https://github.com/eneekoruiz/helen/commit/c6917cac1cab330a301b3650355d2716b27715e8))
* **catalog:** add 25 reviewed skills, tools and MCP servers ([ddd2028](https://github.com/eneekoruiz/helen/commit/ddd20280b434ec73730e283a5dd17c81a24cb6fa))
* **checklist:** helen checklist, its MCP tools and skill, and prompts that point to it ([cbf578e](https://github.com/eneekoruiz/helen/commit/cbf578e6532968b581ef053fe13e4c33c29b7e04))
* **cli:** add global --json envelope output, exit codes, and helen init-project command ([161d35a](https://github.com/eneekoruiz/helen/commit/161d35ade1dad5f56083e5bab6e68ba3e8bfc8b1))
* **cli:** improve UX with consistent iconography (checkmark, warning, info, cross); enhance module output formatting ([8ec1abd](https://github.com/eneekoruiz/helen/commit/8ec1abdf270a5839d561dfe19562051e096c6297))
* complete Wave 1 tasks including release pipelines, skill triggers, and expanded evals ([c5b95ff](https://github.com/eneekoruiz/helen/commit/c5b95fff0aa5b7d3b9223b5eae5c07c0700c7d29))
* **evals:** implement statistically honest multi-run eval runner and schema linting ([59b9e59](https://github.com/eneekoruiz/helen/commit/59b9e5991e207e7b6022f5f06fbff8bfe23422a4))
* everything can be added, changed and deleted by hand, and computers join with a code ([1efdc6f](https://github.com/eneekoruiz/helen/commit/1efdc6ff9b28e28dc8010aa68482ba96986aedf1))
* **hardening:** add module idempotency, dry-run, and integration tests — verify 12 stable modules are safe to re-run and dry-run works for all ([a5995ea](https://github.com/eneekoruiz/helen/commit/a5995ea04d1d9ccaa13ef1db04d431f1b191e588))
* Helen en todas partes: ordenadores, Telegram, Echo, Siri, Google, gestiones y voz en directo ([3f99530](https://github.com/eneekoruiz/helen/commit/3f99530bdbba495d645ef83c9baf4ca2093a6e8e))
* Helen, una sola asistente con avatar 3D, voz, gestiones y panel de control ([8fa3307](https://github.com/eneekoruiz/helen/commit/8fa330719db3cc45c9797f3feafe25f67fa72bfd))
* Helen, una sola asistente con avatar 3D, voz, gestiones y panel de control ([#88](https://github.com/eneekoruiz/helen/issues/88)) ([8fa3307](https://github.com/eneekoruiz/helen/commit/8fa330719db3cc45c9797f3feafe25f67fa72bfd))
* implement 'implementa' goal for autonomous execution with level 100 mandate ([745781e](https://github.com/eneekoruiz/helen/commit/745781e8af4ff3db12e84cea39aefb94b48e1cd9))
* implement automatic non-destructive configuration backup system ([e2bfc83](https://github.com/eneekoruiz/helen/commit/e2bfc83d9e07ad4c5d47b34a48a780f7b25ab011))
* implement CLI rollback system, deep-merge configurations, and restore backup support ([e0755b1](https://github.com/eneekoruiz/helen/commit/e0755b1184e5f698239985c1607829ddaddd81f5))
* implement dual-tier security, truecolor diagnostics easter egg, nested scripts command, and premium README overhauled ([b3e9110](https://github.com/eneekoruiz/helen/commit/b3e91104c4df0f15bddc506f1b2d9030b8afb97f))
* implement native MCP server, doctor --fix, apply --auto, report dashboard, and token-budget ([2ad6cd0](https://github.com/eneekoruiz/helen/commit/2ad6cd01d73a8ef8374d805090d15d6ff420f5fa))
* implement package manager-aware step printing and interactive dependency auto-installer ([ab4f85d](https://github.com/eneekoruiz/helen/commit/ab4f85d645cc839bdc34598e5b2b436f0556a362))
* implement Visual CMS CLI module, integrate visual WYSIWYG components, and update docs ([cac2ddb](https://github.com/eneekoruiz/helen/commit/cac2ddb299ff3e47320d3f718560f6b55564ebc8))
* integrate external marketing and Apple HIG skills, add execution protocol and workflow hardening ([85e90e6](https://github.com/eneekoruiz/helen/commit/85e90e6f4fd9d0f2ec1cc6b2c6e29585c99bfb56))
* las conversaciones de las IAs, con su estado real y respuesta desde el móvil ([ecaefcc](https://github.com/eneekoruiz/helen/commit/ecaefcc81271ffe8bf2ef00534bca8f3b469b24a))
* merge 40K visual craft prompts and orchestrators with origin ([8d98d97](https://github.com/eneekoruiz/helen/commit/8d98d9796e0ea83bb0f99818db46ca708af8f934))
* model cascade, parallelism and Playwright/Chromium gate for all prompts; bump typescript-eslint to v8 (fixes braces CVE) ([926292d](https://github.com/eneekoruiz/helen/commit/926292d9fa7538b288503bb168d335bbd60979d1))
* **modules:** add status field and filtering (stable/experimental/planned); update menu to show statuses; filter stable modules in main selector ([34ca1d4](https://github.com/eneekoruiz/helen/commit/34ca1d4e8c7245794ab810ee95f11e003d3ee447))
* multi-agent team, personal assistant, workspace gates and audit fixes ([#40](https://github.com/eneekoruiz/helen/issues/40)) ([b0a775d](https://github.com/eneekoruiz/helen/commit/b0a775da9d942e088a58f43ce82cc33e7805f77c))
* **orchestration:** add [PLAN]_Orquestador_Fases.md master file ([a35b4b4](https://github.com/eneekoruiz/helen/commit/a35b4b48db272a67e7260f1d2750a100a89f3483))
* **orchestrator:** add Helen AI Orchestrator with dual execution mode (Autonomous / HITL) ([a1649d8](https://github.com/eneekoruiz/helen/commit/a1649d85b864168f7aeadb84789b2d05c4a81323))
* otro modelo contesta si el primero tarda, y arreglos de usarla ([7c67bea](https://github.com/eneekoruiz/helen/commit/7c67bea071c2ac262c56a62e9cb939d696bf67a9))
* phase 3 ecosystem, fail-safe architecture, and docs ([bd28085](https://github.com/eneekoruiz/helen/commit/bd2808598a232cb6d18af74d9f7bff8dc39d77a6))
* places, the car, Health, far from home and the balance of the day, with POST /api/aqui ([41c4103](https://github.com/eneekoruiz/helen/commit/41c4103b676edd48d85cefadd3e7c1755d14e9e9))
* **prompts:** add animation and 3D visual audit for performance, safety, and integration ([afefd44](https://github.com/eneekoruiz/helen/commit/afefd44332963b7438a9d8117e750e4f2cda58c0))
* **prompts:** add apply-cinematic-and-3d-visual-conversion prompt for dynamic web polish ([fde5072](https://github.com/eneekoruiz/helen/commit/fde507242e4c5cf7106dc35bad97d467d1d919d1))
* **prompts:** add password manager ux, routing, and offline sync audit prompt ([bb88e43](https://github.com/eneekoruiz/helen/commit/bb88e438108fd7635d8a7e4e10caf7bacd99bc93))
* **prompts:** codify Level 100 execution mandate and broad technical authority ([4e79c7c](https://github.com/eneekoruiz/helen/commit/4e79c7cdabc4799de63fc3ddd47c84f742bbbe4e))
* **prompts:** Helen Prompt System vNext Reorganization ([187bafc](https://github.com/eneekoruiz/helen/commit/187bafc8a8ba6d555ab7eeba6cf41d483a48f316))
* **rules:** add orca multi-agent orchestration and ponytail guidelines ([781abd5](https://github.com/eneekoruiz/helen/commit/781abd51fe2a2ac271ebd74807fec6ba0dacfde1))
* **skills:** add Autonomous Convergence Loop to helen-audit & helen-implementa; fix remaining any casts in core ([764bfc9](https://github.com/eneekoruiz/helen/commit/764bfc9c06ebc05e834dcc1e3f0209b5fdce34ad))
* **skills:** add helen-improve master scanner for holistic repository enhancements ([7f56a89](https://github.com/eneekoruiz/helen/commit/7f56a89777dbfc99a3f171de4276a2f1feb4f318))
* **skills:** add helen-reprompt skill for prompt optimization ([254fc80](https://github.com/eneekoruiz/helen/commit/254fc801cfb7ea56b43f403676c7c2a82b6883fc))
* **skills:** incorporate autonomous convergence loop, token economy, specialized subagents, and interactive scoping questionnaires across all master skills and prompts ([79cd84a](https://github.com/eneekoruiz/helen/commit/79cd84aa81e3a8808db64de3be7c7eef23a663b8))
* **skills:** search the catalog by what you want to do ([23d5524](https://github.com/eneekoruiz/helen/commit/23d552406768fd8700f45bb0f93f6330983c41ec))
* sync local agent configurations, design-to-code rules and multi-agent setup ([d0caf12](https://github.com/eneekoruiz/helen/commit/d0caf121d09b5f600baa0b4fa6a2497fdba09656))
* todo desde la interfaz, historial con deshacer y ordenadores con código ([cecaf94](https://github.com/eneekoruiz/helen/commit/cecaf9498fac76734252879018f2e711f9ffdb71))
* upgrade cinematic terminal identity system to modern 3D engine ([0fea510](https://github.com/eneekoruiz/helen/commit/0fea51003ed6556a162246d11b8ab8ff2e2d02a1))
* upgrade terminal cinematic art to a 3D orbital gyroscope with z-sorted perspective projection ([8573dd9](https://github.com/eneekoruiz/helen/commit/8573dd9b2337b2ef074ac7f81323939d037b0533))
* **waves:** implement comprehensive 100-ideas roadmap and multi-agent ecosystem ([50daf14](https://github.com/eneekoruiz/helen/commit/50daf149b9f546b747eac3e4f564b8af5a666d6a))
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
* **web:** choose who and from which account on the card, contacts of the phone, Google keys in Ajustes, and more room with Gemini ([f9a3406](https://github.com/eneekoruiz/helen/commit/f9a34063d7dc01df33b879e9c4b69c015b9069b2))
* **web:** cleaner lips and hair roots, formatted avatar code, refreshed artwork ([fe9fd1b](https://github.com/eneekoruiz/helen/commit/fe9fd1b4d7feee0bc6e1748d5f21a873e1378494))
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

* add execution contract to helen-arena and atomic write retry on windows ([61826f6](https://github.com/eneekoruiz/helen/commit/61826f698f20f57945941cb4180603b14e2df630))
* **app:** what it reports goes with its key and without his session ([58e85d9](https://github.com/eneekoruiz/helen/commit/58e85d9db564e10b246e6ef8bf2b80d1c7d9108f))
* **assistant:** back up a copy of the cached config instead of stripping the live one ([921964b](https://github.com/eneekoruiz/helen/commit/921964b6eef4094ba3d18aa913717c3a3b33f9f2))
* **assistant:** cancel by name, count reminders as pending, and record the second audit ([04cfd45](https://github.com/eneekoruiz/helen/commit/04cfd4535b46bc7ad8655a2cf0af6800ab0bf59e))
* **assistant:** close sync races and preserve weekly habit evidence ([ef54e62](https://github.com/eneekoruiz/helen/commit/ef54e6232cf4c92e58f64874307345a939b435d0))
* **assistant:** confirm mail before sending on voice channels and allow disconnecting a corrupt Gmail link ([38a3d75](https://github.com/eneekoruiz/helen/commit/38a3d757604f2fd31a1cf04f53dca2842cdc3226))
* **assistant:** construct mail queries without ambiguous text encoding ([3e48acd](https://github.com/eneekoruiz/helen/commit/3e48acdcae6fa3d04df68284f31fe32b46580e6d))
* **assistant:** count acknowledged task completion once ([66180db](https://github.com/eneekoruiz/helen/commit/66180db66dd357e05b31dec61415bc93165e430a))
* **assistant:** deliver interruptions through Alexa and Telegram ([51c5496](https://github.com/eneekoruiz/helen/commit/51c54962d260688455abba815a90449ec6816c99))
* **assistant:** keep this installation's channels, privacy and links when restoring a backup ([5bb52b1](https://github.com/eneekoruiz/helen/commit/5bb52b10878478bee55c81387a1bb8da720cdeb0))
* **assistant:** lint, encoding check and Windows paths in the queue tests ([6d0445d](https://github.com/eneekoruiz/helen/commit/6d0445d28896105568592b68517f29f2a2974286))
* **assistant:** parse a bare day of the month, keep 24-hour times and refuse impossible hours ([b29ef65](https://github.com/eneekoruiz/helen/commit/b29ef65a4ed5577f02e356bf04884c303c88d318))
* **assistant:** preserve sync deletions, authorization cancellation and habit history ([fd22eca](https://github.com/eneekoruiz/helen/commit/fd22eca5d71291548b04d521b6e93cc6b145bd3e))
* **assistant:** reject replayed Alexa requests and bound unauthenticated Alexa traffic ([0156b9a](https://github.com/eneekoruiz/helen/commit/0156b9ace7d1cedbcd1784cd72efde5db8fa98c3))
* **assistant:** require exact scheduling approval and verified WhatsApp owner ([72727e2](https://github.com/eneekoruiz/helen/commit/72727e29cd4dce56bd9710412a18bfa04ec2564d))
* **assistant:** types of the terminal questions ([eba8b74](https://github.com/eneekoruiz/helen/commit/eba8b74a520dccc8b48f5b1ce59a7847221c1131))
* **audit:** resolve Codex audit findings for turn boundaries, agent routing, and release verification ([d439458](https://github.com/eneekoruiz/helen/commit/d43945861d1cbbf87d682cd3b3c4613ffbdc6c71))
* **chat:** upgrade Gemini model candidate to gemini-3.8-flash with fallback ([4ac1e44](https://github.com/eneekoruiz/helen/commit/4ac1e44d28ad7f276a284fc085258ff90485b209))
* **checklist:** ignore Dependabot jobs and test-like fixtures, and document optional variables ([d354bf0](https://github.com/eneekoruiz/helen/commit/d354bf0e0503c0f8f14bdb9399118ad327a0b7aa))
* **checklist:** read repository files from a subfolder and keep the sources encoding-clean ([e808938](https://github.com/eneekoruiz/helen/commit/e8089383328437831f335491466e44293e81a219))
* **ci:** add tsx fallback in workflowCli tests and pretest tsc script for clean CI runs ([6806913](https://github.com/eneekoruiz/helen/commit/680691396224690defb11d07f656c89cd7b467e0))
* **ci:** give smoke test 20m timeout to avoid cutoff during docker builds ([c03d811](https://github.com/eneekoruiz/helen/commit/c03d811861060a3cac0c52a28727bc2dc6a4de09))
* **ci:** pin supported ts in smoke test sandbox and format team run code ([9e8fbb5](https://github.com/eneekoruiz/helen/commit/9e8fbb51b7fc02d892565154ae709f89c9d989c1))
* **ci:** remove || true from lint step to ensure CI fails on errors; improve .gitignore with coverage, cache, env files ([3f7824c](https://github.com/eneekoruiz/helen/commit/3f7824cf923c88511025d2b0248f9c8e92fa6709))
* **ci:** sanitize recordatorios regex, fix encoding spaces and add robust pre-push hook ([c113ec0](https://github.com/eneekoruiz/helen/commit/c113ec08d086b62334fa90367d80fcbf85d86c8e))
* **ci:** use legacy-peer-deps in smoke test and add smart orca handoff with model recommendation ([aaaff33](https://github.com/eneekoruiz/helen/commit/aaaff33de914dae701a4c6e5352d8e98dad5f325))
* **ci:** use Node 22 in smoke workflow ([61852cc](https://github.com/eneekoruiz/helen/commit/61852cc6af59c083b1afb3f754205afe4fa9c3ee))
* **cli:** revert to ASCII-safe logger format for CI compatibility — use [ HELEN ] prefix instead of Unicode icons ([a170e87](https://github.com/eneekoruiz/helen/commit/a170e8711322a89ac7ad6deaaaf576806425d23e))
* **core:** remove final any cast from mcp.ts ([78473d4](https://github.com/eneekoruiz/helen/commit/78473d48cf4a2b7d99288f8bc082b374f27e9777))
* **deps:** remove unused vulnerable glob dependency ([ab258e0](https://github.com/eneekoruiz/helen/commit/ab258e0c7f3c93e02265a6a5678154981de6b89e))
* harden config partial merging, scaffold flags, mcp skill reads, and rules cleanup ([673e815](https://github.com/eneekoruiz/helen/commit/673e81573dd5298fe17fc571c4ed33394aed7b78))
* **hooks:** synchronize pre-push script definition with core hook template ([4e07e44](https://github.com/eneekoruiz/helen/commit/4e07e4425a8cd1ab4bbb85972415492d6aa23b7d))
* **lint:** resolve prefer-const, no-constant-condition, and no-control-regex ([7e3e727](https://github.com/eneekoruiz/helen/commit/7e3e727f2d5961251380e30ba057b9d1016ea608))
* **modules:** align vitest scaffold dependencies to v3 to prevent npm arborist crash ([1da320e](https://github.com/eneekoruiz/helen/commit/1da320e1e3b235d8147639ede9e707b674ff2302))
* **operations:** add comment in busy-wait to satisfy no-empty lint ([a27aa1f](https://github.com/eneekoruiz/helen/commit/a27aa1fd96465738fe733e4de0f457aeb145f8b4))
* pin smoke test sandbox project to React 18 and add dependabot configuration ([8ef7e7d](https://github.com/eneekoruiz/helen/commit/8ef7e7db5b958a5d8f0ff687922e54768b0d596a))
* preserve personal skills and resumable evaluation evidence ([352b10b](https://github.com/eneekoruiz/helen/commit/352b10b44eb361078e1f83276a59bff63af5bbe0))
* resolve markdown linting errors (LICENSE heading, CODE_OF_CONDUCT URL format) ([f5e222e](https://github.com/eneekoruiz/helen/commit/f5e222eac433b148c88d86626161687547280b86))
* resolve MCP undefined arg validation, repair doctorFix pre-commit hook, eliminate DEP0190, and update documentation ([c005b4f](https://github.com/eneekoruiz/helen/commit/c005b4f2d4133c76f0fa5dcaf5cb492943b17b6a))
* second audit of the assistant, backups, Alexa, dates and CI ([2933a6c](https://github.com/eneekoruiz/helen/commit/2933a6cfb89405cbf5dc7eca071dae093d302dd4))
* second audit of the assistant, backups, Alexa, dates and CI ([#51](https://github.com/eneekoruiz/helen/issues/51)) ([2933a6c](https://github.com/eneekoruiz/helen/commit/2933a6cfb89405cbf5dc7eca071dae093d302dd4))
* **security:** upgrade Zod and preserve validation defaults ([64a8fc6](https://github.com/eneekoruiz/helen/commit/64a8fc68c730337c40e61cb0192549d109b99292))
* **skills:** shrink descriptions and update assertions ([cbae350](https://github.com/eneekoruiz/helen/commit/cbae350ba3d884dfcf67933d6785f38fafbfd715))
* **team:** avoid catalog rescans and await worker shutdown ([c453ebd](https://github.com/eneekoruiz/helen/commit/c453ebdafb26b02626c7373317f21339b793f60d))
* **team:** cancel Windows worker trees concurrently ([be927e4](https://github.com/eneekoruiz/helen/commit/be927e4ebc197f46459a169b82385886f1ec4af7))
* **test:** fallback to tsx runner in jsonOutput test when dist is not built ([172c6df](https://github.com/eneekoruiz/helen/commit/172c6dfb3886ab43bf9d8d1b7931be8ca6e59572))
* **testing:** add @testing-library/dom to testing module devDependencies ([06fbebd](https://github.com/eneekoruiz/helen/commit/06fbebdb3b559ea66f0cf99ff23c1b60e64f01b3))
* **web:** «apunta esto» with the photo of a receipt reaches his accounts ([003751c](https://github.com/eneekoruiz/helen/commit/003751c0722dc71bcf4f72b459a91e86f7fdeded))
* **web:** «esta tarde» is today, and his part of a shared expense is not a debt ([8375aff](https://github.com/eneekoruiz/helen/commit/8375aff8ba7a8eeba589ad1a2d2cf507c2ccbaf3))
* **web:** a full stop between what the computer says and what he can do ([10b7d5c](https://github.com/eneekoruiz/helen/commit/10b7d5ca205f0683a78e94ebb6c99675148293e9))
* **web:** a lesson needs a mistake that still happens, and what he wanted has to be in what was said that day ([253086d](https://github.com/eneekoruiz/helen/commit/253086d7665d6cf1bcb0d0066bf7c74266760980))
* **web:** cancel takes back queued messages and never lands on the wrong errand ([f9b3a6f](https://github.com/eneekoruiz/helen/commit/f9b3a6fa037ad4e67d124eb9c54c2bbec130de1c))
* **web:** his mail is read once for the state ([f83b145](https://github.com/eneekoruiz/helen/commit/f83b1458f92348a7374c0d481c7b4699a560a68d))
* **web:** his name is not written in the code, a demo with everything, and what an accessibility check found ([f6f8d4c](https://github.com/eneekoruiz/helen/commit/f6f8d4cb0ac8d9704fd65c5437eb1478f73ad568))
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
* **windows:** normalize line endings and path separators for prompt indexes, skills and guardrails ([1916852](https://github.com/eneekoruiz/helen/commit/1916852ff5c644f6f82bfff1bd6a2bb69f55a559))


### Performance Improvements

* **ci:** add path filters to prevent doc edits from running tests ([f2b3daf](https://github.com/eneekoruiz/helen/commit/f2b3daf09f4bb7ebc1a14d7ba575252484970998))
* **ci:** remove 10x macos and 2x windows runners to eliminate billing overage ([b0c0eb1](https://github.com/eneekoruiz/helen/commit/b0c0eb162342063bcadf6f8270006f70324b83b6))
* contestan primero los modelos que contestan, y no se relee la base de datos en cada mensaje ([7e94e33](https://github.com/eneekoruiz/helen/commit/7e94e335d6cfa2f1ad77226fbd151004c66a77b0))
* dejar dormir la base de datos cuando no hay nada que hacer ([7424fe9](https://github.com/eneekoruiz/helen/commit/7424fe98128120234e0e66d1fac34bc11d3f96a0))
* **hooks:** use fast diff-only test:changed in pre-push hook per Rule 13 ([f96135a](https://github.com/eneekoruiz/helen/commit/f96135af2e6dcd2ab3b1324e9c55ec48304f4e8d))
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
