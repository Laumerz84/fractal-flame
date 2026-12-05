
/* =====================================================================
   GPU BACKEND (WebGL2)
   ---------------------------------------------------------------------
   The CPU renderer is limited by two things at 4K, and tone mapping is
   the lesser one.  The harder limit is sample density: a 4K frame is
   8.3M pixels, and one CPU frame can only afford ~250k samples, so an
   animated frame would carry about 0.03 samples per pixel - noise, no
   matter how fast the tone map ran.

   So the chaos game itself moves to the GPU.  A million points live in a
   float texture; one pass advances all of them at once, and drawing them
   as points with additive blending into an RGBA32F target accumulates
   exactly what the CPU histogram holds (rgb = colour sums, a = density).
   That is worth two orders of magnitude of throughput, which is what
   makes 4K animation possible at all.
   ===================================================================== */
var GL_COMMON = [
'const float PI = 3.141592653589793;',
'const float EPSV = 1e-10;',
'const float BOUNDV = 1e6;',
'const float FUSEV = 20.0;',
'uint hashu(uint x){',
'  x ^= x >> 16u; x *= 0x7feb352du;',
'  x ^= x >> 15u; x *= 0x846ca68bu;',
'  x ^= x >> 16u; return x;',
'}',
'float rnd(inout uint s){ s = hashu(s); return float(s >> 8u) * (1.0/16777216.0); }',
'uniform float uVarW[140];',
'vec2 variate(int base, vec2 t, inout uint sd){',
'  float r2 = dot(t, t);',
'  float r = sqrt(r2);',
'  float th = atan(t.x, t.y);',
'  vec2 v = vec2(0.0);',
'  for(int k = 0; k < 20; k++){',
'    float w = uVarW[base + k];',
'    if(w == 0.0) continue;',
'    if(k == 0){ v += w*t; }',
'    else if(k == 1){ v += w*sin(t); }',
'    else if(k == 2){ v += (w/(r2+EPSV))*t; }',
'    else if(k == 3){ float s3=sin(r2), c3=cos(r2);',
'                     v += w*vec2(t.x*s3 - t.y*c3, t.x*c3 + t.y*s3); }',
'    else if(k == 4){ float q=w/(r+EPSV);',
'                     v += q*vec2((t.x-t.y)*(t.x+t.y), 2.0*t.x*t.y); }',
'    else if(k == 5){ v += w*vec2(th/PI, r - 1.0); }',
'    else if(k == 6){ v += w*r*vec2(sin(th+r), cos(th-r)); }',
'    else if(k == 7){ float a7=r*th; v += w*r*vec2(sin(a7), -cos(a7)); }',
'    else if(k == 8){ float q=w*th/PI; v += q*vec2(sin(PI*r), cos(PI*r)); }',
'    else if(k == 9){ float q=w/(r+EPSV);',
'                     v += q*vec2(cos(th)+sin(r), sin(th)-cos(r)); }',
'    else if(k == 10){ v += vec2(w*sin(th)/(r+EPSV), w*r*cos(th)); }',
'    else if(k == 11){ v += w*vec2(sin(th)*cos(r), cos(th)*sin(r)); }',
'    else if(k == 12){ float n0=sin(th+r), n1=cos(th-r);',
'                      float m0=n0*n0*n0*r, m1=n1*n1*n1*r;',
'                      v += w*vec2(m0+m1, m0-m1); }',
'    else if(k == 13){ float rr=sqrt(r); float t13=atan(t.x, t.y)*0.5;',
'                      if(rnd(sd) < 0.5) t13 += PI;',
'                      v += w*rr*vec2(cos(t13), sin(t13)); }',
'    else if(k == 14){ float ex=w*exp(t.x - 1.0);',
'                      v += ex*vec2(cos(PI*t.y), sin(PI*t.y)); }',
'    else if(k == 15){ float pw=w*pow(r+EPSV, sin(th));',
'                      v += pw*vec2(cos(th), sin(th)); }',
'    else if(k == 16){ v += w*vec2(cos(PI*t.x)*cosh(t.y), -sin(PI*t.x)*sinh(t.y)); }',
'    else if(k == 17){ v += (w*2.0/(r+1.0))*t; }',
'    else if(k == 18){ v += (w*4.0/(r2+4.0))*t; }',
'    else if(k == 19){ v += w*vec2(sin(t.x), t.y); }',
'  }',
'  return v;',
'}'].join('\n');

