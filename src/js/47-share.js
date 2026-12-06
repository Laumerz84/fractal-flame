/* ---------------------------------------------------------------------
   SHARE LINKS, FILES AND DROPS
   A share link carries the whole flame in the URL hash: #f= + compact JSON
   as base64url.  The hash is untrusted input: it is only ever JSON.parsed
   and then passed through normalizeFlame.
   --------------------------------------------------------------------- */
var HASH_KEY = '#f=', HASH_MAX = 200000;

function sig5(n){ return (typeof n === 'number' && isFinite(n)) ? +n.toPrecision(5) : 0; }
function sigArr(a){ var o = [], i; for(i = 0; i < a.length; i++) o.push(sig5(a[i])); return o; }
function sparseVars(v){
  var o = {}, i;
  for(i = 0; i < v.length; i++) if(v[i]) o[i] = sig5(v[i]);
  return o;
}
function compactFlame(f){
  var o = {xforms: []}, i, k;
  for(i = 0; i < f.xforms.length; i++){
    var x = f.xforms[i], c = {co: sigArr(x.co), v: sparseVars(x.v), weight: sig5(x.weight), color: sig5(x.color)};
    if(!x.enabled) c.enabled = false;
    o.xforms.push(c);
  }
  if(f.finalEnabled){
    o.finalEnabled = true;
    o.final = {co: sigArr(f.final.co), v: sparseVars(f.final.v), color: sig5(f.final.color)};
  }
  o.palIndex = f.palIndex;
  if(f.palIndex < 0 || !f.palStops || JSON.stringify(f.palStops) !== JSON.stringify(paletteStops(f.palIndex))){
    o.palStops = f.palStops.map(function(s){ return {p: sig5(s.p), c: sigArr(s.c)}; });
  }
  o.palOffset = sig5(f.palOffset);
  if(f.palReverse) o.palReverse = true;
  o.background = sigArr(f.background);
  if(f.transparentBg) o.transparentBg = true;
  var keys = ['gamma','brightness','vibrancy','sparse','bloom','bloomRadius','saturation','highlights','estimator','vignette'];
  for(k = 0; k < keys.length; k++) o[keys[k]] = sig5(f[keys[k]]);
  if(f.view) o.view = {cx: sig5(f.view.cx), cy: sig5(f.view.cy), zoom: sig5(f.view.zoom), rot: sig5(f.view.rot)};
  return o;
}
/* the reverse of the shortcuts compactFlame takes, before normalizeFlame */
function expandShared(o){
  if(!o || typeof o !== 'object') throw new Error('not an object');
  function dense(v){
    if(Array.isArray(v)) return v;
    var a = [], i;
    for(i = 0; i < NV; i++) a.push(0);
    if(v && typeof v === 'object'){
      for(var key in v){
        var ix = parseInt(key, 10);
        if(ix >= 0 && ix < NV && typeof v[key] === 'number') a[ix] = v[key];
      }
    }
    return a;
  }
  if(!Array.isArray(o.xforms)) throw new Error('no transforms');
  var i;
  for(i = 0; i < o.xforms.length; i++) if(o.xforms[i] && typeof o.xforms[i] === 'object') o.xforms[i].v = dense(o.xforms[i].v);
  if(o.final && typeof o.final === 'object') o.final.v = dense(o.final.v);
  if(!o.palStops && typeof o.palIndex === 'number' && o.palIndex >= 0 && o.palIndex < PALETTES.length) o.palStops = paletteStops(o.palIndex);
  return o;
}

