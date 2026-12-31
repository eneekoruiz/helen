import { describe, expect, it, vi } from "vitest";
import { PhilipsCloudClient, codeFromRedirect, loginUrl, pkce, shadowDesired } from "../src/assistant/philipsCloud";
import { applyPresence } from "../src/assistant/purifier";

describe("philips cloud", () => {
  it("pkce + login + redirect", () => {
    const { challenge } = pkce();
    expect(loginUrl("cid", challenge)).toContain("code_challenge=");
    expect(codeFromRedirect("com.philips.air://loginredirect?code=abc")).toBe("abc");
  });
  it("geovalla sueño/turbo con lectura de vuelta", async () => {
    let mode = "auto";
    const mqtt = { publish: vi.fn(async (_t: string, p: any) => {
        mode = p.state.desired.mode.toLowerCase(); }),
      requestShadow: vi.fn(async () => ({ power: true, mode, pm25: 5 })) };
    const c = new PhilipsCloudClient({ clientId: "x", thingName: "thing",
      tokens: { accessToken: "a", refreshToken: "r", expiresAt: Date.now() + 9e5 },
      saveTokens: async () => {} }, mqtt as any);
    expect((await applyPresence(c, true)).state?.mode).toBe("sleep");
    expect((await applyPresence(c, false)).state?.mode).toBe("turbo");
    expect(shadowDesired("turbo").state.desired.mode).toBe("Turbo");
  });
});
