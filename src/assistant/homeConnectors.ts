/**
 * Generic home-connector registry: one declared model for every way HELEN can
 * reach a device, so policy (approval, read-back, timers, audit) is decided
 * once here instead of inside each adapter.
 *
 * A connector declares: provider, capabilities, transport (local/cloud),
 * whether that path is official, direction, and how it authenticates (only
 * the *name* of the env var or the linking flow — never a secret value).
 * A device has exactly one controlling connector (its owner); other
 * connectors may observe it, never command it. That is what stops two
 * adapters fighting over the same heater.
 *
 * This module connects nothing. Adapters are injected functions; the
 * registry plans an action, applies risk policy, runs the adapter, demands
 * read-back when the capability requires it, arms auto-off timers, and
 * writes an audit entry for every decision — including refusals.
 */

export type Transport = "local" | "cloud";
/** Who commands whom. Alexa needs all three kept apart (see examples). */
export type Direction =
  | "helen_controls_device" // HELEN -> device (Meross, Philips, lights)
  | "platform_calls_helen" // voice platform -> HELEN (Alexa Custom skill)
  | "helen_exposes_to_platform"; // HELEN publishes devices to a platform (Alexa Smart Home)
export type AuthKind = "none" | "oauth" | "account_linking" | "credentials_env";
export type ConnectorStatus = "declared" | "connected" | "model_unverified";
export type Risk = "low" | "medium" | "high" | "critical";
export type Approval = "none" | "confirm" | "always_ask" | "never_auto";

export interface Capability {
  id: string; // "power.on", "power.off", "mode.turbo", "filter.status", ...
  kind: "read" | "write";
  risk: Risk;
  approval: Approval;
  /** Write capabilities that change physical state should require read-back. */
  readBack: "required" | "optional" | "none";
  /** Minutes after which the device must be turned back off, if any. */
  autoOffMinutes?: number;
  /** Hard ceiling: a requested timer longer than this is clamped/refused. */
  maxOnMinutes?: number;
}

export interface Connector {
  id: string;
  provider: string;
  transport: Transport;
  /** False for reverse-engineered paths (e.g. the Meross app protocol). */
  official: boolean;
  direction: Direction;
  auth: AuthKind;
  /** Env var *name* holding credentials, when auth is credentials_env. */
  credentialEnv?: string;
  status: ConnectorStatus;
  capabilities: Capability[];
  notes?: string;
}

export interface Device {
  id: string;
  name: string;
  kind: "heater" | "light" | "purifier" | "plug" | "other";
  room?: string;
  /** The single controlling connector. Observers go in `observedBy`. */
  ownerConnectorId: string;
  observedBy?: string[];
  /** Exact model, once verified against the physical device. */
  model?: string;
}

export interface AuditEntry {
  at: string;
  actor: string;
  deviceId: string;
  capabilityId: string;
  outcome: "planned" | "refused" | "needs_approval" | "verified" | "unverified" | "failed";
  detail: string;
}

export interface Plan {
  allowed: boolean;
  needsApproval: boolean;
  reason: string;
  readBackRequired: boolean;
  autoOffAt?: string;
}

const SECRET_FIELD = /(password|passwd|secret|token|api[_-]?key|credential(?!Env))/i;

function assertNoSecrets(value: unknown, path = ""): void {
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD.test(k) && typeof v === "string" && v.length > 0)
        throw new Error(`Refusing to store a secret value at ${path}${k}: keep only the env var name.`);
      assertNoSecrets(v, `${path}${k}.`);
    }
  }
}

export class HomeConnectorRegistry {
  private connectors = new Map<string, Connector>();
  private devices = new Map<string, Device>();
  private timers = new Map<string, { deviceId: string; offAt: number }>();
  readonly audit: AuditEntry[] = [];

  constructor(private sink?: (entry: AuditEntry) => void) {}

  registerConnector(connector: Connector): void {
    assertNoSecrets(connector);
    if (connector.auth === "credentials_env" && !/^[A-Z_][A-Z0-9_]*$/.test(connector.credentialEnv ?? ""))
      throw new Error(`${connector.id}: credentials_env needs a valid env var name.`);
    if (this.connectors.has(connector.id)) throw new Error(`Duplicate connector: ${connector.id}`);
    this.connectors.set(connector.id, connector);
  }

  registerDevice(device: Device): void {
    const owner = this.connectors.get(device.ownerConnectorId);
    if (!owner) throw new Error(`${device.id}: unknown owner connector ${device.ownerConnectorId}`);
    if (owner.direction !== "helen_controls_device")
      throw new Error(
        `${device.id}: ${owner.id} is ${owner.direction} and cannot own/control a device.`,
      );
    const existing = this.devices.get(device.id);
    if (existing && existing.ownerConnectorId !== device.ownerConnectorId)
      throw new Error(
        `${device.id} already has a single owner (${existing.ownerConnectorId}); ` +
          `${device.ownerConnectorId} may observe it, not control it.`,
      );
    this.devices.set(device.id, device);
  }

