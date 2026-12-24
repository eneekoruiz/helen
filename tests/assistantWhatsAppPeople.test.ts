import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  directory,
  isLight,
  keepPeople,
  keepWaiting,
  lookAtWaiting,
  overview,
  type Incoming,
} from "../src/assistant/whatsappPeople.js";

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-people-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const NOW = new Date("2026-12-24T10:00:00Z");
const LEIRE = "34600111222@s.whatsapp.net";
const seconds = (iso: string): number => Date.parse(iso) / 1000;
let next = 0;
const from = (
  iso: string,
  message: Incoming["message"],
  key: Incoming["key"] = {},
): Incoming => ({
  key: { id: `m${(next += 1)}`, remoteJid: LEIRE, ...key },
  messageTimestamp: seconds(iso),
  message,
});
const count = (...messages: Incoming[]): void =>
  keepWaiting(home, messages, "+34699999999", NOW);

describe("who he can write to", () => {
  it("keeps the name he gave them over the one they give themselves, and no group", () => {
    keepPeople(home, {
      contacts: [
        { id: LEIRE, name: "Leire" },
        { id: LEIRE, notify: "✨lei✨" },
        {
          id: "99@lid",
          phoneNumber: "34600333444@s.whatsapp.net",
          notify: "Javi",
        },
        { id: "123-456@g.us", name: "Cuadrilla" },
      ],
      chats: [
        {
          id: LEIRE,
          conversationTimestamp: seconds("2026-12-20T10:00:00Z"),
        },
        {
          id: "99@lid",
          pnJid: "34600333444@s.whatsapp.net",
          conversationTimestamp: { toString: () => "1798000000" },
        },
        { id: "123-456@g.us", conversationTimestamp: 1_798_000_001 },
      ],
    });
    expect(directory(home).people).toEqual([
      { phone: "+34600111222", name: "Leire", saved: true },
      { phone: "+34600333444", name: "Javi" },
    ]);
    expect(overview(home, NOW).recent).toEqual([
      { phone: "+34600333444", name: "Javi" },
      { phone: "+34600111222", name: "Leire" },
    ]);
  });
});

describe("who waits for an answer", () => {
  beforeEach(() => {
    keepPeople(home, { contacts: [{ id: LEIRE, name: "Leire" }] });
    lookAtWaiting(home, true);
  });

  it("counts the voice messages until he answers, and keeps no word of what is said", () => {
    count(
      from("2026-12-21T10:00:00Z", { audioMessage: { seconds: 95 } }),
      from("2026-12-21T10:02:00Z", { audioMessage: { seconds: 145 } }),
      from("2026-12-21T10:03:00Z", {
        conversation: "¿Vienes a la cena secreta?",
      }),
    );
    expect(overview(home, NOW).waiting).toMatchObject([
      {
        name: "Leire",
        audios: 2,
        seconds: 240,
        texts: 1,
        asks: true,
        since: "2026-12-21T10:00:00.000Z",
        due: "2026-12-22T10:00:00.000Z",
      },
    ]);
    for (const name of fs.readdirSync(home))
      expect(fs.readFileSync(path.join(home, name), "utf8")).not.toContain(
        "secreta",
      );
    count(
      from("2026-12-23T10:00:00Z", { conversation: "Sí" }, { fromMe: true }),
    );
    expect(overview(home, NOW).waiting).toEqual([]);
  });

  it("a goodbye, an ok or a reaction wait for nothing", () => {
    for (const said of [
      "ok",
      "Valeee, luego lo hago",
      "jajaja ok",
      "Buenas noches, que descanses 😘",
      "Bai, gero arte!",
      "👍",
    ])
      expect(isLight(said), said).toBe(true);
    for (const said of ["¿vale?", "Te he dejado las llaves en el buzón"])
      expect(isLight(said), said).toBe(false);
    count(
      from("2026-12-23T10:00:00Z", { conversation: "Vale, hablamos luego" }),
      from("2026-12-23T10:01:00Z", { reactionMessage: {} }),
      from("2026-12-23T10:02:00Z", { stickerMessage: {} }),
    );
    expect(overview(home, NOW).waiting).toEqual([]);
  });

  it("learns what he usually takes with each one and whom he does not answer", () => {
    for (const day of ["18", "19", "20"])
      count(
        from(`2026-12-${day}T10:00:00Z`, { conversation: "¿Qué tal?" }),
        from(
          `2026-12-${day}T12:00:00Z`,
          { conversation: "Bien" },
          { fromMe: true },
        ),
      );
    count(from("2026-12-24T08:00:00Z", { conversation: "¿Comemos?" }));
    // Two hours is his usual: three times that is a slip.
    expect(overview(home, NOW).waiting[0]!.due).toBe(
      "2026-12-24T14:00:00.000Z",
    );
    for (const later of ["2027-02-01", "2027-03-01"])
      keepWaiting(
        home,
        [from(`${later}T10:00:00Z`, { conversation: "¿Estás?" })],
        undefined,
        new Date(`${later}T11:00:00Z`),
      );
    expect(
      overview(home, new Date("2027-03-01T12:00:00Z")).waiting[0],
    ).toMatchObject({ seldom: true });
  });

  it("looks at nothing until he wants it, nor tells about strangers or groups", () => {
    count(
      from(
        "2026-12-23T10:00:00Z",
        { conversation: "¿Quieres un préstamo?" },
        { remoteJid: "34911111111@s.whatsapp.net" },
      ),
      from(
        "2026-12-23T10:00:00Z",
        { conversation: "¿Quién viene?" },
        { remoteJid: "1-2@g.us", participant: LEIRE },
      ),
    );
    expect(overview(home, NOW).waiting).toEqual([]);
    lookAtWaiting(home, false);
    count(from("2026-12-23T10:00:00Z", { conversation: "¿Estás?" }));
    lookAtWaiting(home, true);
    expect(overview(home, NOW).waiting).toEqual([]);
  });
});
