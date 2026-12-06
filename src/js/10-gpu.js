/* =====================================================================
   GPU BACKEND (WebGL2)
   ---------------------------------------------------------------------
   The chaos game itself runs on the GPU.  A million points live in a
   float texture; one pass advances all of them, and drawing them as
   points with additive blending into an RGBA32F target accumulates what
   the CPU histogram holds (rgb = colour sums, a = density).

   Per frame:  iterate + plot (K rounds)  ->  peak density (async read)
     ->  density estimation (mip pyramid of the accumulation)
     ->  tone map to an HDR image  ->  bloom (down / up chain)
     ->  final pass: glow, saturation, filmic shoulder, vignette, dither.
   Everything that depends on the output size lives in one "target set"
   (gtCreate) so the PNG export can build a second, bigger one.
   ===================================================================== */
var GL_COMMON = `
const float PI = 3.141592653589793;
const float EPSV = 1e-10;
const float BOUNDV = 1e6;
const float FUSEV = 20.0;
uint hashu(uint x){
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u; return x;
}
float rnd(inout uint s){ s = hashu(s); return float(s >> 8u) * (1.0/16777216.0); }
/* per transform (slot 0-6, the final transform is slot 7): the variations
   it actually uses (id + weight), so the loop runs 1-4 times, not 20 */
uniform float uVW[160];
uniform int uVK[160];
uniform int uVN[8];
vec2 variate(int slot, vec2 t, inout uint sd){
  float r2 = dot(t, t);
  float r = sqrt(r2);
  float th = atan(t.x, t.y);
  vec2 v = vec2(0.0);
  int base = slot * 20, n = uVN[slot];
  for(int m = 0; m < n; m++){
    int k = uVK[base + m];
    float w = uVW[base + m];
    if(k == 0){ v += w*t; }
    else if(k == 1){ v += w*sin(t); }
    else if(k == 2){ v += (w/(r2+EPSV))*t; }
    else if(k == 3){ float s3=sin(r2), c3=cos(r2);
                     v += w*vec2(t.x*s3 - t.y*c3, t.x*c3 + t.y*s3); }
    else if(k == 4){ float q=w/(r+EPSV);
                     v += q*vec2((t.x-t.y)*(t.x+t.y), 2.0*t.x*t.y); }
    else if(k == 5){ v += w*vec2(th/PI, r - 1.0); }
    else if(k == 6){ v += w*r*vec2(sin(th+r), cos(th-r)); }
    else if(k == 7){ float a7=r*th; v += w*r*vec2(sin(a7), -cos(a7)); }
    else if(k == 8){ float q=w*th/PI; v += q*vec2(sin(PI*r), cos(PI*r)); }
    else if(k == 9){ float q=w/(r+EPSV);
                     v += q*vec2(cos(th)+sin(r), sin(th)-cos(r)); }
    else if(k == 10){ v += vec2(w*sin(th)/(r+EPSV), w*r*cos(th)); }
    else if(k == 11){ v += w*vec2(sin(th)*cos(r), cos(th)*sin(r)); }
    else if(k == 12){ float n0=sin(th+r), n1=cos(th-r);
                      float m0=n0*n0*n0*r, m1=n1*n1*n1*r;
                      v += w*vec2(m0+m1, m0-m1); }
    else if(k == 13){ float rr=sqrt(r); float t13=atan(t.x, t.y)*0.5;
                      if(rnd(sd) < 0.5) t13 += PI;
                      v += w*rr*vec2(cos(t13), sin(t13)); }
    else if(k == 14){ float ex=w*exp(t.x - 1.0);
                      v += ex*vec2(cos(PI*t.y), sin(PI*t.y)); }
    else if(k == 15){ float pw=w*pow(r+EPSV, sin(th));
                      v += pw*vec2(cos(th), sin(th)); }
    else if(k == 16){ v += w*vec2(cos(PI*t.x)*cosh(t.y), -sin(PI*t.x)*sinh(t.y)); }
    else if(k == 17){ v += (w*2.0/(r+1.0))*t; }
    else if(k == 18){ v += (w*4.0/(r2+4.0))*t; }
    else if(k == 19){ v += w*vec2(sin(t.x), t.y); }
  }
  return v;
}`;

var GL_HDR = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';

var SH_QUAD_VS = GL_HDR + 'in vec2 aP;\nvoid main(){ gl_Position = vec4(aP, 0.0, 1.0); }';

var SH_SEED_FS = GL_HDR + `
uniform uint uSeed;
out vec4 o;
uint hashu(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float g(uint s){ return float(hashu(s) >> 8u) * (1.0/16777216.0); }
void main(){
  ivec2 ip = ivec2(gl_FragCoord.xy);
  uint sd = hashu(uint(ip.x)*7919u + uint(ip.y)*104729u + uSeed);
  o = vec4(g(sd)*2.0-1.0, g(sd*3u+1u)*2.0-1.0, g(sd*7u+5u), 20.0);
}`;

var SH_ITER_FS = GL_HDR + GL_COMMON + `
uniform sampler2D uState;
uniform int uNX;
uniform float uCdf[7];
uniform mat2 uLin[7];
uniform vec2 uOff[7];
uniform float uXCol[7];
uniform uint uSeed;
out vec4 oState;
void main(){
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 st = texelFetch(uState, ip, 0);
  vec2 p = st.xy; float c = st.z; float fu = st.w;
  uint sd = hashu(uint(ip.x)*1973u + uint(ip.y)*9277u + uSeed);
  float rv = rnd(sd);
  int j = uNX - 1;
  for(int k = 0; k < 7; k++){ if(k < uNX && rv < uCdf[k]){ j = k; break; } }
  vec2 t = uLin[j] * p + uOff[j];
  p = variate(j, t, sd);
  c = (c + uXCol[j]) * 0.5;
  if(!(abs(p.x) < BOUNDV && abs(p.y) < BOUNDV)){
    p = vec2(rnd(sd)*2.0-1.0, rnd(sd)*2.0-1.0); c = rnd(sd); fu = FUSEV;
  } else if(fu > 0.0){ fu -= 1.0; }
  oState = vec4(p, c, fu);
}`;

