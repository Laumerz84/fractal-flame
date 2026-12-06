/* =====================================================================
   THUMBNAILS  -  a small private chaos game with its own histogram.
   It reads nothing from the live flame: the variation formulas are shared
   (variate() reads vId / vW, which are swapped for the duration and put
   back), and its own xorshift picks the transforms.
   ===================================================================== */
var thumbPts = new Float32Array(2 * 6000);

/* density + colour histogram of flame f on a W x H grid, lightly blurred.
   Uses f.view, or frames the attractor itself when there is none. */
function thumbHist(f, W, H, N, ignoreView){
  var xs = [], i, j, k, o;
  for(i = 0; i < f.xforms.length; i++) if(f.xforms[i].enabled && f.xforms[i].weight > 0) xs.push(f.xforms[i]);
  if(!xs.length) xs = f.xforms.slice(0, 1);
  var n = xs.length, list = xs.slice(), fin = !!f.finalEnabled;
  if(fin) list.push(f.final);
  var pk = packVars(list);
  var tco = new Float64Array(n * 6), tcdf = new Float64Array(n), tcol = new Float64Array(n), tot = 0, run = 0;
  for(i = 0; i < n; i++) tot += xs[i].weight;
  for(i = 0; i < n; i++){
    for(k = 0; k < 6; k++) tco[i*6+k] = xs[i].co[k];
    run += xs[i].weight / tot; tcdf[i] = run; tcol[i] = xs[i].color;
  }
  tcdf[n-1] = 1;
  var tvStart = pk.starts, tNth = pk.nth;
  var lut = lutOf(f, new Float32Array(768));
  var fc = fin ? f.final.co : null;

  var saveId = vId, saveW = vW;
  vId = new Int32Array(pk.ids); vW = new Float64Array(pk.ws);

  var seed = 2463534242, fit = null;
  var dens = new Float32Array(W * H), cr = new Float32Array(W * H), cg = new Float32Array(W * H), cb = new Float32Array(W * H);
  try{
    var x = 0.31, y = -0.17, c = 0.5, fuse = FUSE, tx, ty, qx, qy, rv, ci, idx, px, py, m;
    var v = ignoreView ? null : f.view, cx, cy, zoom, rot, pre = v ? 0 : 6000, total = N + pre, pm = 0;
    var cs, sn, sc, hw = W / 2, hh = H / 2;
    if(v){ cx = v.cx; cy = v.cy; zoom = v.zoom; rot = v.rot; cs = Math.cos(rot); sn = Math.sin(rot); sc = zoom * Math.min(W, H) / 2; }
    for(i = 0; i < total; i++){
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      rv = ((seed >>> 0) % 1000003) / 1000003;
      j = 0; while(j < n - 1 && rv >= tcdf[j]) j++;
      o = j * 6;
      tx = tco[o]*x + tco[o+1]*y + tco[o+2];
      ty = tco[o+3]*x + tco[o+4]*y + tco[o+5];
      variate(tvStart[j], tvStart[j+1], tNth[j], tx, ty);
      x = oX; y = oY;
      c = (c + tcol[j]) * 0.5;
      if(!(x > -BOUND && x < BOUND && y > -BOUND && y < BOUND)){
        x = (rv * 2 - 1) * 0.5; y = 0.3; c = rv; fuse = FUSE; continue;
      }
      if(fuse > 0){ fuse--; continue; }
      qx = x; qy = y;
      if(fin){
        tx = fc[0]*x + fc[1]*y + fc[2]; ty = fc[3]*x + fc[4]*y + fc[5];
        variate(tvStart[n], tvStart[n+1], tNth[n], tx, ty);
        qx = oX; qy = oY;
        if(!(qx > -BOUND && qx < BOUND && qy > -BOUND && qy < BOUND)) continue;
      }
      if(!v && i < pre){
        /* no stored camera: the first points only measure the attractor */
        if(pm < 6000){ thumbPts[pm*2] = qx; thumbPts[pm*2+1] = qy; pm++; }
        if(i === pre - 1){
          var ax = [], ay = [];
          for(m = 0; m < pm; m++){ ax.push(thumbPts[m*2]); ay.push(thumbPts[m*2+1]); }
          ax.sort(function(a, b){ return a - b; }); ay.sort(function(a, b){ return a - b; });
          var lo = Math.floor(pm*0.004), hi = Math.min(pm - 1, Math.floor(pm*0.996));
          var hx = Math.max(1e-5, (ax[hi]-ax[lo])/2), hy = Math.max(1e-5, (ay[hi]-ay[lo])/2), mn = Math.min(W, H);
          cx = (ax[lo]+ax[hi])/2; cy = (ay[lo]+ay[hi])/2; rot = 0; cs = 1; sn = 0;
          zoom = Math.min((W/mn)/hx, (H/mn)/hy) * 0.8; sc = zoom * mn / 2;
          fit = {mx: cx, my: cy, hx: hx, hy: hy, n: pm, area: Math.min(1, (2*hx*sc/W) * (2*hy*sc/H))};
        }
        continue;
      }
      px = hw + ((qx - cx)*cs - (qy - cy)*sn) * sc;
      py = hh - ((qx - cx)*sn + (qy - cy)*cs) * sc;
      if(px >= 0 && py >= 0 && px < W && py < H){
        idx = (py|0) * W + (px|0);
        ci = c <= 0 ? 0 : (c >= 1 ? 255 : (c*256)|0);
        dens[idx] += 1; cr[idx] += lut[ci*3]; cg[idx] += lut[ci*3+1]; cb[idx] += lut[ci*3+2];
      }
    }
  } finally { vId = saveId; vW = saveW; }

  /* a light (1,2,1) blur each way takes the grain off a few tens of thousands of points */
  var src = [dens, cr, cg, cb], out = [], s, X, Y, a0, a1, a2;
  for(s = 0; s < 4; s++){
    var S = src[s], D = new Float32Array(W * H), T = new Float32Array(W * H);
    for(Y = 0; Y < H; Y++) for(X = 0; X < W; X++){
      a0 = S[Y*W + (X > 0 ? X-1 : X)]; a1 = S[Y*W + X]; a2 = S[Y*W + (X < W-1 ? X+1 : X)];
      T[Y*W+X] = (a0 + 2*a1 + a2) * 0.25;
    }
    for(Y = 0; Y < H; Y++) for(X = 0; X < W; X++){
      a0 = T[(Y > 0 ? Y-1 : Y)*W + X]; a1 = T[Y*W + X]; a2 = T[(Y < H-1 ? Y+1 : Y)*W + X];
      D[Y*W+X] = (a0 + 2*a1 + a2) * 0.25;
    }
    out.push(D);
  }
  out.fit = fit;
  return out;
}