var GL_HDR = '#version 300 es\nprecision highp float;\nprecision highp int;\n';

var SH_QUAD_VS = GL_HDR + 'in vec2 aP;\nvoid main(){ gl_Position = vec4(aP, 0.0, 1.0); }';

var SH_SEED_FS = GL_HDR +
'uniform uint uSeed;\nout vec4 o;\n' +
'uint hashu(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }\n' +
'float g(uint s){ return float(hashu(s) >> 8u) * (1.0/16777216.0); }\n' +
'void main(){\n' +
'  ivec2 ip = ivec2(gl_FragCoord.xy);\n' +
'  uint sd = hashu(uint(ip.x)*7919u + uint(ip.y)*104729u + uSeed);\n' +
'  o = vec4(g(sd)*2.0-1.0, g(sd*3u+1u)*2.0-1.0, g(sd*7u+5u), 20.0);\n' +
'}';

var SH_ITER_FS = GL_HDR + GL_COMMON + '\n' +
'uniform sampler2D uState;\n' +
'uniform int uNX;\n' +
'uniform float uCdf[7];\n' +
'uniform mat2 uLin[7];\n' +
'uniform vec2 uOff[7];\n' +
'uniform float uXCol[7];\n' +
'uniform uint uSeed;\n' +
'out vec4 oState;\n' +
'void main(){\n' +
'  ivec2 ip = ivec2(gl_FragCoord.xy);\n' +
'  vec4 st = texelFetch(uState, ip, 0);\n' +
'  vec2 p = st.xy; float c = st.z; float fu = st.w;\n' +
'  uint sd = hashu(uint(ip.x)*1973u + uint(ip.y)*9277u + uSeed);\n' +
'  float rv = rnd(sd);\n' +
'  int j = uNX - 1;\n' +
'  for(int k = 0; k < 7; k++){ if(k < uNX && rv < uCdf[k]){ j = k; break; } }\n' +
'  vec2 t = uLin[j] * p + uOff[j];\n' +
'  p = variate(j*20, t, sd);\n' +
'  c = (c + uXCol[j]) * 0.5;\n' +
'  if(!(abs(p.x) < BOUNDV && abs(p.y) < BOUNDV)){\n' +
'    p = vec2(rnd(sd)*2.0-1.0, rnd(sd)*2.0-1.0); c = rnd(sd); fu = FUSEV;\n' +
'  } else if(fu > 0.0){ fu -= 1.0; }\n' +
'  oState = vec4(p, c, fu);\n' +
'}';

var SH_PLOT_VS = GL_HDR + GL_COMMON + '\n' +
'uniform sampler2D uState;\n' +
'uniform int uP;\n' +
'uniform vec2 uCam;\n' +
'uniform vec2 uRot;\n' +
'uniform float uScale;\n' +
'uniform vec2 uHalf;\n' +
'uniform int uFinalOn;\n' +
'uniform int uFinalBase;\n' +
'uniform mat2 uFLin;\n' +
'uniform vec2 uFOff;\n' +
'uniform uint uSeed;\n' +
'out float vC;\n' +
'void main(){\n' +
'  int id = gl_VertexID;\n' +
'  ivec2 ip = ivec2(id % uP, id / uP);\n' +
'  vec4 st = texelFetch(uState, ip, 0);\n' +
'  vC = st.z;\n' +
'  gl_PointSize = 1.0;\n' +
'  if(st.w > 0.0){ gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }\n' +
'  vec2 q = st.xy;\n' +
'  if(uFinalOn == 1){\n' +
'    uint sd = hashu(uint(id)*2654435761u + uSeed);\n' +
'    q = variate(uFinalBase, uFLin * q + uFOff, sd);\n' +
'    if(!(abs(q.x) < BOUNDV && abs(q.y) < BOUNDV)){\n' +
'      gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }\n' +
'  }\n' +
'  vec2 d = q - uCam;\n' +
'  vec2 e = vec2(d.x*uRot.x - d.y*uRot.y, d.x*uRot.y + d.y*uRot.x) * uScale;\n' +
'  if(abs(e.x) > uHalf.x || abs(e.y) > uHalf.y){\n' +
'    gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }\n' +
'  gl_Position = vec4(e.x/uHalf.x, e.y/uHalf.y, 0.0, 1.0);\n' +
'}';