  /** Decide policy for one action without touching any device. */
  plan(deviceId: string, capabilityId: string, opts: { approved?: boolean; autoOffMinutes?: number; now?: Date } = {}): Plan {
    const now = opts.now ?? new Date();
    const device = this.devices.get(deviceId);
    if (!device) return { allowed: false, needsApproval: false, reason: `Unknown device ${deviceId}`, readBackRequired: false };
    const connector = this.connectors.get(device.ownerConnectorId)!;
    const cap = connector.capabilities.find((c) => c.id === capabilityId);
    if (!cap)
      return { allowed: false, needsApproval: false, reason: `${connector.id} has no capability ${capabilityId}`, readBackRequired: false };
    if (connector.status === "model_unverified" || (device.kind === "purifier" && !device.model))
      return {
        allowed: false, needsApproval: false, readBackRequired: false,
        reason: `${device.name}: exact model not verified yet, so no capability is trusted. Verify the model first.`,
      };
    if (connector.status !== "connected")
      return { allowed: false, needsApproval: false, readBackRequired: false, reason: `${connector.id} is declared but not connected.` };
    if (cap.approval === "never_auto" && !opts.approved)
      return { allowed: false, needsApproval: true, reason: `${capabilityId} is never automatic; it needs an explicit yes.`, readBackRequired: cap.readBack === "required" };
    const needsApproval =
      !opts.approved && (cap.approval === "always_ask" || (cap.approval === "confirm" && cap.risk !== "low"));
    let autoOffAt: string | undefined;
    const minutes = opts.autoOffMinutes ?? cap.autoOffMinutes;
    if (cap.kind === "write" && minutes !== undefined) {
      const clamped = cap.maxOnMinutes ? Math.min(minutes, cap.maxOnMinutes) : minutes;
      autoOffAt = new Date(now.getTime() + clamped * 60_000).toISOString();
    }
    if (device.kind === "heater" && capabilityId === "power.on" && !autoOffAt)
      return { allowed: false, needsApproval, readBackRequired: true, reason: "A heater never turns on without an auto-off timer." };
    return {
      allowed: !needsApproval,
      needsApproval,
      reason: needsApproval ? `${capabilityId} (${cap.risk} risk) needs approval.` : "Within policy.",
      readBackRequired: cap.readBack === "required",
      autoOffAt,
    };
  }

  /**
   * Run one action through an injected adapter. Success is only "verified"
   * when read-back confirms the new state; without it the outcome is
   * "unverified" and must never be reported as done.
   */
  async execute(
    deviceId: string,
    capabilityId: string,
    adapter: () => Promise<void>,
    readBack?: () => Promise<boolean>,
    opts: { approved?: boolean; autoOffMinutes?: number; actor?: string; now?: Date } = {},
  ): Promise<AuditEntry> {
    const now = opts.now ?? new Date();
    const plan = this.plan(deviceId, capabilityId, opts);
    const base = { at: now.toISOString(), actor: opts.actor ?? "helen", deviceId, capabilityId };
    const record = (outcome: AuditEntry["outcome"], detail: string): AuditEntry => {
      const entry = { ...base, outcome, detail };
      this.audit.push(entry);
      this.sink?.(entry);
      return entry;
    };
    if (plan.needsApproval && !plan.allowed) return record("needs_approval", plan.reason);
    if (!plan.allowed) return record("refused", plan.reason);
    try {
      await adapter();
    } catch (err) {
      return record("failed", err instanceof Error ? err.message : String(err));
    }
    if (plan.autoOffAt) this.timers.set(deviceId, { deviceId, offAt: Date.parse(plan.autoOffAt) });
    if (capabilityId === "power.off") this.timers.delete(deviceId);
    if (plan.readBackRequired) {
      const ok = readBack ? await readBack().catch(() => false) : false;
      return ok
        ? record("verified", `Read-back confirmed. Auto-off: ${plan.autoOffAt ?? "none"}.`)
        : record("unverified", "Adapter ran but read-back did not confirm the state; do not report it as done.");
    }
    return record("verified", "No read-back required for this capability.");
  }

  /** Devices whose auto-off timer is due; the caller turns them off via execute(). */
  dueTimers(now: Date = new Date()): string[] {
    return [...this.timers.values()].filter((t) => t.offAt <= now.getTime()).map((t) => t.deviceId);
  }
  cancelTimer(deviceId: string): void {
    this.timers.delete(deviceId);
  }
  pendingTimer(deviceId: string): string | undefined {
    const t = this.timers.get(deviceId);
    return t ? new Date(t.offAt).toISOString() : undefined;
  }
}

