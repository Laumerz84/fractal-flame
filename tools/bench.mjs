// Benchmark the flame page in headless Brave at a fixed size.
//   node tools/bench.mjs [--file index.html] [--renderer default|cpu|gpu] [--seconds 6]
//                        [--width 1920 --height 1080] [--json out.json] [--uncapped]
// Reports, for a still flame and for the animated flame:
//   fps, mean and 95th-percentile ms per frame, and chaos-game iterations per second.
// The same script measures the old and the new version, so the numbers compare.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i < 0 ? def : args[i + 1]; };
const flag = (name) => args.includes('--' + name);
const file = path.resolve(opt('file', 'index.html'));
const renderer = opt('renderer', 'default');
const seconds = +opt('seconds', 6);
const width = +opt('width', 1920), height = +opt('height', 1080);
const BRAVE = process.env.BRAVE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';

const launchArgs = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
if (flag('uncapped')) launchArgs.push('--disable-gpu-vsync', '--disable-frame-rate-limit');

const browser = await chromium.launch({ executablePath: BRAVE, headless: true, args: launchArgs });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(pathToFileURL(file).href);
await page.waitForFunction(() => !!window.flameApp);

if (renderer !== 'default') {
  await page.evaluate((r) => {
    const want = r === 'gpu' ? 'auto' : 'cpu';
    if (window.flameApp.setRenderer) { window.flameApp.setRenderer(want); return; }
    const s = document.getElementById('selRend');
    s.value = want; s.dispatchEvent(new Event('change', { bubbles: true }));
  }, renderer);
}
await page.waitForTimeout(1500);

async function measure(label) {
  const r = await page.evaluate((secs) => new Promise((resolve) => {
    const app = window.flameApp, times = [];
    const s0 = app.stats().samples, t0 = performance.now();
    let last = t0;
    function tick(t) {
      const now = performance.now();
      times.push(now - last); last = now;
      if (now - t0 < secs * 1000) requestAnimationFrame(tick);
      else {
        const st = app.stats(), el = (now - t0) / 1000;
        times.sort((a, b) => a - b);
        const mean = times.reduce((a, b) => a + b, 0) / times.length;
        resolve({
          fps: times.length / el, msMean: mean, msP95: times[Math.floor(times.length * 0.95)],
          // an animated flame decays / restarts its buffer, so count from zero if the total dropped
          itersPerSec: (st.samples >= s0 ? st.samples - s0 : st.samples) / el,
          buffer: st.hist, gpu: app.gpu ? app.gpu().on : null,
        });
      }
    }
    requestAnimationFrame(tick);
  }), seconds);
  r.label = label;
  return r;
}

const out = { file, renderer, width, height, seconds, uncapped: flag('uncapped'), runs: [] };
out.runs.push(await measure('still'));
await page.evaluate(() => window.flameApp.animate(true));
await page.waitForTimeout(1500);
out.runs.push(await measure('animated'));
const g = await page.evaluate(() => (window.flameApp.benchGPU ? window.flameApp.benchGPU(30, 4) : null));
if (g) out.gpuRaw = g;
out.errors = errors;
await browser.close();

const f = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(0) + 'k' : n.toFixed(0));
console.log(`${path.basename(path.dirname(file))}/${path.basename(file)}  renderer=${renderer}  ${width}x${height}${out.uncapped ? '  (frame limit off)' : ''}`);
for (const r of out.runs)
  console.log(`  ${r.label.padEnd(9)} ${r.fps.toFixed(1).padStart(6)} fps  ${r.msMean.toFixed(1).padStart(6)} ms/frame (p95 ${r.msP95.toFixed(1)})  ${f(r.itersPerSec).padStart(7)} iterations/s  buffer ${r.buffer}  gpu=${r.gpu}`);
if (g) console.log(`  raw GPU   ${g.msPerFrame.toFixed(2)} ms per 4-round frame, ${f(g.samplesPerSec)} iterations/s`);
if (errors.length) console.log('  PAGE ERRORS:', errors);
const jf = opt('json', '');
if (jf) { fs.mkdirSync(path.dirname(path.resolve(jf)), { recursive: true }); fs.writeFileSync(jf, JSON.stringify(out, null, 1)); }