var SH_PLOT_FS = GL_HDR +
'uniform sampler2D uPal;\nin float vC;\nout vec4 o;\n' +
'void main(){ o = vec4(texture(uPal, vec2(clamp(vC, 0.0, 1.0), 0.5)).rgb, 1.0); }';

/* src factor ZERO, dst factor CONSTANT_COLOR: multiplies what is already
   there by the trail constant.  One draw call instead of scaling the whole
   accumulation buffer by hand. */
var SH_DECAY_FS = GL_HDR + 'out vec4 o;\nvoid main(){ o = vec4(1.0); }';

var SH_REDUCE_FS = GL_HDR +
'uniform sampler2D uSrc;\nuniform ivec2 uSrcSize;\nout vec4 o;\n' +
'void main(){\n' +
'  ivec2 b = ivec2(gl_FragCoord.xy) * 4;\n' +
'  float m = 0.0;\n' +
'  for(int y = 0; y < 4; y++){\n' +
'    for(int x = 0; x < 4; x++){\n' +
'      ivec2 q = b + ivec2(x, y);\n' +
'      if(q.x < uSrcSize.x && q.y < uSrcSize.y) m = max(m, texelFetch(uSrc, q, 0).a);\n' +
'    }\n' +
'  }\n' +
'  o = vec4(m);\n' +
'}';

var SH_TONE_FS = GL_HDR +
'uniform sampler2D uAcc;\n' +
'uniform float uLogInv, uGammaInv, uVib, uBright, uCut;\n' +
'uniform vec3 uBg;\n' +
'uniform int uSS;\n' +
'out vec4 o;\n' +
'void main(){\n' +
'  ivec2 p = ivec2(gl_FragCoord.xy);\n' +
'  vec4 acc;\n' +
'  if(uSS == 1) acc = texelFetch(uAcc, p, 0);\n' +
'  else {\n' +
'    ivec2 b = p * 2;\n' +
'    acc = texelFetch(uAcc, b, 0) + texelFetch(uAcc, b + ivec2(1,0), 0)\n' +
'        + texelFetch(uAcc, b + ivec2(0,1), 0) + texelFetch(uAcc, b + ivec2(1,1), 0);\n' +
'  }\n' +
'  float d = acc.a;\n' +
'  if(d <= 0.0){ o = vec4(uBg, 1.0); return; }\n' +
'  float a = log(1.0 + d) * uLogInv;\n' +
'  if(uCut > 0.0) a *= d / (d + uCut);\n' +
'  float ga = pow(a, uGammaInv);\n' +
'  vec3 col = acc.rgb / d;\n' +
'  vec3 c = ((1.0 - uVib) * pow(max(col*a, vec3(0.0)), vec3(uGammaInv)) + uVib * col * ga) * uBright;\n' +
'  o = vec4(uBg + c, 1.0);\n' +
'}';

var SH_COMP_FS = GL_HDR +
'uniform sampler2D uTone;\nuniform sampler2D uFade;\n' +
'uniform float uFadeT;\nuniform vec2 uSize;\nout vec4 o;\n' +
'void main(){\n' +
'  vec2 uv = gl_FragCoord.xy / uSize;\n' +
'  vec3 c = texture(uTone, uv).rgb;\n' +
'  if(uFadeT < 1.0) c = mix(texture(uFade, uv).rgb, c, uFadeT);\n' +
'  o = vec4(c, 1.0);\n' +
'}';

