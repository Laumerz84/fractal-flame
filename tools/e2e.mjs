// End-to-end checks of the UI in headless Brave.   node tools/e2e.mjs [--file index.html]
// Prints PASS / FAIL per check; exit code 1 on any FAIL.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const file = path.resolve(opt('file', 'index.html'));
const url = pathToFileURL(file).href;
const BRAVE = process.env.BRAVE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
let fails = 0;
const check = (name, ok, info = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`); };

const browser = await chromium.launch({ executablePath: BRAVE, headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });

async function open(w, h, hash = '', opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    window.__shifts = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shifts.push({ v: e.value, r: e.hadRecentInput, t: Math.round(e.startTime), n: (e.sources || []).map((x) => x.node && (x.node.id || x.node.className || x.node.nodeName)).join(',') }); })
      .observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  });
  await page.goto(url + hash);
  await page.waitForFunction(() => !!window.flameApp);
  return { ctx, page, errors };
}
const sig = (page) => page.evaluate(() => JSON.stringify(window.flameApp.flame));
const samples = (page) => page.evaluate(() => window.flameApp.stats().samples);
async function brightness(page) {
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 300 } });
  const b64 = png.toString('base64');
  return page.evaluate(async (d) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + d; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data; let s = 0;
    for (let i = 0; i < px.length; i += 4) s += px[i] + px[i + 1] + px[i + 2];
    return s / (px.length / 4 * 3);
  }, b64);
}
async function centerBrightness(page) {
  const vp = page.viewportSize();
  const png = await page.screenshot({ clip: { x: vp.width / 2 - 150, y: vp.height / 2 - 150, width: 300, height: 300 } });
  const b64 = png.toString('base64');
  return page.evaluate(async (d) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + d; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data; let s = 0;
    for (let i = 0; i < px.length; i += 4) s += px[i] + px[i + 1] + px[i + 2];
    return s / (px.length / 4 * 3);
  }, b64);
}

// ---------------------------------------------------------------- main page, 1920x1080
{
  const { ctx, page, errors } = await open(1920, 1080);
  await page.waitForTimeout(3000);
  const s1 = await samples(page);
  const lum = await centerBrightness(page);
  await page.waitForTimeout(1000);
  const s2 = await samples(page);
  check('page loads without page errors', errors.length === 0, errors.join(' | '));
  check('flame canvas is not black after 3 s', lum > 12, 'mean ' + lum.toFixed(1));
  check('samples rise', s2 > s1, `${s1} -> ${s2}`);

  let a = await sig(page);
  await page.click('#bRandom'); await page.waitForTimeout(300);
  let b = await sig(page);
  check('Randomize changes the flame', a !== b);
  await page.click('#bMutate'); await page.waitForTimeout(300);
  a = await sig(page);
  check('Mutate changes the flame', a !== b);

  await page.click('#bPresets'); await page.waitForTimeout(600);
  const nCards = await page.locator('#presetBody .card').count();
  check('preset browser lists the library', nCards > 0 && nCards === await page.evaluate(() => window.flameApp.library().length), nCards + ' cards');
  b = await sig(page);
  await page.locator('#presetBody .card').nth(1).click(); await page.waitForTimeout(500);
  a = await sig(page);
  check('preset card click changes the flame', a !== b);
  check('current preset card is highlighted', await page.locator('#presetBody .card.cur').count() === 1);
  await page.waitForTimeout(2500);
  const drawn = await page.evaluate(() => { const c = document.querySelector('#presetBody .card canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) return true; return false; });
  check('thumbnails get drawn', drawn);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(400);
  b = await sig(page);
  const cur1 = await page.evaluate(() => window.flameApp.curPreset);
  check('Right arrow steps to the next preset', b !== a && cur1 === 2, 'cur ' + cur1);
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400);
  check('Left arrow steps back', await sig(page) !== b && await page.evaluate(() => window.flameApp.curPreset) === 1);
  await page.keyboard.press('Escape');
  check('Esc closes the preset browser', await page.locator('#presets.open').count() === 0);

  // look slider: display only
  const sBefore = await samples(page);
  const bloomBefore = await page.evaluate(() => window.flameApp.flame.bloom);
  await page.evaluate(() => { const s = document.getElementById('sBloom'); s.value = 1.5; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(250);
  const [bloomAfter, sAfter] = await page.evaluate(() => [window.flameApp.flame.bloom, window.flameApp.stats().samples]);
  check('look slider changes flame.bloom without restarting samples', bloomAfter === 1.5 && bloomBefore !== bloomAfter && sAfter >= sBefore * 0.4, `${sBefore} -> ${sAfter}`);
  await page.dblclick('#sBloom'); await page.waitForTimeout(150);
  check('double-click resets a slider', await page.evaluate(() => window.flameApp.flame.bloom) === 0.45);

  // help
  await page.keyboard.press('?'); await page.waitForTimeout(300);
  check('? opens help', await page.locator('#help.open').count() === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check('Esc closes help', await page.locator('#help.open').count() === 0);
  await page.keyboard.press('F1'); await page.waitForTimeout(200);
  const f1 = await page.locator('#help.open').count() === 1;
  await page.keyboard.press('Escape');
  check('F1 opens help', f1);

  // handles
  check('edit handles are off by default', await page.evaluate(() => window.flameApp.handles) === false);
  await page.keyboard.press('e');
  check('E shows the handles', await page.evaluate(() => window.flameApp.handles) === true);
  await page.keyboard.press('e');
  await page.click('#tabs [data-tab=shape]');
  check('Shape tab shows the handles', await page.evaluate(() => window.flameApp.handles) === true);
  await page.click('#tabs [data-tab=look]');

  // panel hide
  await page.keyboard.press('h'); await page.waitForTimeout(500);
  const box = await page.locator('#panel').boundingBox();
  check('H hides the panel', await page.evaluate(() => window.flameApp.panelHidden) && (!box || box.x >= 1900 || await page.locator('#panel').isHidden()));
  await page.keyboard.press('h'); await page.waitForTimeout(400);
  check('H shows the panel again', !(await page.evaluate(() => window.flameApp.panelHidden)));

  // wheel zoom toward cursor, dblclick fit
  const z0 = await page.evaluate(() => window.flameApp.flame.view.zoom);
  await page.mouse.move(700, 400); await page.mouse.wheel(0, -400); await page.waitForTimeout(200);
  const z1 = await page.evaluate(() => window.flameApp.flame.view.zoom);
  check('wheel zooms', z1 > z0 * 1.2, `${z0.toFixed(3)} -> ${z1.toFixed(3)}`);
  await page.mouse.dblclick(600, 500); await page.waitForTimeout(600);
  const z2 = await page.evaluate(() => window.flameApp.flame.view.zoom);
  check('double-click fits the view', Math.abs(z2 - z1) > 1e-4 && z2 !== z1);

  // pinch with synthetic two-pointer events
  const p0 = await page.evaluate(() => ({ z: window.flameApp.flame.view.zoom, r: window.flameApp.flame.view.rot }));
  await page.evaluate(() => {
    const o = document.getElementById('overlay');
    const ev = (t, id, x, y) => o.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
    ev('pointerdown', 1, 400, 500); ev('pointerdown', 2, 600, 500);
    for (let i = 1; i <= 10; i++) { const k = i / 10; ev('pointermove', 1, 400 - 80 * k, 500 - 40 * k); ev('pointermove', 2, 600 + 80 * k, 500 + 40 * k); }
    ev('pointerup', 1, 320, 460); ev('pointerup', 2, 680, 540);
  });
  await page.waitForTimeout(200);
  const p1 = await page.evaluate(() => ({ z: window.flameApp.flame.view.zoom, r: window.flameApp.flame.view.rot }));
  check('pinch zooms and twist rotates', p1.z > p0.z * 1.3 && Math.abs(p1.r - p0.r) > 0.05, `zoom ${p0.z.toFixed(3)}->${p1.z.toFixed(3)} rot ${p0.r.toFixed(3)}->${p1.r.toFixed(3)}`);

  // share round trip
  await page.evaluate(() => window.flameApp.applyLibrary(2));
  await page.waitForTimeout(2500);
  const link = await page.evaluate(() => window.flameApp.shareLink());
  const orig = await page.evaluate(() => window.flameApp.flame);
  check('share link is compact', link.length < 4000 && link.includes('#f='), link.length + ' chars');
  const sh = await open(1280, 720, link.slice(link.indexOf('#')));
  await sh.page.waitForTimeout(3000);   // let the morph into the shared flame finish
  const got = await sh.page.evaluate(() => window.flameApp.flame);
  const near = (x, y) => Math.abs(x - y) <= 1e-4 * Math.max(1, Math.abs(x));
  let same = got.xforms.length === orig.xforms.length;
  if (same) orig.xforms.forEach((x, i) => { x.co.forEach((c, k) => { if (!near(c, got.xforms[i].co[k])) same = false; }); x.v.forEach((c, k) => { if (!near(c, got.xforms[i].v[k])) same = false; }); });
  same = same && near(orig.gamma, got.gamma) && near(orig.bloom, got.bloom) && got.palStops.length === orig.palStops.length;
  check('share link round-trips in a fresh page', same);
  await sh.ctx.close();
  const bad = await open(1280, 720, '#f=!!!notbase64');
  await bad.page.waitForTimeout(1200);
  check('a bad link is ignored with a toast, no errors', bad.errors.length === 0 && await bad.page.evaluate(() => !!window.flameApp.flame.xforms.length));
  await bad.ctx.close();

  // open a presets/*.txt style file
  const pfile = fs.readdirSync('presets').filter((f) => f.endsWith('.txt'))[0];
  if (pfile) {
    a = await sig(page);
    await page.setInputFiles('#fileIn', path.join('presets', pfile));
    await page.waitForTimeout(600);
    check('Open file loads a presets/*.txt flame', await sig(page) !== a, pfile);
  }
  // save file download
  const [dl0] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.evaluate(() => document.getElementById('bSaveFile').click())]);
  check('Save .json file downloads', !!dl0 && dl0.suggestedFilename().endsWith('.json'));

  // PNG
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }).catch(() => null), page.keyboard.press('p')]);
  check('P triggers a PNG download', !!dl && dl.suggestedFilename().endsWith('.png'), dl ? dl.suggestedFilename() : 'none');
  await page.waitForTimeout(1500);

  // screensaver
  await page.evaluate(() => window.flameApp.randomize());
  const before = await sig(page);
  await page.keyboard.press('s'); await page.waitForTimeout(1200);
  const hid = await page.evaluate(() => ['toolbar', 'panel', 'status', 'presets', 'help'].every((id) => getComputedStyle(document.getElementById(id)).display === 'none' || getComputedStyle(document.getElementById(id)).visibility === 'hidden'));
  check('S enters the screensaver and hides every control', hid && await page.evaluate(() => document.body.classList.contains('ssaver')));
  await page.waitForTimeout(800);
  await page.keyboard.press('x'); await page.waitForTimeout(600);
  check('a key leaves the screensaver and the flame is back', !(await page.evaluate(() => document.body.classList.contains('ssaver'))) && await sig(page) === before);
  check('toolbar is back after the screensaver', await page.locator('#toolbar').isVisible());

  // CPU fallback
  await page.evaluate(() => window.flameApp.setRenderer('cpu'));
  await page.waitForTimeout(2500);
  const cpu = await page.evaluate(() => window.flameApp.gpu().on === false);
  const lum2 = await centerBrightness(page);
  check('CPU fallback still draws', cpu && lum2 > 12, 'mean ' + lum2.toFixed(1));
  await page.evaluate(() => window.flameApp.setRenderer('auto'));
  await page.waitForTimeout(1500);
  check('switching back to the GPU needs no reload', await page.evaluate(() => window.flameApp.gpu().on) === true);
  check('no page errors during the whole run', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- layout shift
for (const [w, h, label, opts] of [[1920, 1080, 'desktop', {}], [375, 812, 'phone', { hasTouch: true, isMobile: true }]]) {
  const { ctx, page, errors } = await open(w, h, '', opts);
  const phone = label === 'phone';
  const click = async (sel) => { await page.locator(sel).click(); await page.waitForTimeout(250); };
  await page.waitForTimeout(1500);
  const t0 = Date.now();
  if (phone) await click('#bPanel');
  for (const t of ['colour', 'shape', 'motion', 'more', 'look']) await click(`#tabs [data-tab=${t}]`);
  if (phone) await click('#bPanel');
  await click('#bPresets'); await page.waitForTimeout(3000);
  await page.locator('#presetBody .card').nth(1).click(); await page.waitForTimeout(500);
  if (!phone) await click('#bPresetsClose');
  await click('#bHelp'); await page.keyboard.press('Escape');
  await click('#bRandom'); await click('#bMutate'); await click('#bAnim'); await page.waitForTimeout(1200); await click('#bAnim');
  if (!phone) {
    await page.keyboard.press('h'); await page.waitForTimeout(400); await page.keyboard.press('h');
    await click('#tabs [data-tab=shape]'); await page.keyboard.press('e'); await click('#bAddX'); await click('#bDelX');
    await page.keyboard.press('2'); await click('#tabs [data-tab=look]');
  }
  await page.evaluate(() => { for (const id of ['sVib', 'sBloom', 'sSat']) { const s = document.getElementById(id); s.value = s.max; s.dispatchEvent(new Event('input', { bubbles: true })); } });
  const rest = 20000 - (Date.now() - t0);
  if (rest > 0) await page.waitForTimeout(rest);
  const sh = await page.evaluate(() => window.__shifts);
  const total = sh.reduce((a, e) => a + e.v, 0);
  check(`layout shift is 0 over 20 s at ${w}x${h} (${label})`, total === 0, `total ${total.toFixed(5)} in ${sh.length} entries ${JSON.stringify(sh.slice(0, 6))}`);
  check(`no page errors (${label})`, errors.length === 0, errors.join(' | '));
  if (phone) {
    const small = await page.evaluate(() => [...document.querySelectorAll('#toolbar .tb, #tabs button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 40 || r.width < 40); }).length);
    check('touch targets are at least 40 px on the phone', small === 0, small + ' too small');
  }
  await ctx.close();
}

await browser.close();
console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
process.exit(fails ? 1 : 0);
