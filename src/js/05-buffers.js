
/* ---------------------------------------------------------------------
   BUFFERS
   --------------------------------------------------------------------- */
var MAXCELLS = 4200000;
/* An animated frame gets one frame's worth of samples, not minutes' worth,
   so it is always sparser than a still.  Rendering animation at ~70% of the
   linear resolution halves the pixel count and doubles the samples each one
   receives; the canvas is scaled back up smoothly and flames are soft enough
   that the trade is invisible from across a room. */
var ANIM_SCALE = 0.72;

function allocate(){
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  cssW = Math.max(1, window.innerWidth);
  cssH = Math.max(1, window.innerHeight);

  /* the canvas reference is needed even when WebGL is never initialised */
  if(!glc) glc = $('glflame');
  gpuOn = (settings.renderer !== 'cpu') && gpuInit();
  fadeFrom = null;
  cvO.width = Math.round(cssW * DPR); cvO.height = Math.round(cssH * DPR);
  ctxO.setTransform(DPR, 0, 0, DPR, 0, 0);

  /* The GPU has no reason to drop resolution while animating - that penalty
     exists because a CPU frame can only afford a quarter of a million
     samples.  It also lifts the cell cap: the accumulation lives in VRAM.
     If the GPU cannot hold the buffers, try a smaller picture before
     giving up on it. */
  var shrink = 1, tries = 0, done = false;
  while(!done){
    var rs = settings.renderScale * ((animOn && !gpuOn) ? ANIM_SCALE : 1) * shrink;
    var maxc = gpuOn ? GPU_MAXCELLS : MAXCELLS;
    var w0 = cssW * DPR * rs;
    var h0 = cssH * DPR * rs;
    SS = settings.ss;
    var k = Math.sqrt(maxc / Math.max(1, w0 * h0 * SS * SS));
    if(k < 1){ w0 *= k; h0 *= k; }
    outW = Math.max(16, Math.round(w0));
    outH = Math.max(16, Math.round(h0));
    histW = outW * SS;
    histH = outH * SS;

    if(gpuOn){
      cvF.style.display = 'none';
      glc.style.display = 'block';
      hist = null; hr = null; hg = null; hb = null; hc = null;
      imgData = null; imgBuf = null;
      updateView();
      clearHistogram();
      if(gpuAlloc()){
        gpuUploadPalette();
        done = true;
      } else if(++tries < 4){
        shrink *= 0.7;
      } else {
        glc.style.display = 'none';
        gpuOn = false; shrink = 1;
        toast('Not enough GPU memory - using the CPU');
      }
    } else {
      glc.style.display = 'none';
      cvF.style.display = 'block';
      cvF.width = outW; cvF.height = outH;
      var cells = histW * histH;
      hist = new Float32Array(cells);
      hr = new Float32Array(cells);
      hg = new Float32Array(cells);
      hb = new Float32Array(cells);
      hc = new Float32Array(cells);   /* mean colour index, so a palette change
                                         can recolour instead of starting over */
      imgData = ctxF.createImageData(outW, outH);
      imgBuf = imgData.data;
      updateView();
      clearHistogram();
      done = true;
    }
  }
  $('stRes').textContent = histW + '×' + histH + (gpuOn ? '  GPU' : '  CPU');
  var rn = $('rendNote');
  if(rn) rn.textContent = gpuOn
    ? 'GPU: ' + (GP*GP/1e6).toFixed(1) + 'M points per round, at full resolution while animating, with density estimation and glow.'
    : ('Running on the CPU' + (gpuWhy ? ' (' + gpuWhy + ')' : '') +
       '. Animation drops to ' + Math.round(ANIM_SCALE*100) + '% resolution to keep its sample density up.');
}

function activeCanvas(){ return gpuOn ? glc : cvF; }

/* While one flame morphs into another the picture is not cleared: the trail
   carries it.  When the morph ends, what is left of the old picture fades
   under the new samples instead of being wiped (no flash, no restart from
   noise).  gpuInTrans is set by the main loop around stepTransition(). */
var cpuGhost = 0;
function clearHistogram(){
  if((transOn || gpuInTrans) && totalSamples > 0 && (gpuOn || hist)){
    if(!gpuOn && !transOn){ renormalize(); cpuGhost = 45; }
    return;
  }
  dmax = 0; totalSamples = 0; accWeight = 1; cpuGhost = 0;
  reseedPoint();
  if(!hist) return;                      /* GPU mode keeps no CPU buffers */
  hist.fill(0); hr.fill(0); hg.fill(0); hb.fill(0); hc.fill(0);
}

