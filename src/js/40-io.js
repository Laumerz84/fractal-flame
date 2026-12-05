
/* ---------------------------------------------------------------------
   IMPORT / EXPORT OF PARAMETERS
   --------------------------------------------------------------------- */
function normalizeFlame(f){
  if(!f || typeof f !== 'object') throw new Error('not an object');
  if(!Array.isArray(f.xforms) || f.xforms.length < 1) throw new Error('no transforms');
  var out = defaultFlame(), i, k;
  out.xforms = [];
  for(i = 0; i < Math.min(6, f.xforms.length); i++){
    var s = f.xforms[i] || {};
    var x = mkXform([1,0,0,0,1,0], {}, 1, 0.5);
    if(Array.isArray(s.co)) for(k = 0; k < 6; k++) x.co[k] = num(s.co[k], x.co[k]);
    if(Array.isArray(s.v)) for(k = 0; k < Math.min(NV, s.v.length); k++) x.v[k] = num(s.v[k], 0);
    x.weight = Math.max(0.001, num(s.weight, 1));
    x.color = Math.min(1, Math.max(0, num(s.color, 0.5)));
    x.enabled = s.enabled !== false;
    out.xforms.push(x);
  }
  while(out.xforms.length < 2) out.xforms.push(mkXform(randomAffine(), {0:1}, 0.5, Math.random()));
  out.finalEnabled = !!f.finalEnabled;
  if(f.final && Array.isArray(f.final.co)){
    var fx = mkXform([1,0,0,0,1,0], {}, 1, 0.5);
    for(k = 0; k < 6; k++) fx.co[k] = num(f.final.co[k], fx.co[k]);
    if(Array.isArray(f.final.v)) for(k = 0; k < Math.min(NV, f.final.v.length); k++) fx.v[k] = num(f.final.v[k], 0);
    fx.color = Math.min(1, Math.max(0, num(f.final.color, 0.5)));
    out.final = fx;
  }
  if(Array.isArray(f.palStops) && f.palStops.length >= 2){
    out.palStops = [];
    for(i = 0; i < f.palStops.length; i++){
      var st = f.palStops[i];
      if(!st || !Array.isArray(st.c)) continue;
      out.palStops.push({p: Math.min(1, Math.max(0, num(st.p, 0))),
                         c: [clamp01(num(st.c[0],0)), clamp01(num(st.c[1],0)), clamp01(num(st.c[2],0))]});
    }
    if(out.palStops.length < 2) out.palStops = paletteStops(0);
  }
  out.palIndex = (typeof f.palIndex === 'number' && f.palIndex >= -1 && f.palIndex < PALETTES.length) ? f.palIndex : -1;
  out.palOffset = clamp01(num(f.palOffset, 0));
  out.palReverse = !!f.palReverse;
  if(Array.isArray(f.background)) out.background = [clamp01(num(f.background[0],0)), clamp01(num(f.background[1],0)), clamp01(num(f.background[2],0))];
  out.transparentBg = !!f.transparentBg;
  out.gamma = Math.min(4, Math.max(0.5, num(f.gamma, 2.2)));
  out.brightness = Math.min(6, Math.max(0.1, num(f.brightness, 1.6)));
  out.vibrancy = clamp01(num(f.vibrancy, 0.7));
  out.sparse = Math.min(8, Math.max(0, num(f.sparse, 1.2)));
  out.bloom = Math.min(2, Math.max(0, num(f.bloom, 0.45)));
  out.bloomRadius = Math.min(3, Math.max(0.3, num(f.bloomRadius, 1)));
  out.saturation = Math.min(2, Math.max(0, num(f.saturation, 1.1)));
  out.highlights = clamp01(num(f.highlights, 0.6));
  out.estimator = Math.min(3, Math.max(0, num(f.estimator, 1)));
  out.vignette = clamp01(num(f.vignette, 0.2));
  if(f.view){
    out.view = {cx:num(f.view.cx,0), cy:num(f.view.cy,0),
                zoom:Math.max(0.005, Math.min(600, num(f.view.zoom, 0.42))), rot:num(f.view.rot,0)};
  }
  return out;
}
function num(v, d){ return (typeof v === 'number' && isFinite(v)) ? v : d; }
function clamp01(v){ return v < 0 ? 0 : (v > 1 ? 1 : v); }

