# Fractal Flame

An iterated function system, rendered by density — a flame fractal you can
steer, animate, and leave running as a screensaver.

**Live: https://laumerz84.github.io/fractal-flame/**

One self-contained HTML file. No libraries, no network, nothing to install. Save
`index.html` anywhere and open it, and it works offline forever.

## What is new in v2

- **Look.** Glow around bright structure, a filmic highlight roll-off, saturation,
  vignette, and smoothing that cleans up thin speckly areas without blurring dense
  detail. Flames morph into each other instead of cutting. 32 palettes and a
  library of 32 presets with thumbnails.
- **Speed.** The picture is drawn on the graphics card by default (WebGL2), at full
  resolution, also while animating. The old CPU renderer is still there as the
  fallback (More tab > Renderer) and takes over by itself on a machine without
  float render targets.
- **Controls.** A toolbar, a tabbed panel (Look / Colour / Shape / Motion / More),
  a preset browser, a help overlay (**?**), share links, touch gestures.

Measured with `tools/bench.mjs` (headless Brave, RX 9070 XT, 6 s per run):

| window | | before (v1 default) | after (v2 default) |
|---|---|---|---|
| 1920x1080 | still | 60 fps, 7.5M iterations/s, 1344x756 buffer | 86 fps, 927M iterations/s, 1920x1080 buffer |
| 1920x1080 | animated | 28 fps, 5.7M iterations/s, 968x544 buffer | 89 fps, 1030M iterations/s, 1920x1080 buffer |
| 5120x1440 | still | 52 fps, 5.9M iterations/s, 3584x1008 buffer | 85 fps, 899M iterations/s, 5120x1440 buffer |
| 5120x1440 | animated | 23 fps, 4.2M iterations/s, 2580x726 buffer | 85 fps, 853M iterations/s, 5120x1440 buffer |

## Screensaver

The screensaver is built in, not bolted on.

- **S** — enter screensaver. Hides every control and morphs into a new
  flame roughly every 90 seconds, rather than cutting.
- In the **Motion** tab, under Screensaver, *Enter automatically when idle* turns on
  unattended mode. The idle delay is adjustable from 10 seconds to 10 minutes.
  It is off by default.

It is non-destructive by design: while running it cycles through mutations,
then hands your own flame back untouched when you leave. Tick *Keep the
screensaver's flame when it exits* if you want to keep what it wandered into.

## Keys, mouse and touch

Press **?** in the page for the same list.

| | |
|---|---|
| **R** / **M** | randomize / mutate |
| **Left** / **Right** | previous / next preset |
| **L** | preset browser |
| **A** | animate |
| **space** | pause accumulation |
| **0**, **+** / **-** | fit the view, zoom |
| **F** | fullscreen |
| **H** | hide the panel |
| **S** | screensaver |
| **E** | show / hide the transform edit handles (off by default) |
| **P** | save a PNG |
| **C** | copy a share link |
| **Ctrl+Z** / **Ctrl+Y** | undo / redo |
| **1 ... 6** | select a transform |
| **?** / **F1** | help |

Drag pans, the wheel zooms toward the cursor, double-click fits the view. On a
touch screen: one finger pans, pinch zooms, twist rotates. Double-click a slider
to reset it.

## Presets, sharing and saving

**Presets** (or **L**) opens the library: curated flames, the four saved flames
from `presets/`, and the classic IFS shapes.

**Share** (or **C**) copies a link that holds the whole flame after `#f=`. Opening
the link loads that flame. Nothing is uploaded anywhere: the flame is in the link.

In the **More** tab: save or open a flame as a `.json` file, copy / import JSON,
PNG size. The files in `presets/` (a name on the first line, then JSON) open the
same way, and so does dropping a file on the page.

## Embedding it

To run this inside another page or an app's webview, point an iframe at it:

```html
<iframe src="https://laumerz84.github.io/fractal-flame/"
        allow="fullscreen"
        style="border:0;width:100%;height:100%"></iframe>
```

`allow="fullscreen"` matters. Without it the **F** key silently does nothing —
the browser blocks fullscreen requests from an iframe that has not been
granted it, and reports no error.

### If it loads as a black rectangle

The canvas takes its size from its container when the page loads. If the
container has no size yet at that moment — common in an app webview that lays
itself out after loading, or a hidden tab that gets shown later — the canvas
starts at 16×16 and you get a black box that never fills in.

It listens for `resize`, so nudging it once is enough:

```js
iframe.contentWindow.dispatchEvent(new Event('resize'));
```

Call that after the container has real dimensions. Giving the iframe an
explicit width and height before it loads avoids the problem entirely.

The status line in the top right reports the buffer size, so `16×16` there
confirms this is what happened rather than something else.

## Working on it

`index.html` is built from the pieces in `src/`; do not edit it by hand.
The tooling is for development only (Node, and Brave for the checks):

```
npm install
node tools/build.mjs          # src/ -> index.html
node tools/e2e.mjs            # loads, draws, controls work, layout shift is 0
node tools/bench.mjs          # fps, ms per frame, iterations per second
node tools/bench.mjs --width 5120 --height 1440 --renderer cpu
```

`src/js/*.js` are fragments of one closure, joined in file-name order
(`docs/v2-contract.md` says which names the parts share).

## Built with

Claude, in a browser, with no dependencies in the page itself.
