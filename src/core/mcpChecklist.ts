import { markItem, PROJECT_TYPES, runChecklist } from "./checklist.js";
import { formatBrief } from "./checklistReport.js";
import type { McpToolHandler } from "./mcpTypes.js";

const CWD = {
  type: "string",
  description:
    "Project directory (must be inside the allowed roots of the server; defaults to the first root)",
};
const TYPE = {
  type: "string",
  enum: [...PROJECT_TYPES],
  description: "Project type; detected when omitted",
};

/** Mirrors `helen checklist`. It takes no URL: the server never fetches an address an agent chose. */
export const CHECKLIST_TOOLS: McpToolHandler[] = [
  {
    definition: {
      name: "helen_checklist",
      description:
        "What a project still lacks to be finished: done (with evidence), missing (with the fix) and to check by hand. Run it before saying a project is done.",
      inputSchema: {
        type: "object",
        properties: {
          cwd: CWD,
          type: TYPE,
          area: { type: "string", description: "Limit to one area" },
          requiredOnly: {
            type: "boolean",
            description: "Only obligatory points",
          },
          brief: {
            type: "boolean",
            description: "Return the ordered task for the open points",
          },
        },
      },
    },
    run: async (args, { cwd }) => {
      const report = await runChecklist(cwd, {
        type: args.type as string | undefined,
        area: args.area as string | undefined,
        requiredOnly: args.requiredOnly === true,
      });
      return args.brief === true ? { brief: formatBrief(report) } : report;
    },
  },
  {
    definition: {
      name: "helen_checklist_mark",
      description:
        "Record what you actually saw for a point no automatic check can decide. Expires when the files change.",
      inputSchema: {
        type: "object",
        properties: {
          cwd: CWD,
          type: TYPE,
          id: { type: "string", description: "Checklist point id" },
          proof: {
            type: "string",
            description: "Command or action, and the result you observed",
          },
        },
        required: ["id", "proof"],
      },
    },
    run: (args, { cwd }) =>
      markItem(cwd, String(args.id), String(args.proof), {
        type: args.type as string | undefined,
      }),
  },
];
