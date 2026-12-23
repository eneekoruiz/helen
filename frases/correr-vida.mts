import fs from 'node:fs';
import { DemoStore } from '/home/claude/wt/ui/web/src/server/demo.ts';
import { createContext } from '/home/claude/wt/ui/web/src/server/context.ts';
import { runTool } from '/home/claude/wt/ui/web/src/server/tools/index.ts';
const file = process.argv[2] ?? '/tmp/prueba/vida-respuestas.json';
const now = new Date('2026-12-23T11:20:00+01:00');
for (const { frase, llamadas } of JSON.parse(fs.readFileSync(file, 'utf8'))) {
  if (!llamadas.length) continue;
  const store = new DemoStore(undefined, now, 'Europe/Madrid') as any;
  const ctx = createContext(store, { now, said: frase, live: true, timeZone: 'Europe/Madrid' });
  console.log(`· ${frase}`);
  for (const { name, args } of llamadas) {
    try {
      const { result, done, ask, cards } = (await runTool(name, args, ctx)) as any;
      console.log(`    ${name} ${JSON.stringify(args)}\n    → ${ask ? `PREGUNTA: ${ask.question} | ${String(ask.detail).replaceAll('\n', ' / ').slice(0, 220)}` : (done ?? JSON.stringify(result)).replaceAll('\u00a0', ' ').slice(0, 260)} ${JSON.stringify(cards ?? []).slice(0, 400)}`);
    } catch (error) { console.log('    ERROR', name, String(error).slice(0, 200)); }
  }
}