var SH_PLOT_VS = GL_HDR + GL_COMMON + `
uniform sampler2D uState;
uniform int uP;
uniform vec2 uCam;
uniform vec2 uRot;
uniform float uScale;
uniform vec2 uHalf;
uniform int uFinalOn;
uniform mat2 uFLin;
uniform vec2 uFOff;
uniform uint uSeed;
out float vC;
void main(){
  int id = gl_VertexID;
  ivec2 ip = ivec2(id % uP, id / uP);
  vec4 st = texelFetch(uState, ip, 0);
  vC = st.z;
  gl_PointSize = 1.0;
  if(st.w > 0.0){ gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 q = st.xy;
  if(uFinalOn == 1){
    uint sd = hashu(uint(id)*2654435761u + uSeed);
    q = variate(7, uFLin * q + uFOff, sd);
    if(!(abs(q.x) < BOUNDV && abs(q.y) < BOUNDV)){
      gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  }
  vec2 d = q - uCam;
  vec2 e = vec2(d.x*uRot.x - d.y*uRot.y, d.x*uRot.y + d.y*uRot.x) * uScale;
  if(abs(e.x) > uHalf.x || abs(e.y) > uHalf.y){
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  gl_Position = vec4(e.x/uHalf.x, e.y/uHalf.y, 0.0, 1.0);
}`;

/* the palette is a 256 x 1 half-float texture, filtered, sampled at texel centres */
var SH_PLOT_FS = GL_HDR + `
uniform sampler2D uPal;
in float vC;
out vec4 o;
void main(){ o = vec4(texture(uPal, vec2((clamp(vC, 0.0, 1.0)*255.0 + 0.5)/256.0, 0.5)).rgb, 1.0); }`;

/* src factor ZERO, dst factor CONSTANT_COLOR: multiplies what is already
   there by the trail constant (one draw instead of scaling the buffer) */
var SH_DECAY_FS = GL_HDR + 'out vec4 o;\nvoid main(){ o = vec4(1.0); }';

/* 4x4 max of the displayed density.  The first level reads the
   accumulation and bins supersampled cells, so the peak is the peak of what
   is actually shown. */
var SH_REDUCE_FS = GL_HDR + `
uniform sampler2D uSrc;
uniform ivec2 uSrcSize;
uniform int uSS;
out vec4 o;
void main(){
  ivec2 b = ivec2(gl_FragCoord.xy) * 4;
  float m = 0.0;
  for(int y = 0; y < 4; y++){
    for(int x = 0; x < 4; x++){
      ivec2 q = b + ivec2(x, y);
      if(q.x < uSrcSize.x && q.y < uSrcSize.y){
        float s = 0.0;
        if(uSS == 1) s = texelFetch(uSrc, q, 0).a;
        else {
          ivec2 c = q * uSS;
          for(int j = 0; j < uSS; j++) for(int i = 0; i < uSS; i++) s += texelFetch(uSrc, c + ivec2(i, j), 0).a;
        }
        m = max(m, s);
      }
    }
  }
  o = vec4(m);
}`;

/* density-estimation pyramid: each level holds the mean density / colour
   sum per OUTPUT pixel over a 2x2 block of the level below.  uSS bins the
   supersampled accumulation on the first step. */
var SH_HALF_FS = GL_HDR + `
uniform sampler2D uSrc;
uniform ivec2 uSrcSize;
uniform int uSS;
out vec4 o;
uniform float uT;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  vec4 s = vec4(0.0);
  for(int y = 0; y < 2; y++) for(int x = 0; x < 2; x++){
    ivec2 q = (p + ivec2(x, y)) * uSS;
    vec4 c = vec4(0.0);
    for(int j = 0; j < uSS; j++) for(int i = 0; i < uSS; i++){
      ivec2 r = q + ivec2(i, j);
      if(r.x < uSrcSize.x && r.y < uSrcSize.y) c += texelFetch(uSrc, r, 0);
    }
    /* first level only: keep just the thin part of each pixel, so a dense
       core never bleeds into the empty pixels beside it */
    if(uT > 0.0) c *= uT / (uT + c.a);
    s += c;
  }
  o = s * 0.25;
}`;

/* Tone map.  Density estimation: where the local sample count is too low
   for a clean pixel, blend toward a coarser pyramid level (smoothly, by a
   fractional level of detail); dense areas keep every sharp pixel.
   Output is linear HDR colour (no background, no clamp). */
var SH_TONE_FS = GL_HDR + `
uniform sampler2D uAcc;
uniform sampler2D uL1;
uniform sampler2D uL2;
uniform sampler2D uL3;
uniform float uLogInv, uGammaInv, uVib, uBright, uCut, uDE;
uniform int uSS;
uniform vec2 uInvOut;
out vec4 o;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 acc;
  if(uSS == 1) acc = texelFetch(uAcc, p, 0);
  else {
    ivec2 b = p * 2;
    acc = texelFetch(uAcc, b, 0) + texelFetch(uAcc, b + ivec2(1,0), 0)
        + texelFetch(uAcc, b + ivec2(0,1), 0) + texelFetch(uAcc, b + ivec2(1,1), 0);
  }
  if(uDE > 0.0){
    vec2 uv = gl_FragCoord.xy * uInvOut;
    /* split the pixel into a dense part, shown as it is, and a thin part
       (at most uDE samples) that is smoothed over a radius that grows as
       the neighbourhood gets thinner */
    vec4 thin = acc * (uDE / (uDE + acc.a));
    vec4 dense = acc - thin;
    vec4 a1 = texture(uL1, uv);
    float lod = clamp(0.5 * log2(uDE / max(a1.a, 1e-3)) - 0.25, 0.0, 3.0);
    if(lod > 0.0){
      if(lod < 1.0) thin = mix(thin, a1, lod);
      else {
        vec4 a2 = texture(uL2, uv);
        if(lod < 2.0) thin = mix(a1, a2, lod - 1.0);
        else thin = mix(a2, texture(uL3, uv), lod - 2.0);
      }
    }
    acc = dense + thin;
  }
  float d = acc.a;
  if(d <= 0.0){ o = vec4(0.0); return; }
  float a = log(1.0 + d) * uLogInv;
  if(uCut > 0.0) a *= d / (d + uCut);
  float ga = pow(a, uGammaInv);
  vec3 col = acc.rgb / d;
  vec3 c = ((1.0 - uVib) * pow(max(col*a, vec3(0.0)), vec3(uGammaInv)) + uVib * col * ga) * uBright;
  o = vec4(c, 1.0);
}`;

