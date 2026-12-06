// Screenshot / check helper: node tools/shot.mjs <out-prefix> [--width W --height H] [--preset file] [--seconds S]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const prefix = args[0] && !args[0].startsWith('--') ? args[0] : 'reports/shot';
const width = +opt('width', 1280), height = +opt('height', 720), secs = +opt('seconds', 4);
const file = path.resolve(opt('file', 'index.html'));
const BRAVE = process.env.BRAVE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
const browser = await chromium.launch({ executablePath: BRAVE, headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(pathToFileURL(file).href);
await page.waitForFunction(() => !!window.flameApp);
fs.mkdirSync(path.dirname(prefix), { recursive: true });
const presetFile = opt('preset', '');
if (presetFile) {
  const txt = fs.readFileSync(presetFile, 'utf8'); const j = txt.slice(txt.indexOf('{'));
  await page.evaluate((j) => { document.getElementById('json').value = j; document.getElementById('bLoad').click(); }, j);
}
if (args.includes('--default')) await page.evaluate(() => document.getElementById('bDefault').click());
if (args.includes('--hideui')) { await page.keyboard.press('h'); }
if (opt('eval', '')) await page.evaluate(opt('eval', ''));
await page.waitForTimeout(secs * 1000);
await page.screenshot({ path: prefix + '.png' });
console.log(JSON.stringify(await page.evaluate(() => ({ s: window.flameApp.stats(), g: window.flameApp.gpu() }))), errors.length ? errors : '');
await browser.close();
