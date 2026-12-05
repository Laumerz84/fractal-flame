
/* ---------------------------------------------------------------------
   PROBING THE ATTRACTOR
   Runs the chaos game without plotting, to (a) frame the camera and
   (b) judge whether a randomly generated flame is worth showing.
   --------------------------------------------------------------------- */
var probeX = null, probeY = null;
function probe(maxPts){
  maxPts = maxPts || 20000;
  if(!probeX || probeX.length < maxPts){ probeX = new Float64Array(maxPts); probeY = new Float64Array(maxPts); }
  var x = Math.random()*2-1, y = Math.random()*2-1, fuse = FUSE;
  var m = 0, i, j, o, tx, ty, rv, qx, qy, lim = maxPts * 6;
  for(i = 0; i < lim && m < maxPts; i++){
    rv = Math.random(); j = 0;
    while(j < nxf-1 && rv >= cdf[j]) j++;
    o = j*6;
    tx = ca[o]*x + ca[o+1]*y + ca[o+2];
    ty = ca[o+3]*x + ca[o+4]*y + ca[o+5];
    variate(vStart[j], vStart[j+1], needTh[j], tx, ty);
    x = oX; y = oY;
    if(!(x > -BOUND && x < BOUND && y > -BOUND && y < BOUND)){
      x = Math.random()*2-1; y = Math.random()*2-1; fuse = FUSE; continue;
    }
    if(fuse > 0){ fuse--; continue; }
    qx = x; qy = y;
    if(finalOn){
      tx = fCo[0]*x + fCo[1]*y + fCo[2];
      ty = fCo[3]*x + fCo[4]*y + fCo[5];
      variate(fVs, fVe, fNeedTh, tx, ty);
      qx = oX; qy = oY;
      if(!(qx > -BOUND && qx < BOUND && qy > -BOUND && qy < BOUND)) continue;
    }
    probeX[m] = qx; probeY[m] = qy; m++;
  }
  if(m < 200) return {n:m, ok:false, cells:0};

  var sx = probeX.slice(0, m), sy = probeY.slice(0, m);
  sx.sort(); sy.sort();
  var lo = Math.max(0, Math.floor(m*0.004)), hi = Math.min(m-1, Math.floor(m*0.996));
  var x0 = sx[lo], x1 = sx[hi], y0 = sy[lo], y1 = sy[hi];
  var hx = Math.max(1e-5, (x1-x0)/2), hy = Math.max(1e-5, (y1-y0)/2);
  var mx = (x0+x1)/2, my = (y0+y1)/2;

  /* occupancy of a 64x64 grid over the robust bounds: a couple of cells
     means the attractor collapsed, nearly all of them means featureless
     dust, and neither is worth looking at */
  var grid = new Uint8Array(4096), cells = 0, k, gx, gy;
  for(k = 0; k < m; k++){
    gx = ((probeX[k]-x0)/(x1-x0+1e-12)*64) | 0;
    gy = ((probeY[k]-y0)/(y1-y0+1e-12)*64) | 0;
    if(gx >= 0 && gx < 64 && gy >= 0 && gy < 64){
      var gi = gy*64+gx;
      if(!grid[gi]){ grid[gi] = 1; cells++; }
    }
  }
  return {n:m, cells:cells, mx:mx, my:my, hx:hx, hy:hy,
          ok: m >= maxPts*0.35 && cells >= 520 && cells <= 3850};
}

function fitTo(p){
  if(!p || !p.hx) return false;
  var v = flame.view;
  /* bounds are measured in world space; the camera may be rotated, so the
     centre is carried back through the inverse rotation */
  var mn = Math.min(cssW, cssH);
  var zx = (cssW / mn) / p.hx, zy = (cssH / mn) / p.hy;
  v.zoom = Math.max(0.01, Math.min(zx, zy) * 0.80);
  v.cx = p.mx; v.cy = p.my;
  updateView();
  return true;
}

function autoFit(){
  compile();
  var p = probe(24000);
  if(fitTo(p)){ resetAccumulation(); return true; }
  return false;
}

/* ---------------------------------------------------------------------
   RANDOMIZE  -  biased hard toward parameters that give real images.
   Uniformly random coefficients almost always give dust.
   --------------------------------------------------------------------- */
var VPICK_IDS = [0,0,0, 1,1, 2,2,2,2,2, 3,3,3, 4,4, 5, 6,6, 7, 8,8, 9,9, 10,
                 11,11, 12, 13,13, 18, 19, 20, 27,27,27, 28,28, 29];