function updateView(){
  var v = flame.view;
  /* the camera channel sways zoom and rotation without touching the
     stored view, so stopping the animation leaves it as the user set it */
  vZoom = Math.max(0.0005, v.zoom * viewZoomMul);
  var rot = v.rot + viewRotAdd;
  vcx = v.cx; vcy = v.cy;
  vcos = Math.cos(rot); vsin = Math.sin(rot);
  vhw = histW / 2; vhh = histH / 2;
  vscale = vZoom * Math.min(histW, histH) / 2;
}

function worldToScreen(x, y){
  var v = flame.view, s = vZoom * Math.min(cssW, cssH) / 2;
  var dx = x - v.cx, dy = y - v.cy;
  return [cssW/2 + (dx*vcos - dy*vsin)*s, cssH/2 - (dx*vsin + dy*vcos)*s];
}
function screenToWorld(sx, sy){
  var v = flame.view, s = vZoom * Math.min(cssW, cssH) / 2;
  var ax = (sx - cssW/2) / s, ay = -(sy - cssH/2) / s;
  return [v.cx + ax*vcos + ay*vsin, v.cy - ax*vsin + ay*vcos];
}

/* ---------------------------------------------------------------------
   TONE MAPPING  -  logarithmic density, then gamma, then vibrancy.
   Linear density gives a dim smear with a blown-out core; the log curve
   is what makes the faint filaments visible at all.
   --------------------------------------------------------------------- */
var GN = 2048, gpow = new Float32Array(GN + 1), gpowFor = -1;
function buildGamma(){
  var ig = 1 / flame.gamma, i;
  for(i = 0; i <= GN; i++) gpow[i] = Math.pow(i / GN, ig);
  gpowFor = flame.gamma;
}
function gp(v){
  if(v <= 0) return 0;
  if(v >= 1) return 1;
  var t = v * GN, i = t | 0, f = t - i;
  return gpow[i] + (gpow[i+1] - gpow[i]) * f;
}

function toneMap(){
  if(gpowFor !== flame.gamma) buildGamma();
  var w = outW, h = outH, HW = histW, ss = SS;
  var img = imgBuf, H = hist, R = hr, G = hg, B = hb;
  var bg = flame.background;
  var b0 = bg[0]*255, b1 = bg[1]*255, b2 = bg[2]*255;
  var vib = flame.vibrancy, ivib = 1 - vib, br = flame.brightness;
  var cut = flame.sparse, invW = cut > 0 ? 1/accWeight : 0;

  /* dmax is tracked incrementally while plotting, which is exact for
     ss = 1.  With supersampling the display value is a sum of ss*ss
     cells, so the peak of those sums has to be found first. */
  var dm = dmax, x, y, p = 0, i, d, sr, sg, sb, a, ga, inv, cr, cg, cb, rr, gg, bb;
  if(ss > 1){
    dm = 0;
    for(y = 0; y < h; y++){
      var rowA = (y*ss)*HW;
      for(x = 0; x < w; x++){
        var bx = rowA + x*ss, sum = 0, u, v2;
        for(v2 = 0; v2 < ss; v2++){
          var rb = bx + v2*HW;
          for(u = 0; u < ss; u++) sum += H[rb + u];
        }
        if(sum > dm) dm = sum;
      }
    }
  }
  if(dm <= 0){
    for(i = 0; i < img.length; i += 4){ img[i] = b0; img[i+1] = b1; img[i+2] = b2; img[i+3] = 255; }
    ctxF.putImageData(imgData, 0, 0);
    return;
  }
  var linv = 1 / Math.log(1 + dm);

  for(y = 0; y < h; y++){
    if(ss === 1){
      i = y * HW;
      for(x = 0; x < w; x++, i++, p += 4){
        d = H[i];
        if(d === 0){ img[p] = b0; img[p+1] = b1; img[p+2] = b2; img[p+3] = 255; continue; }
        a = Math.log(1 + d) * linv;
        if(cut > 0){ var dn1 = d*invW; a *= dn1/(dn1 + cut); }
        ga = gp(a);
        inv = 1 / d;
        cr = R[i]*inv; cg = G[i]*inv; cb = B[i]*inv;
        rr = (ivib*gp(cr*a) + vib*cr*ga) * br;
        gg = (ivib*gp(cg*a) + vib*cg*ga) * br;
        bb = (ivib*gp(cb*a) + vib*cb*ga) * br;
        rr = b0 + rr*255; gg = b1 + gg*255; bb = b2 + bb*255;
        img[p]   = rr > 255 ? 255 : rr;
        img[p+1] = gg > 255 ? 255 : gg;
        img[p+2] = bb > 255 ? 255 : bb;
        img[p+3] = 255;
      }
    } else {
      var base = (y*ss)*HW;
      for(x = 0; x < w; x++, p += 4){
        var bx2 = base + x*ss, uu, vv, rb2;
        d = 0; sr = 0; sg = 0; sb = 0;
        for(vv = 0; vv < ss; vv++){
          rb2 = bx2 + vv*HW;
          for(uu = 0; uu < ss; uu++){
            var q = rb2 + uu;
            d += H[q]; sr += R[q]; sg += G[q]; sb += B[q];
          }
        }
        if(d === 0){ img[p] = b0; img[p+1] = b1; img[p+2] = b2; img[p+3] = 255; continue; }
        a = Math.log(1 + d) * linv;
        if(cut > 0){ var dn2 = d*invW; a *= dn2/(dn2 + cut); }
        ga = gp(a);
        inv = 1 / d;
        cr = sr*inv; cg = sg*inv; cb = sb*inv;
        rr = (ivib*gp(cr*a) + vib*cr*ga) * br;
        gg = (ivib*gp(cg*a) + vib*cg*ga) * br;
        bb = (ivib*gp(cb*a) + vib*cb*ga) * br;
        rr = b0 + rr*255; gg = b1 + gg*255; bb = b2 + bb*255;
        img[p]   = rr > 255 ? 255 : rr;
        img[p+1] = gg > 255 ? 255 : gg;
        img[p+2] = bb > 255 ? 255 : bb;
        img[p+3] = 255;
      }
    }
  }

  /* cross-fade between the outgoing flame and the one replacing it */
  if(fadeFrom && fadeT < 1){
    var t = fadeT, it = 1 - t, n = img.length;
    for(i = 0; i < n; i += 4){
      img[i]   = img[i]  *t + fadeFrom[i]  *it;
      img[i+1] = img[i+1]*t + fadeFrom[i+1]*it;
      img[i+2] = img[i+2]*t + fadeFrom[i+2]*it;
    }
  }
  ctxF.putImageData(imgData, 0, 0);
}

