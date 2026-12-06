
/* ---------------------------------------------------------------------
   TRANSFORM OVERLAY  -  the unit triangle (0,0)(1,0)(0,1) carried through
   each affine map, with draggable corners.
   --------------------------------------------------------------------- */
var selX = 0;            /* index into flame.xforms, or -1 for the final */
function selXform(){ return selX < 0 ? flame.final : flame.xforms[selX]; }

/* While animating, the drawn coefficients are the animated ones, so the
   handles ride along with the structure instead of floating at the pose
   the flame happens to have at phase zero. */
function poseCo(idx){
  var base = idx < 0 ? flame.final.co : (flame.xforms[idx] ? flame.xforms[idx].co : null);
  if(!base || !animOn || !ca) return base;
  if(idx < 0) return fCo ? [fCo[0], fCo[1], fCo[2], fCo[3], fCo[4], fCo[5]] : base;
  var ci = animSlot[idx];
  if(ci === undefined || ci < 0) return base;
  var o = ci * 6;
  return [ca[o], ca[o+1], ca[o+2], ca[o+3], ca[o+4], ca[o+5]];
}

function triPoints(co){
  return [ worldToScreen(co[2], co[5]),
           worldToScreen(co[0]+co[2], co[3]+co[5]),
           worldToScreen(co[1]+co[2], co[4]+co[5]) ];
}
function xformColor(x, alpha){
  var s = sortedStops();
  var t = x.color + flame.palOffset; t -= Math.floor(t);
  if(flame.palReverse) t = 1 - t;
  var c = sampleStops(s, t);
  var m = Math.max(c[0], c[1], c[2]);
  if(m < 0.05) return 'rgba(210,214,222,' + alpha + ')';   /* dark palette entry */
  var k = 1/m;
  return 'rgba(' + Math.round(c[0]*k*255) + ',' + Math.round(c[1]*k*255) + ',' +
         Math.round(c[2]*k*255) + ',' + alpha + ')';
}

/* Edit handles are off by default.  They show when asked for with E (or the
   checkbox), and automatically while the Shape tab is open. */
var handlesPref = null, activeTab = 'look', overlayDrawn = true;
function handlesOn(){
  if(handlesPref !== null) return handlesPref;
  return activeTab === 'shape' && !hideUI;
}
function drawOverlay(){
  var on = !saver && handlesOn();
  if(!on && !overlayDrawn) return;      /* nothing on it: leave the canvas alone */
  ctxO.clearRect(0, 0, cssW, cssH);
  overlayDrawn = on;
  if(!on) return;
  var list = [], i;
  for(i = 0; i < flame.xforms.length; i++) list.push({x:flame.xforms[i], i:i});
  if(flame.finalEnabled) list.push({x:flame.final, i:-1});

  for(var n = 0; n < list.length; n++){
    var x = list[n].x, idx = list[n].i, sel = (idx === selX);
    var p = triPoints(poseCo(idx));
    var col = xformColor(x, sel ? 0.95 : 0.42);
    ctxO.lineWidth = sel ? 2 : 1;
    ctxO.setLineDash(idx < 0 ? [6,4] : []);
    ctxO.strokeStyle = col;
    ctxO.beginPath();
    ctxO.moveTo(p[0][0], p[0][1]);
    ctxO.lineTo(p[1][0], p[1][1]);
    ctxO.lineTo(p[2][0], p[2][1]);
    ctxO.closePath();
    ctxO.stroke();
    if(sel){
      ctxO.fillStyle = xformColor(x, 0.045);
      ctxO.fill();
    }
    ctxO.setLineDash([]);
    if(!x.enabled && idx >= 0){
      ctxO.strokeStyle = 'rgba(255,255,255,.25)';
      ctxO.beginPath();
      ctxO.moveTo(p[1][0], p[1][1]); ctxO.lineTo(p[2][0], p[2][1]); ctxO.stroke();
    }
    var labels = ['O','X','Y'];
    for(i = 0; i < 3; i++){
      ctxO.beginPath();
      ctxO.arc(p[i][0], p[i][1], sel ? 6 : 4, 0, TAU);
      ctxO.fillStyle = sel ? col : 'rgba(0,0,0,.55)';
      ctxO.fill();
      ctxO.strokeStyle = col; ctxO.lineWidth = 1.5; ctxO.stroke();
      if(sel){
        ctxO.fillStyle = 'rgba(255,255,255,.85)';
        ctxO.font = '10px ui-monospace,Menlo,Consolas,monospace';
        ctxO.textAlign = 'center'; ctxO.textBaseline = 'middle';
        ctxO.fillText(labels[i], p[i][0], p[i][1] - 13);
      }
    }
    if(sel){
      ctxO.fillStyle = 'rgba(255,255,255,.7)';
      ctxO.font = '11px ui-sans-serif,system-ui,sans-serif';
      ctxO.textAlign = 'left'; ctxO.textBaseline = 'bottom';
      ctxO.fillText(idx < 0 ? 'final' : ('transform ' + (idx+1)), p[0][0] + 10, p[0][1] - 8);
    }
  }
}

/* ---------------------------------------------------------------------
   DIRECT MANIPULATION
   --------------------------------------------------------------------- */
