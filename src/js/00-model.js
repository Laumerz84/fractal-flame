
/* =====================================================================
   FRACTAL FLAME  (Draves & Reckase)
   An iterated function system rendered by the chaos game, with the three
   departures from a textbook IFS that make it look like art:
     1. non-linear variation functions applied after each affine map,
     2. logarithmic density display,
     3. structural colouring - a colour index carried by the point itself.
   ===================================================================== */

var TAU = Math.PI * 2, PI = Math.PI;
var EPS = 1e-10;
var FUSE = 20;            /* iterations discarded after every reseed */
var BOUND = 1e6;          /* |x| or |y| past this means the orbit escaped */

/* ---------------------------------------------------------------------
   VARIATIONS - formulas from the flam3 source.
   CONVENTION: theta = atan2(tx, ty).  x FIRST, y SECOND.  This is the
   reverse of the usual atan2(y, x); getting it backwards still renders a
   perfectly plausible image, just the wrong fractal.
   --------------------------------------------------------------------- */
var VARS = [
  {id: 0,  name:'linear',       th:false},
  {id: 1,  name:'sinusoidal',   th:false},
  {id: 2,  name:'spherical',    th:false},
  {id: 3,  name:'swirl',        th:false},
  {id: 4,  name:'horseshoe',    th:false},
  {id: 5,  name:'polar',        th:true },
  {id: 6,  name:'handkerchief', th:true },
  {id: 7,  name:'heart',        th:true },
  {id: 8,  name:'disc',         th:true },
  {id: 9,  name:'spiral',       th:true },
  {id:10,  name:'hyperbolic',   th:true },
  {id:11,  name:'diamond',      th:true },
  {id:12,  name:'ex',           th:true },
  {id:13,  name:'julia',        th:false},
  {id:18,  name:'exponential',  th:false},
  {id:19,  name:'power',        th:true },
  {id:20,  name:'cosine',       th:false},
  {id:27,  name:'eyefish',      th:false},
  {id:28,  name:'bubble',       th:false},
  {id:29,  name:'cylinder',     th:false}
];
var NV = VARS.length;
var VNAME = {}, VNEEDTH = new Uint8Array(NV);
for(var vi = 0; vi < NV; vi++){ VNAME[VARS[vi].id] = VARS[vi].name; VNEEDTH[vi] = VARS[vi].th ? 1 : 0; }

/* ---------------------------------------------------------------------
   PALETTES.  A palette is a gradient; the colour index c in [0,1] that
   the point carries samples it.
   --------------------------------------------------------------------- */
