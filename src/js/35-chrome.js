/* ---------------------------------------------------------------------
   CHROME  -  panel tabs, tooltips, help overlay.
   Everything here is an overlay or a fixed-size box: opening, closing or
   switching never moves anything else.
   --------------------------------------------------------------------- */
var TAB_NAMES = ['look', 'colour', 'shape', 'motion', 'more'];

function showTab(name){
  var prev = activeTab;
  if(TAB_NAMES.indexOf(name) < 0) name = 'look';
  activeTab = name;
  if(name === 'shape' && prev !== 'shape') handlesPref = null;   /* back to automatic */
  var btns = $('tabs').querySelectorAll('button'), i;
  for(i = 0; i < btns.length; i++){
    var on = btns[i].getAttribute('data-tab') === name;
    btns[i].classList.toggle('on', on);
    btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
    btns[i].tabIndex = on ? 0 : -1;
  }
  for(i = 0; i < TAB_NAMES.length; i++) $('tab-' + TAB_NAMES[i]).classList.toggle('on', TAB_NAMES[i] === name);
  $('tabbody').scrollTop = 0;
  if(name === 'colour') drawPalBar();
  $('kHandles').checked = handlesOn();
  document.body.classList.toggle('handles', handlesOn());
  drawOverlay();
}
$('tabs').addEventListener('click', function(e){
  var b = e.target.closest ? e.target.closest('button[data-tab]') : null;
  if(b) showTab(b.getAttribute('data-tab'));
});
$('tabs').addEventListener('keydown', function(e){
  var d = e.key === 'ArrowRight' ? 1 : (e.key === 'ArrowLeft' ? -1 : 0);
  if(!d) return;
  e.stopPropagation(); e.preventDefault();
  var i = (TAB_NAMES.indexOf(activeTab) + d + TAB_NAMES.length) % TAB_NAMES.length;
  showTab(TAB_NAMES[i]);
  var b = $('tabs').querySelectorAll('button')[i];
  if(b) b.focus();
});

/* A mouse click on a button must not leave keyboard focus on it, or Space
   (pause) would press it again.  Keyboard users still tab to buttons. */
document.addEventListener('mousedown', function(e){
  var t = e.target;
  if(t && t.closest && t.closest('button')) e.preventDefault();
});

/* tooltips: one fixed element, positioned from the button's box */
(function(){
  var tip = $('tip'), cur = null;
  function show(el){
    var text = el.getAttribute('data-tip');
    if(!text) return;
    cur = el;
    tip.textContent = text;
    var r = el.getBoundingClientRect(), tw = tip.offsetWidth;
    var x = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width/2 - tw/2));
    var below = r.bottom + 8, y = below + 28 < window.innerHeight ? below : r.top - 34;
    tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    tip.classList.add('show');
  }
  function hide(){ cur = null; tip.classList.remove('show'); }
  var tb = $('toolbar');
  tb.addEventListener('pointerover', function(e){
    if(e.pointerType === 'touch') return;
    var el = e.target.closest ? e.target.closest('[data-tip]') : null;
    if(el && el !== cur) show(el); else if(!el) hide();
  });
  tb.addEventListener('pointerleave', hide);
  tb.addEventListener('pointerdown', hide);
  tb.addEventListener('scroll', hide);
  tb.addEventListener('focusin', function(e){
    var el = e.target.closest ? e.target.closest('[data-tip]') : null;
    if(el && el.matches(':focus-visible')) show(el);
  });
  tb.addEventListener('focusout', hide);
})();

/* help overlay */
function helpOpen(){ return $('help').classList.contains('open'); }
function openHelp(){ closePresets(); $('help').classList.add('open'); $('bHelp').classList.add('on'); }
function closeHelp(){ $('help').classList.remove('open'); $('bHelp').classList.remove('on'); }
function toggleHelp(){ if(helpOpen()) closeHelp(); else openHelp(); }
$('bHelp').addEventListener('click', toggleHelp);
$('bHelpClose').addEventListener('click', closeHelp);
$('help').addEventListener('pointerdown', function(e){ if(e.target === $('help')) closeHelp(); });