var drag = null;
function allTriangles(){
  var l = [], i;
  for(i = 0; i < flame.xforms.length; i++) l.push({co:poseCo(i), idx:i});
  if(flame.finalEnabled) l.push({co:poseCo(-1), idx:-1});
  return l;
}
function hitHandle(mx, my){
  var l = allTriangles(), modes = ['o','x','y'], i, k, best = null, bd = 13;
  for(i = l.length - 1; i >= 0; i--){
    var p = triPoints(l[i].co);
    for(k = 0; k < 3; k++){
      var d = Math.hypot(p[k][0]-mx, p[k][1]-my);
      var bias = (l[i].idx === selX) ? 3 : 0;
      if(d - bias < bd){ bd = d - bias; best = {mode:modes[k], idx:l[i].idx}; }
    }
  }
  return best;
}
function hitTriangle(mx, my){
  var l = allTriangles(), i;
  for(i = l.length - 1; i >= 0; i--){
    var p = triPoints(l[i].co);
    if(pointInTri(mx, my, p[0], p[1], p[2])) return l[i].idx;
  }
  return null;
}
function pointInTri(px, py, a, b, c){
  var d1 = (px-b[0])*(a[1]-b[1]) - (a[0]-b[0])*(py-b[1]);
  var d2 = (px-c[0])*(b[1]-c[1]) - (b[0]-c[0])*(py-c[1]);
  var d3 = (px-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(py-a[1]);
  var neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  var pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(neg && pos);
}

/* Pointers on the picture.  One pointer pans (or drags a handle when the
   handles are showing); two pointers pinch: zoom about their midpoint, and
   twisting them rotates the view.  A pinch edits only the view, never a
   transform, so a second finger landing mid-drag just drops the drag. */
var ptrs = {}, pinch = null;
function ptrCount(){ var n = 0, k; for(k in ptrs) n++; return n; }
function ptrList(){ var l = [], k; for(k in ptrs) l.push(ptrs[k]); return l; }
function clampZoom(z){ return Math.max(0.005, Math.min(600, z)); }

function startPinch(){
  var l = ptrList(), a = l[0], b = l[1], v = flame.view;
  var mx = (a.x + b.x)/2, my = (a.y + b.y)/2;
  pinch = {d0: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y)), a0: Math.atan2(b.y - a.y, b.x - a.x),
           z0: v.zoom, r0: v.rot, w0: screenToWorld(mx, my), pre: snapshot(), armed: false};
}
function movePinch(){
  var l = ptrList(), a = l[0], b = l[1], v = flame.view;
  if(!a || !b || !pinch) return;
  var mx = (a.x + b.x)/2, my = (a.y + b.y)/2;
  var d = Math.hypot(b.x - a.x, b.y - a.y), an = Math.atan2(b.y - a.y, b.x - a.x);
  if(!pinch.armed){
    if(Math.abs(d - pinch.d0) < 4 && Math.abs(an - pinch.a0) < 0.03) return;
    pinch.armed = true;
    pushUndo(pinch.pre);
  }
  v.zoom = clampZoom(pinch.z0 * d / pinch.d0);
  v.rot = pinch.r0 - (an - pinch.a0);
  updateView();
  var after = screenToWorld(mx, my);
  v.cx += pinch.w0[0] - after[0];
  v.cy += pinch.w0[1] - after[1];
  resetAccumulation();
  syncViewUI();
}

cvO.addEventListener('pointerdown', function(e){
  settleMorph();
  poke();
  if(saver){ exitSaver(); return; }
  var r = cvO.getBoundingClientRect();
  var mx = e.clientX - r.left, my = e.clientY - r.top;
  ptrs[e.pointerId] = {x: mx, y: my};
  try{ cvO.setPointerCapture(e.pointerId); }catch(err){}
  if(ptrCount() === 2){
    drag = null;                       /* a second finger turns the gesture into a pinch */
    startPinch();
    return;
  }
  if(ptrCount() > 2) return;
  var hit = null, idx = null;
  if(handlesOn()){
    hit = hitHandle(mx, my);
    idx = hit ? hit.idx : hitTriangle(mx, my);
    if(idx === -1 && !flame.finalEnabled) idx = null;
  }
  /* Nothing is edited on pointerdown.  A drag only becomes an edit once the
     pointer has actually travelled - otherwise a click to focus the window,
     or a mouse that twitches a pixel while clicking, silently rewrites the
     transform you happened to click near. */
  if(idx === null || idx === undefined){
    drag = {mode:'pan', sx:mx, sy:my, armed:false, pre:snapshot()};
  } else {
    selX = idx;
    syncTransformUI();
    drawOverlay();
    drag = {mode: hit ? hit.mode : 'move', idx: idx, sx: mx, sy: my, armed: false,
            pre: snapshot(), shift: e.shiftKey, alt: e.altKey || e.metaKey};
  }
});

