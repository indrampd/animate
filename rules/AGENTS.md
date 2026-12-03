# Animate Plugin Rules

Rules for procedural single-file `<canvas>` animations produced with the `animate` plugin.

## Core Invariants

1. **Three check-ins before animating:** Never write full scene animation code before completing and getting explicit user approval on:
   - **Story check** (format, one-line device, beat table, sound role, web-verified facts)
   - **Look check** (2-4 style frames, or side-by-side reference comparisons for a new style)
   - **Storyboard** (every beat rendered via `tools/storyboard.mjs` and inspected with `read_file`)
2. **Strict determinism:** Use only seeded randomness (`RNG(...)`) and the boil index (`B`). Never use `Math.random()`, `Date.now()`, or wall-clock animation timers in scenes, bridges, styles, or scores.
3. **Single-file self-contained output:** Every piece compiles via `tools/build.mjs` into one `index.html`. Keep zero external `http(s)` URLs, zero `data:` URIs, and zero web fonts in scene/style/score code. Only user-owned `<piece>/assets/` (embedded at build) and a user-supplied music track (joined at export) are permitted.
4. **Verified facts & local references:** Verify every factual claim shown on screen using `search_web` and record sources in `brief.md`. Never claim "first" without a source. Keep all user reference media local and uncommitted.
5. **Measured completion:** Never claim a render "looks good" without running `tools/review.mjs` (plus `tools/textcheck.mjs` across all target formats) and visually inspecting contact sheets and stills via `read_file`. Always report the measured numbers.

## Native Antigravity Workflow & Delegation

- **Interactive choices:** Use `ask_question` with the recommended option first, unnumbered labels, and no `"Other"` option.
- **Parallel scene building (`invoke_subagent`):** For long pieces (45-60s, multiple eras), delegate individual `src/era-*.js` files to `animate-scene-builder` subagents. Keep `src/head.html`, `src/bridges.js`, `src/score.js`, and shared kit code owned exclusively by the lead/director (`animate-director` or primary agent); scene builders must prefix any local helper with their era prefix.
- **Custom style kits (`invoke_subagent`):** Delegate reference-based style creation (`skills/animate-new-style/SKILL.md` / `skills/animate/new-style.md`) to `animate-style-creator`.
- **Independent QA (`invoke_subagent`):** Delegate final measured review (`review.mjs`, `textcheck.mjs`, `tile.mjs`, `framehash.mjs`) to `animate-reviewer`.
