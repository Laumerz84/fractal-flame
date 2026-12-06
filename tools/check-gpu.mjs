// Re-allocation robustness check: after each action the sample count must keep rising and the canvas must not be black.
//   node tools/check-gpu.mjs [--file index.html]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const args = process.argv.slice(2);
const file = path.resolve(args.includes('--file') ? args[args.indexOf('--file') + 1] : 'index.html');
const BRAVE = process.env.BRAVE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
const browser = await chromium.launch({ executablePath: BRAVE, headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +(args.includes('--width') ? args[args.indexOf('--width')+1] : 1280), height: +(args.includes('--height') ? args[args.indexOf('--height')+1] : 720) }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(pathToFileURL(file).href);
await page.waitForFunction(() => !!window.flameApp);
await page.waitForTimeout(1000);
const probe = () => page.evaluate(async () => {
  const a = window.flameApp, s0 = a.stats().samples, d0 = a.stats().dmax;
  await new Promise((r) => setTimeout(r, 900));
  const s1 = a.stats().samples, d1 = a.stats().dmax;
  const c = document.getElementById('glflame'), cv = document.getElementById('flame');
  const src = a.gpu().on ? c : document.querySelector('canvas:not(#glflame):not(#overlay)');
  const t = document.createElement('canvas'); t.width = 64; t.height = 64;
  const x = t.getContext('2d'); x.drawImage(a.gpu().on ? c : document.getElementById('cvF') || src, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i+1] + d[i+2];
  return { rising: s1 !== s0 && (s1 > s0 || a.anim.on) && (a.anim.on || !a.gpu().on || d1 > d0 * 1.02), d0: Math.round(d0), d1: Math.round(d1), mean: +(sum / (64*64*3)).toFixed(2), gpu: a.gpu().on };
});
let bad = 0;
async function step(name, fn) {
  await fn(); await page.waitForTimeout(400);
  const r = await probe(); const ok = r.rising && r.mean > 1;
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(28), JSON.stringify(r));
}
await step('start', async () => {});
await step('resize 900x600', () => page.setViewportSize({ width: 900, height: 600 }));
await step('resize 1280x720', () => page.setViewportSize({ width: 1280, height: 720 }));
await step('resolution 60%', () => page.evaluate(() => { const s = document.getElementById('sScale'); s.value = 0.6; s.dispatchEvent(new Event('input', {bubbles:true})); s.dispatchEvent(new Event('change', {bubbles:true})); }));
await step('resolution 100%', () => page.evaluate(() => { const s = document.getElementById('sScale'); s.value = 1; s.dispatchEvent(new Event('input', {bubbles:true})); s.dispatchEvent(new Event('change', {bubbles:true})); }));
await step('supersample on', () => page.evaluate(() => { const k = document.getElementById('kSS'); k.checked = true; k.dispatchEvent(new Event('change', {bubbles:true})); }));
await step('supersample off', () => page.evaluate(() => { const k = document.getElementById('kSS'); k.checked = false; k.dispatchEvent(new Event('change', {bubbles:true})); }));
await step('animate on', () => page.evaluate(() => window.flameApp.animate(true)));
await step('animate off', () => page.evaluate(() => window.flameApp.animate(false)));
await step('animate on again', () => page.evaluate(() => window.flameApp.animate(true)));
await step('resize while animating', () => page.setViewportSize({ width: 1000, height: 640 }));
await step('animate off', () => page.evaluate(() => window.flameApp.animate(false)));
await step('to CPU', () => page.evaluate(() => window.flameApp.setRenderer('cpu')));
await step('back to GPU (no reload)', () => page.evaluate(() => window.flameApp.setRenderer('auto')));
await step('GPU randomize', () => page.evaluate(() => window.flameApp.randomize()));
await step('to CPU again', () => page.evaluate(() => window.flameApp.setRenderer('cpu')));
await step('GPU again', () => page.evaluate(() => window.flameApp.setRenderer('auto')));
console.log(errors.length ? 'PAGE ERRORS: ' + errors.join('\n') : 'no page errors', bad ? bad + ' FAILED' : 'ALL OK');
await browser.close();
process.exit(bad ? 1 : 0);
