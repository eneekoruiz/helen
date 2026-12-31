// Philips Air+ cloud (Versuni FUSION MQTT) for AC0650/10.
// No credentials in code/chat: OAuth tokens live only in Helen secure store,
// entered by Eneko in Ajustes -> Conexiones -> Philips Air+ (email + code or
// OAuth redirect pasted in that form, never in chat).
import { createHash, randomBytes } from "node:crypto";
import type { PurifierClient, PurifierMode, PurifierState } from "./purifier";

export const PHILIPS_API = "https://prod.eu-da.iot.versuni.com/api/da";
export const PHILIPS_MQTT_WSS = "wss://ats.prod.eu-da.iot.versuni.com/mqtt";
export const PHILIPS_REDIRECT = "com.philips.air://loginredirect";

export interface PhilipsTokens { accessToken: string; refreshToken: string; idToken?: string; expiresAt: number }
export interface PhilipsConfig {
  clientId: string; // from server env, not repo
  clientSecret?: string;
  thingName: string; // AWS IoT thing, discovered after login
  tokens: PhilipsTokens;
  saveTokens(t: PhilipsTokens): Promise<void>; // encrypted store
}
export function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}
export function loginUrl(clientId: string, challenge: string) {
  const q = new URLSearchParams({ response_type: "code", client_id: clientId,
    redirect_uri: PHILIPS_REDIRECT, code_challenge: challenge,
    code_challenge_method: "S256", scope: "openid profile email offline_access" });
  return `https://cdc.accounts.home.id/oidc/op/v1.0/authorize?${q}`;
}
export function codeFromRedirect(url: string): string {
  const code = new URL(url).searchParams.get("code");
  if (!code) throw new Error("redirect sin code");
  return code;
}
// AC0650/10 shadow properties (Air+ app protocol, community-verified models)
export const MODE_CODE: Record<PurifierMode, string> = {
  auto: "Auto", sleep: "Sleep", turbo: "Turbo", gentle: "Gentle" };
export function shadowDesired(mode: PurifierMode) {
  return { state: { desired: { power: true, mode: MODE_CODE[mode] } } };
}
export function parseShadow(reported: any): PurifierState {
  const mode = String(reported?.mode ?? "").toLowerCase() as PurifierMode;
  return { power: !!reported?.power, mode,
    pm25: reported?.pm25, filterHours: reported?.filterHours };
}
export interface MqttTransport {
  publish(topic: string, payload: unknown): Promise<void>;
  requestShadow(thingName: string): Promise<any>; // reported state, read-back
}
export class PhilipsCloudClient implements PurifierClient {
  constructor(private cfg: PhilipsConfig, private mqtt: MqttTransport,
              private fetchFn: typeof fetch = fetch) {}
  async refreshIfNeeded(now = Date.now()) {
    if (this.cfg.tokens.expiresAt - now > 60_000) return;
    const body = new URLSearchParams({ grant_type: "refresh_token",
      refresh_token: this.cfg.tokens.refreshToken, client_id: this.cfg.clientId,
      ...(this.cfg.clientSecret ? { client_secret: this.cfg.clientSecret } : {}) });
    const r = await this.fetchFn("https://cdc.accounts.home.id/oidc/op/v1.0/token",
      { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
    if (!r.ok) throw new Error(`Philips refresh ${r.status}: reconectar en Ajustes`);
    const j: any = await r.json();
    this.cfg.tokens = { accessToken: j.access_token,
      refreshToken: j.refresh_token ?? this.cfg.tokens.refreshToken,
      idToken: j.id_token, expiresAt: now + (j.expires_in ?? 3600) * 1000 };
    await this.cfg.saveTokens(this.cfg.tokens);
  }
  async devices() {
    await this.refreshIfNeeded();
    const r = await this.fetchFn(`${PHILIPS_API}/user/self/device`,
      { headers: { authorization: `Bearer ${this.cfg.tokens.accessToken}` } });
    if (!r.ok) throw new Error(`Philips devices ${r.status}`);
    return r.json();
  }
  async status(): Promise<PurifierState> {
    return parseShadow(await this.mqtt.requestShadow(this.cfg.thingName));
  }
  async setMode(mode: PurifierMode): Promise<PurifierState> {
    await this.refreshIfNeeded();
    await this.mqtt.publish(
      `$aws/things/${this.cfg.thingName}/shadow/update`, shadowDesired(mode));
    // Read back with bounded retries; never claim mode without confirmation.
    for (let i = 0; i < 10; i++) {
      const s = await this.status();
      if (s.power && s.mode === mode) return s;
      await new Promise(r => setTimeout(r, 1500));
    }
    throw new Error(`Philips no confirmó modo ${mode}`);
  }
}
export const CONNECTION_CARD = {
  title: "Conectar Philips Air+",
  where: "Helen -> Ajustes -> Conexiones -> Philips Air+",
  steps: ["Eneko introduce email de su cuenta Air+ en el formulario seguro",
    "Recibe código por email o abre login Philips y pega redirect en el formulario",
    "Helen guarda tokens cifrados, descubre el AC0650/10 y verifica estado",
    "Geovalla activa: casa sueño, fuera turbo, lectura de vuelta"],
  never: "Nunca contraseña, código ni tokens por chat o repo",
};