cvO.addEventListener('pointermove', function(e){
  poke();
  var r = cvO.getBoundingClientRect();
  var mx = e.clientX - r.left, my = e.clientY - r.top;
  if(ptrs[e.pointerId]){ ptrs[e.pointerId].x = mx; ptrs[e.pointerId].y = my; }
  if(pinch){ movePinch(); return; }
  if(!drag) return;

  if(!drag.armed){
    if(Math.hypot(mx - drag.sx, my - drag.sy) < 3) return;   /* dead zone */
    drag.armed = true;
    if(drag.mode === 'pan'){
      pushUndo(drag.pre);
      drag.cx = flame.view.cx; drag.cy = flame.view.cy;
    } else {
      if(animOn){
        /* editing a moving target is hopeless; bake the pose under the
           cursor and stop, which leaves every handle exactly where it is */
        anim.on = false;
        refreshAnimState();
        syncUI();
        toast('Animation stopped - pose kept for editing');
      }
      pushUndo(drag.pre);
      /* capture the starting geometry now, after any bake */
      var xs0 = drag.idx < 0 ? flame.final : flame.xforms[drag.idx];
      var w0 = screenToWorld(drag.sx, drag.sy);
      drag.co = xs0.co.slice();
      drag.w0 = w0;
      drag.a0 = Math.atan2(w0[1] - drag.co[5], w0[0] - drag.co[2]);
      drag.l0 = Math.max(1e-6, Math.hypot(w0[0] - drag.co[2], w0[1] - drag.co[5]));
    }
  }

  if(drag.mode === 'pan'){
    var s = vZoom * Math.min(cssW, cssH) / 2;
    var ax = (mx - drag.sx)/s, ay = -(my - drag.sy)/s;
    flame.view.cx = drag.cx - (ax*vcos + ay*vsin);
    flame.view.cy = drag.cy - (-ax*vsin + ay*vcos);
    resetAccumulation();
    return;
  }

  var w = screenToWorld(mx, my);
  var x = drag.idx < 0 ? flame.final : flame.xforms[drag.idx];
  var d = drag.co, ox = d[2], oy = d[5];

  if(drag.mode === 'move' || drag.mode === 'o'){
    if(drag.mode === 'o'){ x.co[2] = w[0]; x.co[5] = w[1]; }
    else { x.co[2] = d[2] + (w[0]-drag.w0[0]); x.co[5] = d[5] + (w[1]-drag.w0[1]); }
  } else if(drag.shift){
    /* rigid rotation of both basis vectors */
    var ang = Math.atan2(w[1]-oy, w[0]-ox) - drag.a0;
    var cs = Math.cos(ang), sn = Math.sin(ang);
    x.co[0] = d[0]*cs - d[3]*sn; x.co[3] = d[0]*sn + d[3]*cs;
    x.co[1] = d[1]*cs - d[4]*sn; x.co[4] = d[1]*sn + d[4]*cs;
  } else if(drag.alt){
    /* uniform scale of both basis vectors */
    var k = Math.max(1e-4, Math.hypot(w[0]-ox, w[1]-oy) / drag.l0);
    x.co[0] = d[0]*k; x.co[3] = d[3]*k; x.co[1] = d[1]*k; x.co[4] = d[4]*k;
  } else if(drag.mode === 'x'){
    x.co[0] = w[0] - ox; x.co[3] = w[1] - oy;
  } else {
    x.co[1] = w[0] - ox; x.co[4] = w[1] - oy;
  }
  syncAffineFields();
  paramChanged();
});

function endDrag(e){
  delete ptrs[e.pointerId];
  try{ cvO.releasePointerCapture(e.pointerId); }catch(err){}
  if(pinch){
    var wasArmed = pinch.armed;
    if(ptrCount() < 2){ pinch = null; if(wasArmed){ lastCommitted = snapshot(); saveSoon(); } }
    /* the finger left on the glass does not start a pan from where it is */
    if(ptrCount() === 1){ drag = null; }
    return;
  }
  if(!drag) return;
  var was = drag.armed;
  drag = null;
  if(was){ lastCommitted = snapshot(); saveSoon(); }
}
cvO.addEventListener('pointerup', endDrag);
cvO.addEventListener('pointercancel', endDrag);

cvO.addEventListener('dblclick', function(){
  if(saver) return;
  commit(); autoFit(); syncViewUI(); saveSoon();
});

/* zoom about a screen point, keeping the world point under it fixed */
function zoomAt(mx, my, factor){
  var before = screenToWorld(mx, my);
  flame.view.zoom = clampZoom(flame.view.zoom * factor);
  updateView();
  var after = screenToWorld(mx, my);
  flame.view.cx += before[0] - after[0];
  flame.view.cy += before[1] - after[1];
  resetAccumulation();
  syncViewUI();
}
var wheelCommitTimer = 0;
cvO.addEventListener('wheel', function(e){
  settleMorph();
  e.preventDefault();
  poke();
  if(saver){ exitSaver(); return; }
  var r = cvO.getBoundingClientRect();
  var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  if(!wheelCommitTimer) lastCommitted = snapshot();
  zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-dy * 0.0016));
  clearTimeout(wheelCommitTimer);
  wheelCommitTimer = setTimeout(function(){ wheelCommitTimer = 0; commit(); saveSoon(); }, 450);
}, {passive:false});

/* ---------------------------------------------------------------------
   PARAMETER EDITOR UI
   --------------------------------------------------------------------- */
