import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { JobDeps } from "../src/assistant/cloudLink.js";
import { AssistantConfigSchema, readConfig } from "../src/assistant/home.js";
import {
  createWhatsAppJob,
  DAILY_LIMIT,
  inbox,
  keepReply,
  messageId,
  ownerJid,
  pumpOutbox,
  sentLog,
  setWatch,
  startWhatsApp,
  type Transport,
} from "../src/assistant/whatsappOut.js";

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-wa-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const deps = (runAgentTasks = true): JobDeps => ({
  home,
  now: new Date(),
  log: () => undefined,
  config: AssistantConfigSchema.parse({
    owner: "Eneko",
    cloud: { url: "https://helen.example", runAgentTasks },
  }),
});
const job = (id: string) => ({
  id,
  kind: "whatsapp",
  to: "+34600111222",
  text: "¿Tienes hueco el jueves?",
  errand: "e1",
});
const sent: Array<[string, string]> = [];
const transport: Transport = {
  resolve: async (phone) => `${phone.slice(1)}@s.whatsapp.net`,
  send: async (jid, _text, id) => {
    sent.push([jid, id]);
  },
};

it("sends a job once with a stable id, also if asked again", async () => {
  sent.length = 0;
  const run = createWhatsAppJob({ running: () => true, waitMs: 3000 });
  const pending = run(job("j1"), deps());
  await pumpOutbox(home, transport);
  expect(await pending).toMatchObject({ ok: true });
  expect(await run(job("j1"), deps())).toMatchObject({ ok: true });
  await pumpOutbox(home, transport);
  expect(sent).toEqual([["34600111222@s.whatsapp.net", messageId("j1")]]);
});

it("says it was not sent when nobody picks it up, and nothing stays queued", async () => {
  const run = createWhatsAppJob({ running: () => true, waitMs: 1 });
  expect((await run(job("j2"), deps())).message).toContain("no se ha enviado");
  expect(fs.readdirSync(path.join(home, "whatsapp-outbox"))).toEqual([]);
  expect((await run(job("j3"), deps(false))).message).toContain("solo mirar");
});

it("never retries a send that failed half way, and stops at the daily limit", async () => {
  const run = createWhatsAppJob({ running: () => true, waitMs: 3000 });
  let calls = 0;
  const broken: Transport = {
    ...transport,
    send: async () => {
      calls += 1;
      throw new Error("cut");
    },
  };
  const first = run(job("a"), deps());
  await pumpOutbox(home, broken);
  expect((await first).message).toContain("antes de repetirlo");
  await pumpOutbox(home, broken);
  expect(calls).toBe(1);
  for (let i = 1; i <= DAILY_LIMIT; i += 1) {
    const next = run(job(`n${i}`), deps());
    await pumpOutbox(home, transport);
    await next;
  }
  expect(sentLog(home)[`n${DAILY_LIMIT}`]!.status).toBe("failed");
});

it("keeps only the replies of watched numbers", async () => {
  setWatch(home, ["+34600111222"]);
  const message = (jid: string, extra: object = {}) => ({
    key: { id: `${jid}-${JSON.stringify(extra)}`, remoteJid: jid, ...extra },
    message: { conversation: "Sí, a las 5" },
    messageTimestamp: 1_800_000_000,
  });
  expect(keepReply(home, message("34999999999@s.whatsapp.net"))).toBe(false);
  expect(keepReply(home, message("34600111222@g.us"))).toBe(false);
  // What Helen sent comes back through the same door: only what he writes from his phone is news.
  fs.writeFileSync(
    path.join(home, "whatsapp-sent.json"),
    JSON.stringify({ j9: { status: "sent", at: "2026-12-24T10:00:00Z" } }),
  );
  const mine = { fromMe: true, id: messageId("j9") };
  expect(keepReply(home, message("34600111222@s.whatsapp.net", mine))).toBe(
    false,
  );
  expect(
    keepReply(
      home,
      message("999@lid", { remoteJidAlt: "34600111222@s.whatsapp.net" }),
    ),
  ).toBe(true);
  const news = await inbox.pending(["+34600111222"], home);
  expect(news).toMatchObject([{ from: "+34600111222", text: "Sí, a las 5" }]);
  await inbox.reported([news[0]!.id], home);
  expect(await inbox.pending(["+34600111222"], home)).toEqual([]);
  keepReply(home, message("34600111222@s.whatsapp.net", { fromMe: true }));
  keepReply(home, {
    ...message("34600111222@s.whatsapp.net", { id: "voz" }),
    message: { audioMessage: { seconds: 42 } },
  });
  const both = await inbox.pending(["+34600111222"], home);
  expect(both.map(({ text, mine }) => [text, mine]).sort()).toEqual([
    ["(Audio de 0:42)", undefined],
    ["Sí, a las 5", true],
  ]);
});

it("pairs the first time and then runs behind", async () => {
  expect(ownerJid("+34 600 111 222")).toBe("34600111222@s.whatsapp.net");
  expect(() => ownerJid("600")).toThrow("prefijo");
  const started: string[] = [];
  await startWhatsApp(home, "+34600111222", {
    pair: async () => {
      const auth = path.join(home, "whatsapp-auth");
      fs.mkdirSync(auth, { recursive: true });
      fs.writeFileSync(path.join(auth, "creds.json"), '{"me":{"id":"x"}}');
      return 0;
    },
    background: (env) => started.push(env.WHATSAPP_OWNER_JID!),
  });
  expect(started).toEqual(["34600111222@s.whatsapp.net"]);
  expect(readConfig(home).privacy.showSensitiveOn).toContain("whatsapp");
});