var VPICK = [];
(function(){ var i; for(i = 0; i < VPICK_IDS.length; i++) VPICK.push(varIndexById(VPICK_IDS[i])); })();

function gauss(){
  var u = 0, v = 0;
  while(u === 0) u = Math.random();
  while(v === 0) v = Math.random();
  return Math.sqrt(-2*Math.log(u)) * Math.cos(TAU*v);
}
function cloneFlame(f){ return JSON.parse(JSON.stringify(f)); }

/* The contraction factor is the single thing that decides whether a random
   flame is a picture or a cloud of specks.  For n similar maps each
   contracting by s, the attractor's similarity dimension is
   log(n)/log(1/s), so picking s = n^(-1/d) for a target d near 1.5-2
   aims straight at attractors that fill area instead of collapsing to
   dust.  Drawing s uniformly from [0.3, 0.9] - the obvious thing - gives
   dimension well under 1 for two transforms, which is exactly the
   scattered-fragments failure. */
function randomAffine(n, dim){
  n = n || 3; dim = dim || 1.8;
  var base = Math.pow(n, -1/dim);
  var ang = Math.random()*TAU;
  var s1 = base * (0.80 + Math.random()*0.48);
  var s2 = base * (0.80 + Math.random()*0.48);
  var shear = (Math.random()-0.5)*0.55;
  var ang2 = ang + PI/2 + shear;
  var tr = 0.55 + 0.75*(1 - base);
  return [ s1*Math.cos(ang), s2*Math.cos(ang2), (Math.random()*2-1)*tr,
           s1*Math.sin(ang), s2*Math.sin(ang2), (Math.random()*2-1)*tr ];
}

/* Variations that fold space back on itself and so build structure, versus
   the plain ones that only move things around. */
var WARP_IDS = [2, 3, 8, 9, 13, 28, 27, 6, 7, 10, 12, 19];
var CALM_IDS = [0, 1, 4, 5, 11, 18, 20, 29];

function randomXformVars(x, warpy){
  var nv = 1 + (Math.random()*3 | 0), picks = [], tot = 0, k, vidx;
  if(warpy){ picks.push(varIndexById(WARP_IDS[(Math.random()*WARP_IDS.length)|0])); }
  for(k = 0; k < nv; k++){
    vidx = Math.random() < 0.7 ? VPICK[(Math.random()*VPICK.length)|0]
                                : varIndexById(CALM_IDS[(Math.random()*CALM_IDS.length)|0]);
    if(picks.indexOf(vidx) < 0) picks.push(vidx);
  }
  for(k = 0; k < picks.length; k++){ var w = 0.2 + Math.random(); x.v[picks[k]] = w; tot += w; }
  for(k = 0; k < picks.length; k++) x.v[picks[k]] /= tot;
}

function randomCandidate(){
  var NPICK = [2,3,3,3,4,4,5];
  var sym = Math.random() < 0.42 ? [2,3,3,4,5,5,6,6,7,8][(Math.random()*10)|0] : 0;
  var n = NPICK[(Math.random()*NPICK.length) | 0];
  if(sym && n > 4) n = 4;
  var dim = 1.45 + Math.random()*0.62;
  var f = defaultFlame(), i, k, wsum = 0;
  f.xforms = [];
  var warpAt = (Math.random()*n) | 0;
  for(i = 0; i < n; i++){
    var x = mkXform(randomAffine(n, dim), {}, 0.25 + Math.random()*0.95,
                    (i/n + Math.random()*0.16) % 1);
    randomXformVars(x, i === warpAt);
    wsum += x.weight;
    f.xforms.push(x);
  }
  if(sym){
    /* a pure turn by 1/sym of a circle, picked now and then, makes the whole
       attractor repeat sym times around the origin */
    var a = TAU / sym;
    f.xforms.push(mkXform([Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0], {0:1},
                          wsum * (0.22 + Math.random()*0.35), Math.random()));
    if(Math.random() < 0.18 && n <= 3)
      f.xforms.push(mkXform([-1, 0, 0, 0, 1, 0], {0:1}, wsum * 0.3, Math.random()));
  }
  f.finalEnabled = Math.random() < 0.2;
  if(f.finalEnabled){
    var fx = mkXform([0.8+Math.random()*0.4, (Math.random()-0.5)*0.4, (Math.random()-0.5)*0.5,
                      (Math.random()-0.5)*0.4, 0.8+Math.random()*0.4, (Math.random()-0.5)*0.5], {}, 1, 0.5);
    fx.v[varIndexById([2,3,28,27,1,13][(Math.random()*6)|0])] = 1;
    f.final = fx;
  }
  f.palIndex = (Math.random()*PALETTES.length) | 0;
  f.palStops = paletteStops(f.palIndex);
  f.palOffset = Math.random();
  f.palReverse = Math.random() < 0.4;
  f.vibrancy = 0.5 + Math.random()*0.5;
  f.sparse = flame.sparse;
  f.gamma = 2.0 + Math.random()*1.0;
  f.brightness = 1.2 + Math.random()*1.0;
  f.bloom = 0.25 + Math.random()*0.5;
  f.background = flame.background.slice();
  f.view = {cx:0, cy:0, zoom:0.42, rot:0};
  return f;
}

