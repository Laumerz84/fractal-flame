// Screenshots of the UI states into reports/:  node tools/shots.mjs [--file index.html]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const file = path.resolve(opt('file', 'index.html'));
const BRAVE = process.env.BRAVE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
fs.mkdirSync('reports', { recursive: true });
const browser = await chromium.launch({ executablePath: BRAVE, headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const sizes = [[1920, 1080, 'hd'], [5120, 1440, 'uw'], [375, 812, 'phone']];
for (const [w, h, tag] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: tag === 'phone', isMobile: tag === 'phone' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', String(e)));
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => !!window.flameApp);
  await page.waitForTimeout(2500);
  const shot = (n) => page.screenshot({ path: `reports/${tag}-${n}.png` });
  if (tag === 'phone') { await page.click('#bPanel'); await page.waitForTimeout(500); }
  await shot('look');
  for (const t of ['colour', 'shape', 'motion', 'more']) { await page.click(`#tabs [data-tab=${t}]`); await page.waitForTimeout(300); await shot(t); }
  if (tag === 'phone') await page.click('#bPanel');
  await page.click('#bPresets'); await page.waitForTimeout(1500); await shot('presets');
  await page.keyboard.press('Escape');
  await page.click('#bHelp'); await page.waitForTimeout(400); await shot('help');
  await page.keyboard.press('Escape');
  await ctx.close();
}
await browser.close();
