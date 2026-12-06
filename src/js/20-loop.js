
/* ---------------------------------------------------------------------
   MAIN LOOP
   --------------------------------------------------------------------- */
var lastFrame = 0, fpsEMA = 60, rateEMA = 0, lastTone = 0, lastStatus = 0;

function frame(ms){
  requestAnimationFrame(frame);
  if(exporting) return;
  if(!gpuOn && !hist) return;

  var dt = lastFrame ? Math.min(0.25, (ms - lastFrame)/1000) : 1/60;
  if(lastFrame && dt > 0) fpsEMA += (1/dt - fpsEMA) * 0.08;
  lastFrame = ms;

  if(saver){
    if(!fadeFrom && (ms - lastNewFlame) / 1000 > settings.interval) nextSaverFlame();
    if(fadeFrom){
      fadeT += dt / fadeDur;
      if(fadeT >= 1){ fadeT = 1; fadeFrom = null; }
    }
  } else if(settings.saverAuto && settings.idle > 0 && (ms - lastInput)/1000 > settings.idle){
    enterSaver();
  }

  if(gpuOn){
    if(!paused){
      if(transOn){
        /* gpuInTrans: a reset requested by the morph code (start, end)
           keeps the picture instead of wiping it */
        gpuInTrans = true;
        try{ stepTransition(dt); }finally{ gpuInTrans = false; }
      }
      if(animOn) stepAnimation(dt);
      gpuRender(dt);
      dirtyDisplay = false;
      gpuAdapt(dt);
    } else if(dirtyDisplay || fadeFrom){
      gpuRedraw();
      dirtyDisplay = false;
    }
    if(dt > 0) rateEMA += (gpuK*GP*GP/dt - rateEMA) * 0.1;
  } else {
    var t0 = performance.now(), did = 0;
    if(!paused){
      if(transOn){
        gpuInTrans = true;
        try{ stepTransition(dt); }finally{ gpuInTrans = false; }
        if(!animOn){ accWeight /= Math.pow(TRANS_TRAIL, Math.min(4, dt*60)); if(accWeight > 1e18) renormalize(); }
      } else if(cpuGhost > 0 && !animOn){
        /* the end of a morph: the old picture fades under the new samples */
        var gk = Math.min(4, Math.max(0.25, dt*60));
        accWeight /= Math.pow(0.88, gk); cpuGhost -= gk;
        if(accWeight > 1e18) renormalize();
      }
      if(animOn) stepAnimation(dt);
      did = iterate(budgetPts);
      samplesSinceTone += budgetPts;
    }
    var iterMs = performance.now() - t0;
    if(did >= 0 && dt > 0) rateEMA += (budgetPts/dt - rateEMA) * 0.1;

    if(settings.adaptive && !paused){
      var f = (animOn ? 22 : 14) / Math.max(0.4, iterMs);
      budgetPts = Math.round(Math.min(3000000, Math.max(20000,
                  budgetPts * Math.min(1.3, Math.max(0.75, f)))));
      settings.budget = Math.round(budgetPts/1000);
    }

    var wantTone = dirtyDisplay || animOn || transOn || (fadeFrom !== null);
    if(!wantTone && !paused){
      wantTone = (samplesSinceTone / Math.max(1, totalSamples) > 0.03) || (ms - lastTone > 500);
    }
    if(wantTone){
      toneMap();
      lastTone = ms; samplesSinceTone = 0; dirtyDisplay = false;
    }
  }

  tickRecording();

  /* while animating the handles ride the structure, so they need the
     frame rate; the readouts do not */
  if(animOn && !saver && !hideUI) drawOverlay();
  if(ms - lastStatus > 220){
    lastStatus = ms;
    updateStatus();
    if(!saver && !animOn) drawOverlay();
  }
}

/* Rounds per frame.  The controller holds the frame time near 60 fps: it
   backs off when frames keep missing the budget (a single hitch does not
   count), climbs quickly while there is plenty of room, and otherwise
   probes one round higher every so often - a vsync-locked 60 Hz display
   shows no sign of spare GPU time, so the only way to find it is to try.
   A probe that fails is undone and the next one waits twice as long. */
var adSlow = 0, adLock = 90, adBackoff = 180, adStable = 0, adProbe = 0, adHold = 0, adFast = 12;
function gpuAdapt(dt){
  if(!settings.adaptive || dt < 0.002 || dt > 0.25) return;
  var ms = dt * 1000, kMax = gpuMaxRounds();
  adSlow = adSlow * 0.93 + (ms > 19.5 ? 1 : 0);
  adFast += (ms - adFast) * 0.2;
  if(adHold > 0) adHold--;
  if(adLock > 0) adLock--;
  if(adSlow > 1.6 && gpuK > 1){
    if(adProbe > 0){ adBackoff = Math.min(3600, adBackoff * 2); adLock = adBackoff; }
    adProbe = 0; adStable = 0;
    gpuK = (ms > 33 && gpuK > 4) ? Math.max(1, Math.floor(gpuK * 0.75)) : gpuK - 1;
    adSlow = 0.8; adHold = 8;
    return;
  }
  if(adProbe > 0){ if(--adProbe === 0) adBackoff = Math.max(180, adBackoff >> 1); return; }
  if(adHold > 0 || gpuK >= kMax) return;
  if(adFast < 11 && adSlow < 0.3){ gpuK++; adHold = 3; return; }
  if(adSlow < 0.3){
    if(++adStable >= 60 && adLock <= 0){ gpuK++; adProbe = 40; adStable = 0; adHold = 6; }
  } else adStable = 0;
}

function fmtNum(n){
  if(n >= 1e9) return (n/1e9).toFixed(2) + 'G';
  if(n >= 1e6) return (n/1e6).toFixed(2) + 'M';
  if(n >= 1e3) return (n/1e3).toFixed(1) + 'k';
  return String(Math.round(n));
}
function updateStatus(){
  $('stSamples').textContent = fmtNum(totalSamples);
  var q = totalSamples / Math.max(1, histW*histH);
  $('stQual').textContent = q < 10 ? q.toFixed(2) : fmtNum(q);
  $('stRate').textContent = fmtNum(rateEMA) + '/s';
  $('stFps').textContent = fpsEMA.toFixed(0);
  $('oBudget').textContent = settings.budget + 'k';
  if(gpuOn){ $('oBudget').textContent = (gpuK*GP*GP/1e6).toFixed(1) + 'M/frame'; }
  else if(settings.adaptive) $('sBudget').value = Math.min(3000, settings.budget);
}

var toastTimer = 0;
function toast(msg){
  var el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.classList.remove('show'); }, 1600);
}
