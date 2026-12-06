/* =====================================================================
   MORPHING between flames
   A morph blends two "poses" (everything a flame looks like) and writes
   the in-between pose into the compiled arrays every frame.  `flame`
   itself is already the TARGET and stays a valid flame throughout: the
   look fields and the view are borrowed (written with the in-between
   values, hidden from JSON by a toJSON that substitutes the target's),
   and are put back exactly when the morph ends.
   ===================================================================== */
var transOn = false;
var trans = null;
var DEFAULT_MORPH = 1.6;
var TONE_KEYS = ['gamma', 'brightness', 'vibrancy', 'sparse', 'bloom', 'bloomRadius',
                 'saturation', 'highlights', 'estimator', 'vignette'];

function smootherstep(t){ t = t < 0 ? 0 : (t > 1 ? 1 : t); return t*t*t*(t*(t*6 - 15) + 10); }
function lerp(a, b, t){ return a + (b - a) * t; }
function wrapPi(a){ a = (a + PI) % TAU; if(a < 0) a += TAU; return a - PI; }
function finite(v, d){ return (typeof v === 'number' && isFinite(v)) ? v : d; }

/* affine map -> [rotation, scale x, shear, scale y, tx, ty]:
   M = R(rot) * [[sx, k], [0, sy]], so a morph turns shapes instead of
   shrinking them through zero the way a plain coefficient blend does */
function decomp(co){
  var a = co[0], b = co[1], d = co[3], e = co[4];
  var sx = Math.sqrt(a*a + d*d);
  var th = sx > 1e-9 ? Math.atan2(d, a) : 0;
  var c = Math.cos(th), s = Math.sin(th);
  return [th, sx, c*b + s*e, -s*b + c*e, co[2], co[5]];
}
function geo(a, b, t){
  if(a * b > 1e-12) return (a < 0 ? -1 : 1) * Math.exp(lerp(Math.log(Math.abs(a)), Math.log(Math.abs(b)), t));
  return lerp(a, b, t);
}
function pairPose(da, db, t, out){
  var th = da[0] + wrapPi(db[0] - da[0]) * t;
  var sx = geo(da[1], db[1], t), sy = geo(da[3], db[3], t), k = lerp(da[2], db[2], t);
  var c = Math.cos(th), s = Math.sin(th);
  out[0] = finite(c*sx, 0);      out[3] = finite(s*sx, 0);
  out[1] = finite(c*k - s*sy, 0); out[4] = finite(s*k + c*sy, 0);
  out[2] = finite(lerp(da[4], db[4], t), 0);
  out[5] = finite(lerp(da[5], db[5], t), 0);
}

function linearVars(){ var v = zeroVars(); v[0] = 1; return v; }   /* VARS[0] is linear */

/* everything a flame looks like, copied out of flame object f */
function poseOfFlame(f){
  var xs = [], i, tot = 0, p = {x: [], tone: {}, view: {}};
  for(i = 0; i < f.xforms.length; i++) if(f.xforms[i].enabled && f.xforms[i].weight > 0) xs.push(f.xforms[i]);
  if(!xs.length) xs = f.xforms.slice(0, 1);
  for(i = 0; i < xs.length; i++) tot += xs[i].weight;
  if(tot <= 0) tot = 1;
  for(i = 0; i < xs.length; i++)
    p.x.push({co: xs[i].co.slice(), w: xs[i].weight / tot, col: xs[i].color, v: xs[i].v.slice()});
  p.finOn = !!f.finalEnabled;
  p.fin = p.finOn ? {co: f.final.co.slice(), w: 1, col: f.final.color, v: f.final.v.slice()}
                  : {co: [1,0,0,0,1,0], w: 1, col: 0.5, v: linearVars()};
  for(i = 0; i < TONE_KEYS.length; i++) p.tone[TONE_KEYS[i]] = f[TONE_KEYS[i]];
  p.bg = f.background.slice();
  p.view = {cx: f.view.cx, cy: f.view.cy, zoom: f.view.zoom, rot: f.view.rot};
  p.lut = lutOf(f, new Float32Array(768));
  return p;
}