$('bDump').addEventListener('click', function(){
  $('json').value = JSON.stringify(flame, null, 1);
  toast('Exported to the box');
});
$('bCopyJson').addEventListener('click', function(){
  var t = $('json');
  if(!t.value) t.value = JSON.stringify(flame, null, 1);
  t.select();
  var ok = false;
  try{ ok = document.execCommand('copy'); }catch(e){ ok = false; }
  if(!ok && navigator.clipboard){
    navigator.clipboard.writeText(t.value).then(function(){ toast('Copied'); },
      function(){ toast('Select the text and copy manually'); });
    return;
  }
  toast(ok ? 'Copied to clipboard' : 'Select the text and copy manually');
});
$('bLoad').addEventListener('click', function(){
  try{
    var f = normalizeFlame(JSON.parse($('json').value));
    commit();
    flame = f;
    selX = 0; selStop = 0;
    compile(); resetAccumulation();
    syncUI(); buildPaletteEditor(); commit(); saveSoon();
    toast('Imported');
  }catch(err){ toast('Could not read that JSON: ' + err.message); }
});
$('bDefault').addEventListener('click', function(){
  commit();
  flame = defaultFlame();
  selX = 0; selStop = 0;
  compile(); autoFit(); syncUI(); buildPaletteEditor(); commit(); saveSoon();
  toast('Reset to the default flame');
});

/* ---------------------------------------------------------------------
   PNG EXPORT  -  re-accumulates at the target size rather than scaling
   the screen image up, so a 4x print is genuinely 4x the detail.
   --------------------------------------------------------------------- */
var exporting = false;
var MAX_EXPORT_CELLS = 8000000;

function showBusy(title, msg){
  $('busyTitle').textContent = title;
  $('busyMsg').textContent = msg;
  $('barfill').style.width = '0%';
  $('busy').classList.add('on');
}
function hideBusy(){ $('busy').classList.remove('on'); }
function setProgress(p){ $('barfill').style.width = Math.round(p*100) + '%'; }

function downloadBlob(blob, name){
  try{
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(url); if(a.parentNode) a.parentNode.removeChild(a); }, 5000);
  }catch(e){ toast('The browser blocked the download'); }
}

function exportPNG(){
  if(exporting) return;
  var m = settings.pngMult;
  var w = Math.max(16, Math.round(outW*m)), h = Math.max(16, Math.round(outH*m));
  if(w*h > MAX_EXPORT_CELLS){
    var k = Math.sqrt(MAX_EXPORT_CELLS/(w*h));
    w = Math.round(w*k); h = Math.round(h*k);
  }
  var cells = w*h, H, R, G, B, C;
  try{
    H = new Float32Array(cells); R = new Float32Array(cells);
    G = new Float32Array(cells); B = new Float32Array(cells); C = new Float32Array(cells);
  }catch(err){ toast('Not enough memory for ' + w + '×' + h); return; }

  var save = {hist:hist, hr:hr, hg:hg, hb:hb, hc:hc, hw:histW, hh:histH, ss:SS,
              dmax:dmax, accW:accWeight, total:totalSamples,
              x:stX, y:stY, c:stC, fuse:stFuse};
  hist = H; hr = R; hg = G; hb = B; hc = C;
  histW = w; histH = h; SS = 1; dmax = 0; accWeight = 1; totalSamples = 0;
  updateView(); reseedPoint();

  var target = Math.round(cells * 30), done = 0, cancelled = false;
  exporting = true;
  showBusy('Rendering PNG', w + '×' + h + ' · ' + fmtNum(target) + ' samples');
  $('busyCancel').onclick = function(){ cancelled = true; };

  function restore(){
    hist = save.hist; hr = save.hr; hg = save.hg; hb = save.hb; hc = save.hc;
    histW = save.hw; histH = save.hh; SS = save.ss;
    dmax = save.dmax; accWeight = save.accW; totalSamples = save.total;
    stX = save.x; stY = save.y; stC = save.c; stFuse = save.fuse;
    updateView();
    exporting = false;
    hideBusy();
    dirtyDisplay = true;
  }

  function step(){
    if(cancelled){ restore(); toast('Export cancelled'); return; }
    var t0 = performance.now();
    while(performance.now() - t0 < 26 && done < target){
      var n = Math.min(300000, target - done);
      iterate(n);
      done += n;
    }
    setProgress(done/target);
    $('busyMsg').textContent = w + '×' + h + ' · ' + fmtNum(done) + ' / ' + fmtNum(target) + ' samples';
    if(done < target){ requestAnimationFrame(step); return; }
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var cx = cv.getContext('2d');
    var id = cx.createImageData(w, h);
    toneMapTo(H, R, G, B, w, h, id.data, flame.transparentBg);
    cx.putImageData(id, 0, 0);
    if(cv.toBlob){
      cv.toBlob(function(blob){
        if(blob) downloadBlob(blob, 'flame-' + Date.now() + '.png');
        else toast('PNG encoding failed');
        restore();
      }, 'image/png');
    } else {
      downloadDataURL(cv.toDataURL('image/png'));
      restore();
    }
  }
  requestAnimationFrame(step);
}
function downloadDataURL(url){
  var a = document.createElement('a');
  a.href = url; a.download = 'flame-' + Date.now() + '.png';
  document.body.appendChild(a); a.click();
  setTimeout(function(){ if(a.parentNode) a.parentNode.removeChild(a); }, 3000);
}
$('bPng').addEventListener('click', exportPNG);