/* Judge the candidate now compiled: a picture needs concentrated structure
   (a few dense filaments over a lot of empty space), not a dot and not fog. */
function scoreProbe(p){
  if(!p.hx || p.n < 200) return -1;
  var G = 40, grid = new Uint16Array(G*G), k, gx, gy, m = p.n, occ = 0;
  var x0 = p.mx - p.hx, y0 = p.my - p.hy, sx = G/(2*p.hx), sy = G/(2*p.hy);
  for(k = 0; k < m; k++){
    gx = ((probeX[k]-x0)*sx) | 0; gy = ((probeY[k]-y0)*sy) | 0;
    if(gx >= 0 && gx < G && gy >= 0 && gy < G) grid[gy*G+gx]++;
  }
  var cnt = [];
  for(k = 0; k < G*G; k++) if(grid[k]){ cnt.push(grid[k]); occ++; }
  cnt.sort(function(a, b){ return b - a; });
  var acc = 0, c80 = 0;
  for(k = 0; k < cnt.length && acc < m*0.8; k++){ acc += cnt[k]; c80++; }
  var cover = occ / (G*G);                 /* how much of the frame is touched */
  var conc = c80 / Math.max(1, occ);       /* low = a few dense ridges */
  var asp = p.hx / p.hy;
  var s = 0;
  if(p.n < 20000*0.5) s -= 2;
  s -= Math.abs(cover - 0.42) * 3.2;
  s -= Math.abs(conc - 0.32) * 3.6;
  if(asp < 0.3 || asp > 3.3) s -= 1.5;
  return s;
}

function randomize(seconds){
  var from = capturePose(), keep = flame, best = null, bestScore = -1e9, i, p, sc, keepAnim = animOn;
  animOn = false;
  for(i = 0; i < 40; i++){
    var cand = randomCandidate();
    flame = cand;
    compile();
    p = probe(10000);
    sc = scoreProbe(p);
    if(!p.ok) sc -= 3;
    if(sc > bestScore){ bestScore = sc; best = cand; }
    if(sc > -0.55) break;                    /* good enough: stop searching */
  }
  flame = best || keep;
  compile();
  var q = probe(24000); fitTo(q);
  animOn = keepAnim;
  switchFlame(flame, seconds, from);
}

function mutateFlame(amount, seconds){
  amount = amount === undefined ? 1 : amount;
  var from = capturePose();
  var f = cloneFlame(flame), i, k;
  for(i = 0; i < f.xforms.length; i++){
    var x = f.xforms[i];
    for(k = 0; k < 6; k++) x.co[k] += gauss()*0.075*amount;
    x.weight = Math.max(0.03, x.weight * Math.exp(gauss()*0.20*amount));
    x.color = (x.color + gauss()*0.05*amount + 1) % 1;
    for(k = 0; k < NV; k++) if(x.v[k] !== 0) x.v[k] = Math.max(0, x.v[k] + gauss()*0.08*amount);
    if(Math.random() < 0.16*amount){
      var vidx = VPICK[(Math.random()*VPICK.length)|0];
      x.v[vidx] = x.v[vidx] > 0 ? 0 : (0.25 + Math.random()*0.5);
    }
    var s = 0;
    for(k = 0; k < NV; k++) s += x.v[k];
    if(s <= 0) x.v[0] = 1;
  }
  if(Math.random() < 0.25) f.palOffset = (f.palOffset + gauss()*0.12 + 1) % 1;
  if(Math.random() < 0.12) f.vibrancy = Math.min(1, Math.max(0, f.vibrancy + gauss()*0.12));
  var keepAnim = animOn;
  animOn = false;
  flame = f;
  compile();
  var p = probe(16000);
  if(p.ok || p.cells > 60) fitTo(p);
  animOn = keepAnim;
  switchFlame(f, seconds, from);
}