var PALETTES = [
  {name:'Ember',        s:[[0,'#120303'],[.22,'#5e1104'],[.48,'#c8410a'],[.72,'#f5a03c'],[.9,'#ffe6a8'],[1,'#fffdf2']]},
  {name:'Blackbody',    s:[[0,'#000000'],[.25,'#570d02'],[.5,'#cf3b06'],[.7,'#f78c14'],[.86,'#ffe07a'],[1,'#e8f4ff']]},
  {name:'Neon Reef',    s:[[0,'#04141c'],[.24,'#0a7f96'],[.46,'#25e4c8'],[.66,'#7ef0a0'],[.84,'#ff56b4'],[1,'#ffd0ec']]},
  {name:'Aurora',       s:[[0,'#03110f'],[.24,'#0d6b52'],[.45,'#43d9a0'],[.62,'#63e2e8'],[.8,'#7b6cf0'],[1,'#e3d4ff']]},
  {name:'Sunset Drive', s:[[0,'#15042a'],[.22,'#5c1a72'],[.44,'#c4318a'],[.64,'#ff6b57'],[.84,'#ffb45c'],[1,'#fff0c9']]},
  {name:'Deep Sea',     s:[[0,'#01060f'],[.28,'#062d52'],[.52,'#0d6f9c'],[.74,'#3fc0c4'],[.9,'#a9e8dd'],[1,'#eefaf6']]},
  {name:'Monochrome',   s:[[0,'#000000'],[.5,'#7a7a7a'],[1,'#ffffff']]},
  {name:'Duotone Ink',  s:[[0,'#050a1e'],[.42,'#1d3f8f'],[.58,'#8a7a4e'],[1,'#f6ecd2']]},
  {name:'Iridescent',   s:[[0,'#ff2d55'],[.17,'#ff9f0a'],[.34,'#ffe14d'],[.5,'#32d74b'],[.66,'#31c7d4'],[.83,'#5e5ce6'],[1,'#ff2d90']]},
  {name:'Candy Wire',   s:[[0,'#12001f'],[.18,'#ff2fa0'],[.36,'#ffffff'],[.54,'#25f4ff'],[.72,'#ffffff'],[.88,'#ffe93d'],[1,'#12001f']]},
  {name:'Copper Plate', s:[[0,'#100804'],[.3,'#5a2c12'],[.55,'#a9622c'],[.78,'#dda36a'],[1,'#f7e3c6']]},
  {name:'Ultraviolet',  s:[[0,'#000000'],[.3,'#2a0057'],[.55,'#7c1cc4'],[.75,'#d64bff'],[.9,'#ff9df0'],[1,'#ffffff']]},
  {name:'Forest Floor', s:[[0,'#080d05'],[.28,'#1e3a12'],[.5,'#4f7524'],[.7,'#a2a534'],[.88,'#dfae4c'],[1,'#f6e2a8']]},
  {name:'Ice Nine',     s:[[0,'#f4fbff'],[.28,'#9fd8f2'],[.55,'#3d84c6'],[.8,'#123a72'],[1,'#030a1a']]},
  {name:'Magma',        s:[[0,'#000004'],[.25,'#3b0f70'],[.5,'#8c2981'],[.72,'#de4968'],[.88,'#fe9f6d'],[1,'#fcfdbf']]},
  /* v2 palettes: appended after the originals so saved palIndex values keep their meaning */
  {name:'Nebula',        s:[[0,'#05010f'],[.25,'#2a0a5e'],[.45,'#7a1fa2'],[.65,'#ff4f9a'],[.82,'#ffb36b'],[1,'#fff4e0']]},
  {name:'Glacier',       s:[[0,'#020b14'],[.25,'#0b3a5c'],[.5,'#2a8bb8'],[.75,'#8fe3f0'],[1,'#f4ffff']]},
  {name:'Solar Flare',   s:[[0,'#0a0200'],[.2,'#6b0f00'],[.42,'#e03a00'],[.62,'#ff9a00'],[.82,'#ffe14a'],[1,'#fffbe6']]},
  {name:'Jade Dragon',   s:[[0,'#01120d'],[.28,'#06513f'],[.5,'#10a67a'],[.72,'#7bf0b4'],[.9,'#f4ffd6'],[1,'#ffffff']]},
  {name:'Rose Quartz',   s:[[0,'#14040e'],[.3,'#6b1a46'],[.52,'#d04f8d'],[.74,'#ff9fc4'],[1,'#fff0f4']]},
  {name:'Peacock',       s:[[0,'#020a1a'],[.22,'#0a3d8f'],[.42,'#0fa3a3'],[.6,'#3ee07c'],[.8,'#e8d44a'],[1,'#ff7b3a']]},
  {name:'Cosmic Dust',   s:[[0,'#070512'],[.25,'#2c1b52'],[.45,'#5a4aa8'],[.65,'#d77bd0'],[.85,'#ffc9a0'],[1,'#fffaf0']]},
  {name:'Toxic Glow',    s:[[0,'#020a02'],[.25,'#0c3a0a'],[.45,'#2ec41a'],[.65,'#b8ff2a'],[.85,'#fffa7a'],[1,'#ffffff']]},
  {name:'Opal',          s:[[0,'#0a0a14'],[.2,'#3f4a8a'],[.38,'#6fb3d9'],[.52,'#c8f0e0'],[.7,'#f7c6e8'],[.86,'#a58cf0'],[1,'#e8f6ff']]},
  {name:'Lava Lamp',     s:[[0,'#1a0006'],[.25,'#8a0a3a'],[.45,'#e8283f'],[.65,'#ff7a2a'],[.85,'#ffd23a'],[1,'#fff6c0']]},
  {name:'Midnight Gold', s:[[0,'#02030a'],[.3,'#0b1a4a'],[.5,'#1f3f8f'],[.75,'#c9a14a'],[1,'#fff0b8']]},
  {name:'Cherry Blossom',s:[[0,'#0f0610'],[.25,'#4a1a4f'],[.45,'#a8467f'],[.65,'#f48fb1'],[.85,'#ffd9e0'],[1,'#ffffff']]},
  {name:'Tidal',         s:[[0,'#00070d'],[.25,'#033a5a'],[.45,'#087e8b'],[.65,'#5ad1b0'],[.85,'#f4f1c0'],[1,'#ff8f6b']]},
  {name:'Prism Shift',   s:[[0,'#0b0420'],[.2,'#4d1fb0'],[.4,'#1f7fe0'],[.6,'#1fe0b0'],[.8,'#f0e050'],[1,'#ff4f6a']]},
  {name:'Ashes & Embers',s:[[0,'#080808'],[.3,'#3a1a12'],[.5,'#9a3a14'],[.7,'#f08a30'],[.88,'#ffe6c0'],[1,'#ffffff']]},
  {name:'Orchid Night',  s:[[0,'#06020c'],[.28,'#3a0f6e'],[.5,'#9b3fd0'],[.7,'#ff6fd8'],[.88,'#ffd0f4'],[1,'#ffffff']]},
  {name:'Citrus Grove',  s:[[0,'#050a02'],[.25,'#1f4a0c'],[.45,'#6fb320'],[.65,'#d8e83a'],[.82,'#ffb02e'],[1,'#fff2c2']]}
];

