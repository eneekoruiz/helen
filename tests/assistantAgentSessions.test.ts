import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  answerPermission,
  describeTool,
  hasPermissionHook,
  pendingPermissions,
  permissionCommand,
  permissionHook,
  setPermissionHook,
} from "../src/assistant/agentPermissions.js";
import {
  describeSessions,
  lastQuestion,
  readAgentActivity,
  type AgentSession,
} from "../src/assistant/agentSessions.js";

const NOW = new Date("2026-12-23T18:00:00Z");
const ID = "00893aaf-19fa-41d2-8238-13269b9b3ca0";
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "helen-sessions-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

type Line = Record<string, unknown>;
const user = (content: unknown): Line => ({
  type: "user",
  cwd: "/home/eneko/helen",
  message: { role: "user", content },
});
const says = (text: string, stop = "end_turn"): Line => ({
  type: "assistant",
  message: { stop_reason: stop, content: [{ type: "text", text }] },
});
let calls = 0;
const uses = (name: string, input: object): Line => ({
  type: "assistant",
  message: {
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: `t${(calls += 1)}`, name, input }],
  },
});
const result = (text = "ok", id = `t${calls}`): Line =>
  user([{ type: "tool_result", tool_use_id: id, content: text }]);
const fails = (text: string): Line => ({
  ...says(text, "stop_sequence"),
  isApiErrorMessage: true,
  timestamp: "2026-12-23T17:50:00Z",
});