/* ---------------------------------------------------------------------
   ACCUMULATION CONTROL
   The histogram is only ever cleared when a parameter actually changes.
   Everything else adds to it, which is what lets the image keep refining
   from noise to smooth over minutes.
   --------------------------------------------------------------------- */
var dirtyDisplay = true, samplesSinceTone = 0;

function resetAccumulation(){
  updateView();
  clearHistogram();
  if(gpuOn) gpuReset();
  samplesSinceTone = 0;
  dirtyDisplay = true;
}
function paramChanged(){ compile(); resetAccumulation(); }
function displayChanged(){ dirtyDisplay = true; }

/* Recolour without discarding the accumulation.  Each pixel's mean colour
   index is mapped through the new palette; where a pixel is dominated by
   one index - the usual case, and the reason structural colouring works -
   this is exactly what re-accumulating would give, and it means you can
   try palettes on a fully resolved image instead of starting over. */
function recolour(){
  buildPaletteLUT();
  if(gpuOn){
    /* the GPU accumulates finished colours and has no colour-index
       channel to remap, so a palette change restarts - which at GPU
       speed costs a fraction of a second */
    gpuUploadPalette();
    resetAccumulation();
    return;
  }
  if(!hist){ return; }
  var n = hist.length, i, d, ci;
  for(i = 0; i < n; i++){
    d = hist[i];
    if(d === 0){ hr[i] = 0; hg[i] = 0; hb[i] = 0; continue; }
    var c = hc[i] / d;
    ci = c <= 0 ? 0 : (c >= 1 ? 255 : (c*256)|0);
    hr[i] = palR[ci]*d; hg[i] = palG[ci]*d; hb[i] = palB[ci]*d;
  }
  dirtyDisplay = true;
}

function renormalize(){
  if(!hist) return;
  var s = 1 / accWeight, i, n = hist.length;
  for(i = 0; i < n; i++){ hist[i] *= s; hr[i] *= s; hg[i] *= s; hb[i] *= s; hc[i] *= s; }
  dmax *= s;
  accWeight = 1;
}

/* ---------------------------------------------------------------------
   UNDO / REDO
   --------------------------------------------------------------------- */
var undoStack = [], redoStack = [], lastCommitted = null, UNDO_MAX = 40;
function snapshot(){ return JSON.stringify(flame); }
function pushUndo(state){
  if(state === undefined) state = lastCommitted;
  if(state === null || state === undefined) return;
  if(undoStack.length && undoStack[undoStack.length-1] === state) return;
  undoStack.push(state);
  if(undoStack.length > UNDO_MAX) undoStack.shift();
  redoStack.length = 0;
  lastCommitted = snapshot();
  refreshUndoButtons();
}
function commit(){ pushUndo(lastCommitted); }
function applyState(s){
  var from = capturePose();
  lastCommitted = s;
  switchFlame(normalizeFlame(JSON.parse(s)), 0.5, from);
  syncUI();
  buildPaletteEditor();
  refreshUndoButtons();
}
function undo(){
  if(!undoStack.length) return;
  redoStack.push(snapshot());
  applyState(undoStack.pop());
  toast('Undo');
}
function redo(){
  if(!redoStack.length) return;
  undoStack.push(snapshot());
  applyState(redoStack.pop());
  toast('Redo');
}
function refreshUndoButtons(){
  $('bUndo').disabled = !undoStack.length;
  $('bRedo').disabled = !redoStack.length;
}

/* ---------------------------------------------------------------------
   SCREENSAVER
   --------------------------------------------------------------------- */
/* Fold the pose on screen back into the stored flame, so stopping the
   animation - or leaving the screensaver - keeps the image you were
   looking at instead of snapping back to the start of the loop. */