/**
 * Worked examples, declared only — nothing here connects an account.
 * Statuses reflect what is known: Meross runs the heater today, Alexa's
 * three directions are separate, the Philips purifier's exact model is
 * still unverified, and lights would come through a local hub.
 */
export function exampleHomeRegistry(): HomeConnectorRegistry {
  const r = new HomeConnectorRegistry();
  r.registerConnector({
    id: "meross", provider: "Meross", transport: "cloud", official: false,
    direction: "helen_controls_device", auth: "credentials_env", credentialEnv: "HELEN_MEROSS_PASSWORD",
    status: "connected",
    notes: "Unofficial app protocol; no public Meross API. Rate-limit/logins are the known fragility.",
    capabilities: [
      // High risk, but turning it on with the mandatory auto-off timer is the
      // owner's standing instruction, so no per-use approval; the timer and
      // read-back are the safeguards, and both are enforced in plan/execute.
      { id: "power.on", kind: "write", risk: "high", approval: "none", readBack: "required", autoOffMinutes: 90, maxOnMinutes: 180 },
      { id: "power.off", kind: "write", risk: "low", approval: "none", readBack: "required" },
      { id: "power.status", kind: "read", risk: "low", approval: "none", readBack: "none" },
    ],
  });
  r.registerDevice({ id: "estufa", name: "Estufa", kind: "heater", ownerConnectorId: "meross" });

  // Alexa is three different directions, never one generic "Alexa connector":
  r.registerConnector({
    id: "alexa-custom", provider: "Amazon Alexa (Custom skill)", transport: "cloud", official: true,
    direction: "platform_calls_helen", auth: "none", status: "declared",
    notes: "Voice in: Echo asks HELEN. It cannot command devices by itself.",
    capabilities: [{ id: "voice.ask", kind: "read", risk: "low", approval: "none", readBack: "none" }],
  });
  r.registerConnector({
    id: "alexa-smart-home", provider: "Amazon Alexa (Smart Home)", transport: "cloud", official: true,
    direction: "helen_exposes_to_platform", auth: "account_linking", status: "declared",
    notes: "HELEN would publish devices so Alexa can command them. Needs account linking; not implemented.",
    capabilities: [{ id: "device.expose", kind: "write", risk: "medium", approval: "always_ask", readBack: "optional" }],
  });
  r.registerConnector({
    id: "alexa-devices", provider: "Amazon Alexa (Devices API)", transport: "cloud", official: true,
    direction: "helen_controls_device", auth: "oauth", status: "declared",
    notes: "No generic public API to command arbitrary Alexa-attached devices; declared to record that limit, not as a working path.",
    capabilities: [{ id: "power.on", kind: "write", risk: "medium", approval: "always_ask", readBack: "required" }],
  });

  r.registerConnector({
    id: "philips-purifier", provider: "Philips (app propia)", transport: "cloud", official: true,
    direction: "helen_controls_device", auth: "oauth", status: "model_unverified",
    notes: "Connected purifier with its own app: turbo mode and cleaning/filter alerts. Exact model still to verify — do not assume a non-Wi-Fi model or a smart plug (that is the heater).",
    capabilities: [
      { id: "mode.turbo", kind: "write", risk: "low", approval: "none", readBack: "required" },
      { id: "power.off", kind: "write", risk: "low", approval: "none", readBack: "required" },
      { id: "filter.status", kind: "read", risk: "low", approval: "none", readBack: "none" },
    ],
  });
  r.registerDevice({ id: "purificador", name: "Purificador Philips", kind: "purifier", ownerConnectorId: "philips-purifier" });

  r.registerConnector({
    id: "home-assistant", provider: "Home Assistant", transport: "local", official: true,
    direction: "helen_controls_device", auth: "credentials_env", credentialEnv: "HELEN_HOME_ASSISTANT_TOKEN",
    status: "declared",
    notes: "Local hub; HELEN keeps brain/policy, the hub keeps device protocols.",
    capabilities: [
      { id: "power.on", kind: "write", risk: "low", approval: "none", readBack: "required" },
      { id: "power.off", kind: "write", risk: "low", approval: "none", readBack: "required" },
      { id: "brightness.set", kind: "write", risk: "low", approval: "none", readBack: "optional" },
    ],
  });
  r.registerDevice({ id: "luz-salon", name: "Luz del salón", kind: "light", room: "salón", ownerConnectorId: "home-assistant" });
  return r;
}