function hex2rgb(h){
  return [parseInt(h.substr(1,2),16)/255, parseInt(h.substr(3,2),16)/255, parseInt(h.substr(5,2),16)/255];
}
function rgb2hex(c){
  function q(v){ var n = Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16); return n.length < 2 ? '0'+n : n; }
  return '#' + q(c[0]) + q(c[1]) + q(c[2]);
}
function paletteStops(i){
  var out = [], s = PALETTES[i].s, k;
  for(k = 0; k < s.length; k++) out.push({p:s[k][0], c:hex2rgb(s[k][1])});
  return out;
}

/* ---------------------------------------------------------------------
   MODEL
   --------------------------------------------------------------------- */
function zeroVars(){ var v = [], k; for(k = 0; k < NV; k++) v.push(0); return v; }
function varsFrom(o){
  var v = zeroVars(), k;
  for(k in o){ var idx = varIndexById(+k); if(idx >= 0) v[idx] = o[k]; }
  return v;
}
function varIndexById(id){ var k; for(k = 0; k < NV; k++) if(VARS[k].id === id) return k; return -1; }

function mkXform(co, vobj, weight, color){
  return {enabled:true, weight:weight, color:color, co:co.slice(), v:varsFrom(vobj)};
}

function defaultFlame(){
  return {
    xforms: [
      mkXform([ 0.56,-0.34, 0.28, 0.34, 0.56, 0.12], {0:0.35, 2:0.65}, 1.00, 0.02),
      mkXform([-0.62, 0.42,-0.36,-0.42,-0.62, 0.18], {0:0.40, 3:0.60}, 0.80, 0.46),
      mkXform([ 0.44, 0.66, 0.05,-0.66, 0.44,-0.42], {0:0.25, 1:0.25, 2:0.50}, 0.62, 0.92)
    ],
    finalEnabled: false,
    final: mkXform([1,0,0,0,1,0], {0:1}, 1, 0.5),
    palIndex: 0,
    palStops: paletteStops(0),
    palOffset: 0,
    palReverse: false,
    background: [0.01, 0.012, 0.02],
    transparentBg: false,
    gamma: 2.2,
    brightness: 1.6,
    vibrancy: 0.72,
    sparse: 1.2,
    /* v2 look (GPU renderer): see docs/v2-contract.md */
    bloom: 0.45, bloomRadius: 1.0, saturation: 1.1, highlights: 0.6, estimator: 1.0, vignette: 0.2,
    view: {cx:0, cy:0, zoom:0.42, rot:0}
  };
}

var flame = defaultFlame();

/* ---------------------------------------------------------------------
   CLASSIC IFS PRESETS
   Textbook iterated function systems: linear variation only, so these are
   plain affine attractors rather than flames.  They are the quickest way
   to see what the six affine numbers and the on-canvas triangles actually
   do - and the last entry shows what happens the moment a non-linear
   variation is mixed back in.
   --------------------------------------------------------------------- */
