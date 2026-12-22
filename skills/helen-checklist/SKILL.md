---
name: helen-checklist
description: Use before saying a project is finished, before publishing, releasing or handing it in, and when the user asks what is left, for a final review, the GitHub page or the social preview. Runs `helen checklist`, closes what is open with evidence and repeats until nothing obligatory remains.
metadata:
  version: 2.1.0
---

# HELEN Checklist

A project is finished when `helen checklist --exigir` passes and no obligatory point is left unchecked. Your opinion that it looks fine is not evidence.

## Execution contract

- Preserve intent, exclusions and authorization. Audit-only stays read-only. Reuse context; ask only for essential unknowns.
- Define observable acceptance, baseline and verification before edits. Verify domain outcomes, compatibility and reproducible CI commands; report unavailable checks and residual risks.
- Inspect → act → verify → run one focused discovery pass for high-impact edge cases, security or correctness within authorized scope. Once criteria pass, synthesize results and report optional further recommendations rather than looping indefinitely. Change failing hypotheses; respect cancellation and resource limits.
- Choose the cheapest available capable model when selectable; escalate only on evidenced failure or capability limits. Keep the current agent when a handoff costs more; do not pretend to switch unavailable models.
- Use one agent unless specialist expertise or smaller independent contexts justify delegation overhead; when justified, assign exclusive ownership, integrate and verify. Reuse evidence, batch reads, avoid polling and duplicate output. Write concise English instructions; answer in the user's language. Measure tokens/cost; never claim fixed savings or perfection.

## Loop

1. `helen checklist --encargo` (MCP: `helen_checklist` with `brief: true`). Add `--url <address>` for a published site and `--tipo` if the detected type is wrong.
2. Take the open points in that order. Use the prompt each one names (`helen prompts show <id>`).
3. Prove each one: the automatic check turns green, or you record what you actually ran or opened with `helen checklist --marcar <id> --prueba "<action and result>"` (MCP: `helen_checklist_mark`).
4. Run the checklist again. Repeat until nothing obligatory is missing or unchecked.
5. Report one line per point: done with its proof, pending with the reason, or not applicable.

## Rules

- Never mark a point you did not look at. A proof expires when its files change.
- Owner decisions (licence, GitHub settings, social preview upload, real content) are asked for, not invented. Report them as pending.
- Publishing, deploying, deleting or paying needs an explicit yes. An audit request stays read-only: report, do not fix or mark.

## Delegation

Use one agent for small cohesive tasks. Hand an open point to another only when its expertise or smaller context outweighs the transfer and verification.