function bakeAnimation(){
  if(!ca || !nxf) return;
  var i, k, x;
  for(i = 0; i < nxf; i++){
    x = compiledXs[i];
    for(k = 0; k < 6; k++) x.co[k] = ca[i*6 + k];
  }
  if(finalOn && fCo) for(k = 0; k < 6; k++) flame.final.co[k] = fCo[k];
  if(vW0 && vSlot){
    var all = compiledXs.slice();
    if(finalOn) all.push(flame.final);
    for(i = 0; i < all.length; i++){
      for(k = vStart[i]; k < vStart[i+1]; k++) all[i].v[vSlot[k]] = vW[k];
    }
  }
  flame.view.zoom = Math.max(0.005, flame.view.zoom * viewZoomMul);
  flame.view.rot += viewRotAdd;
  flame.palOffset = (flame.palOffset + palAnimOff) % 1;
  viewZoomMul = 1; viewRotAdd = 0; palAnimOff = 0;
  animPhase = 0;
  compile();
  applyCoefs();   /* ca is now exactly the baked pose, with no motion on top */
  updateView();
}
var saverBackup = null;

function enterSaver(){
  if(saver) return;
  saver = true;
  saverEnteredAt = performance.now();
  /* the saver mutates and replaces flames as it runs; none of that is
     allowed to touch what the user was working on */
  saverBackup = snapshot();
  document.body.classList.add('ssaver');
  lastNewFlame = performance.now();
  fadeFrom = null;
  refreshAnimState();
  drawOverlay();       /* clears the handles the panel left behind */
}
function exitSaver(){
  if(!saver) return;
  saver = false;
  document.body.classList.remove('ssaver');
  fadeFrom = null;
  if(transOn){ if(settings.saverKeep) finishTransition(false); else endTransitionState(); }
  if(settings.saverKeep){
    refreshAnimState();      /* bake the pose and adopt the saver's flame */
    commit();
    toast('Kept the screensaver flame');
  } else {
    /* animOn is set directly rather than through refreshAnimState: baking
       here would write the saver's pose into the flame being restored */
    animOn = anim.on;
    if(saverBackup){
      flame = JSON.parse(saverBackup);
      lastCommitted = saverBackup;
    }
    selX = 0; selStop = 0; animPhase = 0;
    viewZoomMul = 1; viewRotAdd = 0; palAnimOff = 0;
    compile();
    accWeight = 1;
    allocate();
    toast('Your flame is back, unchanged');
  }
  saverBackup = null;
  syncUI();
  buildPaletteEditor();
  drawOverlay();
}
function nextSaverFlame(){
  /* a morph from the flame on screen to the next one: no cross-fade needed,
     and the animation keeps its phase, so nothing jumps */
  var secs = Math.max(0.3, settings.fade);
  fadeFrom = null;
  if(settings.saverMutate && Math.random() < 0.72) mutateFlame(1.35, secs); else randomize(secs);
  lastNewFlame = performance.now();
}
function stepAnimation(dt){
  animPhase += dt / Math.max(0.5, anim.loop);
  animPhase -= Math.floor(animPhase);
  applyAnimation();
  /* exponential decay of the accumulation, done by weighting new samples
     up rather than scaling five buffers every frame */
  if(gpuOn) return;        /* the GPU decays the buffer itself */
  accWeight /= Math.max(0.5, Math.min(0.995, anim.trail));
  if(accWeight > 1e18) renormalize();
}

/* Turning animation on or off changes how the histogram is used - decaying
   history versus endless progressive refinement - and how big it is. */
function refreshAnimState(){
  var want = anim.on || saver;
  if(want === animOn) return;
  if(want){
    animOn = true;
    animPhase = 0;
  } else {
    /* clear the flag first: the recompile inside bakeAnimation must lay
       down plain coefficients, not the pose with phase-zero motion on it */
    animOn = false;
    bakeAnimation();
  }
  accWeight = 1;
  allocate();
}

/* Load library entry i the way a user action would: undo step, morph,
   auto-fit when the entry has no view, UI refresh, save, toast. */
function applyLibrary(i){
  var e = LIBRARY[i];
  if(!e) return;
  commit();
  var from = capturePose();
  var f = normalizeFlame(cloneFlame(e.flame));
  if(!e.flame.view) fitQuiet(f);
  switchFlame(f, undefined, from);
  syncUI();
  buildPaletteEditor();
  commit();
  saveSoon();
  toast(e.name);
}

/* Fit f's camera to its attractor without touching the accumulation (the
   compiled arrays are left describing f; callers follow with switchFlame). */
function fitQuiet(f){
  var keep = animOn;
  animOn = false;
  flame = f;
  compile();
  fitTo(probe(24000));
  animOn = keep;
}
