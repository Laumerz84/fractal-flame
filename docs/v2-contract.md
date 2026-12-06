# v2 build: who owns what, and the names everyone relies on

The toy ships as ONE file, `index.html`, built by `node tools/build.mjs` from:
`src/template.html` + `src/style.css` + `src/body.html` + `src/js/*.js` (joined in file-name order).
The js files are fragments of ONE closure (shared variables, function declarations hoisted across
files). They are not standalone scripts. Never edit `index.html` by hand.

## Ownership (edit only your own files; new files only under your own prefix)

| Part | Files |
|---|---|
| Renderer | `src/js/05-buffers.js`, `10-gpu.js`, `20-loop.js`, `40-io.js` (new: `1x-*.js`, `2x-*.js`) |
| Controls / UI | `src/style.css`, `src/body.html`, `src/template.html`, `src/js/30-ui.js`, `50-app.js` (new: `3x-*.js`, `45-*.js`, `5x-*.js`), `tools/e2e.mjs` |
| Motion / content | `src/js/00-model.js`, `07-gen.js` (new: `0x-*.js`), `presets/` |

Need a change in someone else's file? Do not make it. Say exactly what you need in your final report.

## Shared names (already present as working stubs; keep names and signatures)

Flame look fields (in `defaultFlame()` and `normalizeFlame()`; every one is display-only: changing
it must NOT restart accumulation, call `displayChanged()`):

| field | range | default | meaning |
|---|---|---|---|
| `flame.bloom` | 0..2 | 0.45 | glow strength around bright structure |
| `flame.bloomRadius` | 0.3..3 | 1.0 | glow size multiplier |
| `flame.saturation` | 0..2 | 1.1 | colour saturation after tone mapping |
| `flame.highlights` | 0..1 | 0.6 | filmic highlight roll-off (0 = the old hard clip) |
| `flame.estimator` | 0..3 | 1.0 | density-estimation blur for thin, speckly areas (0 = off) |
| `flame.vignette` | 0..1 | 0.2 | darkening toward the corners |

Existing fields are unchanged: `gamma`, `brightness`, `vibrancy`, `sparse`, `background`, palette, `view`, xforms.

Motion / content provides (stubs at the end of `07-gen.js`):
- `LIBRARY` = `[{name, group, flame}]`: the preset library; `applyLibrary(i)` loads one like a user action.
- `renderThumb(flameObject, canvas2d)`: small synchronous preview, does not disturb the live flame.
- `switchFlame(f, seconds)`: replace the live flame, morphing; no undo / UI / storage side effects.
- `transOn` (bool) and `stepTransition(dt)`: the main loop (Renderer) calls `stepTransition(dt)` every
  frame while `transOn` is true and treats that frame as animated (`animOn || transOn` -> decaying trail,
  no endless accumulation). `stepTransition` does its own `compile()` / `applyCoefs()`; when the morph
  ends it sets `transOn = false` and calls `resetAccumulation()`.
- `randomize()`, `mutateFlame(amount)`, `applyPreset(i)` keep working and morph instead of cutting.

Renderer provides / keeps: `allocate()`, `resetAccumulation()`, `displayChanged()`, `paramChanged()`,
`recolour()`, `gpuOn`, `gpuWhy`, `gpuK`, `GP`, `gpuRender(dt)`, `gpuUploadFlame()`, `gpuUploadPalette()`,
`gpuCaptureFade()`, `exportPNG()`, `activeCanvas()`, `histW/histH/outW/outH`, `totalSamples`, `fpsEMA`,
`rateEMA`, `updateStatus()` (writes `#stSamples #stQual #stRate #stFps`), `toast(msg)`.

Controls provides / keeps: every element id that js outside its files reads through `$('id')`
(check with grep before removing or renaming one), `syncUI()`, `syncTransformUI()`,
`buildPaletteEditor()`, `drawOverlay()`, `saveSoon()`, `window.flameApp` (with `stats()`, `gpu()`,
`animate(on)`, `setRenderer(mode)`, `benchGPU()`, `library()`, `applyLibrary(i)`).

Settings: `settings.renderer` is `'auto'` (GPU when the machine can, else CPU) or `'cpu'`.

## Rules on this PC

- Work only inside your own worktree folder on `G:`. Nothing on `C:` or `F:`.
- Node 24: `export PATH=/g/Tools/nodejs:$PATH` (Git Bash). Build: `node tools/build.mjs`.
- Browser checks: headless Brave through playwright-core (already installed in your folder), launched
  like `tools/bench.mjs` does (`--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`). Never open a
  visible browser or terminal window.
- Speed check: `node tools/bench.mjs` (prints fps, ms per frame, iterations per second).
- UI never shifts: every panel, number and list has its size reserved from first paint; tabular digits
  (`font-variant-numeric: tabular-nums`); text that changes length is truncated, not reflowed.
  Cumulative layout shift measured with `PerformanceObserver('layout-shift')` must be 0.
- Checks are end-to-end only (page loads, frames are not black, controls work). No unit tests.
- Source files use CRLF line endings; keep them.
- Git: commit on YOUR branch only, in your worktree. Never push, never merge, never run reset --hard,
  checkout --, clean, rebase, branch -D, stash drop or worktree remove.
  Commit messages end with: `Co-Authored-By: Claude Sonnet <noreply@anthropic.com>`
- No pages of prose, no new markdown files. Comments in code only where the reason is not obvious.
