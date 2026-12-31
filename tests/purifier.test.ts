import { describe, expect, it } from "vitest";
import { applyPresence, modeForPresence } from "../src/assistant/purifier";
describe("purifier geofence", () => {
  it("home sleep away turbo unknown nothing", () => {
    expect(modeForPresence(true)).toBe("sleep");
    expect(modeForPresence(false)).toBe("turbo");
    expect(modeForPresence(null)).toBeNull();
  });
  it("reads back", async () => {
    const c = { status: async () => ({power:true,mode:"auto" as const}), setMode: async (m:any) => ({power:true,mode:m}) };
    expect((await applyPresence(c,true)).acted).toBe(true);
  });
});