/* bloom: 13-tap downsample (stable under motion), tent upsample that
   adds the weighted level back in */
var SH_BDOWN_FS = GL_HDR + `
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform vec2 uInvDst;
out vec4 o;
vec3 s(vec2 uv, float x, float y){ return texture(uSrc, uv + vec2(x, y) * uTexel).rgb; }
void main(){
  vec2 uv = gl_FragCoord.xy * uInvDst;
  vec3 a = s(uv,-2.,-2.), b = s(uv,0.,-2.), c = s(uv,2.,-2.);
  vec3 d = s(uv,-1.,-1.), e = s(uv,1.,-1.);
  vec3 f = s(uv,-2.,0.), g = s(uv,0.,0.), h = s(uv,2.,0.);
  vec3 i = s(uv,-1.,1.), j = s(uv,1.,1.);
  vec3 k = s(uv,-2.,2.), l = s(uv,0.,2.), m = s(uv,2.,2.);
  o = vec4((d + e + i + j) * 0.125 + (a + b + f + g) * 0.03125 + (b + c + g + h) * 0.03125
         + (f + g + k + l) * 0.03125 + (g + h + l + m) * 0.03125, 1.0);
}`;
var SH_BUP_FS = GL_HDR + `
uniform sampler2D uHigh;
uniform sampler2D uLow;
uniform vec2 uLowTexel;
uniform vec2 uInvDst;
uniform float uWHigh, uWLow;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy * uInvDst;
  vec2 t = uLowTexel;
  vec3 s = texture(uLow, uv).rgb * 4.0
         + (texture(uLow, uv + vec2(-t.x, 0.)).rgb + texture(uLow, uv + vec2(t.x, 0.)).rgb
          + texture(uLow, uv + vec2(0., -t.y)).rgb + texture(uLow, uv + vec2(0., t.y)).rgb) * 2.0
         + texture(uLow, uv + vec2(-t.x, -t.y)).rgb + texture(uLow, uv + vec2(t.x, -t.y)).rgb
         + texture(uLow, uv + vec2(-t.x, t.y)).rgb + texture(uLow, uv + vec2(t.x, t.y)).rgb;
  o = vec4(texture(uHigh, uv).rgb * uWHigh + s * (uWLow / 16.0), 1.0);
}`;

/* final pass: glow, saturation, filmic shoulder, vignette, dither, cross-fade */
var SH_COMP_FS = GL_HDR + `
uniform sampler2D uTone;
uniform sampler2D uBloom;
uniform sampler2D uFade;
uniform float uFadeT, uBloomAmt, uSat, uHi, uVig;
uniform vec3 uBg;
uniform vec2 uSize;
out vec4 o;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 shoulder(vec3 x, float knee){
  vec3 over = max(x - knee, 0.0) / (1.0 - knee);
  return min(x, vec3(knee)) + (1.0 - knee) * (1.0 - exp(-over));
}
void main(){
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 c = texture(uTone, uv).rgb;
  if(uBloomAmt > 0.0){
    vec3 g = texture(uBloom, uv).rgb;
    c = (c + g * uBloomAmt) / (1.0 + 0.45 * uBloomAmt);
  }
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(vec3(lum) + (c - vec3(lum)) * uSat, 0.0);
  c += uBg;
  if(uHi > 0.0) c = shoulder(c, 1.0 - 0.6 * uHi);
  if(uVig > 0.0){
    vec2 q = (uv - 0.5) * 2.0;
    c *= 1.0 - uVig * smoothstep(0.45, 1.5, length(q));
  }
  if(uFadeT < 1.0) c = mix(texture(uFade, uv).rgb, c, uFadeT);
  /* triangular dither, a fixed pattern: removes banding in dark gradients */
  float n = ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + 17.0) - 1.0;
  o = vec4(clamp(c + n * (1.0/255.0), 0.0, 1.0), 1.0);
}`;

/* ---------------------------------------------------------------------
   GPU STATE
   --------------------------------------------------------------------- */
var glc = null, gl = null, glReady = false, gpuOn = false, gpuWhy = '';
var GP = 1024;                       /* GP x GP particles live on the GPU */
var gpuK = 4;                        /* iterate/plot rounds per frame */
var glProg = {}, glTex = {}, glFbo = {};
var glVaoQuad = null, glVaoNone = null, glQuadBuf = null;
var GT = null;                       /* the live target set */
var glFloatLin = false, glPbo = null, glFence = null;
var glReadBuf = new Float32Array(4);
var gpuDmax = 1, gpuFrameNo = 0;
var glDmaxRaw = 0, glRawSamples = 0, glRawStill = false, glSnap = true, glEpoch = 0;
var glFenceEpoch = 0, glFenceSamples = 0, glFenceStill = false, glHalve = false;
var glGhost = 0, gpuInTrans = false;
var glPalBuf = new Float32Array(256 * 4);
var GPU_MAXCELLS = 20000000;
var BLOOM_LEVELS = 6;
var TRANS_TRAIL = 0.86;              /* per 1/60 s, morph frames */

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
/* uniform locations are looked up once, by name, into prog.u */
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
  p.u = {};
  var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), i;
  for(i = 0; i < n; i++){
    var info = gl.getActiveUniform(p, i);
    p.u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return p;
}

/* All texture creation happens on unit 7 so the units the passes use are
   never disturbed. */
