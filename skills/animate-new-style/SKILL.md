---
name: animate-new-style
description: Create a reusable procedural animation style kit matched from user reference images, videos, or web pages using measurement, side-by-side comparison, and deterministic verification. Use when the user wants a custom animation look or style transfer from references.
---

# Animate: New Style from References

Create a reusable procedural canvas style kit (`styles/<name>/`) matched from user-supplied reference images, videos, or web pages, following [../animate/new-style.md](../animate/new-style.md) and the `STYLE` hook contract in [../animate/styles/README.md](../animate/styles/README.md).

## Workflow

1. **Delegate or execute directly:**
   - When orchestrating inside a larger piece, invoke the `animate-style-creator` subagent via `invoke_subagent` with the reference paths/URLs, target `<project>` directory, and piece beats.
   - When executing directly, follow every step of [../animate/new-style.md](../animate/new-style.md) using the tools inside `../animate/tools/`.
2. **Keep reference media local:** Store all reference screenshots, downloaded clips, extracted frames, and `compare.mjs` sheets inside a gitignored folder such as `<project>/references/<look>/`. Never commit reference media or copy source code.
3. **Measure before drawing:**
   - Stills: `node ../animate/tools/measure/refs.mjs <project>/references/<look>/`
   - Video cuts/fps: `python3 ../animate/tools/measure/shotlog.py <ref.mp4>`
   - Live web/SVG pages: use the `browser` subagent to capture a 9:16 portrait view and read computed SVG/CSS stroke widths, fills, and palette values.
   - Inspect all references with `read_file`.
4. **Build and compare 1–2 matched frames:**
   - Author `<project>/styles/<name>/kit.js` (starting from the closest shipped style or `../animate/templates/style/kit.js`) and draw 2–4 representative beats in the piece.
   - Render side-by-side comparisons with `node ../animate/tools/compare.mjs <ref.png> <piece_dir> <t> <out.png> --auto-trim` and inspect with `read_file`.
5. **Single Look Check-In:**
   - Present the compare sheets and generated frames together, and use `ask_question` (recommended option first, unnumbered, no `"Other"`) before finalizing or saving the style kit.
6. **Verify and save:**
   - Complete `STYLE.md` (measured numbers, motion habits, style-specific frame checklist, kit API, do/don't, not matched, proven on).
   - Generate `sample.png` (`node ../animate/tools/still.mjs <piece_or_demo> <t> <project>/styles/<name>/sample.png --scale 0.5`).
   - Verify determinism (`node ../animate/tools/tile.mjs <piece_or_demo> tile.png ...` must print `deterministic: true`).
