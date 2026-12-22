import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sharedFolder } from "./pcFiles.js";

/**
 * The folder his computers share, over Syncthing's local API. Helen only ever touches one folder:
 * ~/Helen/Compartido. Nothing else of this computer is shared with anyone.
 */
export const SHARE_ID = "helen-compartido";
const DEVICE_ID = /^(?:[A-Z2-7]{7}-){7}[A-Z2-7]{7}$/;

export interface Syncthing {
  address: string;
  key: string;
}

/** Where Syncthing keeps its address and API key on each system. */
export function findSyncthing(
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): Syncthing | undefined {
  const files = [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Syncthing", "config.xml"),
    path.join(home, ".local", "state", "syncthing", "config.xml"),
    path.join(home, ".config", "syncthing", "config.xml"),
    path.join(home, "Library", "Application Support", "Syncthing/config.xml"),
  ];
  for (const file of files) {
    if (!file) continue;
    try {
      const gui = /<gui\b[\s\S]*?<\/gui>/.exec(
        fs.readFileSync(file, "utf8"),
      )?.[0];
      const key = gui && /<apikey>([^<]+)<\/apikey>/.exec(gui)?.[1];
      const address = gui && /<address>([^<]+)<\/address>/.exec(gui)?.[1];
      // The key is only ever sent to this same computer.
      const port =
        address && /^(?:127\.0\.0\.1|localhost):(\d+)$/.exec(address);
      if (key && port) return { address: `127.0.0.1:${port[1]}`, key };
    } catch {
      // Not installed here.
    }
  }
  return undefined;
}

async function rest(
  sync: Syncthing,
  method: string,
  endpoint: string,
  body?: unknown,
  fetcher: typeof fetch = fetch,
): Promise<any> {
  const response = await fetcher(`http://${sync.address}/rest/${endpoint}`, {
    method,
    headers: {
      "X-API-Key": sync.key,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Syncthing: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}

/**
 * Make sure the folder is shared, add the owner's other computers to it and return this one's id.
 */
export async function syncShare(
  sync: Syncthing,
  peers: Array<{ name: string; share: string }> = [],
  folder: string = sharedFolder(),
  fetcher?: typeof fetch,
): Promise<string> {
  const call = (method: string, endpoint: string, body?: unknown) =>
    rest(sync, method, endpoint, body, fetcher);
  const id = String((await call("GET", "system/status")).myID);
  fs.mkdirSync(folder, { recursive: true });
  const folders = (await call("GET", "config/folders")) as Array<{
    id: string;
    devices: Array<{ deviceID: string }>;
  }>;
  let shared = folders.find((item) => item.id === SHARE_ID);
  if (!shared) {
    shared = { id: SHARE_ID, devices: [{ deviceID: id }] };
    await call("POST", "config/folders", {
      ...shared,
      label: "Helen Compartido",
      path: folder,
    });
  }
  const others = peers.filter(
    (peer) => DEVICE_ID.test(peer.share) && peer.share !== id,
  );
  const missing = others.filter(
    (peer) => !shared.devices.some((item) => item.deviceID === peer.share),
  );
  if (!missing.length) return id;
  const known = (await call("GET", "config/devices")) as Array<{
    deviceID: string;
  }>;
  for (const peer of missing)
    if (!known.some((item) => item.deviceID === peer.share))
      await call("POST", "config/devices", {
        deviceID: peer.share,
        name: peer.name.slice(0, 40),
      });
  await call("PATCH", `config/folders/${SHARE_ID}`, {
    devices: [
      ...shared.devices,
      ...missing.map((peer) => ({ deviceID: peer.share })),
    ],
  });
  return id;
}

export const INSTALL_SYNCTHING = [
  "No encuentro Syncthing en este ordenador. Instálalo y ábrelo una vez:",
  "  winget install Syncthing.Syncthing",
  "  syncthing",
  "Después repite: helen assistant cloud share",
].join("\n");