var K3 = 1/3, KS = 0.288675;      /* 1/3, and sin(60 deg)/3 */
var PRESETS = [
  {name:'Sierpinski triangle', pal:6, gamma:1.00, bright:3.2, x:[
    {co:[0.5, 0, 0,     0, 0.5, 0    ], w:1, c:0.02},
    {co:[0.5, 0, 0.5,   0, 0.5, 0    ], w:1, c:0.50},
    {co:[0.5, 0, 0.25,  0, 0.5, 0.433], w:1, c:0.95}]},

  {name:'Barnsley fern', pal:12, gamma:1.05, bright:3.0, x:[
    {co:[ 0,    0,    0,  0,    0.16, 0   ], w:0.01, c:0.04},
    {co:[ 0.85, 0.04, 0, -0.04, 0.85, 1.60], w:0.85, c:0.38},
    {co:[ 0.20,-0.26, 0,  0.23, 0.22, 1.60], w:0.07, c:0.72},
    {co:[-0.15, 0.28, 0,  0.26, 0.24, 0.44], w:0.07, c:0.96}]},

  {name:'Heighway dragon', pal:2, gamma:1.05, bright:3.0, x:[
    {co:[ 0.5, -0.5, 0,  0.5,  0.5, 0], w:1, c:0.10},
    {co:[-0.5,  0.5, 1, -0.5, -0.5, 0], w:1, c:0.85}]},

  {name:'Koch curve', pal:13, gamma:1.05, bright:3.2, x:[
    {co:[K3,    0,   0,     0,   K3,   0 ], w:1, c:0.05},
    {co:[K3/2, -KS,  K3,    KS,  K3/2, 0 ], w:1, c:0.35},
    {co:[K3/2,  KS,  0.5,  -KS,  K3/2, KS], w:1, c:0.65},
    {co:[K3,    0,   2*K3,  0,   K3,   0 ], w:1, c:0.95}]},

  {name:'Levy C curve', pal:5, gamma:1.05, bright:3.0, x:[
    {co:[0.5, -0.5, 0,   0.5, 0.5, 0  ], w:1, c:0.15},
    {co:[0.5,  0.5, 0.5,-0.5, 0.5, 0.5], w:1, c:0.85}]},

  {name:'Sierpinski, flamed', pal:0, gamma:2.2, bright:1.7, vib:0.80, sparse:1.2, x:[
    {co:[0.5, 0, 0,     0, 0.5, 0    ], w:1, c:0.02, v:{0:0.75, 2:0.25}},
    {co:[0.5, 0, 0.5,   0, 0.5, 0    ], w:1, c:0.50, v:{0:0.70, 3:0.30}},
    {co:[0.5, 0, 0.25,  0, 0.5, 0.433], w:1, c:0.95, v:{0:0.80, 1:0.20}}]}
];

function applyPreset(i){
  var pr = PRESETS[i], k;
  if(!pr) return;
  commit();
  var from = capturePose();
  var f = defaultFlame();
  f.xforms = [];
  for(k = 0; k < pr.x.length; k++){
    var d = pr.x[k];
    f.xforms.push(mkXform(d.co, d.v || {0:1}, d.w, d.c));
  }
  f.finalEnabled = false;
  /* a plain IFS has near-uniform density, which the flame defaults render
     as a dim smear; flattening gamma and pushing exposure gives the crisp
     textbook look instead */
  f.gamma = pr.gamma;
  f.brightness = pr.bright;
  f.vibrancy = pr.vib === undefined ? 1 : pr.vib;
  f.sparse = pr.sparse === undefined ? 0 : pr.sparse;
  f.palIndex = pr.pal;
  f.palStops = paletteStops(pr.pal);
  f.palOffset = 0;
  f.palReverse = false;
  fitQuiet(f);
  switchFlame(f, undefined, from);
  syncUI();
  buildPaletteEditor();
  commit();
  saveSoon();
  toast(pr.name);
}


var settings = {
  renderer: 'auto', renderScale: 1, ss: 1, adaptive: true, budget: 240,
  saverAuto: false, idle: 300, interval: 90, fade: 3.0, saverMutate: true, saverKeep: false,
  store: true, pngMult: 2
};

/* Motion channels.  Each is a whole number of cycles per loop, so the
   flame returns exactly to its starting pose at the end of every loop. */
var anim = {
  on: false, loop: 24, rotate: 1, pulse: 0.25, drift: 0.18,
  morph: 0.30, camera: 0.20, palette: 0, trail: 0.975
};

/* ---------------------------------------------------------------------
   DOM
   --------------------------------------------------------------------- */
function $(id){ return document.getElementById(id); }
var cvF = $('flame'), ctxF = cvF.getContext('2d', {alpha:false});
var cvO = $('overlay'), ctxO = cvO.getContext('2d');

