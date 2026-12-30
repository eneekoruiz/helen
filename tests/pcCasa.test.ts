import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  clearCloudAuth,
  cloudToken,
  readCloudAuth,
  renewCloudAuth,
  saveCloudAuth,
} from "../src/assistant/cloudAuth.js";
import { cleanEnv, runTerminal } from "../src/assistant/pcTerminal.js";

describe("PC de casa sin Recordatorios", () => {
  it("guarda la sesión propia de Helen en privado y la lee por origen", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-pc-"));
    saveCloudAuth(home, {
      url: "https://helen.example",
      token: "helen-owner.x",
    });
    expect(readCloudAuth(home)?.token).toBe("helen-owner.x");
    expect(cloudToken(home, "https://helen.example")).toBe("helen-owner.x");
    expect(cloudToken(home, "https://otra.example")).toBeUndefined();
  });

  it("la sesión que vuelve con cada respuesta sustituye a la que se usó, y solo a esa", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-pc-"));
    const url = "https://helen.example";
    const now = () => cloudToken(home, url);
    // Entró con Recordatorios: Helen le da la suya y ya no depende de él.
    renewCloudAuth(home, url, "recordatorios", "otra-de-recordatorios");
    expect(now()).toBeUndefined();
    renewCloudAuth(home, url, "recordatorios", "helen-owner.1");
    expect(now()).toBe("helen-owner.1");
    renewCloudAuth(home, url, "helen-owner.1", "helen-owner.2");
    renewCloudAuth(home, url, "helen-owner.1", "helen-owner.3");
    renewCloudAuth(home, url, "helen-owner.2", null);
    expect(now()).toBe("helen-owner.2");
    clearCloudAuth(home);
    expect(now()).toBeUndefined();
  });

  const node = (code: string) =>
    process.platform === "win32"
      ? `& "${process.execPath}" -e '${code}'`
      : `"${process.execPath}" -e '${code}'`;

  it("la terminal devuelve los acentos enteros y el final de lo que dice, que es lo que importa", async () => {
    const out = await runTerminal(
      process.platform === "win32"
        ? "Write-Output 'ñandú: 3 €'"
        : "echo 'ñandú: 3 €'",
      undefined,
    );
    expect(out).toEqual({ ok: true, output: "ñandú: 3 €" });
    const long = await runTerminal(
      `${node("console.log(`x`.repeat(9000)); console.log(`linea uno\nfin á`)")}`,
      undefined,
    );
    expect(long.output).toHaveLength(3000);
    expect(long.output).toMatch(/^…x+\nlinea uno\nfin á$/);
  });

  it("un comando que no acaba se para, con todo lo que había puesto en marcha", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "helen-para-"));
    const alive = path.join(dir, "vivo");
    // Un programa que lanza otro, y el otro se queda con la salida abierta.
    fs.writeFileSync(
      path.join(dir, "hijo.cjs"),
      `setInterval(() => require("fs").writeFileSync(${JSON.stringify(alive)}, String(Date.now())), 50); console.log("en marcha");`,
    );
    fs.writeFileSync(
      path.join(dir, "padre.cjs"),
      `require("child_process").spawn(process.execPath, [${JSON.stringify(path.join(dir, "hijo.cjs"))}], { stdio: "inherit" }); setInterval(() => {}, 1000);`,
    );
    const run =
      process.platform === "win32"
        ? `& "${process.execPath}" padre.cjs`
        : `"${process.execPath}" padre.cjs`;
    const before = Date.now();
    const out = await runTerminal(run, dir, { limitMs: 4000 });
    expect(Date.now() - before).toBeLessThan(12_000);
    expect(out.ok).toBe(false);
    expect(out.output).toBe(
      "en marcha\nLo he parado: llevaba 1 min y no terminaba.",
    );
    const last = fs.readFileSync(alive, "utf8");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fs.readFileSync(alive, "utf8")).toBe(last);
    fs.rmSync(dir, { recursive: true, force: true });
  }, 20_000);

  it("la terminal no hereda secretos", async () => {
    expect(cleanEnv({ PATH: "/bin", HELEN_TOKEN: "x", MI_CLAVE: "y" })).toEqual(
      {
        PATH: "/bin",
        MI_CLAVE: "y",
      },
    );
    const out = await runTerminal("echo hola", undefined, {
      env: { HELEN_SECRET: "no" },
      terminalExec: async (command, _cwd, env) => ({
        code: 0,
        output: `${command} ${"HELEN_SECRET" in env}`,
      }),
    });
    expect(out).toEqual({ ok: true, output: "echo hola false" });
  });

  it("un encargo a OpenCode llega entero y nada de él se ejecuta", async () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "helen-bin-"));
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "helen-proyecto-"));
    // El de verdad lee lo que se le pide por la entrada cuando no se le da nada más.
    const program = path.join(bin, "opencode.mjs");
    fs.writeFileSync(
      program,
      "let t='';for await(const c of process.stdin)t+=c;console.log(JSON.stringify([process.argv.slice(2),t]));",
    );
    const put = (dir: string, script: string) =>
      process.platform === "win32"
        ? fs.writeFileSync(
            path.join(dir, "opencode.cmd"),
            `@"${process.execPath}" "${script}" %*\r\n`,
          )
        : fs.writeFileSync(
            path.join(dir, "opencode"),
            `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`,
            { mode: 0o755 },
          );
    put(bin, program);
    // Uno con el mismo nombre dentro del proyecto no es el de su ordenador.
    fs.writeFileSync(path.join(project, "otro.mjs"), "console.log('otro')");
    put(project, path.join(project, "otro.mjs"));
    const goal =
      'Arregla "esto" $(echo hola > coladura) `echo hola > coladura` & echo hola > coladura; ñandú\nsegunda línea %PATH%';
    const out = await runTerminal(
      "opencode run",
      project,
      {
        env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH },
      },
      goal,
    );
    expect(JSON.parse(out.output)).toEqual([["run"], goal]);
    expect(fs.existsSync(path.join(project, "coladura"))).toBe(false);
    for (const dir of [bin, project])
      fs.rmSync(dir, { recursive: true, force: true });
  });
});
