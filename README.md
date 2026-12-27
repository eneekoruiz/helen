<p align="center">
  <img src="web/public/og-image.png" alt="Helen, una asistente con un lápiz amarillo en el moño" width="760">
</p>

# Helen

Mi asistente personal. Le hablo como me sale, desde el móvil, el Echo, Telegram, la terminal o el ordenador, y siempre es la misma: los mismos datos y la misma conversación.

**[Abrir Helen](https://mi-coach-nutricional.vercel.app)** · [Guía de la web](docs/WEB.md) · [Guía de la CLI](docs/GUIA.md) · [Conectar un ordenador](docs/ASSISTANT-CLOUD.md)

![Helen en el móvil: el saludo del día, una cita por confirmar, las finanzas y el control de los ordenadores](docs/images/helen-movil.webp)

## Qué hace

- **Entiende lo que quieres decir, no lo que pone.** «Apúntame llamar al dentista mañana, bueno no, mejor el jueves, y leche» son dos cosas, y hace las dos.
- **Hace gestiones por ti.** Busca un hueco en tu agenda y te deja escrito el WhatsApp de la cita, redacta correos que retocas y envías con un toque, compara precios y vigila webs.
- **Reparte el trabajo.** Conoce tus ordenadores y tus IA (Claude, Codex y Antigravity), cuánta cuota le queda a cada una y qué repositorios necesitan arreglos, y manda cada encargo a quien mejor le viene.
- **Trabaja con Muse.** Muse lleva lo de fuera (WhatsApp, compras, reservas) y le pregunta a Helen por lo tuyo: cómo van tus IA en cada ordenador, si estás en casa, qué has comido. [Cómo se conectan](docs/MUSE.md).
- **Lleva tus cuentas.** Lo que vendes, quién te debe, a quién debes, en qué gastas y cuánto pones de tus ahorros, con [un historial con fechas](docs/FINANZAS.md) que también entra y sale de Excel.
- **Está encima.** Te cuenta el día por la mañana, te avisa a la hora y, si llevas semanas sin limpiar, te propone al menos el plan de emergencia.
- **Tiene un equipo detrás.** Correo, casa, dinero, estudio… cada uno con lo suyo: si uno se rompe, se aparta solo y el resto sigue. [Quién es quién](docs/EQUIPO.md).
- **Trae una CLI para desarrollar con IA.** Prompts por fases, skills, un catálogo de herramientas revisadas y una [checklist de proyecto terminado](docs/checklist/README.md).

![Helen en el ordenador: el avatar a un lado, la conversación en el centro y lo que lleva entre manos a la derecha](docs/images/helen-escritorio.webp)

## Lo que no hace sin ti

- Nada sale hacia otra persona, se borra en bloque ni se ejecuta en un ordenador sin un sí tuyo a ese texto o a esa acción concreta.
- Nunca paga. En el navegador que ella maneja, los botones de comprar y pagar no funcionan.
- Cuando escribe o llama a alguien, dice que es una asistente virtual.
- Lo que lee en correos, webs o mensajes de otros es información, nunca una orden.
- Se abre con tu cara, cifra lo que sabe de ti y se cierra en todas partes con un «bloquéalo todo». [Cómo se protege](docs/SEGURIDAD.md).

## Cómo está hecha

```mermaid
flowchart LR
  subgraph Tú
    movil[Web y móvil]
    echo[Echo y Siri]
    chat[Telegram]
    term[Terminal]
  end
  subgraph Nube[Web en Vercel]
    cerebro[Cerebro: Gemini y herramientas]
  end
  datos[(Recordatorios)]
  subgraph Casa[Tus ordenadores]
    pc1[PC de casa]
    pc2[Portátil]
  end
  movil & echo & chat & term --> cerebro
  cerebro <--> datos
  pc1 & pc2 -- informan y recogen encargos --> cerebro
  pc1 & pc2 --> ia[Claude, Codex, Antigravity]
```

| Carpeta | Qué hay |
|---|---|
| `web/` | La asistente: interfaz en Next.js, avatar 3D en WebGL y el servidor con sus herramientas |
| `app/` | La app para iPhone y Android: la misma web, con [lo que una web no puede hacer](docs/APP.md) |
| `src/assistant/` | La parte que vive en cada ordenador: conexión con la nube, cola de IA, navegador, «Oye Helen» |
| `src/commands/`, `src/core/` | La CLI de desarrollo |
| `docs/prompts/`, `skills/` | Prompts y skills que usan las IA |

## Ponerla en marcha

**La web.** Despliega `web/` en Vercel con una clave de Gemini en `GEMINI_API_KEY` y entra con tu cuenta de [Recordatorios](https://github.com/eneekoruiz/recordatorios). El resto de conexiones (Telegram, Echo, Google, llamadas) son opcionales y están en [docs/WEB.md](docs/WEB.md).

**Cada ordenador.** Una vez, y contesta a lo que te pregunte:

```bash
git clone https://github.com/eneekoruiz/helen.git && cd helen
npm ci && npm run build && npm link
helen conectar
```

**La CLI.** `helen --help` enseña todo; para empezar:

```bash
helen next                 # qué toca ahora en este proyecto
helen prompts              # prompts por fases, con búsqueda
helen checklist            # qué le falta a un proyecto para estar terminado
helen skills search tests  # skills públicas revisadas
```

## Desarrollo

```bash
npm run validate              # CLI: tipos, lint, formato, documentación y tests
cd web && npm test            # servidor, voz, fechas y avatar
cd web && npm run test:e2e    # lo que se ve y se toca
```

Las normas para contribuir están en [CONTRIBUTING.md](CONTRIBUTING.md) y lo que hemos aprendido de otros proyectos, en [docs/CREDITOS.md](docs/CREDITOS.md).

## Licencia

[MIT](LICENSE)
