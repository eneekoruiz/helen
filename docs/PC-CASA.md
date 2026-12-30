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

- **Terminal**: en Control → Terminal escribes tú el comando y se ejecuta sin
  más preguntas. Si lo propone Helen, Muse u otra IA (herramienta `ordenador` con
  `hacer: terminal` y el comando en `valor`), **siempre espera tu sí** y te enseña
  el comando entero, tal cual se va a ejecutar: por eso ahí no admite más de 700
  letras, y en ningún sitio caracteres que no se ven.
  - Se ejecuta en el PC (PowerShell en Windows), sin secretos en el entorno. A los
    dos minutos lo para, con todo lo que haya puesto en marcha. Antes lo paras tú
    con la X.
  - Lo que contesta sale en la tarjeta de la conversación y en Control → Terminal,
    donde quedan los 30 últimos con quién lo pidió. Se guarda el final, 3.000
    letras, que es donde dice cómo ha ido. Quien lo pidió lo lee en su petición, y
    Helen con `hacer: salida`. Además te llega como aviso, menos lo que escribes en
    Control → Terminal, que ya lo estás viendo.
  - Un comando no se repite nunca. Si el PC se apaga a medias, Helen lo dice y
    espera a que vuelva para saber cómo acabó.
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
sin cola Orca). `helen conectar` avisa de cuál falta y cómo instalarla.

Las conversaciones de las tres primeras las sigue Helen en cada informe del PC.
De OpenCode solo sabe lo que ella le encarga y lo que contesta: no lee sus
conversaciones ni cuánta cuota le queda. Sus encargos van de uno en uno, 45
minutos como mucho, y se paran con la X.

## Opcionales

- Syncthing: carpeta común `~/Helen/Compartido` entre ordenadores.
- Wake-on-LAN: otro ordenador en línea en la misma red despierta a este
  (`ordenador encender`); hace falta cable y activarlo en BIOS/driver.
- Telegram: capturas y archivos pedidos llegan a su chat privado.