function glMkTex(w, h, ifmt, linear){
  var t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, ifmt, w, h);
  var f = linear ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}
function glFboOf(tex){
  var f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return f;
}
/* a render target: texture + framebuffer + size */
function glTarget(w, h, ifmt, linear){
  var t = glMkTex(w, h, ifmt, linear);
  var f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return {t:t, f:f, w:w, h:h, ok:ok};
}
function glFreeTarget(x){
  if(!x) return;
  gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f);
}
function glDrawQuad(){
  gl.bindVertexArray(glVaoQuad);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function glBind(unit, tex){
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
}
function glHalfSize(n){ return Math.max(1, Math.ceil(n / 2)); }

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
  glFloatLin = !!gl.getExtension('OES_texture_float_linear');

  glProg.seed   = glProgram(SH_QUAD_VS, SH_SEED_FS);
  glProg.iter   = glProgram(SH_QUAD_VS, SH_ITER_FS);
  glProg.plot   = glProgram(SH_PLOT_VS, SH_PLOT_FS);
  glProg.decay  = glProgram(SH_QUAD_VS, SH_DECAY_FS);
  glProg.reduce = glProgram(SH_QUAD_VS, SH_REDUCE_FS);
  glProg.half   = glProgram(SH_QUAD_VS, SH_HALF_FS);
  glProg.tone   = glProgram(SH_QUAD_VS, SH_TONE_FS);
  glProg.bdown  = glProgram(SH_QUAD_VS, SH_BDOWN_FS);
  glProg.bup    = glProgram(SH_QUAD_VS, SH_BUP_FS);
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

  glTex.stateA = glMkTex(GP, GP, gl.RGBA32F, false);
  glTex.stateB = glMkTex(GP, GP, gl.RGBA32F, false);
  glFbo.stateA = glFboOf(glTex.stateA); glFbo.stateB = glFboOf(glTex.stateB);
  glTex.pal = glMkTex(256, 1, gl.RGBA16F, true);

  /* sampler units never change */
  gl.useProgram(glProg.iter);  gl.uniform1i(glProg.iter.u.uState, 0);
  gl.useProgram(glProg.plot);  gl.uniform1i(glProg.plot.u.uState, 0);
  gl.uniform1i(glProg.plot.u.uPal, 1); gl.uniform1i(glProg.plot.u.uP, GP);
  gl.useProgram(glProg.tone);
  gl.uniform1i(glProg.tone.u.uAcc, 0); gl.uniform1i(glProg.tone.u.uL1, 1);
  gl.uniform1i(glProg.tone.u.uL2, 2);  gl.uniform1i(glProg.tone.u.uL3, 3);
  gl.useProgram(glProg.bdown); gl.uniform1i(glProg.bdown.u.uSrc, 0);
  gl.useProgram(glProg.bup);   gl.uniform1i(glProg.bup.u.uHigh, 0); gl.uniform1i(glProg.bup.u.uLow, 1);
  gl.useProgram(glProg.comp);
  gl.uniform1i(glProg.comp.u.uTone, 0); gl.uniform1i(glProg.comp.u.uBloom, 1); gl.uniform1i(glProg.comp.u.uFade, 2);
  gl.useProgram(glProg.reduce); gl.uniform1i(glProg.reduce.u.uSrc, 0);
  gl.useProgram(glProg.half);   gl.uniform1i(glProg.half.u.uSrc, 0);

  glPbo = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glPbo);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, 16, gl.STREAM_READ);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.SCISSOR_TEST);
  glc.addEventListener('webglcontextlost', function(ev){
    ev.preventDefault();
    glReady = false; gpuOn = false; GT = null; glFence = null;
    gpuWhy = 'the GPU context was lost';
    settings.renderer = 'cpu';
    allocate(); syncUI();
    toast('GPU context lost - continuing on the CPU');
  }, false);
  glReady = true;
  return true;
}

/* One frame's GPU work is rounds x 1M points plus a handful of passes over
   the accumulation buffer.  The adaptive loop keeps the frame near 60 fps;
   this is only the ceiling that keeps one submission far from the driver's
   watchdog. */
function gpuMaxRounds(){
  return 32;
}

/* ---------------------------------------------------------------------
   TARGET SETS - everything that depends on the output size
   --------------------------------------------------------------------- */
function gtFree(t){
  if(!t) return;
  var i;
  glFreeTarget(t.acc); glFreeTarget(t.tone); glFreeTarget(t.fade); glFreeTarget(t.fin);
  for(i = 0; i < t.red.length; i++) glFreeTarget(t.red[i]);
  for(i = 0; i < t.de.length; i++) glFreeTarget(t.de[i]);
  for(i = 0; i < t.bd.length; i++) glFreeTarget(t.bd[i]);
  for(i = 0; i < t.bu.length; i++) glFreeTarget(t.bu[i]);
}
/* Returns null (and frees what it made) if the GPU cannot hold it. */
function gtCreate(ow, oh, ss, forExport){
  var t = {ow:ow, oh:oh, ss:ss, hw:ow*ss, hh:oh*ss, acc:null, tone:null, fade:null, fin:null,
           red:[], de:[], bd:[], bu:[]};
  var ok = true, i, w, h;
  while(gl.getError() !== gl.NO_ERROR){}
  t.acc = glTarget(t.hw, t.hh, gl.RGBA32F, false);
  t.tone = glTarget(ow, oh, gl.RGBA16F, true);
  if(forExport) t.fin = glTarget(ow, oh, gl.RGBA8, false);
  else t.fade = glTarget(ow, oh, gl.RGBA8, true);
  ok = t.acc.ok && t.tone.ok && (forExport ? t.fin.ok : t.fade.ok);

  w = ow; h = oh;
  while(ok && (w > 1 || h > 1)){
    w = Math.max(1, Math.ceil(w / 4)); h = Math.max(1, Math.ceil(h / 4));
    t.red.push(glTarget(w, h, gl.RGBA32F, false));
  }
  if(ok && glFloatLin){
    w = ow; h = oh;
    for(i = 0; i < 3; i++){
      w = glHalfSize(w); h = glHalfSize(h);
      var d = glTarget(w, h, gl.RGBA32F, true);
      t.de.push(d); if(!d.ok) ok = false;
    }
  }
  w = ow; h = oh;
  for(i = 0; ok && i < BLOOM_LEVELS; i++){
    w = glHalfSize(w); h = glHalfSize(h);
    t.bd.push(glTarget(w, h, gl.RGBA16F, true));
    if(i < BLOOM_LEVELS - 1) t.bu.push(glTarget(w, h, gl.RGBA16F, true));
  }
  if(ok){ for(i = 0; i < t.red.length; i++) if(!t.red[i].ok) ok = false; }
  if(ok){ for(i = 0; i < t.bd.length; i++) if(!t.bd[i].ok) ok = false; }
  if(ok){ for(i = 0; i < t.bu.length; i++) if(!t.bu[i].ok) ok = false; }
  if(gl.getError() !== gl.NO_ERROR) ok = false;
  if(!ok){ gtFree(t); return null; }
  return t;
}

