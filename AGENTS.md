# AGENTS.md

Project guidelines and permanent engineering rules for the **Incubyte Event Ticket Booking System** assessment.

## Chosen Stack

- **Backend:** NestJS + TypeScript
- **Database:** PostgreSQL + Prisma
- **Frontend:** React + TypeScript + Tailwind CSS
- **Backend Tests:** Jest + Supertest
- **Frontend Tests:** Vitest + React Testing Library
- **End-to-End Tests:** Playwright (selected flows)

## Permanent Rules

1. **Work in small increments:** Implement one focused slice (e.g., a single module, endpoint, or UI flow) per task; never build the whole app in one pass.
2. **Follow TDD:** Write tests first, run and verify a meaningful **RED** (failing on missing behavior, not setup/syntax errors), implement the minimum code to pass, verify **GREEN**, then **refactor** only when useful.
3. **Protect test integrity:** Never delete, weaken, skip, or silently rewrite approved tests to make them pass; ask before modifying any approved test.
4. **Separate requirements from extras:** Explicitly label **PDF requirements**, **assumptions**, and **optional enhancements**; do not implement assumptions or optional enhancements without user confirmation.
5. **Explain engineering decisions:** Provide concise engineering rationale, alternatives, and trade-offs; do not provide hidden chain-of-thought.
6. **Inspect and show changes:** Always inspect existing files before editing and show changed files/diffs.
7. **Require explicit approval for release actions:** Do not commit, push, deploy, or submit without explicit user approval.
8. **Evidence-backed test reporting:** Do not claim a test passed unless it was actually run after the latest edit and its command/output is available.
9. **Preserve core invariants:** Preserve role-based authorization (User vs. Admin), database integrity (e.g., unique event codes), and atomic transaction/concurrency guarantees (e.g., preventing seat overselling or double cancellation).
10. **Stay focused:** Avoid unrequested features and unnecessary abstractions.
11. **Clean, human-readable code:** Apply SOLID principles pragmatically with clear naming and meaningful comments; prioritize readable, maintainable code over forcing unnecessary design patterns.
12. **AI co-authorship reminder:** For AI-assisted commits, remind the user to add two empty lines at the end of the commit message followed by the assessment-required co-author trailer:

    ```text
    Co-authored-by: Gemini <gemini-code-assist@google.com>
    ```
