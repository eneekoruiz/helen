# Coach: qué tenía y dónde está ahora

Inventario del repo `eneekoruiz/coach` (archivado) leído entero, con su historial: 161 commits del 26 de mayo al 23 de
noviembre de 2026. La versión completa es la anterior al commit `bf27d21`; en ese y el siguiente se vació para probar
un panel de Helen, que ya vive aquí. No se ha copiado su código: se han rehecho las ideas que faltaban.

## Ya estaba en Helen

| Coach | Helen |
|---|---|
| Hábitos positivos con meta, unidad y pasos; crearlos con una frase | Cuadernos con meta por día, semana o mes, y su fuerza ([CUADERNOS.md](CUADERNOS.md)) |
| Rutinas y tareas del día con avisos | Recordatorios, rutinas y avisos por lugar y hora |
| Ánimo del 1 al 5 con motivos, y peso y medidas | «Hoy estoy cansado», «peso 74»: van al diario de Recordatorios |
| Comidas por foto, texto o etiqueta; plan contra lo comido | Comida → Hoy y Cómo voy ([NUTRICION-Y-COACH.md](NUTRICION-Y-COACH.md)) |
| Dieta leída de una foto, días base, variaciones, plan semanal y pasarlo al calendario | Dieta por días y con opciones, varias con fecha, propuestas y menú en el calendario ([DIETA.md](DIETA.md)) |
| Agua con un toque, medidas caseras («un vaso», «un puñado») | Igual, y ajustables |
| Entrenos | Serie a serie, guiado, músculos, progresión y gráficas |
| Preguntas con repaso espaciado y niveles | Profesora ([PROFESORA.md](PROFESORA.md)) |
| Buenos días, cierre del día e informe semanal | Rutinas, repaso y reunión del equipo |
| Exportar los datos, funcionar sin conexión, voz | Igual |
| Recetas (4) y lista de prompts (105) | Las mismas, en `web/data/recipes.json` y `docs/prompts/` |

## Lo que faltaba y se ha traído

1. **Qué va con qué, con el cuerpo dentro.** El ánimo se cruza con el sueño, los pasos, el agua, la comida y el
   gimnasio; antes solo se comparaban los cuadernos entre sí.
2. **Dejar un hábito sin tener que marcar cada día.** Los días sin recaídas se cuentan solos, hay marcas (una semana,
   un mes…) y al recaer se apunta qué lo provocó.
3. **Por dónde empezar con las kcal** cuando nadie le ha dado una cifra.
4. **Guardar algo para que se lo pregunte otro día.**
5. **Guardar recetas dictadas o de una foto**, y poder quitarlas.

## Lo que se ha dejado fuera, y por qué

- **La «inercia» del 0 al 100 y el avatar que se pone triste.** Baja y riñe; Helen no riñe por comer ni por fallar.
- **Comidas buenas, regulares o malas, y «toxinas».** Lo mismo.
- **Escudos de racha.** La fuerza del hábito ya aguanta un mal día sin trucos.
- **Promesa cada mañana y revisión cada noche.** Dos preguntas diarias para algo que ahora se cuenta solo.
- **Kcal quemadas por deporte.** Salían de una tabla genérica, no de lo que hace él.
- **Tarjeta de logros para compartir, radiografía y diagnóstico.** Decoración.

## Antes de retirar el repo

El código no hace falta para nada de Helen, y en su historial no hay claves de verdad (solo ejemplos). Los datos que se apuntaran en Coach no están en el repo, sino en su base de
datos de Supabase: si se usó de verdad, hay que exportarlos primero (Coach → Perfil → Exportar historial).
