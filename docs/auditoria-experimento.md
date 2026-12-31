# Auditoría: genericizar Helen (no final, no fusionar sin auditoría)

Claude: esta rama es un experimento autorizado por Eneko. No es versión final
y no se fusiona hasta que la audites exigentemente y Eneko dé el sí.

## Qué pide Eneko

Helen pública, pero su configuración interna personal no explícita en el
código: flujo genérico y cambiable, para que cualquiera monte el suyo, sin
que parezca enfocado a su vida. Decisiones de visibilidad ya tomadas: rka y
revista públicos, portfolio-nayla público, helen pública genericizada.

## Hecho en esta rama

- `env.name`: sin `HELEN_USER_NAME` ya no saluda a una persona concreta.
- `env.ownerId`: sin `HELEN_OWNER_ID` es `owner`, no un nombre propio.
  **Riesgo a auditar**: instalaciones con datos bajo el id anterior deben
  poner `HELEN_OWNER_ID` con ese id o migrar; si no, datos huérfanos.
- Direcciones personales fuera de los valores por defecto:
  `recordatorios-delta.vercel.app`, `mi-coach-nutricional.vercel.app` y
  `eneko-ruiz.com` pasan a marcadores `example.com` configurables por
  `RECORDATORIOS_URL`, `NEXT_PUBLIC_RECORDATORIOS_URL`, `HELEN_URL` y
  `HELEN_RECORDATORIOS_URL`. **Riesgo**: producción debe tener esas variables
  puestas antes de fusionar, o apuntará a los marcadores.
- Textos de cara a invitados y formularios sin nombre propio; autoría por
  defecto de hechos e intercomunicador desde `env.name`.
- `docs/FLUJO-GENERICO.md`: qué se configura, dónde, y cómo montar tu flujo.
- `web/.env.example`: documentadas `HELEN_OWNER_ID` y
  `NEXT_PUBLIC_RECORDATORIOS_URL`.

## No hecho (importante)

- Quedan cientos de menciones al nombre en docs internas, comentarios y
  tests, y el actor interno sigue llamándose como la persona dueña en
  supervisor/sugerencias/profesor. Genericizar eso entero es otro bloque:
  decide si merece la pena o si basta con configuración y superficie pública.
- Tests no ejecutados en local por comprobación de riesgo al ejecutar código
  del clon; la CI de la PR es la prueba. Si CI no verde, no fusionar.
- Sin migración de datos para `ownerId`: propuesta en `FLUJO-GENERICO.md`,
  sin implementar.

## A auditar

1. ¿Aporta valor real frente a dejarlo como está, o rompe producción por
   variables no puestas? Lista exacta de variables a poner antes de fusionar.
2. ¿El cambio de `ownerId` por defecto es seguro con migración documentada,
   o debe quedarse el id histórico y solo documentarse?
3. Qué más genericizarías y en qué orden: actor interno, docs, tests,
   ejemplos, nombres de dispositivos y habitaciones por defecto.
4. Veredicto: fusionar, seguir probando, archivar o borrar, con criterio de
   cierre verificable.
