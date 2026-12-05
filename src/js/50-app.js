
/* ---------------------------------------------------------------------
   PERSISTENCE  -  every access guarded, so a browser with storage
   disabled just quietly loses the memory and keeps working.
   --------------------------------------------------------------------- */
var STORE_KEY = 'fractal-flame-v2';
var HANDOFF = 'fractal-flame-handoff';
var saveTimer = 0;
function saveSoon(){
  if(!settings.store) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}
function saveNow(){
  if(!settings.store || saver) return;   /* saver flames are throwaway */
  try{
    localStorage.setItem(STORE_KEY, JSON.stringify({v:1, flame:flame, settings:settings, anim:anim}));
  }catch(e){ /* private mode, quota, disabled - not worth interrupting the user */ }
}
function loadStored(){
  var raw = null, handoff = false;
  /* a renderer restart hands the live flame across so nothing is lost */
  try{
    raw = sessionStorage.getItem(HANDOFF);
    if(raw){ sessionStorage.removeItem(HANDOFF); handoff = true; }
  }catch(e){ raw = null; }
  if(!raw){
    try{ raw = localStorage.getItem(STORE_KEY); }catch(e){ return false; }
  }
  if(!raw) return false;
  try{
    var o = JSON.parse(raw);
    if(!o || !o.flame) return false;
    flame = normalizeFlame(o.flame);
    if(o.settings){
      var k;
      for(k in settings) if(o.settings[k] !== undefined && typeof o.settings[k] === typeof settings[k]) settings[k] = o.settings[k];
    }
    if(o.anim){
      var a;
      for(a in anim) if(o.anim[a] !== undefined && typeof o.anim[a] === typeof anim[a]) anim[a] = o.anim[a];
      anim.on = false;      /* never start up already animating */
    }
    budgetPts = Math.max(20000, settings.budget*1000);
    return true;
  }catch(e){ return false; }
}

/* ---------------------------------------------------------------------
   KEYS, FULLSCREEN, RESIZE
   --------------------------------------------------------------------- */
function toggleFullscreen(){
  var d = document, e = d.documentElement;
  try{
    if(!d.fullscreenElement && !d.webkitFullscreenElement){
      if(e.requestFullscreen){ var p = e.requestFullscreen(); if(p && p['catch']) p['catch'](function(){}); }
      else if(e.webkitRequestFullscreen) e.webkitRequestFullscreen();
    } else {
      if(d.exitFullscreen){ var q = d.exitFullscreen(); if(q && q['catch']) q['catch'](function(){}); }
      else if(d.webkitExitFullscreen) d.webkitExitFullscreen();
    }
  }catch(err){}
}