/* ---------------------------------------------------------------------
   GPU STATE
   --------------------------------------------------------------------- */
var glc = null, gl = null, glReady = false, gpuOn = false, gpuWhy = '';
var GP = 1024;                       /* GP x GP particles live on the GPU */
var gpuK = 4;                        /* iterate/plot rounds per frame */
var glProg = {}, glTex = {}, glFbo = {}, glLoc = {};
var glVaoQuad = null, glVaoNone = null, glQuadBuf = null;
var glReduce = [], glReadBuf = new Float32Array(4);
var gpuDmax = 1, gpuPending = false, gpuFrameNo = 0;
var glLin = new Float32Array(28), glOff = new Float32Array(14);
var glCdf = new Float32Array(7), glCol = new Float32Array(7), glVar = new Float32Array(140);
var glPalBuf = new Float32Array(256 * 4);
var GPU_MAXCELLS = 20000000;

function glU(prog, name){
  var key = prog.__id + '|' + name;
  var l = glLoc[key];
  if(l === undefined){ l = gl.getUniformLocation(prog, name); glLoc[key] = l; }
  return l;
}
function glShader(type, src){
  var sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if(!gl.getShaderParameter(sh, gl.COMPILE_STATUS)){
    gpuWhy = 'shader: ' + gl.getShaderInfoLog(sh);
    return null;
  }
  return sh;
}
var glProgId = 0;
function glProgram(vs, fs){
  var a = glShader(gl.VERTEX_SHADER, vs), b = glShader(gl.FRAGMENT_SHADER, fs);
  if(!a || !b) return null;
  var p = gl.createProgram();
  gl.attachShader(p, a); gl.attachShader(p, b);
  gl.bindAttribLocation(p, 0, 'aP');
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p, gl.LINK_STATUS)){
    gpuWhy = 'link: ' + gl.getProgramInfoLog(p);
    return null;
  }
  p.__id = ++glProgId;
  return p;
}
function glTexF(w, h){
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function glTex8(w, h){
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function glFboFor(tex){
  var f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return f;
}
function glDrawQuad(){
  gl.bindVertexArray(glVaoQuad);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function gpuInit(){
  if(glReady) return true;
  if(gpuWhy) return false;
  glc = $('glflame');
  try{
    gl = glc.getContext('webgl2', {alpha:false, antialias:false, depth:false,
                                   stencil:false, premultipliedAlpha:false,
                                   /* kept so a screenshot, toDataURL or a
                                      video capture never lands on an empty
                                      buffer between frames */
                                   preserveDrawingBuffer:true, powerPreference:'high-performance'});
  }catch(e){ gl = null; }
  if(!gl){ gpuWhy = 'no WebGL2'; return false; }
  if(!gl.getExtension('EXT_color_buffer_float')){ gpuWhy = 'no float render targets'; return false; }
  if(!gl.getExtension('EXT_float_blend')){ gpuWhy = 'no float blending'; return false; }

  glProg.seed   = glProgram(SH_QUAD_VS, SH_SEED_FS);
  glProg.iter   = glProgram(SH_QUAD_VS, SH_ITER_FS);
  glProg.plot   = glProgram(SH_PLOT_VS, SH_PLOT_FS);
  glProg.decay  = glProgram(SH_QUAD_VS, SH_DECAY_FS);
  glProg.reduce = glProgram(SH_QUAD_VS, SH_REDUCE_FS);
  glProg.tone   = glProgram(SH_QUAD_VS, SH_TONE_FS);
  glProg.comp   = glProgram(SH_QUAD_VS, SH_COMP_FS);
  var k;
  for(k in glProg) if(!glProg[k]) return false;

  glQuadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, glQuadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  glVaoQuad = gl.createVertexArray();
  gl.bindVertexArray(glVaoQuad);
  gl.bindBuffer(gl.ARRAY_BUFFER, glQuadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  /* the plot pass has no attributes at all - positions come from the state
     texture via gl_VertexID - but WebGL2 still wants a bound VAO */
  glVaoNone = gl.createVertexArray();
  gl.bindVertexArray(null);

  glTex.stateA = glTexF(GP, GP); glFbo.stateA = glFboFor(glTex.stateA);
  glTex.stateB = glTexF(GP, GP); glFbo.stateB = glFboFor(glTex.stateB);
  glTex.pal = glTexF(256, 1);

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.SCISSOR_TEST);
  glc.addEventListener('webglcontextlost', function(ev){
    ev.preventDefault();
    glReady = false; gpuOn = false;
    gpuWhy = 'the GPU context was lost';
    settings.renderer = 'cpu';
    allocate(); syncUI();
    toast('GPU context lost - continuing on the CPU');
  }, false);
  glReady = true;
  return true;
}

/* One frame's GPU work is rounds x 1M points plus a handful of passes over
   the accumulation buffer.  Left uncapped at 4K that can exceed the driver's
   watchdog timeout in a single submission, which resets the GPU; the ceiling
   comes down as the buffer grows. */
function gpuMaxRounds(){
  var cells = histW * histH;
  if(cells > 6000000) return 8;
  if(cells > 3000000) return 12;
  return 16;
}

function gpuFreeChain(){
  var i;
  for(i = 0; i < glReduce.length; i++){
    gl.deleteTexture(glReduce[i].t);
    gl.deleteFramebuffer(glReduce[i].f);
  }
  glReduce = [];
}

function gpuAlloc(){
  if(!glReady) return;
  if(glTex.acc){ gl.deleteTexture(glTex.acc); gl.deleteFramebuffer(glFbo.acc); }
  if(glTex.tone){ gl.deleteTexture(glTex.tone); gl.deleteFramebuffer(glFbo.tone); }
  if(glTex.fade){ gl.deleteTexture(glTex.fade); gl.deleteFramebuffer(glFbo.fade); }
  glTex.acc  = glTexF(histW, histH); glFbo.acc  = glFboFor(glTex.acc);
  glTex.tone = glTex8(outW, outH);   glFbo.tone = glFboFor(glTex.tone);
  glTex.fade = glTex8(outW, outH);   glFbo.fade = glFboFor(glTex.fade);

  gpuFreeChain();
  var w = histW, h = histH;
  while(w > 1 || h > 1){
    w = Math.max(1, Math.ceil(w / 4));
    h = Math.max(1, Math.ceil(h / 4));
    var t = glTexF(w, h);
    glReduce.push({t:t, f:glFboFor(t), w:w, h:h});
  }
  glc.width = outW; glc.height = outH;
  gpuPending = false;
  if(gpuK > gpuMaxRounds()) gpuK = gpuMaxRounds();
  gpuReset();
}

function gpuUploadPalette(){
  var i;
  gl.activeTexture(gl.TEXTURE1);
  for(i = 0; i < 256; i++){
    glPalBuf[i*4] = palR[i]; glPalBuf[i*4+1] = palG[i];
    glPalBuf[i*4+2] = palB[i]; glPalBuf[i*4+3] = 1;
  }
  gl.bindTexture(gl.TEXTURE_2D, glTex.pal);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, 1, 0, gl.RGBA, gl.FLOAT, glPalBuf);
}

function gpuReset(){
  if(!glReady || !glTex.acc) return;
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.acc);
  gl.viewport(0, 0, histW, histH);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  /* scatter the particles: a shader is faster than uploading a megabyte */
  gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.stateA);
  gl.viewport(0, 0, GP, GP);
  gl.useProgram(glProg.seed);
  gl.uniform1ui(glU(glProg.seed, 'uSeed'), (Math.random() * 4294967295) >>> 0);
  glDrawQuad();
  gpuDmax = 1;
  gpuPending = false;
  totalSamples = 0;
}

