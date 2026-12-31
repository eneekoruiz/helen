// Philips AC0650/10: local CoAP may be cloud-only depending firmware.
// Geofence policy: home confirmed -> sleep; away confirmed -> turbo.
export type PurifierMode = "sleep" | "turbo" | "auto" | "gentle";
export interface PurifierState { power: boolean; mode: PurifierMode; pm25?: number; filterHours?: number }
export interface PurifierClient {
  status(): Promise<PurifierState>;
  setMode(mode: PurifierMode): Promise<PurifierState>; // must read back
}
export function modeForPresence(present: boolean | null): PurifierMode | null {
  if (present === null) return null; // unknown never acts
  return present ? "sleep" : "turbo";
}
export async function applyPresence(client: PurifierClient, present: boolean | null) {
  const mode = modeForPresence(present);
  if (!mode) return { acted: false, reason: "ubicación desconocida" };
  const before = await client.status();
  if (before.power && before.mode === mode) return { acted: false, reason: "ya estaba", state: before };
  const after = await client.setMode(mode);
  if (!after.power || after.mode !== mode) throw new Error(`sin confirmación: ${JSON.stringify(after)}`);
  return { acted: true, state: after };
}
