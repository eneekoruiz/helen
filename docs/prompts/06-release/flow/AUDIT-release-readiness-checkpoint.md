---
action: AUDIT
phase: 06-release
summary: Final release gate: verification, honest docs and claims, no secrets, resolved or accepted findings. PASS, PASS WITH CAVEATS or FAIL.
modifies_code: false
aliases:
  - plan-release-checklist
---

# Release Readiness Checkpoint

## Goal

Decide, as the accountable release owner, whether the project can honestly be marked finished, released, delivered or presented right now.

## Use when

- Right before tagging a release, delivering, publishing or archiving.

## Requirements

1. Run `helen checklist` (add `--url <address>` for a published site). Every obligatory point must be done, with evidence, or the release does not pass.
2. Close each obligatory "Compruébalo tú" point yourself and record it with `--marcar`; if you cannot, it stays a blocker.
3. Run `helen check` on the exact code being released, from a reasonably clean setup.
4. Exercise the main user flow after the last meaningful change.
5. Apply senior judgment to what no list catches: demo-only behavior and mocks are labeled, earlier audit findings are resolved or accepted with a written reason, owner decisions are taken, release or handoff notes exist when someone else needs them.

**Blocks release:** `helen checklist --exigir` fails; an obligatory point nobody checked; misleading README or setup; presentation or claims that overstate the product; an unresolved critical issue; a missing owner decision. You may also block for an unlisted reason that materially affects quality, trust, security or presentation.

## Limits

- Audit only. Recovery: return to the step that introduced the gap, fix it, rerun the required checkpoints, then retry.

## Output

1. Verdict first: `PASS`, `PASS WITH CAVEATS` or `FAIL`, followed by the first two lines of `helen checklist`.
2. Unresolved blockers as **Critical**, **Important**, **Optional**, and accepted caveats.
3. The smallest next action, and whether you would personally sign off today.