function b64urlEncode(str){
  var bytes = new TextEncoder().encode(str), bin = '', i;
  for(i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s){
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while(s.length % 4) s += '=';
  var bin = atob(s), bytes = new Uint8Array(bin.length), i;
  for(i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function shareLink(){
  return location.href.split('#')[0] + HASH_KEY + b64urlEncode(JSON.stringify(compactFlame(JSON.parse(flameJSON()))));
}
/* a share hash (with or without the leading #f=) -> normalized flame, or throws */
function flameFromHash(h){
  if(h.charAt(0) === '#') h = h.slice(1);
  if(h.slice(0, 2) !== 'f=') throw new Error('not a flame link');
  var b = h.slice(2);
  if(b.length > HASH_MAX) throw new Error('link is too long');
  if(!/^[A-Za-z0-9_\-]*$/.test(b)) throw new Error('link has stray characters');
  return normalizeFlame(expandShared(JSON.parse(b64urlDecode(b))));
}

function copyText(text, okMsg){
  function fallback(){
    var ok = false;
    try{
      var t = document.createElement('textarea');
      t.value = text; t.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(t); t.select();
      ok = document.execCommand('copy');
      document.body.removeChild(t);
    }catch(e){ ok = false; }
    if(ok) toast(okMsg);
    else {
      try{ history.replaceState(null, '', text.slice(text.indexOf('#') < 0 ? 0 : text.indexOf('#'))); }catch(e){}
      toast('Copy the link from the address bar');
    }
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){ toast(okMsg); }, fallback);
  } else fallback();
}
function copyShare(){
  var link = shareLink();
  copyText(link, 'Share link copied');
  return link;
}

/* swap in a new flame the way Import does: undo step, UI refresh, save */
function loadFlameObject(f, hadView, msg){
  commit();
  flame = f;
  selX = 0; selStop = 0;
  compile();
  if(hadView === false) autoFit(); else resetAccumulation();
  libCleared();
  syncUI(); buildPaletteEditor();
  commit(); saveSoon();
  if(msg) toast(msg);
}

function loadFromHash(initial){
  var h = location.hash;
  if(!h || h.slice(0, 3) !== HASH_KEY) return null;
  var f = null;
  try{ f = flameFromHash(h); }
  catch(err){ if(!initial) toast('Could not read that link'); else setTimeout(function(){ toast('Could not read that link'); }, 400); }
  /* the link has been used; drop it so a reload gives back the user's own work */
  try{ history.replaceState(null, '', location.href.split('#')[0]); }catch(e){}
  return f;
}
window.addEventListener('hashchange', function(){
  var f = loadFromHash(false);
  if(f) loadFlameObject(f, true, 'Loaded the shared flame');
});

/* files: plain JSON, or a name on the first line then JSON (presets/*.txt) */
function parseFlameText(text){
  text = String(text).replace(/^﻿/, '');
  var t = text.replace(/^\s+/, ''), name = '';
  if(t.charAt(0) !== '{'){
    var nl = t.indexOf('\n');
    if(nl < 0) throw new Error('no flame data');
    name = t.slice(0, nl).trim();
    t = t.slice(nl + 1);
  }
  var obj = JSON.parse(t);
  if(!obj || typeof obj !== 'object') throw new Error('not a flame');
  return {name: name, hadView: !!obj.view, flame: normalizeFlame(expandShared(obj))};
}
function loadFlameText(text, fname){
  try{
    var r = parseFlameText(text);
    loadFlameObject(r.flame, r.hadView, 'Opened ' + (r.name || fname || 'flame'));
  }catch(err){ toast('Could not read that file: ' + err.message); }
}
function loadFlameFile(file){
  if(!file) return;
  if(file.size > 4000000){ toast('That file is too large'); return; }
  var rd = new FileReader();
  rd.onload = function(){ loadFlameText(rd.result, file.name.replace(/\.[^.]*$/, '')); };
  rd.onerror = function(){ toast('Could not read that file'); };
  rd.readAsText(file);
}

function saveFlameFile(){
  downloadBlob(new Blob([flameJSON(1)], {type: 'application/json'}), 'flame-' + Date.now() + '.json');
  toast('Saved the flame file');
}

$('bShare').addEventListener('click', copyShare);
$('bShare2').addEventListener('click', copyShare);
$('bSaveFile').addEventListener('click', saveFlameFile);
$('bOpenFile').addEventListener('click', function(){ $('fileIn').value = ''; $('fileIn').click(); });
$('fileIn').addEventListener('change', function(){ loadFlameFile($('fileIn').files[0]); });

(function(){
  var depth = 0;
  function hasFiles(e){
    var t = e.dataTransfer && e.dataTransfer.types, i;
    if(!t) return false;
    for(i = 0; i < t.length; i++) if(t[i] === 'Files') return true;
    return false;
  }
  window.addEventListener('dragenter', function(e){
    if(!hasFiles(e)) return;
    e.preventDefault(); depth++; $('drop').classList.add('on');
  });
  window.addEventListener('dragover', function(e){ if(hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', function(e){
    if(!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if(!depth) $('drop').classList.remove('on');
  });
  window.addEventListener('drop', function(e){
    if(!hasFiles(e)) return;
    e.preventDefault(); depth = 0; $('drop').classList.remove('on');
    loadFlameFile(e.dataTransfer.files[0]);
  });
})();