/* what is on screen now, without any animated motion: the stored flame, or
   the in-between pose while a morph is running */
function capturePose(){
  if(transOn && trans && flame === trans.flame){
    var c = trans.cur, p = {x: [], tone: {}, view: {}}, i;
    for(i = 0; i < c.x.length; i++)
      p.x.push({co: c.x[i].co.slice(), w: c.x[i].w, col: c.x[i].col, v: c.x[i].v.slice()});
    p.finOn = trans.finOn;
    p.fin = {co: c.fin.co.slice(), w: 1, col: c.fin.col, v: c.fin.v.slice()};
    for(i = 0; i < TONE_KEYS.length; i++) p.tone[TONE_KEYS[i]] = flame[TONE_KEYS[i]];
    p.bg = flame.background.slice();
    p.view = {cx: flame.view.cx, cy: flame.view.cy, zoom: flame.view.zoom, rot: flame.view.rot};
    var tl = lutOf(flame, new Float32Array(768)), m = palMix;
    p.lut = new Float32Array(768);
    for(i = 0; i < 768; i++) p.lut[i] = palFrom ? palFrom[i] * (1 - m) + tl[i] * m : tl[i];
    return p;
  }
  return poseOfFlame(flame);
}

function xfCost(a, b){
  var s = 0, k;
  for(k = 0; k < 6; k++) s += Math.abs(a.co[k] - b.co[k]);
  return s + 0.6 * Math.abs(a.col - b.col) + 0.3 * Math.abs(a.w - b.w);
}
function copyXf(x, w){ return {co: x.co.slice(), w: w, col: x.col, v: x.v.slice()}; }

function endTransitionState(){
  if(trans && trans.flame && trans.flame.toJSON){ try{ delete trans.flame.toJSON; }catch(e){} }
  transOn = false; trans = null; palFrom = null; palMix = 1;
}

/* Replace the live flame with f (normalized), morphing from `from` (a pose;
   default: what is on screen now) over `seconds` (default 1.6; 0 = cut). */