var affInputs = [], varRows = [], varSliders = [], varOuts = [], showActiveOnly = false;
var AFFN = ['a','b','c','d','e','f'];

function buildAffine(){
  var wrap = $('affine'), i;
  wrap.innerHTML = '';
  affInputs = [];
  for(i = 0; i < 6; i++){
    var lab = document.createElement('label');
    var sp = document.createElement('span'); sp.textContent = AFFN[i];
    var inp = document.createElement('input');
    inp.type = 'number'; inp.step = '0.01';
    lab.appendChild(sp); lab.appendChild(inp);
    wrap.appendChild(lab);
    affInputs.push(inp);
    (function(k){
      inp.addEventListener('input', function(){
        var v = parseFloat(inp.value);
        if(!isFinite(v)) return;
        selXform().co[k] = v;
        paramChanged();
      });
      inp.addEventListener('change', function(){ commit(); });
      inp.addEventListener('focus', function(){ lastCommitted = snapshot(); });
    })(i);
  }
}

function buildVariationList(){
  var wrap = $('vlist'), i;
  wrap.innerHTML = '';
  varRows = []; varSliders = []; varOuts = [];
  for(i = 0; i < NV; i++){
    var row = document.createElement('div'); row.className = 'vrow';
    var lab = document.createElement('label'); lab.textContent = VARS[i].name;
    var sl = document.createElement('input');
    sl.type = 'range'; sl.min = '-1'; sl.max = '1.5'; sl.step = '0.01'; sl.value = '0';
    var out = document.createElement('output'); out.textContent = '0';
    row.appendChild(lab); row.appendChild(sl); row.appendChild(out);
    wrap.appendChild(row);
    varRows.push(row); varSliders.push(sl); varOuts.push(out);
    (function(k, slider, o, r){
      slider.addEventListener('input', function(){
        var v = parseFloat(slider.value);
        selXform().v[k] = v;
        o.textContent = v.toFixed(2);
        r.classList.toggle('act', v !== 0);
        paramChanged();
      });
      slider.addEventListener('pointerdown', function(){ lastCommitted = snapshot(); });
      slider.addEventListener('change', function(){ commit(); });
    })(i, sl, out, row);
  }
}

function buildTabs(){
  var wrap = $('xtabs'), i;
  wrap.innerHTML = '';
  function tab(label, idx, dis){
    var b = document.createElement('button');
    b.textContent = label;
    if(idx === selX) b.classList.add('on');
    if(dis) b.classList.add('off');
    b.addEventListener('click', function(){ selX = idx; syncTransformUI(); drawOverlay(); });
    wrap.appendChild(b);
  }
  for(i = 0; i < flame.xforms.length; i++) tab(String(i+1), i, !flame.xforms[i].enabled);
  if(flame.finalEnabled) tab('F', -1, false);
}

function syncAffineFields(){
  var co = selXform().co, i;
  for(i = 0; i < 6; i++){
    if(document.activeElement !== affInputs[i]) affInputs[i].value = co[i].toFixed(4);
  }
}

function syncTransformUI(){
  if(selX >= flame.xforms.length) selX = flame.xforms.length - 1;
  if(selX < -1) selX = 0;
  if(selX === -1 && !flame.finalEnabled) selX = 0;
  var x = selXform(), i;
  buildTabs();
  syncAffineFields();
  $('sXw').value = Math.min(3, x.weight); $('oXw').textContent = x.weight.toFixed(2);
  $('sXc').value = x.color; $('oXc').textContent = x.color.toFixed(3);
  $('sXw').disabled = (selX === -1);
  $('bDelX').disabled = (selX === -1) || flame.xforms.length <= 2;
  $('bTogX').disabled = (selX === -1);
  $('bTogX').textContent = (selX >= 0 && !x.enabled) ? 'Enable' : 'Disable';
  $('bTogX').classList.toggle('on', selX >= 0 && !x.enabled);
  $('bAddX').disabled = flame.xforms.length >= 6;
  for(i = 0; i < NV; i++){
    var v = x.v[i] || 0;
    varSliders[i].value = v;
    varOuts[i].textContent = v.toFixed(2);
    varRows[i].classList.toggle('act', v !== 0);
    varRows[i].style.display = (showActiveOnly && v === 0) ? 'none' : '';
  }
}

