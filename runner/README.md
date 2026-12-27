# Runner de Helen (terminal + navegador con clics)

El proceso siempre encendido que Vercel no puede ser. Sin él, la terminal en
la nube y el navegador con clics son «próximamente» en Helen (el lector web
gratuito sí funciona sin runner). **Decisión de Eneko (2026-12-26): nada de pagar al mes. La vía por defecto
es su PC de casa encendido** (silencioso en casa, pleno fuera), con
`HELEN_SANDBOX_CODE=1` aprobado. Hasta dejarlo corriendo allí y poner las
variables en Vercel no está activo; un VPS queda como opción futura.

## Qué expone

- `POST /terminal` — un comando de la lista permitida (`echo date pwd ls cat
  head wc grep`, y `node`/`python3` solo con `HELEN_SANDBOX_CODE=1`), sin
  shell (`execFile`), cwd temporal nuevo en `/tmp`, entorno mínimo sin
  secretos, timeout 10 s, salida capada a 20 000 caracteres.
- `POST /browser` — `goto` / `click` / `texto` con Chromium real vía CDP,
  dominios públicos, sin credenciales de Eneko (selectores de contraseña
  rechazados). Sin Chromium en la máquina, responde «próximamente».
- `GET /health` — solo `{ok:true}`, sin información.
- Todo lo demás exige `Authorization: Bearer <HELEN_RUNNER_TOKEN>` y hay un
  límite de 60 peticiones/minuto.

## Coste: cero por defecto (PC de Eneko); VPS solo opción futura

Un VPS pequeño con 2 GB de RAM (Chromium lo agradece) suele rondar **4-8 €/mes**
en proveedores europeos baratos; con 1 GB puede bajar, pero el navegador irá
justo. Alternativas: el PC de casa encendido (gratis, pero tiene que estar
encendido) o niveles gratuitos de nube (existen, con límites y riesgo de que
desaparezcan; no se ha verificado ninguno para esto). El dominio/subdominio
para HTTPS puede ser uno que ya tengas; Caddy da el certificado gratis.

## Despliegue por defecto: PC de Eneko (gratis)

Lo hace AntiGravity en el PC con el prompt preparado: tarea programada
«Helen runner» al iniciar sesión, `HELEN_SANDBOX=runner`,
`HELEN_SANDBOX_CODE=1`, token generado localmente fuera del repo, túnel
HTTPS saliente gratuito (Cloudflare Tunnel o Tailscale Funnel) sin abrir
puertos, y Eneko pega él mismo `HELEN_RUNNER_URL`/`HELEN_RUNNER_TOKEN` en
Vercel desde el archivo local, sin pasar el token por ningún chat.

## Despliegue alternativo futuro: VPS (si un día quiere pagarlo)

```bash
# En el VPS, con Docker:
docker build -t helen-runner runner/
docker run -d --restart unless-stopped --name helen-runner \
  -p 127.0.0.1:8787:8787 \
  -e HELEN_RUNNER_TOKEN='<token largo y aleatorio, 32+ caracteres>' \
  helen-runner
```

HTTPS delante, por ejemplo Caddy:

```
runner.tudominio.example {
    reverse_proxy 127.0.0.1:8787
}
```

Sin Docker también vale: Node ≥ 22 y Chromium instalados, y
`HELEN_RUNNER_TOKEN=... node runner/server.mjs` detrás del mismo proxy.

En Vercel (proyecto de Helen, variables de servidor):

```
HELEN_RUNNER_URL=https://runner.tudominio.example
HELEN_RUNNER_TOKEN=<el mismo token>
```

No pongas `HELEN_SANDBOX=runner` en Vercel: la terminal no debe ejecutarse
en serverless; ese flag es solo para esta máquina (o el PC).

## Seguridad, sin maquillar

- Esto es contención a nivel de proceso, **no una máquina virtual**.
  `node`/`python3` con `HELEN_SANDBOX_CODE=1` pueden intentar salir a la red
  y leer lo que el usuario del runner pueda leer. Eneko lo aprobó activado en su PC (2026-12-26) dentro de la allowlist,
  timeout y entorno sin secretos; aun así el runner no debe tener acceso
  a secretos suyos y conviene reglas de salida (egress) en el cortafuegos.
- El navegador solo visita dominios públicos y nunca usa sus cuentas, pero
  Chromium resuelve DNS por su cuenta: los chequeos de host literal no paran
  todo truco de rebinding. Red aislada, sin servicios internos alcanzables.
- El token es la única llave: largo, aleatorio, solo en Vercel y en el
  runner, y rotarlo es cambiarlo en los dos sitios.