/* (Re)build the live target set for the current outW/outH/SS.  Everything
   the old set held is released first, and no texture unit keeps pointing at
   a deleted texture.  Returns false if the GPU could not allocate it. */
function gpuAlloc(){
  if(!glReady) return false;
  var u;
  for(u = 0; u < 8; u++){ glBind(u, null); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gtFree(GT); GT = null;
  GT = gtCreate(outW, outH, SS, false);
  if(!GT){ gpuWhy = 'not enough GPU memory for ' + histW + 'x' + histH; return false; }
  glc.width = outW; glc.height = outH;
  glEpoch++; glFence = null;
  glGhost = 0;
  if(gpuK > gpuMaxRounds()) gpuK = gpuMaxRounds();
  glSigReset();
  gpuReset(true);
  return true;
}

function gpuUploadPalette(){
  var i;
  for(i = 0; i < 256; i++){
    glPalBuf[i*4] = palR[i]; glPalBuf[i*4+1] = palG[i];
    glPalBuf[i*4+2] = palB[i]; glPalBuf[i*4+3] = 1;
  }
  glBind(7, glTex.pal);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.FLOAT, glPalBuf);
  glBind(7, null);
}

/* hard = true: clear everything.  During a morph (or at the moment it ends)
   the picture is kept instead: the trail carries it, and what is left of
   the old image fades under the new samples, so nothing flashes. */
function gpuReset(hard){
  if(!glReady || !GT) return;
  var soft = !hard && (transOn || gpuInTrans) && totalSamples > 0;
  glEpoch++; glFence = null;
  if(soft){
    if(!transOn) glGhost = 45;
    glSnap = false;
    return;
  }
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, GT.acc.f);
  gl.viewport(0, 0, GT.hw, GT.hh);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  /* scatter the particles: a shader is faster than uploading a megabyte */
  gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.stateA);
  gl.viewport(0, 0, GP, GP);
  gl.useProgram(glProg.seed);
  gl.uniform1ui(glProg.seed.u.uSeed, (Math.random() * 4294967295) >>> 0);
  glDrawQuad();
  gpuDmax = 1; glDmaxRaw = 0; glSnap = true; glGhost = 0; glHalve = false;
  totalSamples = 0;
}

/* ---------------------------------------------------------------------
   FLAME UPLOAD  -  packed into typed arrays and compared with what the
   programs already hold, so a still flame costs no uniform calls at all.
   --------------------------------------------------------------------- */
