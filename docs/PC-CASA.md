# PC de casa: uso completo sin Recordatorios

## Conectar (identidad propia de Helen)

```powershell
git pull; npm ci; npm run build; npm link
helen conectar --todo --nombre "PC de casa" --siempre
```

Pide el código de la web (Control → Ordenadores → Añadir) o el correo y la
contraseña con los que entras en la web: solo valen los del dueño de esa Helen.
La sesión que guarda el PC (`cloud-auth.json`, privado) la emite Helen y sigue
valiendo aunque Recordatorios no conteste. Sin preguntas, con código:
`helen conectar --todo --nombre "PC de casa" --siempre --si --codigo XXXX-XXXX`.

## Runner remoto (terminal y navegador, sin túnel)

No hay `runner/`, ni túnel HTTPS, ni variables `HELEN_RUNNER_*` en Vercel: el PC
llama fuera (`POST /api/pc`), recoge encargos y reporta. Con «Todo»:

- **Terminal**: herramienta `ordenador` con `hacer: terminal` y el comando en
  `valor`. **Siempre espera tu sí**, lo pida quien lo pida, y te enseña el comando
  entero, tal cual se va a ejecutar. Por eso no admite más de 700 letras ni
  caracteres que no se ven. Se ejecuta en el PC (PowerShell en Windows), 120 s
  máximo, salida recortada y sin secretos en el entorno. La salida llega como aviso.
- **Navegador**: `ordenador` con `hacer: abrir` y una URL https abre el
  navegador del PC. Captura con `hacer: captura` (a Telegram).

## Geovalla / presencia

La presencia la manda quien ve la ubicación: la geovalla del móvil avisa a Helen
con la herramienta MCP `senal` (`llego`/`salgo`, sitio `casa`) tras permanencia
real, nunca al cruzar el radio. Con eso Helen sabe si está en casa y aplica el
ritmo silencioso al PC (`ordenador ritmo`). El PC no necesita Home Assistant
para esto.

## Acuse del ritmo

Encargado no es aplicado. El PC lee de vuelta de Windows su máximo de procesador
(`powercfg /query`) tras aplicar un ritmo y en cada informe (`power.cpuMax`);
`ordenador ver` distingue `confirmado_a` de `esperando_acuse`, y si el acuse
dice otro ritmo o el encargo falla, Helen lo vuelve a encargar, una vez por
hora: hay portátiles en los que Windows no deja cambiarlo, y eso se avisa una
vez al día. Sin acuse (programa antiguo) se dice tal cual.

## IA locales

Claude Code, Codex, Antigravity y **OpenCode** (`opencode run` en el proyecto,
sin cola Orca). `helen conectar` avisa de cuál falta y cómo instalarla; las
sesiones las sigue Helen en cada informe del PC.

## Opcionales

- Syncthing: carpeta común `~/Helen/Compartido` entre ordenadores.
- Wake-on-LAN: otro ordenador en línea en la misma red despierta a este
  (`ordenador encender`); hace falta cable y activarlo en BIOS/driver.
- Telegram: capturas y archivos pedidos llegan a su chat privado.