function renderThumb(f, canvas){
  var W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d');
  var hs = thumbHist(f, W, H, Math.min(90000, Math.max(40000, W * H * 8)));
  var b1 = hs[0], b2 = hs[1], b3 = hs[2], b4 = hs[3], p, dm = 0;
  for(p = 0; p < W*H; p++) if(b1[p] > dm) dm = b1[p];
  var img = ctx.createImageData(W, H), d = img.data;
  var bg = f.background, gi = 1 / (f.gamma || 2.2), vib = f.vibrancy, ivib = 1 - vib, br = f.brightness;
  var linv = dm > 0 ? 1 / Math.log(1 + dm) : 0, cut = Math.min(f.sparse || 0, 1.5) * 0.3;
  var sat = f.saturation === undefined ? 1 : f.saturation;
  for(p = 0; p < W*H; p++){
    var dd = b1[p], q = p * 4, a, ga, inv, r, g, b, mx;
    if(dd <= 0){ d[q] = bg[0]*255; d[q+1] = bg[1]*255; d[q+2] = bg[2]*255; d[q+3] = 255; continue; }
    a = Math.log(1 + dd) * linv;
    if(cut > 0) a *= dd / (dd + cut);
    ga = Math.pow(a, gi); inv = 1 / dd;
    r = b2[p]*inv; g = b3[p]*inv; b = b4[p]*inv;
    var rr = (ivib*Math.pow(r*a, gi) + vib*r*ga) * br;
    var gg = (ivib*Math.pow(g*a, gi) + vib*g*ga) * br;
    var bb = (ivib*Math.pow(b*a, gi) + vib*b*ga) * br;
    mx = (rr + gg + bb) / 3;
    rr = mx + (rr - mx) * sat; gg = mx + (gg - mx) * sat; bb = mx + (bb - mx) * sat;
    rr = bg[0]*255 + rr*255; gg = bg[1]*255 + gg*255; bb = bg[2]*255 + bb*255;
    d[q] = rr > 255 ? 255 : (rr < 0 ? 0 : rr); d[q+1] = gg > 255 ? 255 : (gg < 0 ? 0 : gg); d[q+2] = bb > 255 ? 255 : (bb < 0 ? 0 : bb); d[q+3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/* Pick f.brightness so the lit parts of the picture are neither washed out
   nor clipped, judged on a small histogram whose counts are scaled up to
   what a minute of rendering collects. */
var EXPO_SCALE = 700;
/* Judge flame f without touching anything live: how much of the frame is
   lit, how contrasty (a low mean log-density is a flat haze), and the
   exposure that keeps the lit parts from clipping.  Frames the attractor
   itself.  Returns null for an attractor that escaped or collapsed. */
function analyzeFlame(f, N){
  var W = 96, H = 60, hs = thumbHist(f, W, H, N || 26000, true), d = hs[0], NP = W * H, p, dm = 0;
  if(!hs.fit || hs.fit.n < 2500) return null;
  for(p = 0; p < NP; p++) if(d[p] > dm) dm = d[p];
  if(dm <= 0) return null;
  dm *= EXPO_SCALE;
  var linv = 1 / Math.log(1 + dm), gi = 1 / f.gamma, vib = f.vibrancy, ivib = 1 - vib;
  var m0 = [], lumSum = 0, aS = 0, lit = 0;
  for(p = 0; p < NP; p++){
    var dd = d[p] * EXPO_SCALE;
    if(dd < 1) continue;
    var a = Math.log(1 + dd) * linv; aS += a; lit++;
    var ga = Math.pow(a, gi), inv = 1 / d[p];
    var r = hs[1][p]*inv, g = hs[2][p]*inv, b = hs[3][p]*inv;
    var rr = ivib*Math.pow(r*a, gi) + vib*r*ga, gg = ivib*Math.pow(g*a, gi) + vib*g*ga, bb = ivib*Math.pow(b*a, gi) + vib*b*ga;
    m0.push(Math.max(rr, gg, bb));
    lumSum += 0.3*rr + 0.59*gg + 0.11*bb;
  }
  if(m0.length < 20) return null;
  m0.sort(function(a, b){ return a - b; });
  var q95 = m0[Math.floor(m0.length * 0.93)] || 1;
  return {lit: lit / NP, fill: lit / NP / Math.max(0.05, hs.fit.area), am: aS / lit, q95: q95, lum: lumSum / m0.length, fit: hs.fit};
}

/* Set f.brightness from an analysis (see analyzeFlame): as bright as keeps
   about 7% of the lit pixels from clipping, but no brighter than a mean
   luminance of `target` over the lit parts. */
function autoExpose(f, target, an){
  an = an || analyzeFlame(f);
  if(!an) return null;
  var bClip = 1 / Math.max(0.05, an.q95);
  var bLum = (target || 0.5) / Math.max(0.02, an.lum);
  f.brightness = Math.min(3, Math.max(0.5, Math.min(bClip, bLum)));
  return an;
}

/* frame f's camera from an analysis, for the window's current shape */
function frameFrom(f, an){
  var fit = an.fit, mn = Math.min(cssW, cssH);
  f.view = {cx: fit.mx, cy: fit.my, zoom: Math.max(0.01, Math.min((cssW/mn)/fit.hx, (cssH/mn)/fit.hy) * 0.8), rot: 0};
}

/* developer hook for curating flames from a test page */
window.flameGen = {make: function(o){ var f = JSON.parse(JSON.stringify(makeRandomFlame(o))); f._s = lastMake; return f; },
                   thumb: function(f, c){ renderThumb(normalizeFlame(f), c); },
                   analyze: function(f){ var g = normalizeFlame(f); return analyzeFlame(g); },
                   show: function(f, secs){ var g = normalizeFlame(f); if(!f.view) fitQuiet(g); switchFlame(g, secs === undefined ? 0 : secs); syncUI(); }};
