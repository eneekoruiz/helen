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
real, nunca al cruzar el radio. Con eso Helen sabe si está en casa. El PC no
necesita Home Assistant para esto.

## Apagado al llegar (Eneko, 2027-01-01, por ahora)

Al llegar a casa **de verdad** —geovalla precisa, la del purificador: 60 m
para confirmar dentro, 120 m de histéresis para confirmar fuera, y la
exactitud nunca ensancha la valla— el PC de casa se apaga, sustituyendo el
ritmo silencioso al llegar. Es consentimiento permanente de Eneko para esta
acción concreta (registrado en `web/src/server/pcCasa.ts`), así que no pide
un sí cada vez; un «apagar» manual sí lo sigue pidiendo. Al salir **no** se
enciende: Wake-on-LAN no consta verificado en este PC.

Salvaguardias: la banda del barrio, la ubicación desconocida o imprecisa y la
palabra sola de la señal sin coordenadas precisas no apagan nada; una sola
vez por llegada; si hay varios ordenadores y ninguno se llama «…casa…», no
se adivina cuál; si ya está desconectado no se encarga nada; si no deja
apagarlo («Todo» al conectar) consta y se avisa; con agentes o encargos en
curso no se corta el trabajo: avisa, consta como `esperando_trabajo` y se
apaga cuando quede libre si sigue en casa. Encargado no es apagado: se
verifica por desconexión (`ordenador ver`, `apagado_al_llegar`), y si sigue
en línea pasados 10 minutos se avisa una vez como `sin_verificar`. El ritmo
automático queda como red de seguridad si el apagado no puede ser.

## Acuse del ritmo

Encargado no es aplicado. El PC lee de vuelta de Windows su máximo de procesador
(`powercfg /query`) tras aplicar un ritmo y en cada informe (`power.cpuMax`);
`ordenador ver` distingue `confirmado_a` de `esperando_acuse`, y si el acuse
dice otro ritmo o el encargo falla, Helen lo vuelve a encargar, una vez por
hora: hay portátiles en los que Windows no deja cambiarlo, y eso se avisa una
vez al día. Sin acuse se dice tal cual, con la versión del programa que
habla el PC (`ordenador ver`): el acuse existe desde el PR #182
(2026-12-30), así que un PC que nunca lo manda o corre un programa anterior
a eso —sin actualizar/reiniciar tras el `git pull`— o no puede leerlo con
`powercfg /query` (no Windows, o Windows lo rechaza). Actualizar en el PC:
`git pull; npm ci; npm run build` y reiniciar el servicio
(`helen assistant service` dice cómo arranca; en marcha, `helen assistant
serve`). El apagado (`shutdown`) también lo ejecuta ese programa, con el
permiso «Todo».

## IA locales

Claude Code, Codex, Antigravity y **OpenCode** (`opencode run` en el proyecto,
sin cola Orca). `helen conectar` avisa de cuál falta y cómo instalarla; las
sesiones las sigue Helen en cada informe del PC.

## Opcionales

- Syncthing: carpeta común `~/Helen/Compartido` entre ordenadores.
- Wake-on-LAN: otro ordenador en línea en la misma red despierta a este
  (`ordenador encender`); hace falta cable y activarlo en BIOS/driver.
- Telegram: capturas y archivos pedidos llegan a su chat privado.