/* Pack the compiled flame into the uniform layout the shaders expect.
   Reads the same ca / vW arrays the CPU path uses, so animation, morphing
   and every slider drive both renderers identically. */
function gpuUploadFlame(){
  var i, k, o;
  glVar.fill(0);
  for(i = 0; i < nxf; i++){
    o = i * 6;
    glLin[i*4]   = ca[o];   glLin[i*4+1] = ca[o+3];
    glLin[i*4+2] = ca[o+1]; glLin[i*4+3] = ca[o+4];
    glOff[i*2] = ca[o+2]; glOff[i*2+1] = ca[o+5];
    glCdf[i] = cdf[i];
    glCol[i] = xcol[i];
    for(k = vStart[i]; k < vStart[i+1]; k++) glVar[i*20 + vSlot[k]] = vW[k];
  }
  for(i = nxf; i < 7; i++){ glCdf[i] = 1; glCol[i] = 0; }
  if(finalOn){
    for(k = vStart[nxf]; k < vStart[nxf+1]; k++) glVar[nxf*20 + vSlot[k]] = vW[k];
  }
}

function gpuIterate(rounds){
  var i, seedBase = (gpuFrameNo * 2654435761) >>> 0;
  gl.disable(gl.BLEND);
  for(i = 0; i < rounds; i++){
    /* advance every particle one step: stateA -> stateB */
    gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.stateB);
    gl.viewport(0, 0, GP, GP);
    gl.useProgram(glProg.iter);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glTex.stateA);
    gl.uniform1i(glU(glProg.iter, 'uState'), 0);
    gl.uniform1i(glU(glProg.iter, 'uNX'), nxf);
    gl.uniform1fv(glU(glProg.iter, 'uCdf'), glCdf);
    gl.uniformMatrix2fv(glU(glProg.iter, 'uLin'), false, glLin);
    gl.uniform2fv(glU(glProg.iter, 'uOff'), glOff);
    gl.uniform1fv(glU(glProg.iter, 'uXCol'), glCol);
    gl.uniform1fv(glU(glProg.iter, 'uVarW'), glVar);
    gl.uniform1ui(glU(glProg.iter, 'uSeed'), (seedBase + i * 7919) >>> 0);
    glDrawQuad();
    var tmpT = glTex.stateA, tmpF = glFbo.stateA;
    glTex.stateA = glTex.stateB; glFbo.stateA = glFbo.stateB;
    glTex.stateB = tmpT; glFbo.stateB = tmpF;

    /* plot them, additively, into the accumulation buffer */
    gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.acc);
    gl.viewport(0, 0, histW, histH);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(glProg.plot);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glTex.stateA);
    gl.uniform1i(glU(glProg.plot, 'uState'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glTex.pal);
    gl.uniform1i(glU(glProg.plot, 'uPal'), 1);
    gl.uniform1i(glU(glProg.plot, 'uP'), GP);
    gl.uniform2f(glU(glProg.plot, 'uCam'), vcx, vcy);
    gl.uniform2f(glU(glProg.plot, 'uRot'), vcos, vsin);
    gl.uniform1f(glU(glProg.plot, 'uScale'), vscale);
    gl.uniform2f(glU(glProg.plot, 'uHalf'), histW / 2, histH / 2);
    gl.uniform1i(glU(glProg.plot, 'uFinalOn'), finalOn ? 1 : 0);
    gl.uniform1i(glU(glProg.plot, 'uFinalBase'), nxf * 20);
    gl.uniform1fv(glU(glProg.plot, 'uVarW'), glVar);
    gl.uniform1ui(glU(glProg.plot, 'uSeed'), (seedBase + i * 104729) >>> 0);
    if(finalOn){
      gl.uniformMatrix2fv(glU(glProg.plot, 'uFLin'), false,
        new Float32Array([fCo[0], fCo[3], fCo[1], fCo[4]]));
      gl.uniform2f(glU(glProg.plot, 'uFOff'), fCo[2], fCo[5]);
    }
    gl.bindVertexArray(glVaoNone);
    gl.drawArrays(gl.POINTS, 0, GP * GP);
    gl.disable(gl.BLEND);
  }
  totalSamples += rounds * GP * GP;
}

