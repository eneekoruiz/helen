import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  cloudToken,
  readCloudAuth,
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
