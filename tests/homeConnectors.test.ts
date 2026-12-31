import { describe, expect, it } from "vitest";
import { exampleHomeRegistry, HomeConnectorRegistry } from "../src/assistant/homeConnectors.js";

const NOW = new Date("2026-12-31T15:00:00Z");

describe("single owner", () => {
  it("refuses a second controlling connector for the heater", () => {
    const r = exampleHomeRegistry();
    expect(() =>
      r.registerDevice({ id: "estufa", name: "Estufa", kind: "heater", ownerConnectorId: "home-assistant" }),
    ).toThrow(/single owner/);
  });
  it("refuses device ownership by a platform-calls-helen connector (Alexa Custom)", () => {
    const r = exampleHomeRegistry();
    expect(() =>
      r.registerDevice({ id: "x", name: "X", kind: "light", ownerConnectorId: "alexa-custom" }),
    ).toThrow(/cannot own/);
  });
});

describe("heater policy: timer + read-back", () => {
  it("plans power.on with the default 90-minute auto-off, clamped to the ceiling", () => {
    const r = exampleHomeRegistry();
    expect(r.plan("estufa", "power.on", { now: NOW }).autoOffAt).toBe("2026-12-31T16:30:00.000Z");
    expect(r.plan("estufa", "power.on", { now: NOW, autoOffMinutes: 999 }).autoOffAt).toBe("2026-12-31T18:00:00.000Z");
  });
  it("only reports verified when read-back confirms; arms and clears the timer", async () => {
    const r = exampleHomeRegistry();
    const bad = await r.execute("estufa", "power.on", async () => {}, async () => false, { now: NOW });
    expect(bad.outcome).toBe("unverified");
    const good = await r.execute("estufa", "power.on", async () => {}, async () => true, { now: NOW });
    expect(good.outcome).toBe("verified");
    expect(r.dueTimers(new Date("2026-12-31T16:31:00Z"))).toEqual(["estufa"]);
    await r.execute("estufa", "power.off", async () => {}, async () => true, { now: NOW });
    expect(r.pendingTimer("estufa")).toBeUndefined();
    expect(r.audit.map((a) => a.outcome)).toEqual(["unverified", "verified", "verified"]);
  });
});

describe("declared but not trusted paths", () => {
  it("blocks the Philips purifier until the exact model is verified", () => {
    const r = exampleHomeRegistry();
    const plan = r.plan("purificador", "mode.turbo", { now: NOW });
    expect(plan.allowed).toBe(false);
    expect(plan.reason).toMatch(/model not verified/);
  });
  it("blocks lights while Home Assistant is only declared, not connected", () => {
    const r = exampleHomeRegistry();
    expect(r.plan("luz-salon", "power.on", { now: NOW }).reason).toMatch(/not connected/);
  });
});

describe("approval by risk and secret hygiene", () => {
  it("requires approval for always_ask / never_auto capabilities", () => {
    const r = new HomeConnectorRegistry();
    r.registerConnector({
      id: "lock", provider: "Lock", transport: "local", official: true,
      direction: "helen_controls_device", auth: "none", status: "connected",
      capabilities: [{ id: "door.unlock", kind: "write", risk: "critical", approval: "never_auto", readBack: "required" }],
    });
    r.registerDevice({ id: "puerta", name: "Puerta", kind: "other", ownerConnectorId: "lock" });
    expect(r.plan("puerta", "door.unlock", { now: NOW }).needsApproval).toBe(true);
    expect(r.plan("puerta", "door.unlock", { now: NOW, approved: true }).allowed).toBe(true);
  });
  it("rejects secret values, keeping only env var names", () => {
    const r = new HomeConnectorRegistry();
    expect(() =>
      r.registerConnector({
        id: "bad", provider: "Bad", transport: "cloud", official: false,
        direction: "helen_controls_device", auth: "credentials_env", credentialEnv: "X_PASSWORD",
        status: "declared", capabilities: [],
        // @ts-expect-error deliberate secret value
        password: "hunter2",
      }),
    ).toThrow(/secret value/);
  });
});