function gpuDecay(t){
  gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.acc);
  gl.viewport(0, 0, histW, histH);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
  gl.blendColor(t, t, t, t);
  gl.useProgram(glProg.decay);
  glDrawQuad();
  gl.disable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
}

/* Peak density, found by a chain of 4x max reductions.  The result is read
   back one frame late so the readPixels never stalls on work the GPU is
   still doing. */
function gpuReduce(){
  var i, srcT = glTex.acc, sw = histW, sh = histH;
  gl.disable(gl.BLEND);
  gl.useProgram(glProg.reduce);
  for(i = 0; i < glReduce.length; i++){
    var d = glReduce[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
    gl.viewport(0, 0, d.w, d.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcT);
    gl.uniform1i(glU(glProg.reduce, 'uSrc'), 0);
    gl.uniform2i(glU(glProg.reduce, 'uSrcSize'), sw, sh);
    glDrawQuad();
    srcT = d.t; sw = d.w; sh = d.h;
  }
  gpuPending = glReduce.length > 0;
}
function gpuReadDmax(){
  if(!gpuPending) return;
  var last = glReduce[glReduce.length - 1];
  gl.bindFramebuffer(gl.FRAMEBUFFER, last.f);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, glReadBuf);
  var m = glReadBuf[3];
  if(!(m > 0)) m = glReadBuf[0];
  if(m > 0 && isFinite(m)) gpuDmax = m;
  gpuPending = false;
}