window.addEventListener('keydown', function(e){
  poke();
  if(saver){
    exitSaver(); syncUI();
    if(e.key === 's' || e.key === 'S') return;
    return;
  }
  var tn = e.target && e.target.tagName;
  if(tn === 'INPUT' || tn === 'SELECT' || tn === 'TEXTAREA'){
    if((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')){ e.preventDefault(); undo(); }
    return;
  }
  var k = e.key;
  if((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')){ e.preventDefault(); if(e.shiftKey) redo(); else undo(); return; }
  if((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')){ e.preventDefault(); redo(); return; }
  if(e.ctrlKey || e.metaKey || e.altKey) return;

  if(k === ' '){ e.preventDefault(); paused = !paused; syncUI(); }
  else if(k === 'r' || k === 'R'){ commit(); randomize(); syncUI(); buildPaletteEditor(); saveSoon(); toast('New flame'); }
  else if(k === 'm' || k === 'M'){ commit(); mutateFlame(1); syncUI(); buildPaletteEditor(); saveSoon(); toast('Mutated'); }
  else if(k === 'a' || k === 'A'){ toggleAnimate(); }
  else if(k === 's' || k === 'S'){ enterSaver(); syncUI(); }
  else if(k === 'f' || k === 'F'){ toggleFullscreen(); }
  else if(k === 'h' || k === 'H'){
    hideUI = !hideUI;
    document.body.classList.toggle('hideui', hideUI);
    drawOverlay();
  }
  else if(k === 'p' || k === 'P'){ exportPNG(); }
  else if(k >= '1' && k <= '6'){
    var i = (+k) - 1;
    if(i < flame.xforms.length){ selX = i; syncTransformUI(); drawOverlay(); }
  }
});

window.addEventListener('pointerdown', function(){ poke(); if(saver){ exitSaver(); syncUI(); } }, true);
window.addEventListener('pointermove', function(){
  poke();
  if(saver && !justEntered()) { exitSaver(); syncUI(); }
}, {passive:true});
var saverEnteredAt = 0;
function justEntered(){ return performance.now() - saverEnteredAt < 700; }

var resizeTimer = 0;
window.addEventListener('resize', function(){
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(function(){
    allocate();
    updateMultLabel();
    drawPalBar();
    drawOverlay();
  }, 120);
});

/* ---------------------------------------------------------------------
   INIT
   --------------------------------------------------------------------- */
(function init(){
  var i, o;
  var ps = $('selPreset');
  o = document.createElement('option'); o.value = '-1'; o.textContent = 'Classic IFS presets…'; ps.appendChild(o);
  for(i = 0; i < PRESETS.length; i++){
    o = document.createElement('option'); o.value = String(i); o.textContent = PRESETS[i].name; ps.appendChild(o);
  }
  var sel = $('selPal');
  o = document.createElement('option'); o.value = '-1'; o.textContent = 'Custom'; sel.appendChild(o);
  for(i = 0; i < PALETTES.length; i++){
    o = document.createElement('option'); o.value = String(i); o.textContent = PALETTES[i].name;
    sel.appendChild(o);
  }

  buildAffine();
  buildVariationList();

  var restored = loadStored();
  compile();
  allocate();
  if(!restored) autoFit(); else resetAccumulation();

  lastCommitted = snapshot();
  lastInput = performance.now();
  syncUI();
  buildPaletteEditor();
  drawOverlay();
  requestAnimationFrame(frame);
})();

window.flameApp = {
  get flame(){ return flame; },
  settings: settings,
  anim: anim,
  animate: function(on){ if(on !== anim.on) toggleAnimate(); },
  preset: applyPreset,
  library: function(){ return LIBRARY; },
  applyLibrary: function(i){ applyLibrary(i); },
  setRenderer: function(mode){ var s = $('selRend'); s.value = mode; s.dispatchEvent(new Event('change', {bubbles:true})); },
  randomize: function(){ randomize(); syncUI(); buildPaletteEditor(); },
  mutate: function(a){ mutateFlame(a); syncUI(); buildPaletteEditor(); },
  probe: function(){ return probe(20000); },
  enterSaver: function(){ enterSaver(); syncUI(); },
  nextSaver: nextSaverFlame,
  exitSaver: function(){ exitSaver(); syncUI(); },
  iterate: function(n){ iterate(n); dirtyDisplay = true; },
  render: function(){ toneMap(); dirtyDisplay = false; },
  get phase(){ return animPhase; },
  poseSnapshot: function(u){
    var keep = animPhase, out, i;
    animPhase = u; applyAnimation();
    out = Array.prototype.slice.call(ca);
    for(i = 0; i < vW.length; i++) out.push(vW[i]);
    out.push(viewZoomMul, viewRotAdd, palAnimOff);
    animPhase = keep; applyAnimation();
    return out;
  },
  benchGPU: function(frames, rounds){
    if(!gpuOn) return null;
    var k = gpuK, i;
    if(rounds) gpuK = rounds;
    gpuUploadFlame(); gpuRender(0.016); gl.finish();
    var t0 = performance.now();
    for(i = 0; i < frames; i++) gpuRender(0.016);
    gl.finish();
    var ms = performance.now() - t0;
    var pts = frames * gpuK * GP * GP;
    var out = {frames: frames, rounds: gpuK, ms: ms, msPerFrame: ms/frames,
               samplesPerSec: pts / (ms/1000), cells: histW*histH};
    gpuK = k;
    return out;
  },
  gpu: function(){ return {on: gpuOn, why: gpuWhy, rounds: gpuK, particles: GP*GP,
                           dmax: gpuDmax, cells: histW*histH}; },
  stats: function(){ return {samples: totalSamples, dmax: gpuOn ? gpuDmax : dmax, hist: histW + 'x' + histH,
                             quality: totalSamples/(histW*histH)}; }
};