var outW = 0, outH = 0, histW = 0, histH = 0, SS = 1, DPR = 1, cssW = 0, cssH = 0;
var hist = null, hr = null, hg = null, hb = null, hc = null;
var imgData = null, imgBuf = null;
var dmax = 0, totalSamples = 0, accWeight = 1;
var palR = new Float32Array(256), palG = new Float32Array(256), palB = new Float32Array(256);

/* compiled hot-loop state */
var nxf = 0, ca = null, cdf = null, xcol = null;
var vStart = null, vId = null, vW = null, needTh = null;
var finalOn = false, fCo = null, fVs = 0, fVe = 0, fNeedTh = 0;
var stX = 0, stY = 0, stC = 0, stFuse = FUSE;

/* view cache */
var vcx = 0, vcy = 0, vcos = 1, vsin = 0, vscale = 1, vhw = 0, vhh = 0, vZoom = 1;

/* run state */
var paused = false, saver = false, hideUI = false;
var animOn = false;
var fadeFrom = null, fadeT = 0, fadeDur = 0;
var lastNewFlame = 0, lastInput = 0;
var budgetPts = settings.budget * 1000;

/* ---------------------------------------------------------------------
   PALETTE SAMPLING
   --------------------------------------------------------------------- */
function sortedStops(){
  var s = flame.palStops.slice();
  s.sort(function(a,b){ return a.p - b.p; });
  if(!s.length) s = [{p:0,c:[0,0,0]},{p:1,c:[1,1,1]}];
  return s;
}
function sampleStops(s, t){
  var n = s.length, i;
  if(t <= s[0].p) return s[0].c;
  if(t >= s[n-1].p) return s[n-1].c;
  i = 0;
  while(i < n - 2 && t > s[i+1].p) i++;
  var a = s[i], b = s[i+1];
  var dp = b.p - a.p;
  var f = dp < 1e-9 ? 0 : (t - a.p) / dp;
  return [a.c[0]+(b.c[0]-a.c[0])*f, a.c[1]+(b.c[1]-a.c[1])*f, a.c[2]+(b.c[2]-a.c[2])*f];
}
/* the palette table of flame f without any animated offset: 256 RGB triples */
var palFrom = null, palMix = 1;
function lutOf(f, out){
  var s = f.palStops.slice(), i, t, c;
  s.sort(function(a,b){ return a.p - b.p; });
  if(s.length < 2) s = [{p:0,c:[0,0,0]},{p:1,c:[1,1,1]}];
  for(i = 0; i < 256; i++){
    t = i / 255 + f.palOffset; t -= Math.floor(t);
    if(f.palReverse) t = 1 - t;
    c = sampleStops(s, t);
    out[i*3] = c[0]; out[i*3+1] = c[1]; out[i*3+2] = c[2];
  }
  return out;
}
function buildPaletteLUT(){
  var s = sortedStops(), i, t, c;
  for(i = 0; i < 256; i++){
    t = i / 255 + flame.palOffset + palAnimOff;
    t -= Math.floor(t);
    if(flame.palReverse) t = 1 - t;
    c = sampleStops(s, t);
    palR[i] = c[0]; palG[i] = c[1]; palB[i] = c[2];
  }
  if(palFrom && palMix < 1){
    /* morphing: blend from the outgoing flame's table, shifted by the same
       palette animation offset (the table period is 255 entries) */
    var m = palMix, im = 1 - m, pos, i0, fr, i1;
    for(i = 0; i < 256; i++){
      pos = (i + palAnimOff * 255) % 255;
      i0 = pos | 0; fr = pos - i0; i1 = i0 + 1;
      palR[i] = (palFrom[i0*3]  *(1-fr) + palFrom[i1*3]  *fr) * im + palR[i] * m;
      palG[i] = (palFrom[i0*3+1]*(1-fr) + palFrom[i1*3+1]*fr) * im + palG[i] * m;
      palB[i] = (palFrom[i0*3+2]*(1-fr) + palFrom[i1*3+2]*fr) * im + palB[i] * m;
    }
  }
  /* keep the GPU's copy in step here rather than at each call site -
     a preset or a compile() rebuilds the LUT without going through
     recolour(), and a stale palette texture is silently wrong */
  if(gpuOn && glReady && glTex.pal) gpuUploadPalette();
}

/* ---------------------------------------------------------------------
   COMPILE  -  flatten the flame into typed arrays for the hot loop
   --------------------------------------------------------------------- */