function gpuToneMap(){
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.tone);
  gl.viewport(0, 0, outW, outH);
  gl.useProgram(glProg.tone);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glTex.acc);
  gl.uniform1i(glU(glProg.tone, 'uAcc'), 0);
  gl.uniform1f(glU(glProg.tone, 'uLogInv'), 1 / Math.log(1 + Math.max(1e-6, gpuDmax)));
  gl.uniform1f(glU(glProg.tone, 'uGammaInv'), 1 / flame.gamma);
  gl.uniform1f(glU(glProg.tone, 'uVib'), flame.vibrancy);
  gl.uniform1f(glU(glProg.tone, 'uBright'), flame.brightness);
  gl.uniform1f(glU(glProg.tone, 'uCut'), flame.sparse);
  gl.uniform3f(glU(glProg.tone, 'uBg'), flame.background[0], flame.background[1], flame.background[2]);
  gl.uniform1i(glU(glProg.tone, 'uSS'), SS);
  glDrawQuad();
}

function gpuComposite(fadeT, target){
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target || null);
  gl.viewport(0, 0, outW, outH);
  gl.useProgram(glProg.comp);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glTex.tone);
  gl.uniform1i(glU(glProg.comp, 'uTone'), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, glTex.fade);
  gl.uniform1i(glU(glProg.comp, 'uFade'), 1);
  gl.uniform1f(glU(glProg.comp, 'uFadeT'), fadeT);
  gl.uniform2f(glU(glProg.comp, 'uSize'), outW, outH);
  glDrawQuad();
}

/* freeze the picture on screen so the incoming flame can cross-fade over it */
function gpuCaptureFade(){
  if(!glReady || !glTex.tone) return;
  gpuComposite(1, glFbo.fade);
}

function gpuRender(dt){
  gpuFrameNo++;
  gpuReadDmax();
  gpuUploadFlame();
  if(animOn) gpuDecay(Math.max(0.5, Math.min(0.995, anim.trail)));
  else if(transOn) gpuDecay(0.9);
  gpuIterate(gpuK);
  gpuReduce();
  if(gpuDmax <= 1) gpuReadDmax();   /* first frame after a reset: read now */
  gpuToneMap();
  gpuComposite(fadeFrom ? Math.min(1, fadeT) : 1, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