var uLin = new Float32Array(28), uOff = new Float32Array(14), uCdfA = new Float32Array(7);
var uCol = new Float32Array(7), uVW = new Float32Array(160), uVK = new Int32Array(160), uVN = new Int32Array(8);
var uFLin = new Float32Array(4), uFOff = new Float32Array(2), uView = new Float32Array(8);
var uNXv = -1, uFinalV = -1;
function glSigReset(){
  uLin.fill(NaN); uOff.fill(NaN); uCdfA.fill(NaN); uCol.fill(NaN); uVW.fill(NaN);
  uVK.fill(-1); uVN.fill(-1); uFLin.fill(NaN); uFOff.fill(NaN); uView.fill(NaN);
  uNXv = -1; uFinalV = -1;
}
function gpuUploadFlame(){
  var i, k, o, f, dI = false, dP = false, n;
  for(i = 0; i < 7; i++){
    if(i < nxf){
      o = i * 6;
      f = Math.fround(ca[o]);   if(uLin[i*4]   !== f){ uLin[i*4]   = f; dI = true; }
      f = Math.fround(ca[o+3]); if(uLin[i*4+1] !== f){ uLin[i*4+1] = f; dI = true; }
      f = Math.fround(ca[o+1]); if(uLin[i*4+2] !== f){ uLin[i*4+2] = f; dI = true; }
      f = Math.fround(ca[o+4]); if(uLin[i*4+3] !== f){ uLin[i*4+3] = f; dI = true; }
      f = Math.fround(ca[o+2]); if(uOff[i*2]   !== f){ uOff[i*2]   = f; dI = true; }
      f = Math.fround(ca[o+5]); if(uOff[i*2+1] !== f){ uOff[i*2+1] = f; dI = true; }
      f = Math.fround(cdf[i]);  if(uCdfA[i] !== f){ uCdfA[i] = f; dI = true; }
      f = Math.fround(xcol[i]); if(uCol[i]  !== f){ uCol[i]  = f; dI = true; }
    } else {
      if(uCdfA[i] !== 1){ uCdfA[i] = 1; dI = true; }
      if(uCol[i] !== 0){ uCol[i] = 0; dI = true; }
    }
  }
  if(uNXv !== nxf){ uNXv = nxf; dI = true; }
  /* variations: slots 0..nxf-1, the final transform in slot 7 */
  var dV = false;
  for(i = 0; i < 8; i++){
    var s0, s1, slot = i;
    if(i < 7){
      if(i >= nxf){ if(uVN[i] !== 0){ uVN[i] = 0; dV = true; } continue; }
      s0 = vStart[i]; s1 = vStart[i+1];
    } else {
      if(!finalOn){ if(uVN[7] !== 0){ uVN[7] = 0; dV = true; } continue; }
      s0 = vStart[nxf]; s1 = vStart[nxf+1];
    }
    n = 0;
    for(k = s0; k < s1; k++){
      f = Math.fround(vW[k]);
      if(f === 0) continue;
      if(uVK[slot*20 + n] !== vSlot[k]){ uVK[slot*20 + n] = vSlot[k]; dV = true; }
      if(uVW[slot*20 + n] !== f){ uVW[slot*20 + n] = f; dV = true; }
      n++;
    }
    if(uVN[slot] !== n){ uVN[slot] = n; dV = true; }
  }
  var fin = finalOn ? 1 : 0;
  if(finalOn){
    f = Math.fround(fCo[0]); if(uFLin[0] !== f){ uFLin[0] = f; dP = true; }
    f = Math.fround(fCo[3]); if(uFLin[1] !== f){ uFLin[1] = f; dP = true; }
    f = Math.fround(fCo[1]); if(uFLin[2] !== f){ uFLin[2] = f; dP = true; }
    f = Math.fround(fCo[4]); if(uFLin[3] !== f){ uFLin[3] = f; dP = true; }
    f = Math.fround(fCo[2]); if(uFOff[0] !== f){ uFOff[0] = f; dP = true; }
    f = Math.fround(fCo[5]); if(uFOff[1] !== f){ uFOff[1] = f; dP = true; }
  }
  if(uFinalV !== fin){ uFinalV = fin; dP = true; }
  var hw = GT ? GT.hw : histW, hh = GT ? GT.hh : histH;
  f = Math.fround(vcx);    if(uView[0] !== f){ uView[0] = f; dP = true; }
  f = Math.fround(vcy);    if(uView[1] !== f){ uView[1] = f; dP = true; }
  f = Math.fround(vcos);   if(uView[2] !== f){ uView[2] = f; dP = true; }
  f = Math.fround(vsin);   if(uView[3] !== f){ uView[3] = f; dP = true; }
  f = Math.fround(vscale); if(uView[4] !== f){ uView[4] = f; dP = true; }
  f = Math.fround(hw / 2); if(uView[5] !== f){ uView[5] = f; dP = true; }
  f = Math.fround(hh / 2); if(uView[6] !== f){ uView[6] = f; dP = true; }

  if(dI || dV){
    var P = glProg.iter.u;
    gl.useProgram(glProg.iter);
    gl.uniform1i(P.uNX, nxf);
    gl.uniform1fv(P.uCdf, uCdfA);
    gl.uniformMatrix2fv(P.uLin, false, uLin);
    gl.uniform2fv(P.uOff, uOff);
    gl.uniform1fv(P.uXCol, uCol);
    gl.uniform1fv(P.uVW, uVW); gl.uniform1iv(P.uVK, uVK); gl.uniform1iv(P.uVN, uVN);
  }
  if(dP || dV){
    var Q = glProg.plot.u;
    gl.useProgram(glProg.plot);
    gl.uniform2f(Q.uCam, uView[0], uView[1]);
    gl.uniform2f(Q.uRot, uView[2], uView[3]);
    gl.uniform1f(Q.uScale, uView[4]);
    gl.uniform2f(Q.uHalf, uView[5], uView[6]);
    gl.uniform1i(Q.uFinalOn, fin);
    if(fin){
      gl.uniformMatrix2fv(Q.uFLin, false, uFLin);
      gl.uniform2fv(Q.uFOff, uFOff);
    }
    gl.uniform1fv(Q.uVW, uVW); gl.uniform1iv(Q.uVK, uVK); gl.uniform1iv(Q.uVN, uVN);
  }
}

/* ---------------------------------------------------------------------
   ITERATE / PLOT
   --------------------------------------------------------------------- */
function gpuIterate(rounds){
  var i, seedBase = (gpuFrameNo * 2654435761) >>> 0;
  var tmpT, tmpF, accF = GT.acc.f;
  var iterSeed = glProg.iter.u.uSeed, plotSeed = glProg.plot.u.uSeed;
  gl.disable(gl.BLEND);
  glBind(1, glTex.pal);
  for(i = 0; i < rounds; i++){
    /* advance every particle one step: stateA -> stateB */
    gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo.stateB);
    gl.viewport(0, 0, GP, GP);
    gl.useProgram(glProg.iter);
    glBind(0, glTex.stateA);
    gl.uniform1ui(iterSeed, (seedBase + i * 7919) >>> 0);
    glDrawQuad();
    tmpT = glTex.stateA; tmpF = glFbo.stateA;
    glTex.stateA = glTex.stateB; glFbo.stateA = glFbo.stateB;
    glTex.stateB = tmpT; glFbo.stateB = tmpF;

    /* plot them, additively, into the accumulation buffer */
    gl.bindFramebuffer(gl.FRAMEBUFFER, accF);
    gl.viewport(0, 0, GT.hw, GT.hh);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(glProg.plot);
    glBind(0, glTex.stateA);
    gl.uniform1ui(plotSeed, (seedBase + i * 104729) >>> 0);
    gl.bindVertexArray(glVaoNone);
    gl.drawArrays(gl.POINTS, 0, GP * GP);
    gl.disable(gl.BLEND);
  }
  totalSamples += rounds * GP * GP;
}

function gpuDecay(t){
  gl.bindFramebuffer(gl.FRAMEBUFFER, GT.acc.f);
  gl.viewport(0, 0, GT.hw, GT.hh);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
  gl.blendColor(t, t, t, t);
  gl.useProgram(glProg.decay);
  glDrawQuad();
  gl.disable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
}

/* ---------------------------------------------------------------------
   PEAK DENSITY  -  a chain of 4x max reductions, read back through a
   pixel-pack buffer and a fence so the CPU never waits for the GPU.
   --------------------------------------------------------------------- */
