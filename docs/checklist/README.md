# Checklist de proyecto terminado

`helen checklist [carpeta]` dice qué le falta a un proyecto para darlo por terminado. Los puntos están en [checklist.json](checklist.json), sacados de lo que piden los prompts.

Responde en tres grupos: **Falta** (con el arreglo), **Compruébalo tú** (con el cómo) y **Hecho** (con la prueba). Lo que no ha podido mirar nunca sale como hecho.

```bash
helen checklist                      # detecta el tipo de proyecto
helen checklist web --tipo app       # otra carpeta, tipo a mano
helen checklist --url https://…      # mira también la web publicada
helen checklist --area social --solo-obligatorio
helen checklist --marcar screens --prueba "Abrí las 3 pantallas a 390 y 1280px: sin cortes"
helen checklist --encargo            # encargo listo para Claude, Codex o Antigravity
helen checklist --exigir             # código 1 si falta algo obligatorio (para CI)
```

- **Tipos:** web, app, portfolio, cli, libreria, api, academico y datos.
- **GitHub:** con `gh` autenticado lee descripción, temas, web, imagen social, protección de rama, CI y alertas. Sin él, esos puntos quedan en «Compruébalo tú».
- **Social preview:** `og:image` de 1200×630 en el proyecto. La imagen del repositorio (1280×640, menos de 1 MB) se sube a mano en Settings → Social preview: la API no lo permite ([documentación](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)).
- **Marcas:** se guardan en `.helen/checklist.json` con fecha y commit, y caducan si cambian los archivos del punto (o cualquiera, si el punto no mira ninguno). Solo cierran lo que no se puede comprobar solo.
- **`--exigir`** falla por lo que falta. Lo obligatorio sin comprobar se avisa en la primera línea, pero no cambia el código de salida: las marcas son locales.
- **MCP:** `helen_checklist` y `helen_checklist_mark`. El servidor no abre direcciones; `--url` es solo de la terminal.

Para añadir un punto: una entrada en `checklist.json` y, si se puede comprobar sola, su función en `CHECKERS` (`src/core/checklist.ts`). Un test exige que coincidan.