function activeXforms(){
  var a = [], i;
  for(i = 0; i < flame.xforms.length; i++){
    var x = flame.xforms[i];
    if(x.enabled && x.weight > 0) a.push(x);
  }
  if(!a.length) a = flame.xforms.slice(0, 1);
  return a;
}

function packVars(list){
  var ids = [], ws = [], starts = [0], nth = [], slots = [], i, k;
  for(i = 0; i < list.length; i++){
    var v = list[i].v, any = false, need = 0;
    for(k = 0; k < NV; k++){
      if(v[k] !== 0){
        ids.push(VARS[k].id); ws.push(v[k]); slots.push(k); any = true;
        if(VNEEDTH[k]) need = 1;
      }
    }
    if(!any){ ids.push(0); ws.push(1); slots.push(0); }   /* an all-zero xform would collapse to a point */
    starts.push(ids.length);
    nth.push(need);
  }
  return {ids:ids, ws:ws, starts:starts, nth:nth, slots:slots};
}

function compile(){
  var xs = activeXforms(), i;
  nxf = xs.length;
  ca = new Float64Array(nxf * 6);
  xcol = new Float64Array(nxf);
  cdf = new Float64Array(nxf);

  var tot = 0;
  for(i = 0; i < nxf; i++) tot += xs[i].weight;
  if(tot <= 0) tot = 1;
  var run = 0;
  for(i = 0; i < nxf; i++){
    run += xs[i].weight / tot;
    cdf[i] = run;
    xcol[i] = xs[i].color;
  }
  cdf[nxf-1] = 1;

  var all = xs.slice();
  finalOn = !!flame.finalEnabled;
  if(finalOn) all.push(flame.final);
  var p = packVars(all);
  vId = new Int32Array(p.ids);
  vW = new Float64Array(p.ws);
  vStart = new Int32Array(p.starts);
  needTh = new Uint8Array(p.nth);
  vSlot = new Int32Array(p.slots);
  vW0 = new Float64Array(vW);        /* the weights before any morph */
  if(finalOn){
    fVs = p.starts[nxf]; fVe = p.starts[nxf+1]; fNeedTh = p.nth[nxf];
    fCo = new Float64Array(flame.final.co);
  }
  compiledXs = xs;
  animSlot = [];
  for(i = 0; i < flame.xforms.length; i++) animSlot[i] = -1;
  for(i = 0; i < nxf; i++){
    var fi = flame.xforms.indexOf(xs[i]);
    if(fi >= 0) animSlot[fi] = i;
  }
  if(animOn) applyAnimation(); else applyCoefs();
  buildPaletteLUT();
}
var compiledXs = [], animSlot = [];

/* ---------------------------------------------------------------------
   ANIMATION
   One phase u in [0,1) drives every channel, and each channel runs a
   whole number of cycles across that phase.  At u = 1 the pose is
   therefore identical to u = 0, which is what makes a clip exactly one
   loop long repeat without a seam.

   The animated coefficients are recomputed from the stored ones every
   frame rather than nudged cumulatively, so the motion cannot drift or
   accumulate rounding no matter how long it runs.
   --------------------------------------------------------------------- */
var animPhase = 0;
var ROTM = [1, -1, 2, -2, 3, -3];      /* turn multipliers, all integers */
var HARM = [1, 2, 1, 3, 2, 1];         /* cycle counts for the wobbles */
var viewZoomMul = 1, viewRotAdd = 0, palAnimOff = 0;
var vW0 = null, vSlot = null;

/* the flame at rest: coefficients straight through, no motion applied */
function applyCoefs(){
  var i, o, x;
  for(i = 0; i < nxf; i++){
    x = compiledXs[i]; o = i * 6;
    ca[o]   = x.co[0]; ca[o+1] = x.co[1]; ca[o+2] = x.co[2];
    ca[o+3] = x.co[3]; ca[o+4] = x.co[4]; ca[o+5] = x.co[5];
  }
  if(finalOn && fCo) for(i = 0; i < 6; i++) fCo[i] = flame.final.co[i];
  if(vW0) for(i = 0; i < vW.length; i++) vW[i] = vW0[i];
  viewZoomMul = 1; viewRotAdd = 0; palAnimOff = 0;
}

function animLinear(co, out, off, turns, scale){
  var ph = TAU * turns, cs = Math.cos(ph) * scale, sn = Math.sin(ph) * scale;
  out[off]   = cs*co[0] - sn*co[3];
  out[off+1] = cs*co[1] - sn*co[4];
  out[off+3] = sn*co[0] + cs*co[3];
  out[off+4] = sn*co[1] + cs*co[4];
}