function switchFlame(f, seconds, from){
  seconds = (seconds === undefined || seconds === null) ? DEFAULT_MORPH : seconds;
  if(!from) from = capturePose();
  endTransitionState();
  flame = f;
  selX = 0; selStop = 0;
  if(seconds <= 0.001 || !ca){
    compile();
    resetAccumulation();
    return;
  }
  var to = poseOfFlame(f), i, j, k, o;
  var nA = from.x.length, nB = to.x.length, N = Math.max(nA, nB);

  /* pair the transforms by similarity; the shorter side gets zero-weight
     copies of the leftovers, which then fade in (or out) in place */
  var cand = [];
  for(i = 0; i < nA; i++) for(j = 0; j < nB; j++) cand.push([xfCost(from.x[i], to.x[j]), i, j]);
  cand.sort(function(a, b){ return a[0] - b[0]; });
  var usedA = [], usedB = [], A = [], B = [], tgtSlot = [];
  for(k = 0; k < cand.length; k++){
    i = cand[k][1]; j = cand[k][2];
    if(usedA[i] || usedB[j]) continue;
    usedA[i] = usedB[j] = true;
    A.push(from.x[i]); B.push(to.x[j]); tgtSlot.push(j);
  }
  for(i = 0; i < nA; i++) if(!usedA[i]){ A.push(from.x[i]); B.push(copyXf(from.x[i], 0)); tgtSlot.push(-1); }
  for(j = 0; j < nB; j++) if(!usedB[j]){ A.push(copyXf(to.x[j], 0)); B.push(to.x[j]); tgtSlot.push(j); }

  var tg = cloneFlame(f);
  var finOn = from.finOn || to.finOn;
  var tr = {
    t: 0, dur: seconds, flame: f, tg: tg, N: N, finOn: finOn,
    A: A, B: B, dA: [], dB: [], fA: from.fin, fB: to.fin,
    dFA: decomp(from.fin.co), dFB: decomp(to.fin.co),
    from: from, to: to,
    cur: {x: [], fin: {co: [1,0,0,0,1,0], col: 0.5, v: zeroVars()}}
  };
  for(i = 0; i < N; i++){
    tr.dA.push(decomp(A[i].co)); tr.dB.push(decomp(B[i].co));
    tr.cur.x.push({co: [1,0,0,0,1,0], w: 0, col: 0, v: zeroVars()});
  }

  /* hidden target for JSON: look fields, view and final.co are borrowed during the morph */
  Object.defineProperty(f, 'toJSON', {configurable: true, writable: true, enumerable: false, value: function(){
    var o = {}, key, n;
    for(key in this) o[key] = this[key];
    for(n = 0; n < TONE_KEYS.length; n++) o[TONE_KEYS[n]] = tg[TONE_KEYS[n]];
    o.background = tg.background.slice();
    o.view = {cx: tg.view.cx, cy: tg.view.cy, zoom: tg.view.zoom, rot: tg.view.rot};
    o.final = {enabled: this.final.enabled, weight: this.final.weight, color: this.final.color,
               co: tg.final.co.slice(), v: this.final.v.slice()};
    return o;
  }});

  /* the target compiled the ordinary way (sets every shared array), then
     the structure is widened to cover both flames */
  palFrom = from.lut; palMix = 0;
  compile();

  nxf = N;
  ca = new Float64Array(N * 6);
  cdf = new Float64Array(N);
  xcol = new Float64Array(N);
  var ids = [], slots = [], starts = [0], nth = [], any, need;
  var lists = [];
  for(i = 0; i < N; i++) lists.push([A[i].v, B[i].v]);
  if(finOn) lists.push([from.fin.v, to.fin.v]);
  for(i = 0; i < lists.length; i++){
    any = false; need = 0;
    for(k = 0; k < NV; k++){
      if(lists[i][0][k] !== 0 || lists[i][1][k] !== 0){
        ids.push(VARS[k].id); slots.push(k); any = true;
        if(VNEEDTH[k]) need = 1;
      }
    }
    if(!any){ ids.push(0); slots.push(0); }
    starts.push(ids.length); nth.push(need);
  }
  vId = new Int32Array(ids);
  vSlot = new Int32Array(slots);
  vW = new Float64Array(ids.length);
  vW0 = new Float64Array(ids.length);
  vStart = new Int32Array(starts);
  needTh = new Uint8Array(nth);
  finalOn = finOn;
  if(finOn){ fVs = starts[N]; fVe = starts[N+1]; fNeedTh = nth[N]; fCo = new Float64Array(6); }
  compiledXs = tr.cur.x;
  animSlot = [];
  for(i = 0; i < f.xforms.length; i++) animSlot[i] = -1;
  var tx = activeXforms();
  for(k = 0; k < tgtSlot.length; k++){
    if(tgtSlot[k] < 0) continue;
    var fi = f.xforms.indexOf(tx[tgtSlot[k]]);
    if(fi >= 0) animSlot[fi] = k;
  }
  tr.ca = ca;
  trans = tr;
  transOn = true;
  transPose(0);
}