function syncUI(){
  $('sVib').value = flame.vibrancy;      $('oVib').textContent = flame.vibrancy.toFixed(2);
  $('sGamma').value = flame.gamma;       $('oGamma').textContent = flame.gamma.toFixed(2);
  $('sBright').value = flame.brightness; $('oBright').textContent = flame.brightness.toFixed(2);
  $('sSparse').value = flame.sparse;     $('oSparse').textContent = flame.sparse.toFixed(2);
  var li;
  for(li = 0; li < LOOK.length; li++){
    var lk = LOOK[li];
    $(lk.s).value = flame[lk.f]; $(lk.o).textContent = flame[lk.f].toFixed(2);
  }
  syncViewUI();
  $('cBg').value = rgb2hex(flame.background);
  $('kTrans').checked = flame.transparentBg;
  $('selPal').value = String(flame.palIndex);
  $('sPalOff').value = flame.palOffset;  $('oPalOff').textContent = flame.palOffset.toFixed(2);
  $('kPalRev').checked = flame.palReverse;
  $('kFinal').checked = flame.finalEnabled;
  $('kSaverAuto').checked = settings.saverAuto;
  $('sIdle').value = settings.idle;       $('oIdle').textContent = settings.idle + 's';
  $('sInterval').value = settings.interval; $('oInterval').textContent = settings.interval + 's';
  $('sFade').value = settings.fade;       $('oFade').textContent = settings.fade.toFixed(1) + 's';
  $('sLoop').value = anim.loop;           $('oLoop').textContent = Math.round(anim.loop) + 's';
  $('sRot').value = anim.rotate;          $('oRot').textContent = String(anim.rotate);
  $('sPulse').value = anim.pulse;         $('oPulse').textContent = anim.pulse.toFixed(2);
  $('sDrift').value = anim.drift;         $('oDrift').textContent = anim.drift.toFixed(2);
  $('sMorph').value = anim.morph;         $('oMorph').textContent = anim.morph.toFixed(2);
  $('sCam').value = anim.camera;          $('oCam').textContent = anim.camera.toFixed(2);
  $('sPalT').value = anim.palette;        $('oPalT').textContent = String(anim.palette);
  $('sTrail').value = anim.trail;         $('oTrail').textContent = anim.trail.toFixed(3);
  $('bAnim').classList.toggle('on', anim.on);
  $('bAnimP').classList.toggle('on', anim.on);
  $('bAnimP').textContent = anim.on ? 'Stop  A' : 'Animate  A';
  $('bRec').disabled = recording;
  $('bRec').textContent = recording ? 'Recording' : 'Record loop';
  $('kSaverMut').checked = settings.saverMutate;
  $('kSaverKeep').checked = settings.saverKeep;
  $('sScale').value = settings.renderScale; $('oScale').textContent = Math.round(settings.renderScale*100) + '%';
  $('kSS').checked = settings.ss === 2;
  $('selRend').value = settings.renderer;
  $('oRend').textContent = gpuOn ? 'GPU' : 'CPU';
  $('kAdapt').checked = settings.adaptive;
  $('sBudget').disabled = settings.adaptive || gpuOn;
  $('kStore').checked = settings.store;
  $('selMult').value = String(settings.pngMult);
  $('bPause').classList.toggle('on', paused);
  $('icPause').style.display = paused ? 'none' : '';
  $('icPlay').style.display = paused ? '' : 'none';
  $('bPause').setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  $('bPanel').classList.toggle('on', !hideUI);
  $('kHandles').checked = handlesOn();
  document.body.classList.toggle('handles', handlesOn());
  $('bSaver').classList.toggle('on', saver);
  $('bVfilter').classList.toggle('on', showActiveOnly);
  updateMultLabel();
  syncTransformUI();
  refreshUndoButtons();
}
/* Look fields that are display-only: the slider id, readout id and field. */
var LOOK = [
  {s:'sBloom', o:'oBloom',  f:'bloom'},
  {s:'sBloomR',o:'oBloomR', f:'bloomRadius'},
  {s:'sSat',   o:'oSat',    f:'saturation'},
  {s:'sHigh',  o:'oHigh',   f:'highlights'},
  {s:'sEst',   o:'oEst',    f:'estimator'},
  {s:'sVig',   o:'oVig',    f:'vignette'}
];
/* zoom and rotation readouts follow the view, which the mouse also moves */
function syncViewUI(){
  var v = flame.view;
  if(!v) return;
  var z = $('sZoom'), r = $('sRotV');
  if(document.activeElement !== z) z.value = Math.log(v.zoom);
  if(document.activeElement !== r) r.value = Math.round(((v.rot * 180/PI + 180) % 360 + 360) % 360 - 180);
  $('oZoom').textContent = (v.zoom < 10 ? v.zoom.toFixed(2) : v.zoom.toFixed(1)) + '×';
  $('oRotV').textContent = Math.round(((v.rot * 180/PI + 180) % 360 + 360) % 360 - 180) + '°';
}
function updateMultLabel(){
  var m = settings.pngMult;
  $('oMult').textContent = (outW*m) + '×' + (outH*m);
}

/* ---------------------------------------------------------------------
   PALETTE EDITOR
   The upper strip is the gradient as authored, with the stop handles
   lined up under it; the lower strip is the palette actually in use,
   after rotation and reverse.
   --------------------------------------------------------------------- */
var selStop = 0;
function drawPalBar(){
  var c = $('palbar');
  var w = Math.max(40, c.clientWidth), h = 34;
  var dp = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(w*dp); c.height = Math.round(h*dp);
  var g = c.getContext('2d');
  g.setTransform(dp, 0, 0, dp, 0, 0);
  var s = sortedStops(), i, col;
  for(i = 0; i < w; i++){
    col = sampleStops(s, i/(w-1));
    g.fillStyle = rgb2hex(col);
    g.fillRect(i, 0, 1.5, 21);
  }
  g.fillStyle = 'rgba(255,255,255,.18)';
  g.fillRect(0, 21, w, 1);
  for(i = 0; i < w; i++){
    var t = Math.min(255, Math.round(i/(w-1)*255));
    g.fillStyle = 'rgb(' + Math.round(palR[t]*255) + ',' + Math.round(palG[t]*255) + ',' + Math.round(palB[t]*255) + ')';
    g.fillRect(i, 22, 1.5, 12);
  }
}

