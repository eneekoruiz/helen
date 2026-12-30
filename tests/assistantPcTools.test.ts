import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { AssistantConfigSchema } from "../src/assistant/home.js";
import { listenerArgs, oye } from "../src/assistant/oye.js";
import { prepareAntigravity } from "../src/assistant/pcAgy.js";
import {
  magicPacket,
  matchApp,
  readPower,
  runPcAction,
} from "../src/assistant/pcControl.js";
import { lanAddress, readBattery } from "../src/assistant/pcDevice.js";
import { isSecretFile } from "../src/assistant/pcFiles.js";
import { ciState, fetchRepos } from "../src/assistant/pcRepos.js";
import { SHARE_ID, syncShare } from "../src/assistant/pcShare.js";

const config = (control: string[]) =>
  AssistantConfigSchema.parse({
    owner: "Eneko",
    cloud: { url: "https://helen.example", control },
  });

it("wakes another computer with a magic packet, only when allowed", async () => {
  const sent: Array<[number, string]> = [];
  const send = async (packet: Buffer, address: string) => {
    sent.push([packet.length, address]);
  };
  const arg = "aa:bb:cc:dd:ee:ff 192.168.1.255";
  expect(
    await runPcAction("wake", arg, { config: config([]), send }),
  ).toMatchObject({ ok: false });
  expect(sent).toHaveLength(0);
  await runPcAction("wake", arg, { config: config(["wake"]), send });
  expect(sent).toEqual([
    [102, "192.168.1.255"],
    [102, "255.255.255.255"],
  ]);
  expect(magicPacket("aa-bb-cc-dd-ee-ff")[6]).toBe(0xaa);
});

it("never splices what it was told into a command", async () => {
  const calls: Array<{ args: string[]; env?: Record<string, string> }> = [];
  const later = (
    _file: string,
    args: string[],
    env?: Record<string, string>,
  ) => {
    calls.push({ args, env });
  };
  const text = "'; Remove-Item C:\\ -Recurse; '";
  await runPcAction("notify", text, {
    config: config(["notify"]),
    platform: "win32",
    later,
  });
  expect(calls[0]!.args.join(" ")).not.toContain("Remove-Item");
  expect(calls[0]!.env).toEqual({ HELEN_ARG: text });
  const bad = await runPcAction("open", "file:///C:/Windows", {
    config: config(["open"]),
    platform: "win32",
  });
  expect(bad.ok).toBe(false);
});

it("caps the processor in the three ways he has, and says so when Windows does not let it", async () => {
  const calls: string[] = [];
  const deps = {
    config: config(["power"]),
    platform: "win32" as const,
    exec: async (file: string, args: string[]) => {
      calls.push([file, ...args].join(" "));
      return { code: calls.length > 3 ? 1 : 0, stdout: "" };
    },
  };
  expect((await runPcAction("power", "rugir", deps)).ok).toBe(false);
  expect(calls).toHaveLength(0);
  const applied = await runPcAction("power", "equilibrado", deps);
  expect(applied.ok).toBe(true);
  expect(calls.slice(0, 3)).toEqual([
    "powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX 99",
    "powercfg.exe /setdcvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX 99",
    "powercfg.exe /setactive SCHEME_CURRENT",
  ]);
  // And it reads the pace back: the answer is the receipt, not the hope.
  expect(calls[3]).toContain("/query");
  expect((await runPcAction("power", "silencioso", deps)).ok).toBe(false);
});

it("reads the pace back from Windows, in hex, whatever the language", async () => {
  const out =
    "Minimum Possible Setting: 0x00000000\nMaximum Possible Setting: 0x00000064\nCurrent AC Power Setting Index: 0x00000032\nCurrent DC Power Setting Index: 0x00000032";
  expect(
    await readPower(async () => ({ code: 0, stdout: out }), "win32"),
  ).toEqual({ cpuMax: 50, mode: "silencioso" });
  expect(
    await readPower(async () => ({ code: 1, stdout: "" }), "win32"),
  ).toBeUndefined();
  expect(
    await readPower(async () => ({ code: 0, stdout: out }), "linux"),
  ).toBeUndefined();
});

it("picks the Start menu entry he means", () => {
  const apps = ["Spotify", "Visual Studio Code", "Visual Studio 2022"].map(
    (Name) => ({ Name, AppID: Name }),
  );
  expect(matchApp(apps, "spotify")!.Name).toBe("Spotify");
  expect(matchApp(apps, "visual studio c")!.Name).toBe("Visual Studio Code");
  expect(matchApp(apps, "code")!.Name).toBe("Visual Studio Code");
  expect(matchApp(apps, "photoshop")).toBeUndefined();
});

