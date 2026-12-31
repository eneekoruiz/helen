# Auditoría para Claude: flujo spec-driven

Rama/PR sin fusionar a propósito: esto se audita antes de que mande.

## Qué hay

- `src/assistant/specFlow.ts`: estados
  especificación → preguntas → plan → tareas → código → auditoría → cerrado,
  puertas entre estados, atajo de cambio pequeño con plano corto, historial,
  validación estructural, plantillas Markdown y `renderResumen`. Módulo puro.
- `tests/specFlow.test.ts`: puerta de código (sin spec, pregunta bloqueante,
  sin plan/tareas, atajo pequeño y su límite), transiciones (orden, saltos,
  retroceso desde auditoría, cierre con hallazgos), inmutabilidad, ids
  duplicados/desconocidos, plantillas y resumen.
- `docs/FLUJO-SPEC.md` y `templates/spec/*.md`.

## Preguntas y riesgos para auditar

1. **¿Quién declara el tamaño?** Si quien va a programar declara
   `tamano: "pequeno"`, la puerta se abre con tres frases. ¿Hace falta un
   criterio objetivo (archivos tocados, líneas, superficie pública) o la
   declaración de Eneko/Helen, no del ejecutor?
2. **La puerta no es barrera física.** Nada impide hoy escribir código sin
   consultar `puedeCodificar`. ¿Dónde se engancha: bucle del agente, MCP,
   hook de git, revisión de PR? Sin enganche, es documentación con tests.
3. **Persistencia**: el estado vive en memoria del llamante. ¿Archivo por
   tarea en el repo (`specs/<id>/…` con las plantillas), base de datos de
   HELEN, o descripción de la tarea en la PWA? Una cosa en un solo sitio.
4. **Relleno a posteriori**: ¿cómo se detecta una especificación escrita
   después del código para pasar la puerta? El historial con `at` ayuda solo
   si el reloj y el registro no los controla quien programa.
5. **Preguntas bloqueantes**: el atajo pequeño respeta las ya declaradas,
   pero nadie obliga a declararlas. ¿Debe el paso de preguntas ser
   obligatorio también en pequeño cuando hay una duda que cambia la acción?
6. **Auditoría**: veredicto y hallazgos los escribe quien audita; si es el
   mismo que programó, ¿qué vale? Pixel audita sus propios cambios por
   regla, pero conviene que la auditoría de cierre la firme otro rol.
7. **Criterios de aceptación** no se enlazan con tests: cerrar no comprueba
   que cada criterio tenga una prueba. ¿Enlazar criterio ↔ test por id?
8. ¿Encaja con Spec Kit de GitHub (`.specify/`, comandos `/speckit.*`) o se
   prefiere este módulo propio y ligero? Adoptar Spec Kit entero trae su
   ceremonia; esto implementa la regla de Eneko sin esa carga.

## Criterio de cierre sugerido

Fusionar solo cuando: (a) haya un enganche real que consulte la puerta antes
de programar en al menos un camino (agente o PR), (b) el tamaño del cambio no
lo autodeclare sin control quien programa, y (c) la suite entera pase en CI.