function buildPaletteEditor(){
  var wrap = $('palstops');
  wrap.innerHTML = '';
  var s = flame.palStops, i;
  if(selStop >= s.length) selStop = s.length - 1;
  for(i = 0; i < s.length; i++){
    (function(k){
      var d = document.createElement('div');
      d.className = 'stop' + (k === selStop ? ' sel' : '');
      d.style.left = (s[k].p*100) + '%';
      d.style.background = rgb2hex(s[k].c);
      d.addEventListener('pointerdown', function(e){
        e.stopPropagation();
        e.preventDefault();
        lastCommitted = snapshot();
        selStop = k;
        buildPaletteEditor();
        syncStopEditor();
        var rect = wrap.getBoundingClientRect();
        function mv(ev){
          var p = Math.min(1, Math.max(0, (ev.clientX - rect.left)/Math.max(1, rect.width)));
          flame.palStops[k].p = p;
          d.style.left = (p*100) + '%';
          $('stopPos').value = p.toFixed(3);
          flame.palIndex = -1; $('selPal').value = '-1';
          recolour(); drawPalBar();
        }
        function up(){
          window.removeEventListener('pointermove', mv);
          window.removeEventListener('pointerup', up);
          commit();
        }
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
      });
      wrap.appendChild(d);
    })(i);
  }
  drawPalBar();
  syncStopEditor();
}

function syncStopEditor(){
  var s = flame.palStops;
  if(!s.length) return;
  if(selStop >= s.length) selStop = 0;
  $('stopColor').value = rgb2hex(s[selStop].c);
  $('stopPos').value = s[selStop].p.toFixed(3);
  $('stopDel').disabled = s.length <= 2;
  $('palNote').textContent = s.length + ' stops · click the bar to add one, drag to move, ✕ to delete.';
}

$('palbar').addEventListener('pointerdown', function(e){
  var r = $('palbar').getBoundingClientRect();
  var p = Math.min(1, Math.max(0, (e.clientX - r.left)/Math.max(1, r.width)));
  commit();
  var c = sampleStops(sortedStops(), p);
  flame.palStops.push({p:p, c:c});
  flame.palStops.sort(function(a,b){ return a.p - b.p; });
  var i;
  for(i = 0; i < flame.palStops.length; i++) if(flame.palStops[i].p === p){ selStop = i; break; }
  flame.palIndex = -1; $('selPal').value = '-1';
  recolour();
  buildPaletteEditor();
  commit();
});
$('stopColor').addEventListener('input', function(){
  flame.palStops[selStop].c = hex2rgb($('stopColor').value);
  flame.palIndex = -1; $('selPal').value = '-1';
  recolour(); buildPaletteEditor();
});
$('stopColor').addEventListener('change', function(){ commit(); });
$('stopColor').addEventListener('focus', function(){ lastCommitted = snapshot(); });
$('stopPos').addEventListener('input', function(){
  var v = parseFloat($('stopPos').value);
  if(!isFinite(v)) return;
  flame.palStops[selStop].p = Math.min(1, Math.max(0, v));
  flame.palIndex = -1; $('selPal').value = '-1';
  recolour(); buildPaletteEditor();
});
$('stopDel').addEventListener('click', function(){
  if(flame.palStops.length <= 2) return;
  commit();
  flame.palStops.splice(selStop, 1);
  selStop = Math.max(0, selStop - 1);
  flame.palIndex = -1; $('selPal').value = '-1';
  recolour(); buildPaletteEditor(); commit();
});

/* ---------------------------------------------------------------------
   CONTROL WIRING
   --------------------------------------------------------------------- */
function poke(){ lastInput = performance.now(); }
/* def (optional) returns the value a double-click resets the slider to */
function bindSlider(sid, oid, setter, fmt, after, def){
  var s = $(sid), o = $(oid);
  s.addEventListener('pointerdown', function(){ lastCommitted = snapshot(); });
  s.addEventListener('keydown', function(){ if(lastCommitted === null) lastCommitted = snapshot(); });
  s.addEventListener('input', function(){
    var v = parseFloat(s.value);
    settleMorph();
    setter(v);
    o.textContent = fmt(v);
    after();
  });
  s.addEventListener('change', function(){ commit(); saveSoon(); });
  if(def){
    s.addEventListener('dblclick', function(){ settleMorph();
      lastCommitted = snapshot();
      s.value = def();
      s.dispatchEvent(new Event('input', {bubbles:true}));
      s.dispatchEvent(new Event('change', {bubbles:true}));
    });
  }
}
var DEF = defaultFlame(), DANIM = {loop:24, rotate:1, pulse:0.25, drift:0.18, morph:0.30, camera:0.20, palette:0, trail:0.975};
function dflt(k){ return function(){ return DEF[k]; }; }
function danim(k){ return function(){ return DANIM[k]; }; }
function f2(v){ return v.toFixed(2); }
function f3(v){ return v.toFixed(3); }
function fs(v){ return Math.round(v) + 's'; }