function applyAnimation(){
  var u = animPhase, i, k, x, o, m, h;

  for(i = 0; i < nxf; i++){
    x = compiledXs[i]; o = i * 6; m = i % 6;
    h = 1 + anim.pulse * 0.30 * Math.sin(TAU * HARM[m] * u + i * 1.7);
    animLinear(x.co, ca, o, anim.rotate * ROTM[m] * u, h);
    ca[o+2] = x.co[2] + anim.drift * 0.30 * Math.sin(TAU * HARM[(i+1) % 6] * u + i * 2.3);
    ca[o+5] = x.co[5] + anim.drift * 0.30 * Math.cos(TAU * HARM[(i+2) % 6] * u + i * 1.1);
  }
  if(finalOn && fCo){
    m = nxf % 6;
    animLinear(flame.final.co, fCo, 0, anim.rotate * ROTM[m] * u * 0.5, 1);
    fCo[2] = flame.final.co[2];
    fCo[5] = flame.final.co[5];
  }

  if(vW0){
    if(anim.morph > 0){
      for(k = 0; k < vW.length; k++){
        vW[k] = vW0[k] * (1 + anim.morph * 0.55 * Math.sin(TAU * (1 + (k % 3)) * u + k * 0.9));
      }
    } else {
      for(k = 0; k < vW.length; k++) vW[k] = vW0[k];
    }
  }

  viewZoomMul = 1 + anim.camera * 0.16 * Math.sin(TAU * u);
  viewRotAdd  = anim.camera * 0.22 * Math.sin(TAU * u + 1.0);
  updateView();

  if(anim.palette > 0){
    /* wrapped, so the value itself returns to 0 at the end of the loop
       rather than only being equivalent to it after the LUT's own mod */
    palAnimOff = (anim.palette * u) % 1;
    buildPaletteLUT();
  } else if(palAnimOff !== 0){
    palAnimOff = 0;
    buildPaletteLUT();
  }
}

/* ---------------------------------------------------------------------
   THE VARIATIONS.  theta = atan2(tx, ty): x FIRST, y SECOND.
   --------------------------------------------------------------------- */
var oX = 0, oY = 0;
function variate(s, e, nth, tx, ty){
  var r2 = tx*tx + ty*ty;
  var r = Math.sqrt(r2);
  var th = nth ? Math.atan2(tx, ty) : 0;
  var vx = 0, vy = 0, k, w;
  for(k = s; k < e; k++){
    w = vW[k];
    switch(vId[k]){
      case 0: vx += w*tx; vy += w*ty; break;
      case 1: vx += w*Math.sin(tx); vy += w*Math.sin(ty); break;
      case 2: { var q2 = w/(r2+EPS); vx += q2*tx; vy += q2*ty; break; }
      case 3: { var s3 = Math.sin(r2), c3 = Math.cos(r2);
                vx += w*(tx*s3 - ty*c3); vy += w*(tx*c3 + ty*s3); break; }
      case 4: { var q4 = w/(r+EPS); vx += q4*(tx-ty)*(tx+ty); vy += q4*2*tx*ty; break; }
      case 5: vx += w*th/PI; vy += w*(r - 1); break;
      case 6: vx += w*r*Math.sin(th+r); vy += w*r*Math.cos(th-r); break;
      case 7: { var a7 = r*th; vx += w*r*Math.sin(a7); vy -= w*r*Math.cos(a7); break; }
      case 8: { var t8 = w*th/PI; vx += t8*Math.sin(PI*r); vy += t8*Math.cos(PI*r); break; }
      case 9: { var q9 = w/(r+EPS);
                vx += q9*(Math.cos(th) + Math.sin(r)); vy += q9*(Math.sin(th) - Math.cos(r)); break; }
      case 10:{ var qa = w/(r+EPS); vx += qa*Math.sin(th); vy += w*r*Math.cos(th); break; }
      case 11: vx += w*Math.sin(th)*Math.cos(r); vy += w*Math.cos(th)*Math.sin(r); break;
      case 12:{ var n0 = Math.sin(th+r), n1 = Math.cos(th-r);
                var m0 = n0*n0*n0*r, m1 = n1*n1*n1*r;
                vx += w*(m0+m1); vy += w*(m0-m1); break; }
      case 13:{ var rr = Math.sqrt(r);
                var t13 = Math.atan2(tx, ty) * 0.5;
                if(Math.random() < 0.5) t13 += PI;
                vx += w*rr*Math.cos(t13); vy += w*rr*Math.sin(t13); break; }
      case 18:{ var ex = w*Math.exp(tx - 1);
                vx += ex*Math.cos(PI*ty); vy += ex*Math.sin(PI*ty); break; }
      case 19:{ var pw = w*Math.pow(r + EPS, Math.sin(th));
                vx += pw*Math.cos(th); vy += pw*Math.sin(th); break; }
      case 20: vx += w*Math.cos(PI*tx)*Math.cosh(ty); vy -= w*Math.sin(PI*tx)*Math.sinh(ty); break;
      case 27:{ var k27 = w*2/(r+1); vx += k27*tx; vy += k27*ty; break; }
      case 28:{ var k28 = w*4/(r2+4); vx += k28*tx; vy += k28*ty; break; }
      case 29: vx += w*Math.sin(tx); vy += w*ty; break;
    }
  }
  oX = vx; oY = vy;
}

