# Auditoría pedida — registro genérico de conectores de casa

Rama de experimento, **no fusionar sin auditoría**. Ninguna cuenta conectada.

## Qué se añadió

- `src/assistant/homeConnectors.ts`: registro genérico (proveedor, capacidades,
  vía local/nube, oficial/no oficial, dirección, auth sin secretos, estado),
  dueño único por aparato, aprobación por riesgo, lectura de vuelta obligatoria
  donde se declara, temporizadores de apagado y auditoría de cada decisión.
  Ejemplos declarados: Meross/estufa, Alexa en tres direcciones, purificador
  Philips con modelo por verificar, luces por Home Assistant local.
- `tests/homeConnectors.test.ts`: 8 tests (dueño único, Alexa Custom no manda
  aparatos, temporizador 90 min con techo, `unverified` sin lectura de vuelta,
  purificador bloqueado sin modelo, declarado ≠ conectado, `never_auto`,
  rechazo de secretos). Verificados en local: 8/8 y `tsc --strict` limpio
  sobre el módulo. La CI de la PR es la prueba de la suite entera.
- `docs/CONECTORES-CASA.md`: diseño y qué falta para producción.

## Preguntas para quien audite

1. ¿La política de la estufa (riesgo alto, sin aprobación por uso, con
   temporizador y lectura de vuelta obligatorios) es la correcta, o encender
   debería pedir confirmación cuando no lo pide la persona en el momento
   (p. ej. una automatización)?
2. ¿`unverified` debería reintentar la lectura de vuelta unas veces antes de
   rendirse, y con qué espera, según el adaptador?
3. ¿La auditoría en memoria + sink basta como contrato, o el registro debería
   exigir persistencia antes de aceptar un conector `connected`?
4. ¿El bloqueo del purificador por modelo sin verificar debería aplicar a
   cualquier aparato con `model` vacío, no solo a purificadores?
5. Al conectar Meross de verdad a este registro, ¿qué parte de la política
   actual de `web/src/server/meross.ts` / `hogar.ts` se duplica y cuál manda?

## Riesgos conocidos

- Es un modelo declarado, no una integración: ningún adaptador real pasa aún
  por aquí, así que la política de producción sigue siendo la de cada módulo.
- Los temporizadores viven en memoria: si el proceso cae, `dueTimers()` no
  recuerda nada. Producción necesita persistencia y un latido que los ejecute.
- La vía Meross es no oficial: el registro lo declara, pero no lo hace estable.