bindSlider('sVib','oVib', function(v){ flame.vibrancy = v; }, f2, displayChanged, dflt('vibrancy'));
bindSlider('sGamma','oGamma', function(v){ flame.gamma = v; }, f2, displayChanged, dflt('gamma'));
bindSlider('sBright','oBright', function(v){ flame.brightness = v; }, f2, displayChanged, dflt('brightness'));
bindSlider('sSparse','oSparse', function(v){ flame.sparse = v; }, f2, displayChanged, dflt('sparse'));
(function(){
  /* the v2 look fields never restart accumulation: only the display redraws */
  LOOK.forEach(function(lk){
    bindSlider(lk.s, lk.o, function(v){ flame[lk.f] = v; }, f2, displayChanged, dflt(lk.f));
  });
})();
bindSlider('sZoom','oZoom', function(v){ flame.view.zoom = clampZoom(Math.exp(v)); }, function(){ return flame.view.zoom.toFixed(2) + '×'; },
           function(){ resetAccumulation(); syncViewUI(); }, function(){ return Math.log(0.42); });
bindSlider('sRotV','oRotV', function(v){ flame.view.rot = v * PI/180; }, function(v){ return Math.round(v) + '°'; },
           function(){ resetAccumulation(); }, function(){ return 0; });
bindSlider('sPalOff','oPalOff', function(v){ flame.palOffset = v; }, f2, function(){ recolour(); drawPalBar(); }, function(){ return 0; });
bindSlider('sIdle','oIdle', function(v){ settings.idle = v; }, fs, function(){});
bindSlider('sInterval','oInterval', function(v){ settings.interval = v; }, fs, function(){});
bindSlider('sFade','oFade', function(v){ settings.fade = v; }, function(v){ return v.toFixed(1)+'s'; }, function(){});
bindSlider('sLoop','oLoop',   function(v){ anim.loop = v; },   function(v){ return Math.round(v)+'s'; }, function(){}, danim('loop'));
bindSlider('sRot','oRot',     function(v){ anim.rotate = v; }, function(v){ return String(Math.round(v)); }, function(){}, danim('rotate'));
bindSlider('sPulse','oPulse', function(v){ anim.pulse = v; },  f2, function(){}, danim('pulse'));
bindSlider('sDrift','oDrift', function(v){ anim.drift = v; },  f2, function(){}, danim('drift'));
bindSlider('sMorph','oMorph', function(v){ anim.morph = v; },  f2, function(){}, danim('morph'));
bindSlider('sCam','oCam',     function(v){ anim.camera = v; }, f2, function(){}, danim('camera'));
bindSlider('sPalT','oPalT',   function(v){ anim.palette = v; },function(v){ return String(Math.round(v)); }, function(){}, danim('palette'));
bindSlider('sTrail','oTrail', function(v){ anim.trail = v; },  f3, function(){}, danim('trail'));
bindSlider('sXw','oXw', function(v){ if(selX >= 0) selXform().weight = v; }, f2, paramChanged);
bindSlider('sXc','oXc', function(v){ selXform().color = v; }, f3, function(){ paramChanged(); drawOverlay(); });
bindSlider('sScale','oScale', function(v){ settings.renderScale = v; },
           function(v){ return Math.round(v*100)+'%'; },
           function(){ allocate(); updateMultLabel(); });
bindSlider('sBudget','oBudget', function(v){ settings.budget = v; budgetPts = v*1000; },
           function(v){ return Math.round(v)+'k'; }, function(){});

$('cBg').addEventListener('input', function(){
  flame.background = hex2rgb($('cBg').value);
  displayChanged();
});
$('cBg').addEventListener('change', function(){ commit(); saveSoon(); });
$('cBg').addEventListener('focus', function(){ lastCommitted = snapshot(); });
$('kTrans').addEventListener('change', function(){ flame.transparentBg = $('kTrans').checked; saveSoon(); });
$('kPalRev').addEventListener('change', function(){
  commit(); flame.palReverse = $('kPalRev').checked; recolour(); drawPalBar(); saveSoon();
});
$('kSaverAuto').addEventListener('change', function(){ settings.saverAuto = $('kSaverAuto').checked; saveSoon(); });
$('kSaverMut').addEventListener('change', function(){ settings.saverMutate = $('kSaverMut').checked; saveSoon(); });
$('kSaverKeep').addEventListener('change', function(){ settings.saverKeep = $('kSaverKeep').checked; saveSoon(); });
$('kAdapt').addEventListener('change', function(){
  settings.adaptive = $('kAdapt').checked; $('sBudget').disabled = settings.adaptive; saveSoon();
});
$('selRend').addEventListener('change', function(){
  var want = $('selRend').value;
  if(want === settings.renderer) return;
  settings.renderer = want;
  gpuWhy = '';
  allocate(); updateMultLabel(); syncUI(); saveSoon();
  toast(want === 'cpu' ? 'CPU renderer' : 'GPU renderer');
});
$('kSS').addEventListener('change', function(){
  settings.ss = $('kSS').checked ? 2 : 1; allocate(); updateMultLabel(); saveSoon();
});
$('kStore').addEventListener('change', function(){
  settings.store = $('kStore').checked;
  if(!settings.store){ try{ localStorage.removeItem(STORE_KEY); }catch(e){} } else saveSoon();
});
$('kFinal').addEventListener('change', function(){
  commit();
  flame.finalEnabled = $('kFinal').checked;
  if(!flame.finalEnabled && selX === -1) selX = 0;
  paramChanged(); syncTransformUI(); drawOverlay(); saveSoon();
});
$('selPal').addEventListener('change', function(){
  var v = parseInt($('selPal').value, 10);
  if(v < 0) return;
  commit();
  flame.palIndex = v;
  flame.palStops = paletteStops(v);
  selStop = 0;
  recolour(); buildPaletteEditor(); commit(); saveSoon();
});
$('selMult').addEventListener('change', function(){
  settings.pngMult = parseInt($('selMult').value, 10); updateMultLabel(); saveSoon();
});