/** One conversation of Claude Code that stopped writing so many seconds ago. */
function claude(lines: Line[], quiet = 60): AgentSession {
  const dir = path.join(root, "claude", "-home-eneko-helen");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${ID}.jsonl`);
  fs.writeFileSync(
    file,
    [user("arregla la portada"), ...lines]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  );
  const at = NOW.getTime() / 1000 - quiet;
  fs.utimesSync(file, at, at);
  return read()[0]!;
}
const read = (): AgentSession[] =>
  readAgentActivity({
    now: NOW,
    sources: {
      claude: path.join(root, "claude"),
      codex: path.join(root, "codex"),
      antigravity: path.join(root, "nada"),
    },
  }).sessions;
const how = ({ state, why, ask, options, left }: AgentSession) => ({
  state,
  ...(why ? { why } : {}),
  ...(ask ? { ask } : {}),
  ...(options ? { options } : {}),
  ...(left ? { left } : {}),
});

it("tells a turn that finished from one that ends asking", () => {
  expect(how(claude([says("Hecho: la portada ya carga.")]))).toEqual({
    state: "waiting",
    why: "done",
  });
  expect(
    how(claude([says("He visto dos caminos.\n\n¿Cuál prefieres?\n- A\n- B")])),
  ).toEqual({ state: "waiting", why: "question", ask: "¿Cuál prefieres?" });
  expect(lastQuestion("¿Lo subo ya? Dímelo y sigo.")).toBe("¿Lo subo ya?");
  expect(lastQuestion("Should I push it?")).toBe("Should I push it?");
  expect(
    lastQuestion("¿Por qué fallaba? Porque faltaba un índice.\nYa está."),
  ).toBeUndefined();
});

it("reads a question with its options, and a plan that waits for his yes", () => {
  const question = {
    question: "¿Qué base de datos uso?",
    options: [{ label: "Postgres" }, { label: "SQLite" }],
  };
  expect(
    how(claude([uses("AskUserQuestion", { questions: [question] })], 4000)),
  ).toEqual({
    state: "waiting",
    why: "question",
    ask: "¿Qué base de datos uso?",
    options: ["Postgres", "SQLite"],
  });
  expect(
    claude([
      uses("AskUserQuestion", {
        questions: [question, { question: "¿Y el puerto?" }],
      }),
    ]).options,
  ).toBeUndefined();
  expect(claude([uses("ExitPlanMode", { plan: "1. Todo" })]).why).toBe(
    "question",
  );
});

it("knows when it stopped with things to do", () => {
  const todos = (...done: boolean[]) =>
    uses("TodoWrite", {
      todos: done.map((is, i) => ({
        content: `Paso ${i + 1}`,
        status: is ? "completed" : "pending",
      })),
    });
  expect(
    how(claude([todos(true, false, false), result(), says("Sigo luego.")])),
  ).toEqual({
    state: "waiting",
    why: "half",
    left: { done: 1, total: 3, next: "Paso 2" },
  });
  expect(claude([todos(true, true), result(), says("Listo.")]).why).toBe(
    "done",
  );
  // The numbers of the new list come in the results.
  const create = uses("TaskCreate", { subject: "Probar" });
  const made = result("Task #7 created successfully: Probar");
  expect(
    how(
      claude([
        create,
        made,
        uses("TaskUpdate", { taskId: "7", status: "in_progress" }),
        result(),
        says("Me paro aquí."),
      ]),
    ).left,
  ).toEqual({ done: 0, total: 1, next: "Probar" });
  // A list from something he asked before says nothing about this.
  expect(
    claude([todos(false), result(), user("otra cosa"), says("Hecho.")]).why,
  ).toBe("done");
  // Nothing written for a long time, and no end: the terminal was closed.
  const build = uses("Bash", { command: "npm run build" });
  expect(how(claude([build], 60))).toEqual({ state: "working" });
  expect(how(claude([build], 3600))).toEqual({ state: "stopped", why: "half" });
});

it("says what it has been on for a while, which may be a permission nobody has told about", () => {
  const build = uses("Bash", { command: "npm run build" });
  expect(claude([build], 60).doing).toBeUndefined();
  expect(claude([build], 200).doing).toBe("Ejecutar: npm run build");
  expect(claude([build, result()], 200).doing).toBeUndefined();
});

it("says why it was cut: his limit, an error or himself", () => {
  const back = Date.parse("2026-12-23T20:00:00Z");
  expect(
    claude([fails(`Claude AI usage limit reached|${back / 1000}`)]),
  ).toMatchObject({
    state: "stopped",
    why: "quota",
    resetsAt: "2026-12-23T20:00:00.000Z",
  });
  expect(claude([fails("You've hit your weekly limit")]).why).toBe("quota");
  expect(
    how(claude([fails("Invalid API key · Please run /login")])),
  ).toMatchObject({
    why: "failed",
    ask: "Invalid API key · Please run /login",
  });
  expect(how(claude([user("[Request interrupted by user]")]))).toEqual({
    state: "stopped",
    why: "stopped",
  });
});

it("a change of a file that does not happen is waiting for permission", () => {
  const edit = uses("Edit", { file_path: "web/a.ts" });
  expect(claude([edit], 5).state).toBe("working");
  expect(how(claude([edit], 60))).toEqual({
    state: "waiting",
    why: "permission",
    ask: "Cambiar web/a.ts",
  });
});

it("reads the same of Codex", () => {
  const codex = (lines: Array<[string, Line]>, quiet = 60) => {
    const dir = path.join(root, "codex", "2026", "12", "23");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `rollout-${ID}.jsonl`);
    fs.writeFileSync(
      file,
      (
        [
          ["session_meta", { id: ID, cwd: "/home/eneko/helen" }],
          ["event_msg", { type: "user_message", message: "arregla la CI" }],
          ...lines,
        ] as Array<[string, Line]>
      )
        .map(([type, payload]) => JSON.stringify({ type, payload }))
        .join("\n"),
    );
    const at = NOW.getTime() / 1000 - quiet;
    fs.utimesSync(file, at, at);
    return how(read()[0]!);
  };
  const plan = (...status: string[]): [string, Line] => [
    "response_item",
    {
      type: "function_call",
      call_id: "p",
      name: "update_plan",
      arguments: JSON.stringify({
        plan: status.map((one, i) => ({ step: `Paso ${i + 1}`, status: one })),
      }),
    },
  ];
  const ends = (last_agent_message: string): [string, Line] => [
    "event_msg",
    { type: "task_complete", last_agent_message },
  ];
  expect(codex([ends("CI en verde.")])).toEqual({
    state: "waiting",
    why: "done",
  });
  expect(codex([ends("¿Subo el cambio?")])).toMatchObject({
    why: "question",
    ask: "¿Subo el cambio?",
  });
  expect(codex([plan("completed", "pending"), ends("Lo dejo.")])).toEqual({
    state: "waiting",
    why: "half",
    left: { done: 1, total: 2, next: "Paso 2" },
  });
  expect(
    codex([
      [
        "response_item",
        {
          type: "function_call",
          call_id: "c",
          name: "shell",
          arguments: JSON.stringify({
            command: ["npm", "publish"],
            sandbox_permissions: "require_escalated",
          }),
        },
      ],
    ]),
  ).toEqual({
    state: "waiting",
    why: "permission",
    ask: "Ejecutar: npm publish",
  });
  expect(
    codex([
      ["event_msg", { type: "error", message: "You hit your usage limit." }],
    ]),
  ).toEqual({ state: "stopped", why: "quota" });
});

it("says it all in a sentence, and never a key", () => {
  const session = claude([says("¿Subo el cambio?")]);
  const { text, speech } = describeSessions(
    { sessions: [session], quotas: [] },
    { now: NOW, timezone: "Europe/Madrid", locale: "es-ES", lang: "es" },
  );
  expect(text).toContain("te pregunta");
  expect(text).toContain("¿Subo el cambio?");
  expect(speech).toBe(
    "0 trabajando, 1 esperándote, 0 terminadas y 0 a medias.",
  );
  const key = `ghp_${"a1B2".repeat(9)}`;
  expect(
    describeTool("Bash", { command: `curl -H 'token: ${key}' x` }),
  ).not.toContain(key);
});

// ---------------------------------------------------------------------------------------------- permissions

const request = {
  hook_event_name: "PermissionRequest",
  session_id: ID,
  tool_name: "Bash",
  tool_input: { command: "npm install" },
};
/** The hook with a clock that runs as fast as it is asked to; `during` happens each second. */
async function hook(
  input: object,
  during: (second: number) => void = () => undefined,
): Promise<{ out: string; seconds: number }> {
  let ms = NOW.getTime();
  const out = await permissionHook(root, input, {
    now: () => ms,
    sleep: async (step) => {
      ms += step;
      during((ms - NOW.getTime()) / 1000);
    },
  });
  return { out, seconds: (ms - NOW.getTime()) / 1000 };
}

it("leaves the question for the web and brings back his answer", async () => {
  for (const allow of [true, false]) {
    const { out } = await hook(request, (second) => {
      if (second !== 20) return;
      const [ask] = pendingPermissions(root, new Date(NOW.getTime() + 20_000));
      expect(ask).toMatchObject({ session: ID, what: "Ejecutar: npm install" });
      expect(answerPermission(root, ask!.id, allow, NOW)).toBe(true);
    });
    expect(JSON.parse(out).hookSpecificOutput).toMatchObject({
      hookEventName: "PermissionRequest",
      decision: { behavior: allow ? "allow" : "deny" },
    });
    expect(fs.readdirSync(path.join(root, "permissions"))).toEqual([]);
  }
  expect(answerPermission(root, "../../otra", true, NOW)).toBe(false);
});

it("steps aside when it is answered at the computer, and does not hold a helper for long", async () => {
  const transcript = path.join(root, "t.jsonl");
  const asked = uses("Bash", { command: "npm install" });
  fs.writeFileSync(transcript, JSON.stringify(asked));
  const { out, seconds } = await hook(
    { ...request, transcript_path: transcript },
    (second) => {
      if (second === 15)
        fs.appendFileSync(transcript, `\n${JSON.stringify(result())}`);
    },
  );
  expect([out, seconds]).toEqual(["", 20]);
  expect((await hook({ ...request, agent_id: "a" })).seconds).toBe(120);
  expect((await hook({ hook_event_name: "Stop" })).out).toBe("");
});

it("puts its hook in Claude Code and takes it away without touching the rest", () => {
  const settings = path.join(root, ".claude", "settings.json");
  const command = permissionCommand(
    "C:\\Program Files\\nodejs\\node.exe",
    "C:\\helen\\cli.js",
  );
  expect(command).toBe(
    '"C:/Program Files/nodejs/node.exe" "C:/helen/cli.js" assistant permiso',
  );
  expect(setPermissionHook(settings, command)).toBe(true);
  expect(hasPermissionHook(settings)).toBe(true);
  setPermissionHook(settings, null);
  expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toEqual({});

  const his = {
    model: "opus",
    hooks: {
      Stop: [{ hooks: [{ type: "command", command: "beep" }] }],
      PermissionRequest: [
        { matcher: "Bash", hooks: [{ type: "command", command: "mío" }] },
      ],
    },
  };
  fs.writeFileSync(settings, JSON.stringify(his));
  setPermissionHook(settings, command);
  setPermissionHook(settings, command);
  const { hooks } = JSON.parse(fs.readFileSync(settings, "utf8"));
  expect(hooks.PermissionRequest).toHaveLength(2);
  setPermissionHook(settings, null);
  expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toEqual(his);

  fs.writeFileSync(settings, "{ roto");
  expect(() => setPermissionHook(settings, command)).toThrow();
  expect(fs.readFileSync(settings, "utf8")).toBe("{ roto");
});
