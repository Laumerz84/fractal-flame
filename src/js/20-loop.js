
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
      if(transOn) stepTransition(dt);
      if(animOn) stepAnimation(dt);
      gpuRender(dt);
      dirtyDisplay = false;
      /* hold ~55fps by trading rounds per frame, the GPU equivalent of the
         CPU's sample budget */
      if(settings.adaptive && dt > 0.005 && dt < 0.2){
        var kMax = gpuMaxRounds();
        if(dt > 0.028 && gpuK > 1) gpuK--;                    /* below ~36fps: back off */
        else if(dt < 0.016 && gpuK < kMax) gpuK++;            /* above ~62fps: push */
        if(gpuK > kMax) gpuK = kMax;
      }
    } else if(dirtyDisplay || fadeFrom){
      gpuUploadFlame();
      gpuToneMap();
      gpuComposite(fadeFrom ? Math.min(1, fadeT) : 1, null);
      dirtyDisplay = false;
    }
    if(dt > 0) rateEMA += (gpuK*GP*GP/dt - rateEMA) * 0.1;
  } else {
    var t0 = performance.now(), did = 0;
    if(!paused){
      if(transOn){
        stepTransition(dt);
        if(!animOn){ accWeight /= 0.9; if(accWeight > 1e18) renormalize(); }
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
