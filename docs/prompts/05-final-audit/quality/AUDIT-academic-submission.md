---
action: AUDIT
phase: 05-final-audit
summary: Before handing in coursework: the brief point by point, citations, figures, compiled output, notebooks and honest results.
modifies_code: false
---

# Academic Submission Audit

## Goal

Make sure a report, LaTeX document or notebook answers what was asked and can be defended, before it is handed in.

## Use when

- Coursework, a thesis, a lab report or a data assignment is about to be submitted.

## Requirements

1. Get the brief and the grading criteria. Without them, ask; never assume what is graded.
2. List every demand of the brief with the page, section or file that answers it; an unanswered one is a blocker.
3. Run `helen checklist --tipo academico`: unresolved `\ref` and `\cite`, figures without caption or mention, placeholders and notebook execution order.
4. Open each cited source or say you could not; a citation that does not support its sentence is Critical.
5. Every figure, number and result comes from the current code or data; rerun it and compare.
6. Check the exact deliverable: file name, format, length, compiled PDF read page by page.
7. State any AI help or third-party material the course rules require.

## Limits

- Audit only: do not modify files. Never invent references, data or results, and never submit anything for the student.

## Output

1. Verdict: `READY`, `READY WITH CAVEATS` or `NOT READY`.
2. Table of the brief's demands: answered where, or missing.
3. Findings grouped as **Critical**, **Important** and **Optional**, each with its evidence and fix.