function gpuReduceOn(t){
  var i, srcT = t.acc.t, sw = t.hw, sh = t.hh, ss = t.ss;
  gl.disable(gl.BLEND);
  gl.useProgram(glProg.reduce);
  for(i = 0; i < t.red.length; i++){
    var d = t.red[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
    gl.viewport(0, 0, d.w, d.h);
    glBind(0, srcT);
    gl.uniform2i(glProg.reduce.u.uSrcSize, sw, sh);
    gl.uniform1i(glProg.reduce.u.uSS, ss);
    glDrawQuad();
    srcT = d.t; sw = d.w; sh = d.h; ss = 1;
  }
}
function gpuReduce(){ gpuReduceOn(GT); }

function gpuIssueRead(){
  var last = GT.red[GT.red.length - 1];
  if(!last) return;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, last.f);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glPbo);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  glFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  glFenceEpoch = glEpoch; glFenceSamples = totalSamples; glFenceStill = gpuStill();
  gl.flush();
}
function gpuPollDmax(){
  if(!glFence) return;
  var r = gl.clientWaitSync(glFence, 0, 0);
  if(r === gl.TIMEOUT_EXPIRED) return;
  gl.deleteSync(glFence); glFence = null;
  if(r === gl.WAIT_FAILED || glFenceEpoch !== glEpoch) return;
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glPbo);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, glReadBuf);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  var m = glReadBuf[3];
  if(m > 0 && isFinite(m)){ glDmaxRaw = m; glRawSamples = glFenceSamples; glRawStill = glFenceStill; }
}
/* Blocking read of the latest gpuReduce(): used right after a reset or a
   head-start burst, when there is no earlier value to fall back on. */
function gpuReadDmax(){
  var last = GT.red[GT.red.length - 1];
  if(!last) return;
  if(glFence){ gl.deleteSync(glFence); glFence = null; }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, last.f);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, glReadBuf);
  var m = glReadBuf[3];
  if(m > 0 && isFinite(m)){
    glDmaxRaw = m; glRawSamples = totalSamples; glRawStill = gpuStill();
    gpuDmax = m; glSnap = false;
  }
}
function gpuStill(){ return !(animOn || transOn) && glGhost <= 0; }

/* The displayed peak: in a still image the density grows in step with the
   sample count, so the last reading is scaled up to now (no lag, no
   brightness creep); otherwise it is smoothed in log space so the picture
   does not pump. */
function gpuSmoothDmax(dt){
  if(!(glDmaxRaw > 0)) return;
  var target = glDmaxRaw, still = gpuStill();
  if(still && glRawStill && glRawSamples > 0 && totalSamples >= glRawSamples) target *= totalSamples / glRawSamples;
  if(glSnap){ gpuDmax = target; glSnap = false; return; }
  var tau = still ? 0.05 : 0.35;
  var k = 1 - Math.exp(-Math.max(0, dt) / tau);
  gpuDmax *= Math.pow(target / gpuDmax, k);
  if(target > 6e6) glHalve = true;      /* float32 stops counting at 2^24 */
}

/* ---------------------------------------------------------------------
   LOOK PASSES
   --------------------------------------------------------------------- */
function fv(v, d){ return (typeof v === 'number' && isFinite(v)) ? v : d; }

function gpuBuildDE(t){
  var de = fv(flame.estimator, 1);
  if(!(de > 0) || !t.de.length) return false;
  var i, src = t.acc.t, sw = t.hw, sh = t.hh, ss = t.ss;
  gl.disable(gl.BLEND);
  gl.useProgram(glProg.half);
  for(i = 0; i < t.de.length; i++){
    var d = t.de[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
    gl.viewport(0, 0, d.w, d.h);
    glBind(0, src);
    gl.uniform2i(glProg.half.u.uSrcSize, sw, sh);
    gl.uniform1i(glProg.half.u.uSS, ss);
    gl.uniform1f(glProg.half.u.uT, i === 0 ? 5.0 * de : 0);
    glDrawQuad();
    src = d.t; sw = d.w; sh = d.h; ss = 1;
  }
  return true;
}

function gpuTone(t, useDE, dmax){
  var P = glProg.tone.u;
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.tone.f);
  gl.viewport(0, 0, t.ow, t.oh);
  gl.useProgram(glProg.tone);
  glBind(0, t.acc.t);
  if(useDE){ glBind(1, t.de[0].t); glBind(2, t.de[1].t); glBind(3, t.de[2].t); }
  gl.uniform1f(P.uLogInv, 1 / Math.log(1 + Math.max(1e-6, dmax)));
  gl.uniform1f(P.uGammaInv, 1 / flame.gamma);
  gl.uniform1f(P.uVib, flame.vibrancy);
  gl.uniform1f(P.uBright, flame.brightness);
  gl.uniform1f(P.uCut, flame.sparse);
  gl.uniform1f(P.uDE, useDE ? 5.0 * fv(flame.estimator, 1) : 0);
  gl.uniform1i(P.uSS, t.ss);
  gl.uniform2f(P.uInvOut, 1 / t.ow, 1 / t.oh);
  glDrawQuad();
}

/* Level weights of the glow.  bloomRadius moves the weight toward the
   wider levels; the radius is relative to the picture so a 1440p window
   glows like a 1080p one. */
