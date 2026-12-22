---
action: AUDIT
phase: 05-final-audit
summary: Decide whether the project deserves public exposure and whether README, screenshots, GitHub metadata and Open Graph match reality.
modifies_code: false
aliases:
  - apply-public-presentation-pass
  - audit-github-repository-flow
---

# Public Presentation Audit

## Goal

Decide whether the project is genuinely ready to be shown publicly (GitHub, portfolio, LinkedIn, client demo, hiring, launch) without inventing capabilities, hiding weaknesses or relying on cosmetic polish. A smaller truthful project beats a larger misleading one.

## Use when

- The project may appear in public, or the repository will become public.

## Requirements

Start with `helen checklist --area github` and `--area social` (add `--url` for a live site): files, GitHub metadata, social preview, `og:image` (1200×630) and license are checked there. Spend your judgment on what it cannot see:

1. **Truthfulness:** what the project is today; working vs partial, demo-only, stubbed, mocked or roadmap; every mismatch with its public description.
2. **README:** the first paragraph says what it is, for whom and its scope, without inflated wording; tradeoffs and known limits are stated.
3. **Assets:** screenshots show the current version, are readable and representative, with no mocked impossible states or private data.
4. **Social images:** readable as a thumbnail and on light and dark surfaces. The repository's own image (1280×640) is uploaded by hand in Settings → Social preview; GitHub has no API for it.
5. **Proof:** downgrade any claim that no command, screenshot or live response backs.
6. **Credibility:** would a recruiter, client or peer trust it after opening it cold?

**Automatic FAIL:** an obligatory checklist point in these two areas missing or unchecked; inaccurate setup; fake, stale or misleading screenshots; metadata that overstates; absent or unreproducible claimed features; secrets, broken links, placeholder copy or contradictory docs.

## Beyond the checklist

Sharper positioning, a better screenshot sequence, a stronger cover image, a simpler README, a small demo script, or postponing exposure. Presentation must reveal quality, never compensate for missing substance.

## Limits

- Audit only: do not modify files; settings in the GitHub web UI are listed as manual actions.

## Output

1. Findings grouped as **Critical**, **Important** and **Optional**. For each: evidence (file, line, screen or command), impact, recommended fix and effort.
2. Minimal presentation fixes before going public, and manual GitHub settings to change.
3. Verdict: `PASS`, `PASS WITH CAVEATS` or `FAIL`, and whether you would attach this project to a professional profile today.
