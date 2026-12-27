# Motor proactivo y herramientas reutilizables

Inspirado en asistentes proactivos que siguen varias tareas a la vez según el
contexto y en convertir tareas recurrentes en herramientas reutilizables.
Implementación propia, sin copiar código ajeno.

## Motor proactivo (`web/src/lib/proactivo.ts`)

- Varias tareas en curso a la vez, cada una con estado: en curso, esperando
  contexto, esperando su sí, delegada a Helen de Muse, hecha o parada.
- Decisión por contexto en cada tick: hora y franja, presencia casa/fuera,
  calendario ocupado, cuota libre, modo tranquilo e interruptor de iniciativa.
- Solo leer y preparar actúan por iniciativa propia. Gastar, enviar, borrar y
  publicar piden siempre el sí de Eneko de ese momento.
- Lo conectado lo hace Helen de Muse (cola de Helen); lo local, su Helen.
  Lo que cambia el plan pasa antes por contraste entre las dos.
- Cada decisión queda auditada y se cuenta en una línea, visible en
  Control → Actividad → Motor proactivo.

Límites honestos: la presencia llega como «desconocida» hasta conectar la
geolocalización del móvil, y el calendario/cuota se enchufan cuando esas
señales estén disponibles en el tick; la decisión ya las respeta.

## Herramientas reutilizables

- Cada tarea hecha se registra por firma (tema sin números). A la tercera
  repetición se convierte en herramienta con plantilla parametrizada
  (`{valor1}`…), prueba en seco, versión e interruptor propio.
- Después se reutiliza en vez de rehacerla; el catálogo vive en
  Control → Actividad → Herramientas reutilizables, con veces vista/reutilizada.
- Una plantilla nueva sube versión solo si pasa la prueba; si falta un
  parámetro al rellenarla, no se inventa: devuelve nada y se pregunta.