var glBloomW = new Float32Array(BLOOM_LEVELS);
function gpuBloomWeights(t){
  var R = Math.min(3, Math.max(0.3, fv(flame.bloomRadius, 1)));
  var mu = 1.7 + 1.35 * Math.log2(R) + Math.log2(Math.min(t.ow, t.oh) / 1080);
  mu = Math.min(BLOOM_LEVELS - 1.2, Math.max(0.2, mu));
  var i, s = 0, x;
  for(i = 0; i < BLOOM_LEVELS; i++){
    x = (i - mu) / 1.25;
    glBloomW[i] = Math.exp(-0.5 * x * x);
    s += glBloomW[i];
  }
  for(i = 0; i < BLOOM_LEVELS; i++) glBloomW[i] /= s;
}
function gpuBloom(t){
  var i, srcT = t.tone.t, sw = t.ow, sh = t.oh;
  gl.disable(gl.BLEND);
  gpuBloomWeights(t);
  gl.useProgram(glProg.bdown);
  for(i = 0; i < BLOOM_LEVELS; i++){
    var d = t.bd[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
    gl.viewport(0, 0, d.w, d.h);
    glBind(0, srcT);
    gl.uniform2f(glProg.bdown.u.uTexel, 1 / sw, 1 / sh);
    gl.uniform2f(glProg.bdown.u.uInvDst, 1 / d.w, 1 / d.h);
    glDrawQuad();
    srcT = d.t; sw = d.w; sh = d.h;
  }
  /* C[l] = W[l] * D[l] + up(C[l+1]);  C[last] = W[last] * D[last] */
  gl.useProgram(glProg.bup);
  var last = t.bd[BLOOM_LEVELS - 1];
  var lowT = last.t, lw = last.w, lh = last.h;
  var lowScale = glBloomW[BLOOM_LEVELS - 1];
  for(i = BLOOM_LEVELS - 2; i >= 0; i--){
    var u = t.bu[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, u.f);
    gl.viewport(0, 0, u.w, u.h);
    glBind(0, t.bd[i].t);
    glBind(1, lowT);
    gl.uniform2f(glProg.bup.u.uLowTexel, 1 / lw, 1 / lh);
    gl.uniform2f(glProg.bup.u.uInvDst, 1 / u.w, 1 / u.h);
    gl.uniform1f(glProg.bup.u.uWHigh, glBloomW[i]);
    gl.uniform1f(glProg.bup.u.uWLow, lowScale);
    glDrawQuad();
    lowT = u.t; lw = u.w; lh = u.h; lowScale = 1;
  }
}

/* density estimation + tone map + bloom: everything up to the final pass */
function gpuToneMapOn(t, dmax){
  var de = gpuBuildDE(t);
  gpuTone(t, de, dmax);
  if(fv(flame.bloom, 0.45) > 0.001) gpuBloom(t);
}
function gpuToneMap(){ gpuToneMapOn(GT, gpuDmax); }

function gpuCompositeOn(t, fadeT, target, withFade){
  var P = glProg.comp.u, bloom = fv(flame.bloom, 0.45);
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.viewport(0, 0, t.ow, t.oh);
  gl.useProgram(glProg.comp);
  glBind(0, t.tone.t);
  glBind(1, bloom > 0.001 ? t.bu[0].t : t.tone.t);
  glBind(2, withFade ? t.fade.t : t.tone.t);
  gl.uniform1f(P.uFadeT, withFade ? fadeT : 1);
  gl.uniform1f(P.uBloomAmt, bloom > 0.001 ? Math.min(2, bloom) * 0.5 : 0);
  gl.uniform1f(P.uSat, fv(flame.saturation, 1.1));
  gl.uniform1f(P.uHi, fv(flame.highlights, 0.6));
  gl.uniform1f(P.uVig, fv(flame.vignette, 0.2));
  gl.uniform3f(P.uBg, flame.background[0], flame.background[1], flame.background[2]);
  gl.uniform2f(P.uSize, t.ow, t.oh);
  glDrawQuad();
}
function gpuComposite(fadeT, target){
  gpuCompositeOn(GT, fadeT, target || null, !target);
}

/* freeze the picture on screen so the incoming flame can cross-fade over it */
function gpuCaptureFade(){
  if(!glReady || !GT) return;
  gpuCompositeOn(GT, 1, GT.fade.f, false);
}

/* ---------------------------------------------------------------------
   ONE FRAME
   --------------------------------------------------------------------- */
function gpuRender(dt){
  gpuFrameNo++;
  var kt = Math.min(4, Math.max(0.25, dt * 60));      /* frames at 60 Hz */
  gpuPollDmax();
  gpuUploadFlame();
  if(glHalve){
    gpuDecay(0.5); gpuDmax *= 0.5; totalSamples *= 0.5; glHalve = false;
    glEpoch++; glFence = null; glDmaxRaw = 0;
  }
  if(animOn) gpuDecay(Math.pow(Math.max(0.5, Math.min(0.995, anim.trail)), kt));
  else if(transOn) gpuDecay(Math.pow(TRANS_TRAIL, kt));
  else if(glGhost > 0){ gpuDecay(Math.pow(0.88, kt)); glGhost -= kt; }
  gpuIterate(gpuK);

  /* peak density: every other frame is plenty; the first reading after a
     reset is taken at once */
  if(!(glDmaxRaw > 0)){
    gpuReduce(); gpuReadDmax();
  } else if(!glFence && (gpuFrameNo & 1) === 0){
    gpuReduce(); gpuIssueRead();
  }
  gpuSmoothDmax(dt);

  gpuToneMap();
  gpuComposite(fadeFrom ? Math.min(1, fadeT) : 1, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

/* the display half only (paused, or a slider moved): no new samples */
function gpuRedraw(){
  gpuUploadFlame();
  gpuToneMap();
  gpuComposite(fadeFrom ? Math.min(1, fadeT) : 1, null);
}

/* ---------------------------------------------------------------------
   DEBUG: time the passes (window.flameGpuProf(n)); not used by the page
   --------------------------------------------------------------------- */
window.flameGpuProf = function(n){
  if(!gpuOn) return null;
  var out = {}, i, t0, k = gpuK;
  function time(name, fn){
    gl.finish(); t0 = performance.now();
    for(i = 0; i < n; i++) fn();
    gl.finish(); out[name] = +((performance.now() - t0) / n).toFixed(3);
  }
  gpuUploadFlame();
  time('round (iterate+plot)', function(){ gpuIterate(1); });
  time('reduce', function(){ gpuReduce(); });
  time('de pyramid', function(){ gpuBuildDE(GT); });
  time('tone (with DE)', function(){ gpuTone(GT, GT.de.length > 0, gpuDmax); });
  time('bloom', function(){ gpuBloom(GT); });
  time('composite', function(){ gpuComposite(1, null); });
  gpuK = k;
  return out;
};
