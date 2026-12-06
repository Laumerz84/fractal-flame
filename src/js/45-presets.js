/* ---------------------------------------------------------------------
   PRESET BROWSER  -  an overlay with a grid of fixed-size thumbnail cards,
   grouped by LIBRARY[i].group.  Thumbnails are drawn one per idle slot.
   --------------------------------------------------------------------- */
var curLib = -1, presetsBuilt = false, thumbQueue = [], thumbCanvas = [], thumbCards = [], thumbPumping = false;

function presetsOpen(){ return $('presets').classList.contains('open'); }
function libCleared(){ if(curLib !== -1){ curLib = -1; markLib(); } }

function markLib(){
  var i;
  for(i = 0; i < thumbCards.length; i++){
    if(thumbCards[i]) thumbCards[i].classList.toggle('cur', i === curLib);
  }
}

function idleSlot(fn){
  if(window.requestIdleCallback) window.requestIdleCallback(fn, {timeout: 100});
  else setTimeout(fn, 40);
}
function pumpThumbs(){
  if(thumbPumping || !thumbQueue.length) return;
  thumbPumping = true;
  idleSlot(function(){
    thumbPumping = false;
    var j = thumbQueue.shift();
    if(j !== undefined){
      try{ renderThumb(LIBRARY[j].flame, thumbCanvas[j]); }catch(e){}
    }
    pumpThumbs();
  });
}

function buildPresetBrowser(){
  if(presetsBuilt) return;
  presetsBuilt = true;
  var body = $('presetBody'), groups = [], byName = {}, i, g;
  for(i = 0; i < LIBRARY.length; i++){
    var gn = LIBRARY[i].group || 'Presets';
    if(!byName[gn]){ byName[gn] = {name: gn, items: []}; groups.push(byName[gn]); }
    byName[gn].items.push(i);
  }
  for(g = 0; g < groups.length; g++){
    var h = document.createElement('div'); h.className = 'pg'; h.textContent = groups[g].name;
    var grid = document.createElement('div'); grid.className = 'pgrid';
    body.appendChild(h); body.appendChild(grid);
    groups[g].items.forEach(function(idx){
      var card = document.createElement('button');
      card.className = 'card'; card.type = 'button';
      card.setAttribute('aria-label', LIBRARY[idx].name);
      var cv = document.createElement('canvas'); cv.width = 192; cv.height = 144;
      var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = LIBRARY[idx].name;
      card.appendChild(cv); card.appendChild(nm);
      card.addEventListener('click', function(){
        loadLib(idx);
        if(window.innerWidth <= 700) closePresets();
      });
      grid.appendChild(card);
      thumbCanvas[idx] = cv; thumbCards[idx] = card;
      thumbQueue.push(idx);
    });
  }
  $('presetCount').textContent = LIBRARY.length + ' flames';
  markLib();
  pumpThumbs();
}

function scrollToCard(i){
  var c = thumbCards[i], body = $('presetBody');
  if(!c || !presetsOpen()) return;
  var top = c.offsetTop - body.offsetTop, bot = top + c.offsetHeight;
  if(top < body.scrollTop + 34) body.scrollTop = Math.max(0, top - 40);
  else if(bot > body.scrollTop + body.clientHeight) body.scrollTop = bot - body.clientHeight + 10;
}

function openPresets(){
  closeHelp();
  buildPresetBrowser();
  $('presets').classList.add('open');
  $('bPresets').classList.add('on');
  scrollToCard(curLib);
}
function closePresets(){
  $('presets').classList.remove('open');
  $('bPresets').classList.remove('on');
}
function togglePresets(){ if(presetsOpen()) closePresets(); else openPresets(); }

function loadLib(i){
  if(!LIBRARY[i]) return;
  applyLibrary(i);
  curLib = i;
  markLib();
  syncViewUI();
  scrollToCard(i);
}
function stepPreset(d){
  var n = LIBRARY.length;
  if(!n) return;
  var i = curLib < 0 ? (d > 0 ? 0 : n - 1) : (curLib + d + n) % n;
  loadLib(i);
}

$('bPresets').addEventListener('click', togglePresets);
$('bPresetsClose').addEventListener('click', closePresets);
