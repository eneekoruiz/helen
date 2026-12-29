import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cloudToken, readCloudAuth, saveCloudAuth } from "../src/assistant/cloudAuth.js";
import { cleanEnv, runTerminal } from "../src/assistant/pcTerminal.js";

describe("PC de casa sin Recordatorios", () => {
  it("guarda la sesión propia de Helen en privado y la lee por origen", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-pc-"));
    saveCloudAuth(home, { url: "https://helen.example", token: "helen-owner.x" });
    expect(readCloudAuth(home)?.token).toBe("helen-owner.x");
    expect(cloudToken(home, "https://helen.example")).toBe("helen-owner.x");
    expect(cloudToken(home, "https://otra.example")).toBeUndefined();
  });

  it("la terminal no hereda secretos", async () => {
    expect(cleanEnv({ PATH: "/bin", HELEN_TOKEN: "x", MI_CLAVE: "y" })).toEqual({
      PATH: "/bin",
      MI_CLAVE: "y",
    });
    const out = await runTerminal("echo hola", undefined, {
      env: { HELEN_SECRET: "no" },
      terminalExec: async (command, _cwd, env) => ({
        code: 0,
        output: `${command} ${"HELEN_SECRET" in env}`,
      }),
    });
    expect(out).toEqual({ ok: true, output: "echo hola false" });
  });
});