/* ---------------------------------------------------------------------
   THE CHAOS GAME
   --------------------------------------------------------------------- */
function reseedPoint(){
  stX = Math.random()*2 - 1;
  stY = Math.random()*2 - 1;
  stC = Math.random();
  stFuse = FUSE;
}

function iterate(n){
  var x = stX, y = stY, c = stC, fuse = stFuse;
  var nlast = nxf - 1, HW = histW, HH = histH, w = accWeight;
  var i, j, o, tx, ty, rv, ci, idx, d, qx, qy, ddx, ddy, sx, sy;
  var H = hist, R = hr, G = hg, B = hb, C = hc;
  var pr = palR, pg = palG, pb = palB;
  var dm = dmax, hits = 0;

  for(i = 0; i < n; i++){
    /* 1. pick a transform, weighted by its probability */
    rv = Math.random();
    j = 0;
    while(j < nlast && rv >= cdf[j]) j++;

    /* 2. its affine map */
    o = j * 6;
    tx = ca[o]*x + ca[o+1]*y + ca[o+2];
    ty = ca[o+3]*x + ca[o+4]*y + ca[o+5];

    /* 3. blend its variations */
    variate(vStart[j], vStart[j+1], needTh[j], tx, ty);
    x = oX; y = oY;

    /* 4. blend the colour index toward this transform's own colour */
    c = (c + xcol[j]) * 0.5;

    /* Robustness: spherical at the origin, spiral and hyperbolic all
       diverge.  A single NaN would poison every pixel it touches, so the
       point is reseeded and re-fused instead. */
    if(!(x > -BOUND && x < BOUND && y > -BOUND && y < BOUND)){
      x = Math.random()*2 - 1; y = Math.random()*2 - 1;
      c = Math.random(); fuse = FUSE;
      continue;
    }

    /* FUSE: the orbit has to reach the attractor before anything is
       plotted, or the approach leaves stray specks across the image. */
    if(fuse > 0){ fuse--; continue; }

    /* 5. the final transform is for plotting only - it must not feed
       back into the iteration state. */
    qx = x; qy = y;
    if(finalOn){
      tx = fCo[0]*x + fCo[1]*y + fCo[2];
      ty = fCo[3]*x + fCo[4]*y + fCo[5];
      variate(fVs, fVe, fNeedTh, tx, ty);
      qx = oX; qy = oY;
      if(!(qx > -BOUND && qx < BOUND && qy > -BOUND && qy < BOUND)) continue;
    }

    /* 6. plot into the histogram */
    ddx = qx - vcx; ddy = qy - vcy;
    sx = vhw + (ddx*vcos - ddy*vsin) * vscale;
    sy = vhh - (ddx*vsin + ddy*vcos) * vscale;
    if(sx >= 0 && sy >= 0 && sx < HW && sy < HH){
      idx = (sy|0) * HW + (sx|0);
      d = H[idx] + w; H[idx] = d;
      ci = c <= 0 ? 0 : (c >= 1 ? 255 : (c*256)|0);
      R[idx] += pr[ci]*w; G[idx] += pg[ci]*w; B[idx] += pb[ci]*w;
      C[idx] += c*w;
      if(d > dm) dm = d;
      hits++;
    }
  }
  stX = x; stY = y; stC = c; stFuse = fuse;
  dmax = dm;
  totalSamples += n;
  return hits;
}
