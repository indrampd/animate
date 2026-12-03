# Animate — Procedural Animation in Any Style (Antigravity Native Plugin)

Native Antigravity plugin converted from [`cth9191/animate`](https://github.com/cth9191/animate) (`v0.4.0`). Create short procedural animated videos entirely in code: one `<canvas>`, drawn and scored deterministically frame by frame, compiled to a single `index.html`, and rendered to MP4 with Playwright + Chromium and FFmpeg.

![the built-in styles](docs/styles.png)

*The seven built-in styles (`cut-paper`, `crosshatch`, `riso`, `sketchbook`, `math`, `pixel`, `isometric`) plus custom reference-matched styles.*

![storyboard contact sheet](docs/storyboard.png)

## What Is Bundled

| Component | Name(s) | Purpose |
| :--- | :--- | :--- |
| **Skills** | `/animate`, `/animate-new-style` | End-to-end procedural video production workflow and reference-based style transfer |
| **Agents** | `animate-director` (primary), `animate-scene-builder`, `animate-style-creator`, `animate-reviewer` | Orchestration, parallel `src/era-*.js` scene authoring, custom style kits, and independent read-only QA |
| **Rules** | `rules/AGENTS.md` | Enforces 3 check-ins before animating, seeded determinism, single-file output, verified facts, and measured QA |
| **Built-in Styles** | `cut-paper`, `crosshatch`, `riso`, `sketchbook`, `math`, `pixel`, `isometric` | Drop-in visual kits with `STYLE.md`, `kit.js`, `sample.png`, and runnable `demo/` |
| **CLI Tools** | `skills/animate/tools/*.mjs`, `voice_words.py`, `measure/` | Build, tile, still, storyboard, export, review, textcheck, compare, gallery, framehash, beats, capture, voice (`--edge-tts` / `--scratch` / recordings) |

## Installation & Validation

```bash
# Validate the plugin strictly
agy plugin validate --strict .

# Install from this local directory into Antigravity
agy plugin install .

# Or start an interactive session directly with the Animate Director agent
agy --agent animate-director
```

## Requirements

- **Node.js 18+**
- **Playwright + Chromium**: `npm i -g playwright && npx playwright install chromium`
- **FFmpeg** on `PATH`
- Optional **numpy** (`pip install numpy`) for reference video analysis (`tools/measure/shotlog.py`)
- Optional **faster-whisper** (`pip install faster-whisper`) for word-level voice-over alignment
- Optional **edge-tts** (`pip install edge-tts`) for zero-key neural voice-over synthesis via `tools/voice.mjs --edge-tts`

## Workflow Summary

1. **Intake (`/animate`):** Gathers subject, formats (`9:16`, `1:1`, `16:9`, `4:5`), voice mode, look (`tools/gallery.mjs` or user references), hero, music track, and product assets via `ask_question`.
2. **Story Check:** Picks format from `skills/animate/grammar/FORMATS.md`, verifies factual claims via `search_web`, and confirms a numbered beat table.
3. **Look Check:** Renders 2–4 full-size frames (`tools/still.mjs` or `tools/compare.mjs` for custom looks) for approval.
4. **Storyboard Check:** Renders every beat via `tools/storyboard.mjs` for per-panel approval before full animation.
5. **Build, Export & Measured Review:** Compiles single-file `index.html` (`tools/build.mjs`), renders MP4 (`tools/export.mjs`), and passes `tools/review.mjs` + `tools/textcheck.mjs` across all formats.

## CLI Quick Reference

Run tools relative to the installed plugin skill directory (`SKILL=skills/animate`):

```bash
node $SKILL/tools/gallery.mjs gallery.png
node $SKILL/tools/build.mjs pieces/my-piece
node $SKILL/tools/still.mjs pieces/my-piece 2.25,9.75 look.png --scale 0.5
node $SKILL/tools/storyboard.mjs pieces/my-piece
node $SKILL/tools/tile.mjs pieces/my-piece tile.png 0 6 12 18
node $SKILL/tools/voice.mjs pieces/my-piece --edge-tts --voice en-US-AriaNeural
node $SKILL/tools/beats.mjs pieces/my-piece/audio/track.wav pieces/my-piece --start 12
node $SKILL/tools/capture.mjs https://example.com pieces/my-piece/assets/home.png
node $SKILL/tools/export.mjs pieces/my-piece --share --formats 9:16,1:1,16:9
node $SKILL/tools/review.mjs pieces/my-piece
node $SKILL/tools/textcheck.mjs pieces/my-piece
```

## Example Piece

`skills/animate/examples/history-of-ai/` contains a complete 60-second cut-paper piece (15 eras, 13 shape-morph transitions, synthesized score):

```bash
node skills/animate/tools/build.mjs skills/animate/examples/history-of-ai
node skills/animate/tools/export.mjs skills/animate/examples/history-of-ai --share
```

## Attribution & License

Original plugin and animation engine by [cth9191/animate](https://github.com/cth9191/animate). Licensed under the [MIT License](LICENSE).