/* ---------------------------------------------------------------------
   ANIMATION CONTROL AND WEBM RECORDING
   captureStream reads the flame canvas only - the control panel and the
   transform overlay live on other elements, so the recording is clean
   even while the busy dialog is up.
   --------------------------------------------------------------------- */
function toggleAnimate(){
  anim.on = !anim.on;
  refreshAnimState();
  syncUI();
  drawOverlay();
  saveSoon();
  toast(anim.on ? ('Animating - ' + Math.round(anim.loop) + 's loop') : 'Stopped; pose kept');
}

var recording = false, recStop = 0, recorder = null, recStream = null;

function pickRecMime(){
  var c = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'], i;
  if(typeof MediaRecorder === 'undefined') return '';
  for(i = 0; i < c.length; i++){
    if(!MediaRecorder.isTypeSupported || MediaRecorder.isTypeSupported(c[i])) return c[i];
  }
  return '';
}

function recordLoop(){
  if(recording || exporting) return;
  var mime = pickRecMime();
  var rc = activeCanvas();
  if(!mime || !rc.captureStream){ toast('This browser cannot record video'); return; }
  try{ recStream = rc.captureStream(30); }
  catch(e){ toast('Canvas capture unavailable: ' + e.message); return; }

  var chunks = [];
  try{
    recorder = new MediaRecorder(recStream, {mimeType: mime, videoBitsPerSecond: 16000000});
  }catch(e){ toast('Recorder failed: ' + e.message); stopRecStream(); return; }

  recorder.ondataavailable = function(e){ if(e.data && e.data.size) chunks.push(e.data); };
  recorder.onstop = function(){
    stopRecStream();
    recording = false; recorder = null;
    hideBusy();
    if(chunks.length){
      downloadBlob(new Blob(chunks, {type: mime}), 'flame-' + Date.now() + '.webm');
      toast('Saved a ' + Math.round(anim.loop) + 's seamless loop');
    } else {
      toast('Nothing was recorded');
    }
    syncUI();
  };

  /* start at phase zero so the last frame lands exactly on the first */
  if(!anim.on){ anim.on = true; refreshAnimState(); }
  animPhase = 0;
  accWeight = 1;
  resetAccumulation();
  applyAnimation();
  /* fill the histogram before the first frame is captured, or the clip
     opens on a cloud of noise */
  if(gpuOn){ gpuUploadFlame(); gpuIterate(12); gpuReduce(); gpuReadDmax(); gpuToneMap();
             gpuComposite(1, null); }
  else { iterate(Math.min(2500000, histW * histH * 4)); toneMap(); }

  recording = true;
  recStop = performance.now() + Math.max(1, anim.loop) * 1000;
  showBusy('Recording ' + outW + '×' + outH,
           'one ' + Math.round(anim.loop) + 's loop at 30fps - it will loop seamlessly');
  $('busyCancel').onclick = function(){ recStop = 0; };
  try{ recorder.start(200); }
  catch(e){ recording = false; hideBusy(); stopRecStream(); toast('Recorder failed to start'); return; }
  syncUI();
}

function stopRecStream(){
  if(!recStream) return;
  try{
    var t = recStream.getTracks(), i;
    for(i = 0; i < t.length; i++) t[i].stop();
  }catch(e){}
  recStream = null;
}

function tickRecording(){
  if(!recording) return;
  var total = Math.max(1, anim.loop) * 1000;
  var left = recStop - performance.now();
  setProgress(1 - Math.max(0, left) / total);
  if(left <= 0 && recorder && recorder.state === 'recording'){
    try{ recorder.stop(); }catch(e){ recording = false; hideBusy(); }
  }
}