/* write the in-between pose for eased position e in [0,1] */
function transPose(e){
  var tr = trans, f = tr.flame, cur = tr.cur, i, k, n, tot = 0, run;
  for(i = 0; i < tr.N; i++){
    var a = tr.A[i], b = tr.B[i], c = cur.x[i];
    pairPose(tr.dA[i], tr.dB[i], e, c.co);
    c.w = lerp(a.w, b.w, e); tot += c.w;
    c.col = lerp(a.col, b.col, e);
    for(k = 0; k < NV; k++) c.v[k] = lerp(a.v[k], b.v[k], e);
  }
  if(tot <= 0) tot = 1;
  run = 0;
  for(i = 0; i < tr.N; i++){
    run += cur.x[i].w / tot; cdf[i] = run; xcol[i] = cur.x[i].col;
    for(k = vStart[i]; k < vStart[i+1]; k++) vW0[k] = cur.x[i].v[vSlot[k]];
  }
  cdf[tr.N - 1] = 1;
  if(tr.finOn){
    pairPose(tr.dFA, tr.dFB, e, cur.fin.co);
    cur.fin.col = lerp(tr.fA.col, tr.fB.col, e);
    for(k = 0; k < NV; k++) cur.fin.v[k] = lerp(tr.fA.v[k], tr.fB.v[k], e);
    for(k = 0; k < 6; k++) f.final.co[k] = cur.fin.co[k];
    for(k = vStart[tr.N]; k < vStart[tr.N+1]; k++) vW0[k] = cur.fin.v[vSlot[k]];
  }
  var ta = tr.from.tone, tb = tr.to.tone;
  for(n = 0; n < TONE_KEYS.length; n++) f[TONE_KEYS[n]] = lerp(ta[TONE_KEYS[n]], tb[TONE_KEYS[n]], e);
  for(k = 0; k < 3; k++) f.background[k] = lerp(tr.from.bg[k], tr.to.bg[k], e);
  var va = tr.from.view, vb = tr.to.view;
  f.view.cx = lerp(va.cx, vb.cx, e); f.view.cy = lerp(va.cy, vb.cy, e);
  f.view.zoom = Math.exp(lerp(Math.log(Math.max(1e-4, va.zoom)), Math.log(Math.max(1e-4, vb.zoom)), e));
  f.view.rot = va.rot + wrapPi(vb.rot - va.rot) * e;
  palMix = e;
  if(!animOn) applyCoefs();      /* an animated flame gets this from stepAnimation, right after */
  updateView();
  buildPaletteLUT();
}

function finishTransition(hard){
  if(!trans) { transOn = false; return; }
  var f = trans.flame, tg = trans.tg, n, k;
  if(flame === f){
    for(n = 0; n < TONE_KEYS.length; n++) f[TONE_KEYS[n]] = tg[TONE_KEYS[n]];
    for(k = 0; k < 3; k++) f.background[k] = tg.background[k];
    f.view.cx = tg.view.cx; f.view.cy = tg.view.cy; f.view.zoom = tg.view.zoom; f.view.rot = tg.view.rot;
    for(k = 0; k < 6; k++) f.final.co[k] = tg.final.co[k];
  }
  endTransitionState();
  if(flame === f){
    compile();
    updateView();
    /* the decaying trail already shows the target pose, so the image keeps
       refining from it instead of restarting from noise */
    if(hard) resetAccumulation(); else dirtyDisplay = true;
  }
}

function stepTransition(dt){
  if(!transOn || !trans) return;
  if(flame !== trans.flame || ca !== trans.ca){ finishTransition(false); return; }   /* something else recompiled */
  trans.t += dt / trans.dur;
  if(trans.t >= 1){ finishTransition(false); return; }
  transPose(smootherstep(trans.t));
}

/* A user edit during a morph would be overwritten by the next morph frame:
   jump to the end of the morph first. */
function settleMorph(){ if(transOn) finishTransition(false); }

/* The flame as text.  During a morph the tone, background, view and final
   fields of the live object hold in-between values; anything that stores or
   shares the flame gets where the morph is heading instead. */
function flameJSON(indent){
  if(!transOn || !trans || trans.flame !== flame) return JSON.stringify(flame, null, indent);
  var o = JSON.parse(JSON.stringify(flame)), tg = trans.tg, n, k;
  for(n = 0; n < TONE_KEYS.length; n++) o[TONE_KEYS[n]] = tg[TONE_KEYS[n]];
  for(k = 0; k < 3; k++) o.background[k] = tg.background[k];
  o.view = {cx: tg.view.cx, cy: tg.view.cy, zoom: tg.view.zoom, rot: tg.view.rot};
  for(k = 0; k < 6; k++) o.final.co[k] = tg.final.co[k];
  return JSON.stringify(o, null, indent);
}
