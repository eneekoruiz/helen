# Nutricionista y coach (fase 4)

la nutricionista y el coach (coach) trabajan sobre el área Cuerpo, cada uno con su interruptor en
Control → Equipo, y la función entera se apaga en Control → Funciones («Nutricionista y coach»).
Apagado no escribe ni gasta IA y conserva lo que sabe.

## La regla que manda

Nutrición **intermedia**: el plan base de la persona real manda. la nutricionista y el coach **proponen** ajustes
(kcal, sustituciones, subir peso, una dieta propia, poner el menú en el calendario) y quedan como
propuestas hasta que Eneko dice que sí, en el chat o en Comida → Hoy. Lo que diga una persona real
manda solo en lo que haya dicho, con precedencia nutricionista real > madre > demás, guardando
autor y fecha.

**Límite de salud:** con enfermedad, medicación, alergias, lesiones o síntomas raros, Helen lo dice
claro y manda al médico; en esos casos no ajusta dieta ni entreno. Vigilar un alérgeno que él nombra
sí es su trabajo; cambiar el plan por una alergia, no.

## Dietas (9)

- Foto o PDF → se lee entera, el original queda en Drive `Helen/Dieta`, con autor, fecha de guardado,
  origen y marca explícita de **activa** (solo una; «Poner esta en marcha» en Comida → Mi dieta).
  Botones **Ver el original** y **Abrir en Drive**.
- Una cantidad ilegible no se inventa: queda en «no se lee» y se le pregunta.
- Dieta propia de la nutricionista: se escribe en su carpeta de Drive (`Helen/Dieta`, crea y edita libremente;
  borrar o tocar fuera pregunta) y se propone; no sustituye el plan base sin su sí.

## Comer (39, 60, 76, 96, 98, 99, 101)

- **Foto del plato (101):** desglose parte a parte, pregunta por aceite/salsas si no se ven,
  confirmación previa antes de guardar, estimación marcada como tal con su rango, recálculo del día
  al confirmar, platos habituales (el mismo confirmado tres veces) y también por texto o voz.
- **Etiqueta (39):** cifras por 100 g leídas de la foto × gramos que come, calculado en código.
- **Carta (76):** foto de la carta → recomendación según lo que le queda hoy, con alérgenos.
- **Alérgenos (60):** los que él pide vigilar se comprueban en dieta, receta, comida y carta, con
  aviso. Catálogo propio de los 14 de la etiqueta europea y sus nombres escondidos.
- **Equivalencias caseras (96):** junto a los gramos, cucharadas/puñados/vasos, ajustables
  («mi cucharada son 20 g»).
- **Sustituciones (98):** equivalencia verificada por cálculo (kcal y proteína), propuesta antes de
  tocar el plan; sin cifras no se dice equivalente.
- **Calorías según evolución (39):** con dos semanas de peso y diez días completos comiendo cerca
  del plan, si el peso se mueve contra su objetivo propone un paso pequeño con sus razones. Nunca
  se aplica sola.
- **Por dónde empezar sin dieta:** si nadie le ha puesto kcal, se calculan con lo que mide, pesa, su
  edad, sexo y lo que se mueve (ecuación de Mifflin-St Jeor): un 15 % menos si quiere perder, un 10 %
  más si quiere ganar, nunca por debajo del gasto en reposo. Queda como propuesta; con su sí pasa a
  ser «Mi punto de partida». Menores de 18, o alguien delgado que quiere perder, al médico.
- **Pantalla (99):** Comida → Hoy con estados según plan/cambiada/saltada, agua, último peso,
  propuestas, habituales y chat con fotos (plato, etiqueta, carta); Mi dieta con autor/activa/
  original/alérgenos; Recetas con las guardadas; Entreno con el guiado.

## Recetas y menú (40, 41)

- **Guardar desde enlace (40):** importador propio desde cero — lee los datos estructurados
  schema.org/Recipe que la página publica y, si no los hay, título y listas. Sin código de
  Mealie/NutriTrace (AGPL): rehacer, no copiar. Solo enlaces que pasa él.
- **Dictadas o de foto:** «guarda esta receta: lentejas, chorizo…» o una foto. La del mismo nombre
  sustituye a la anterior, y se quitan en Comida → Recetas o por voz.
- **Menú semanal en el calendario (41):** una entrada por comida de la semana en su calendario
  (Google si está conectado; si no, Recordatorios). Repetirlo sustituye la misma semana, no duplica.

## Entreno (35–38, 57–59, 70)

- **Progresión (35):** dos sesiones llenando series arriba del rango → propuesta de +2,5 kg
  (+5 en básicos pesados) o una repetición más a peso corporal. Confirmación previa siempre.
  El peso corporal llega del reloj/móvil o de su palabra y va al diario de Recordatorios.
- **Guiado (36):** ejercicio a ejercicio con series, kilos de la última vez y descansos contados,
  en Comida → Entreno.
- **Sin conexión (70):** el guiado corre con el estado ya en el móvil; cada serie, el agua, los
  estados de comida y las propuestas se encolan (outbox) y salen solos al volver la conexión.
- **Máquina ocupada (57):** alternativa del mismo músculo, la de su rutina primero; también a mitad
  del guiado, con un toque.
- **Mapa de músculos (58):** catálogo propio ejercicio → músculos; recuperado / en recuperación /
  olvidado (>10 días) y series de la semana, desde sus propias series.
- **Fotos de progreso y técnica (37):** fotos privadas en Drive `Helen/Progreso`, solo la referencia
  se guarda, nunca se comparten; comparación por fechas y peso. Dudas de técnica con la guía del
  catálogo y foto/vídeo si lo manda; con dolor, al médico.
- **Reloj y móvil (38):** la ingesta `/api/aqui` acepta, además de pasos/minutos/entrenos, sueño,
  frecuencia cardiaca y en reposo, peso y fuente. **Bloqueo de dispositivo:** que el reloj/móvil
  los mande depende de su atajo o app (Health Connect / HealthKit); el servidor ya los admite,
  guarda y usa, pero no puede leer el reloj directamente.
- **Deuda de sueño (59):** contra las horas que él quiere dormir, solo noches contadas; una noche
  sin dato no es una noche sin dormir.

## Datos

Todo vive en el documento oculto `cuerpo` de Recordatorios (alérgenos, propuestas, recetas
guardadas, fotos de progreso, habituales, agua, guiado, preferencias, menú sincronizado), incluido
en copia y exportación. La salud del reloj sigue en `spots`; el peso, además, en el diario.