/* Tone map an arbitrary histogram into RGBA - used by the PNG exporter,
   which renders at its own resolution and may want a transparent
   background. */
function toneMapTo(H, R, G, B, w, h, out, transparent){
  if(gpowFor !== flame.gamma) buildGamma();
  var bg = flame.background;
  var b0 = bg[0]*255, b1 = bg[1]*255, b2 = bg[2]*255;
  var vib = flame.vibrancy, ivib = 1 - vib, br = flame.brightness;
  var i, n = w*h, d, dm = 0, p = 0;
  for(i = 0; i < n; i++) if(H[i] > dm) dm = H[i];
  if(dm <= 0) dm = 1;
  var linv = 1 / Math.log(1 + dm);
  for(i = 0; i < n; i++, p += 4){
    d = H[i];
    if(d === 0){
      out[p] = transparent ? 0 : b0; out[p+1] = transparent ? 0 : b1;
      out[p+2] = transparent ? 0 : b2; out[p+3] = transparent ? 0 : 255;
      continue;
    }
    var a = Math.log(1 + d) * linv;
    if(flame.sparse > 0){ a *= d/(d + flame.sparse); }
    var ga = gp(a), inv = 1/d;
    var cr = R[i]*inv, cg = G[i]*inv, cb = B[i]*inv;
    var rr = (ivib*gp(cr*a) + vib*cr*ga) * br;
    var gg = (ivib*gp(cg*a) + vib*cg*ga) * br;
    var bb = (ivib*gp(cb*a) + vib*cb*ga) * br;
    if(transparent){
      /* straight alpha, un-premultiplied off the brightest channel, so the
         PNG composites over any background the way it looks here on black */
      var al = Math.max(rr, gg, bb);
      if(al > 1) al = 1;
      if(al > 1e-6){ rr /= al; gg /= al; bb /= al; }
      out[p] = rr*255 > 255 ? 255 : rr*255;
      out[p+1] = gg*255 > 255 ? 255 : gg*255;
      out[p+2] = bb*255 > 255 ? 255 : bb*255;
      out[p+3] = al*255;
    } else {
      rr = b0 + rr*255; gg = b1 + gg*255; bb = b2 + bb*255;
      out[p] = rr > 255 ? 255 : rr;
      out[p+1] = gg > 255 ? 255 : gg;
      out[p+2] = bb > 255 ? 255 : bb;
      out[p+3] = 255;
    }
  }
}