it("reads the battery and the network card", async () => {
  const exec = async () => ({
    code: 0,
    stdout: '{"EstimatedChargeRemaining":40,"BatteryStatus":1}',
  });
  expect(await readBattery(exec, "win32")).toEqual({
    percent: 40,
    charging: false,
  });
  const card = (address: string, mac: string) => ({
    family: "IPv4" as const,
    address,
    mac,
    netmask: "255.255.255.0",
    internal: false,
    cidr: null,
  });
  expect(
    lanAddress({
      "vEthernet (WSL)": [card("172.20.0.1", "00:15:5d:00:00:01")],
      "Wi-Fi": [card("192.168.1.20", "aa:bb:cc:dd:ee:ff")],
    }),
  ).toEqual({ mac: "aa:bb:cc:dd:ee:ff", broadcast: "192.168.1.255" });
});

it("treats keys and environment files as secrets", () => {
  for (const name of [".env", "prod.env", "id_rsa", "banco.kdbx", "claves.txt"])
    expect(isSecretFile(name)).toBe(true);
  expect(isSecretFile("memoria TFG.pdf")).toBe(false);
});

it("dates a failing main branch from the first failure of the streak", () => {
  const run = (conclusion: string, day: number) => ({
    workflow_id: 1,
    status: "completed",
    conclusion,
    created_at: `2026-11-0${day}`,
  });
  expect(
    ciState([run("failure", 5), run("failure", 4), run("success", 3)]),
  ).toEqual({ ci: "failing", since: "2026-11-04" });
  expect(ciState([])).toEqual({ ci: "none" });
});

it("says nothing about repositories without gh", async () => {
  const exec = async () => ({ code: 1, stdout: "" });
  expect(await fetchRepos([], new Date(), exec)).toBeUndefined();
});

it("shares only Helen's folder and adds the other computers to it", async () => {
  const me = Array(8).fill("AAAAAAA").join("-");
  const other = Array(8).fill("BBBBBBB").join("-");
  const calls: string[] = [];
  const fetcher = (async (url: unknown, init: RequestInit) => {
    const endpoint = String(url).split("/rest/")[1]!;
    calls.push(`${init.method} ${endpoint}`);
    const body =
      endpoint === "system/status"
        ? { myID: me }
        : init.method === "GET"
          ? []
          : {};
    return new Response(JSON.stringify(body));
  }) as typeof fetch;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "helen-share-"));
  await syncShare(
    { address: "127.0.0.1:8384", key: "k" },
    [
      { name: "PC", share: other },
      { name: "raro", share: "nope" },
    ],
    folder,
    fetcher,
  );
  expect(calls).toEqual([
    "GET system/status",
    "GET config/folders",
    "POST config/folders",
    "GET config/devices",
    "POST config/devices",
    `PATCH config/folders/${SHARE_ID}`,
  ]);
});

it("listens only on Windows and only for an https web", async () => {
  await expect(
    oye("install", { url: "https://helen.example", platform: "linux" }),
  ).rejects.toThrow("Windows");
  expect(() => listenerArgs("http://otra.example", 0.6)).toThrow("https");
  expect(listenerArgs("https://helen.example/x?y=1", 0.6)).toContain(
    "https://helen.example",
  );
  const calls: Array<Record<string, string> | undefined> = [];
  await oye("install", {
    url: "https://helen.example",
    platform: "win32",
    exec: async (_file, _args, env) => {
      calls.push(env);
      return { code: 0, stdout: "" };
    },
  });
  expect(calls[0]!.HELEN_ARG).toContain("-WindowStyle Hidden");
});

it("leaves an Antigravity request ready instead of pretending to launch it", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-agy-"));
  const message = await prepareAntigravity(
    home,
    "Revisa las dependencias",
    "C:\\repo",
    new Date("2026-11-10T08:00:00Z"),
    async () => ({ code: 0, stdout: "" }),
    "win32",
  );
  expect(message).toContain("portapapeles");
  const [file] = fs.readdirSync(path.join(home, "encargos"));
  expect(fs.readFileSync(path.join(home, "encargos", file!), "utf8")).toContain(
    "Revisa las dependencias",
  );
});