function doRandomize(){ commit(); randomize(); libCleared(); syncUI(); buildPaletteEditor(); saveSoon(); toast('New flame'); }
function doMutate(){ commit(); mutateFlame(1); libCleared(); syncUI(); buildPaletteEditor(); saveSoon(); toast('Mutated'); }
function doFit(){ commit(); autoFit(); syncViewUI(); saveSoon(); toast('Framed'); }
function togglePause(){ paused = !paused; syncUI(); }
function toggleSaver(){ if(saver) exitSaver(); else enterSaver(); syncUI(); }
function setPanelHidden(h){
  hideUI = h;
  document.body.classList.toggle('hideui', hideUI);
  syncUI(); drawOverlay();
}
function toggleHandles(){ handlesPref = !handlesOn(); syncUI(); drawOverlay(); }
$('bRandom').addEventListener('click', doRandomize);
$('bMutate').addEventListener('click', doMutate);
$('bPause').addEventListener('click', togglePause);
$('bFit').addEventListener('click', doFit);
$('bSaver').addEventListener('click', toggleSaver);
$('bFull').addEventListener('click', toggleFullscreen);
$('bAnim').addEventListener('click', function(){ toggleAnimate(); });
$('bAnimP').addEventListener('click', function(){ toggleAnimate(); });
$('bRec').addEventListener('click', recordLoop);
$('bShot').addEventListener('click', function(){ exportPNG(); });
$('bHide').addEventListener('click', function(){ setPanelHidden(true); });
$('bPanel').addEventListener('click', function(){ setPanelHidden(!hideUI); });
$('bUndo').addEventListener('click', undo);
$('bRedo').addEventListener('click', redo);
$('kHandles').addEventListener('change', function(){ handlesPref = $('kHandles').checked; syncUI(); drawOverlay(); });

$('bAddX').addEventListener('click', function(){
  if(flame.xforms.length >= 6) return;
  commit();
  flame.xforms.push(mkXform(randomAffine(), {0:1}, 0.5, Math.random()));
  selX = flame.xforms.length - 1;
  paramChanged(); syncTransformUI(); drawOverlay(); commit();
});
$('bDelX').addEventListener('click', function(){
  if(selX < 0 || flame.xforms.length <= 2) return;
  commit();
  flame.xforms.splice(selX, 1);
  selX = Math.max(0, selX - 1);
  paramChanged(); syncTransformUI(); drawOverlay(); commit();
});
$('bTogX').addEventListener('click', function(){
  if(selX < 0) return;
  commit();
  selXform().enabled = !selXform().enabled;
  paramChanged(); syncTransformUI(); drawOverlay(); commit();
});
$('bXreset').addEventListener('click', function(){
  commit(); selXform().co = [1,0,0,0,1,0];
  syncAffineFields(); paramChanged(); commit();
});
function rotateSel(deg){
  commit();
  var co = selXform().co, a = deg*PI/180, cs = Math.cos(a), sn = Math.sin(a);
  var A = co[0], B = co[1], D = co[3], E = co[4];
  co[0] = cs*A - sn*D; co[3] = sn*A + cs*D;
  co[1] = cs*B - sn*E; co[4] = sn*B + cs*E;
  syncAffineFields(); paramChanged(); commit();
}
$('bXrotL').addEventListener('click', function(){ rotateSel(-15); });
$('bXrotR').addEventListener('click', function(){ rotateSel(15); });
$('bXscale').addEventListener('click', function(){
  commit();
  var co = selXform().co, i;
  for(i = 0; i < 6; i++) if(i !== 2 && i !== 5) co[i] *= 0.9;
  syncAffineFields(); paramChanged(); commit();
});
$('bVfilter').addEventListener('click', function(){
  showActiveOnly = !showActiveOnly;
  $('bVfilter').classList.toggle('on', showActiveOnly);
  syncTransformUI();
});
$('bVclear').addEventListener('click', function(){
  commit();
  var x = selXform(), i;
  for(i = 0; i < NV; i++) x.v[i] = 0;
  x.v[0] = 1;
  paramChanged(); syncTransformUI(); commit();
});
