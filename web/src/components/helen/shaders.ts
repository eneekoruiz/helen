/**
 * GLSL for Helen. One vertex shader for every part and one fragment shader with a branch per material.
 * The face is drawn on the head analytically, like the painted face of a vinyl toy, so it stays crisp at any size.
 */

export const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aNor;
layout(location=2) in vec2 aBake;
layout(location=3) in vec2 aTan;
uniform vec3 uMin, uSize;
uniform mat4 uFrom, uTo, uProj;
uniform vec3 uBlend;   // height where the bend starts, where it ends, how much of it
uniform vec4 uShape;   // breath, jaw drop, cheek raise, loose hair sway
uniform int uKind;     // 0 rigid, 1 head, 2 hair, 3 torso
out vec3 vObj, vPos, vNor, vTan;
out vec2 vBake;
vec3 unoct(vec2 e) {
  vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y));
  if (v.z < 0.) v.xy = (1. - abs(v.yx)) * vec2(v.x < 0. ? -1. : 1., v.y < 0. ? -1. : 1.);
  return normalize(v);
}
void main() {
  vec3 p = uMin + aPos * uSize, n = unoct(aNor), t = unoct(aTan);
  vObj = p;
  if (uKind == 1) {
    float front = smoothstep(.1, .55, p.z);
    p.y -= uShape.y * front * smoothstep(-.42, -.80, p.y);
    vec2 c = vec2(abs(p.x) - .42, p.y + .36);
    float cheek = front * exp(-dot(c, c) * 16.);
    p += (n * .030 + vec3(0., .022, 0.)) * cheek * uShape.z;
  } else if (uKind == 2) {
    float loose = smoothstep(.15, -.85, p.y) * smoothstep(.2, .5, p.z);
    p.x += uShape.w * loose; p.z += abs(uShape.w) * .4 * loose;
  } else if (uKind == 3) {
    float chest = exp(-(p.y + 2.5) * (p.y + 2.5) * 1.6);
    p.y += uShape.x * .030 * smoothstep(-3.4, -1.9, p.y);
    p.xz += n.xz * uShape.x * .022 * chest;
  }
  float w = uBlend.z * smoothstep(uBlend.x, uBlend.y, p.y);
  vec3 a = (uFrom * vec4(p, 1.)).xyz, b = (uTo * vec4(p, 1.)).xyz;
  vPos = mix(a, b, w);
  vNor = mix(mat3(uFrom) * n, mat3(uTo) * n, w);
  vTan = mix(mat3(uFrom) * t, mat3(uTo) * t, w);
  vBake = aBake;
  gl_Position = uProj * vec4(vPos, 1.);
}`;

export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}`;

const COMMON = `
precision highp float;
precision highp sampler2DShadow;
in vec3 vObj, vPos, vNor, vTan;
in vec2 vBake;
out vec4 oColor;
uniform vec3 uEye;
uniform vec3 uKeyDir, uKeyCol, uFillDir, uFillCol, uRimDir, uRimCol, uSky, uGround, uBack;
uniform mat4 uShadowMat;
uniform sampler2DShadow uShadowTex;
uniform float uExposure;

const float PI = 3.14159265;
float sat(float x) { return clamp(x, 0., 1.); }
vec3 sat3(vec3 x) { return clamp(x, 0., 1.); }

/** Light that arrives from everywhere: sky, floor and the coloured backdrop behind her. */
vec3 ambient(vec3 n) {
  float up = sat(n.y * .5 + .5);
  float back = sat(.5 - n.z * .5);
  return mix(uGround, uSky, up * up * (3. - 2. * up)) + uBack * (back * back * 1.6 + .12);
}
float shadow(vec3 n) {
  vec3 c = (uShadowMat * vec4(vPos + n * .028, 1.)).xyz * .5 + .5;
  float s = 0., z = c.z - .0022;
  for (int i = 0; i < 20; i++) {
    float r = sqrt((float(i) + .5) / 20.) * .0135, a = float(i) * 2.39996;
    s += texture(uShadowTex, vec3(c.xy + vec2(cos(a), sin(a)) * r, z));
  }
  return s / 20.;
}
/** The key light is a big softbox, so glossy things show a rounded window instead of a dot. */
float softbox(vec3 r, float blur, vec2 size) {
  float d = dot(r, uKeyDir);
  if (d <= 0.) return 0.;
  vec3 u = normalize(cross(vec3(0., 1., 0.), uKeyDir)), v = cross(uKeyDir, u);
  vec2 q = abs(vec2(dot(r, u), dot(r, v)) / d);
  vec2 e = smoothstep(size + blur, size - blur, q);
  return e.x * e.y;
}
vec3 bounceAO(float ao, vec3 alb) {
  vec3 a = 2.0404 * alb - .3324, b = -4.7951 * alb + .6417, c = 2.7552 * alb + .6903;
  return max(vec3(ao), ((ao * a + b) * ao + c) * ao);
}
float ggx(float nh, float a) { float a2 = a * a, d = (nh * a2 - nh) * nh + 1.; return a2 / (PI * d * d); }
float specular(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(l + v);
  float a = rough * rough, nl = sat(dot(n, l)), nv = sat(dot(n, v)) + .02;
  return ggx(sat(dot(n, h)), a) * nl * .5 / mix(2. * nl * nv, nl + nv, a);
}
vec3 bump(vec3 n, float h) {
  vec3 sx = dFdx(vPos), sy = dFdy(vPos), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
/** Khronos neutral curve: keeps the palette as designed and only rolls off the brightest highlights. */
vec3 tone(vec3 c) {
  float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04;
  c -= o;
  float p = max(c.r, max(c.g, c.b));
  if (p < .76) return c;
  float d = .24, q = 1. - d * d / (p + d - .76);
  c *= q / p;
  return mix(vec3(q), c, 1. / (.15 * (p - q) + 1.));
}
void finish(vec3 c) {
  c = tone(max(c * uExposure, 0.));
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  oColor = vec4(c, 1.);
}
/** Diffuse and gloss for anything that is not skin or hair. */
vec3 shade(vec3 alb, vec3 n, vec3 v, float ao, float rough, float gloss, float wrap) {
  float s = shadow(n), nl = dot(n, uKeyDir);
  float key = sat((nl + wrap) / (1. + wrap)) * mix(s, 1., .06);
  float fill = sat(dot(n, uFillDir) * .6 + .4);
  float nv = sat(dot(n, v)), f = .04 + .96 * pow(1. - nv, 5.);
  vec3 c = alb * (uKeyCol * key + uFillCol * fill * ao + ambient(n) * bounceAO(ao, alb));
  vec3 r = reflect(-v, n);
  float occ = sat(ao * 1.3 - .15);
  c += gloss * f * (uKeyCol * softbox(r, .12 + rough * .8, vec2(.45)) * s * 2.2 + ambient(r) * occ);
  float rim = pow(1. - nv, 3.) * sat(dot(n, uRimDir) * .7 + .45);
  c += uRimCol * rim * occ * (alb * .75 + .12);
  return c;
}
`;

const SKIN = `
uniform mat3 uHeadInv;
uniform float uFace;
uniform vec4 uLids;     // left and right upper lid, lower lid, size
uniform vec4 uLook;     // gaze x, gaze y, happy arc, pupil
uniform vec4 uBrow[2];  // inner, middle and outer height, thickness
uniform vec4 uLips;     // height above, height below, half width, corner lift
uniform vec4 uTeeth;    // teeth, tongue, press, sideways
uniform float uBlush;

const vec3 EYE_C = vec3(.362, -.115, .80);
const vec2 EYE_R = vec2(.176, .205);
const float EYE_YAW = .30;
const float MOUTH_Y = -.535;

float ellipseD(vec2 p, vec2 r) {
  vec2 k = p / r;
  float a = length(k), b = length(k / r);
  return b < 1e-4 ? -min(r.x, r.y) : a * (a - 1.) / b;
}
float strokeAA(float d) { float w = max(fwidth(d), 1e-4) * .75; return 1. - smoothstep(-w, w, d); }
float taper(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = sat(dot(pa, ba) / dot(ba, ba));
  return length(pa - ba * h) - mix(ra, rb, h);
}

/** Paints one eye with its lashes and brow. Side is -1 for the left of the screen; x grows outwards in the eye frame. */
void paintEye(vec3 p, float side, vec3 vl, vec3 kl, inout vec3 skin, inout vec3 n, inout float relief, inout float gloss, inout vec4 eye) {
  vec3 q = vec3(p.x * side, p.yz) - EYE_C;
  vec3 U = vec3(cos(EYE_YAW), 0., -sin(EYE_YAW)), N = vec3(sin(EYE_YAW), 0., cos(EYE_YAW));
  vec2 e = vec2(dot(q, U), q.y);
  if (abs(e.x) > .42 || e.y < -.42 || e.y > .5) return;
  float lid = side < 0. ? uLids.x : uLids.y, low = uLids.z, happy = uLook.z;
  vec2 R = EYE_R * uLids.w;
  vec2 t = vec2(e.x, e.y - .10 * e.x);

  // socket: a hint of shade that seats the eye
  float around = exp(-dot(t / vec2(.27, .28), t / vec2(.27, .28)) * 1.6);
  skin *= 1. - vec3(.05, .11, .12) * around;

  // the opening: an oval that both lids can cover
  float ky = sat(t.y / R.y * .5 + .5);
  float dE = ellipseD(t, R * vec2(mix(.90, 1.06, ky), 1.));
  float shut = mix(-.070 + 1.15 * t.x * t.x, .030 - 2.7 * t.x * t.x, happy);
  float shutS = mix(2.3, -5.4, happy) * t.x;
  float open = R.y * 1.10 - 1.4 * t.x * t.x, openS = -2.8 * t.x;
  float lidY = mix(open, shut, lid), lidS = mix(openS, shutS, lid);
  float lo = max(low, lid * lid * lid);
  float lowY = mix(-R.y * 1.25 + .5 * t.x * t.x, shut, lo), lowS = mix(t.x, shutS, lo);
  float dU = (t.y - lidY) / sqrt(1. + lidS * lidS), dL = (lowY - t.y) / sqrt(1. + lowS * lowS);
  float d = max(dE, max(dU, dL));

  // lash line, thick above and towards the temple
  float upper = smoothstep(-.35, .75, (t.y + .02) / R.y), outer = smoothstep(-.9, 1.1, t.x / R.x);
  float closed = smoothstep(.75, 1., lid);
  float thick = mix(mix(.002, .021 + .011 * outer, upper), .0125 + .004 * outer, closed);
  float corner = mix(.05, mix(-.070 + 1.15 * R.x * R.x, .030 - 2.7 * R.x * R.x, happy), closed * .999);
  vec2 wa = vec2(R.x * .97, corner), wb = wa + mix(vec2(.066, .060), mix(vec2(.058, .004), vec2(.050, -.014), happy), closed);
  float lash = min(d - thick, taper(t, wa, wb, .017, .002));
  float under = strokeAA(max(d - .010, .0)) * 0.;
  float crease = abs(max(dE, dU) - .062) - .003;
  float creaseMask = smoothstep(.03, .14, t.y + .10 * lid) * smoothstep(1.25, .7, abs(t.x) / R.x) * (1. - .75 * closed);
  skin = mix(skin, skin * vec3(.80, .62, .56), smoothstep(.012, -.004, crease) * creaseMask * .55);
  // soft shade under the lash line keeps it attached to the skin
  skin *= 1. - vec3(.10, .17, .17) * smoothstep(.05, 0., lash) * upper;
  float lashA = strokeAA(lash);
  skin = mix(skin, vec3(.020, .012, .014), lashA);
  gloss = mix(gloss, .5, lashA);

  // eyeball
  float a = strokeAA(d);
  if (a > 0.) {
    vec3 L = vec3(dot(vec3(kl.x * side, kl.yz), U), kl.y, dot(vec3(kl.x * side, kl.yz), N));
    vec3 W = vec3(dot(vec3(vl.x * side, vl.yz), U), vl.y, dot(vec3(vl.x * side, vl.yz), N));
    vec2 look = vec2(uLook.x * side, uLook.y) * vec2(.062, .058) + vec2(-.012, .0);
    vec2 par = W.xy / max(W.z, .35) * .030;
    vec2 i = t - look + par;
    float iris = .134 * mix(1., uLids.w, .5), r = length(i * vec2(1., .97)) / iris;
    float top = min(lidY, R.y * sqrt(max(0., 1. - t.x * t.x / (R.x * R.x)))) - t.y;
    float lidShade = smoothstep(-.02, .125, top);
    // sclera, rounder towards the rim
    float round_ = 1. - .42 * smoothstep(-.10, 0., dE);
    vec3 c = vec3(.90, .86, .84) * round_ * mix(vec3(.50, .47, .56), vec3(1.), lidShade);
    // iris: dark above, honey where the light crosses it and comes out below
    float ang = atan(i.y, i.x);
    float fibre = .5 + .5 * sin(ang * 26. + sin(ang * 7.) * 2.);
    float glow = sat(.52 - i.y / iris * .62 - i.x * side / iris * .12);
    vec3 ir = mix(vec3(.050, .018, .009), vec3(.60, .245, .060), glow * glow * 1.2);
    ir *= 1. + .16 * (fibre - .5) * smoothstep(.45, .7, r);
    ir *= mix(1., .28, smoothstep(.72, 1., r));
    float pupil = uLook.w;
    float wI = fwidth(r) * .9;
    ir = mix(vec3(.007, .004, .006), ir, smoothstep(pupil - wI - .05, pupil + wI + .05, r));
    ir *= mix(.45, 1., lidShade);
    c = mix(ir, c, smoothstep(1. - wI, 1. + wI + .015, r));
    // catchlights: the softbox high on the side of the key, a small one from the floor opposite
    vec3 h = normalize(L + W);
    vec2 hc = h.xy * vec2(.165, .175);
    vec2 g = t - hc;
    vec2 gb = abs(g * mat2(.985, .17, -.17, .985)) - vec2(.019, .024);
    float box = length(max(gb, 0.)) + min(max(gb.x, gb.y), 0.) - .013;
    float w1 = fwidth(box) + .002;
    float hi = 1. - smoothstep(-w1, w1, box);
    float lowDot = 1. - smoothstep(.010, .019, length(t + hc * vec2(.80, .95) + vec2(0., .012)));
    eye.rgb = mix(eye.rgb, c, a);
    eye.a = max(eye.a, a);
    relief += (hi * 1.0 + lowDot * .30) * a;
  }

  // brow: a soft stroke in relief
  vec4 b = side < 0. ? uBrow[0] : uBrow[1];
  float k = sat((e.x + .185) / .40);
  float by = .305 + mix(mix(b.x, b.y, smoothstep(0., 1., k * 2.)), b.z, smoothstep(0., 1., k * 2. - 1.)) + .055 * sin(k * PI) - .035 * k;
  float bx = e.x - (-.185 + .40 * k);
  float bw = b.w * mix(.0245, .0075, smoothstep(.15, 1., k)) * smoothstep(-.35, .22, k);
  float bd = length(vec2(bx, e.y - by)) - bw;
  float browA = 1. - smoothstep(-.005, .004 + fwidth(bd), bd);
  skin = mix(skin, vec3(.060, .034, .030), browA * .92);
  gloss = mix(gloss, .35, browA);
  n = bump(n, .012 * (1. - smoothstep(-bw, .006, bd)) - .004 * smoothstep(.016, 0., abs(crease)) * creaseMask);
}

void paintMouth(vec3 p, inout vec3 skin, inout vec3 n, inout float gloss, inout float cavity) {
  vec2 m = vec2(p.x - uTeeth.w, p.y - MOUTH_Y);
  if (abs(m.x) > .36 || abs(m.y) > .30) return;
  float w = uLips.z, x = m.x / w;
  float bend = uLips.w * (x * x - .45), bendS = 2. * uLips.w * x / w;
  float y = m.y - bend;
  float hu = max(uLips.x, .0068), hl = max(uLips.y, .0068), h = y > 0. ? hu : hl;
  float F = y * y / (h * h) + pow(abs(x), 2.3) - 1.;
  vec2 g = vec2(2.3 * pow(abs(x), 1.3) * sign(x) / w - 2. * y / (h * h) * bendS, 2. * y / (h * h));
  float d = F / max(length(g), 1e-3);
  float open = smoothstep(.010, .035, uLips.x + uLips.y);

  // lips: a tint that fades into the skin, fuller below
  float below = smoothstep(.01, -.02, y);
  float reach = mix(.020, .032, below) * (1. - .45 * uTeeth.z);
  float lip = exp(-max(d, 0.) * max(d, 0.) / (reach * reach)) * smoothstep(1.35, .75, abs(x));
  skin = mix(skin, vec3(.74, .235, .185), lip * .52);
  gloss = mix(gloss, 1.7, lip * below * .8);
  // shade under the lower lip and a dimple at each corner
  float sh = exp(-pow((y + hl + .062) / .030, 2.)) * smoothstep(1.0, .2, abs(x));
  skin *= 1. - vec3(.07, .14, .14) * sh;
  vec2 dm = vec2(abs(m.x) - w - .012, m.y - uLips.w * .60);
  skin *= 1. - vec3(.18, .34, .36) * exp(-dot(dm, dm) * 3600.) * (.45 + 9. * max(uLips.w, 0.));
  n = bump(n, .016 * lip * (1. - .5 * open));

  float a = strokeAA(d);
  if (a > 0.) {
    vec3 c = mix(vec3(.155, .020, .022), vec3(.045, .006, .008), smoothstep(-.03, .05, y) * open);
    c = mix(vec3(.24, .050, .042), c, open);
    // tongue
    float td = ellipseD(vec2(m.x, y + hl * 1.02), vec2(w * .66, max(hl * .80, .01)));
    float ta = (1. - smoothstep(-.006, .006, td)) * uTeeth.y * open;
    c = mix(c, vec3(.70, .165, .155) * mix(.62, 1., smoothstep(0., -.03, td)), ta);
    // upper teeth, one clean band
    float ty = hu * sqrt(max(0., 1. - x * x)) - .030 * uTeeth.x;
    float teeth = smoothstep(ty - .004, ty + .004, y) * smoothstep(.90, .80, abs(x)) * step(.02, uTeeth.x) * open;
    c = mix(c, vec3(.86, .82, .78), teeth);
    c *= mix(1., .55, smoothstep(-.018, 0., d) * open);
    skin = mix(skin, c, a);
    cavity = max(cavity, a * open);
    gloss = mix(gloss, .4, a);
  }
}

void main() {
  vec3 p = vObj, n = normalize(vNor), v = normalize(uEye - vPos), geo = n;
  float ao = vBake.x, thin = vBake.y;
  vec3 alb = vec3(.845, .530, .375);
  vec4 eye = vec4(0.);
  float glint = 0., gloss = 1., cavity = 0.;
  if (uFace > .5) {
    // warmer where blood shows through: cheeks, nose, ears and chin
    vec2 ck = vec2(abs(p.x) - .47, p.y + .375);
    float cheek = exp(-dot(ck, ck) * 21.) * smoothstep(.2, .5, p.z);
    alb = mix(alb, vec3(.86, .285, .215), cheek * uBlush);
    vec3 nq = p - vec3(0., -.285, .93);
    alb = mix(alb, vec3(.86, .36, .27), exp(-dot(nq, nq) * 95.) * .42);
    alb = mix(alb, vec3(.84, .34, .25), smoothstep(.82, 1., abs(p.x)) * smoothstep(.15, -.05, p.y) * .45);
    if (p.z > .2) {
      vec3 vl = uHeadInv * v, kl = uHeadInv * uKeyDir;
      paintMouth(p, alb, n, gloss, cavity);
      paintEye(p, p.x < 0. ? -1. : 1., vl, kl, alb, n, glint, gloss, eye);
    }
  } else {
    alb *= vec3(.97, .92, .90);
  }

  float s = shadow(geo), nl = dot(n, uKeyDir), nv = sat(dot(n, v));
  // light bleeds past the terminator, red first
  vec3 wrap = vec3(.46, .25, .17);
  vec3 key = sat3((nl + wrap) / (1. + wrap)); key *= sqrt(key) * .35 + .65;
  key *= pow(vec3(mix(s, 1., .04)), vec3(.72, 1.0, 1.12));
  vec3 fill = sat3((dot(n, uFillDir) + vec3(.7, .6, .55)) / vec3(1.7, 1.6, 1.55));
  vec3 aoc = bounceAO(ao, alb);
  vec3 c = alb * (uKeyCol * key + uFillCol * fill * aoc + ambient(n) * aoc);
  // ears and nostrils glow with the light behind them
  c += alb * vec3(1., .28, .14) * uRimCol * thin * thin * sat(dot(-n, uRimDir) * .5 + .5) * .35;
  vec3 r = reflect(-v, n);
  float f = .035 + .965 * pow(1. - nv, 5.), occ = sat(ao * 1.25 - .12);
  c += gloss * (uKeyCol * (softbox(r, .62, vec2(.40)) * .030 + specular(n, v, uKeyDir, .36) * .030) * s + ambient(r) * f * occ * .55);
  float rim = pow(1. - nv, 2.6) * sat(dot(n, uRimDir) * .75 + .42);
  c += uRimCol * rim * occ * (alb * .85 + .05);
  c = mix(c, alb * (uKeyCol * .55 * mix(s, 1., .5) + ambient(vec3(0., 0., 1.)) * ao), cavity);

  if (eye.a > 0.) {
    vec3 en = normalize(mix(geo, v, .35));
    float lit = sat(dot(en, uKeyDir) * .6 + .5) * mix(s, 1., .30);
    vec3 ec = eye.rgb * (uKeyCol * lit * .92 + ambient(en) * mix(ao, 1., .3) + uFillCol * .35);
    ec += (uKeyCol * .75 + uSky * .5 + .15) * glint * mix(s, 1., .7);
    c = mix(c, ec, eye.a);
  }
  finish(c);
}`;

const HAIR = `
void main() {
  vec3 n = normalize(vNor), v = normalize(uEye - vPos), t = normalize(vTan - n * dot(vTan, n));
  float ao = vBake.x, toneV = vBake.y - .5, s = shadow(n);
  vec3 alb = vec3(.040, .026, .030) * (1. + toneV * 1.3);
  float nl = dot(n, uKeyDir), nv = sat(dot(n, v));
  float key = sat((nl + .25) / 1.25);
  vec3 c = alb * (uKeyCol * key * s * 1.25 + (uFillCol * sat(dot(n, uFillDir) * .5 + .5) + ambient(n)) * ao);
  // two bands of sheen across the strands, as on combed hair
  vec3 h = normalize(uKeyDir + v);
  vec3 t1 = normalize(t + n * (.10 + toneV * .25)), t2 = normalize(t - n * (.16 - toneV * .25));
  float a1 = sqrt(max(0., 1. - pow(dot(t1, h), 2.))), a2 = sqrt(max(0., 1. - pow(dot(t2, h), 2.)));
  float occ = sat(ao * 1.35 - .20), lit = smoothstep(-.15, .45, nl) * mix(s, 1., .10);
  c += uKeyCol * (vec3(.30, .30, .34) * pow(a1, 90.) * .55 + vec3(.34, .20, .17) * pow(a2, 22.) * .22) * lit * occ;
  vec3 r = reflect(-v, n);
  float f = .045 + .955 * pow(1. - nv, 5.);
  c += uKeyCol * softbox(r, .38, vec2(.34)) * s * occ * .055;
  c += ambient(r) * f * occ * .85;
  float rim = pow(1. - nv, 2.4) * sat(dot(n, uRimDir) * .8 + .40);
  c += uRimCol * rim * occ * vec3(.42, .40, .46);
  finish(c);
}`;

const KNIT = `
uniform float uCollar;
/** Stocking stitch: columns of leaning loops that meet in a V. */
float stitch(vec2 q) {
  vec2 c = vec2(fract(q.x) - .5, q.y);
  float side = abs(c.x);
  float y = fract(c.y - side * 1.25);
  float leg = 1. - pow(abs(side - .25) / .25, 2.4);
  float loop = 1. - pow(abs(y - .5) * 2., 3.);
  return sat(leg) * mix(.55, 1., sat(loop));
}
void main() {
  vec3 p = vObj, n = normalize(vNor), v = normalize(uEye - vPos);
  float ao = vBake.x;
  vec3 alb = vec3(.835, .790, .705);
  vec2 q;
  float facing = 1.;
  if (uCollar > .5) q = vec2(atan(p.x, p.z + .13) * 46. / (2. * PI) + .5, p.y / .058);
  else {
    float arm = smoothstep(.66, .80, abs(p.x) + (p.y + 2.3) * .16);
    vec2 body = vec2(p.x / .098, p.y / .086);
    q = body; facing = smoothstep(.15, .5, abs(n.z));
    ao *= 1. - .20 * smoothstep(.10, .0, abs(arm - .5));
  }
  vec2 fw = fwidth(q);
  float fade = facing * smoothstep(.55, .18, max(fw.x, fw.y));
  float h = stitch(q);
  n = bump(n, h * .0125 * fade);
  alb *= mix(1., .80 + .24 * h, fade);
  ao *= mix(1., .82 + .20 * h, fade);
  vec3 c = shade(alb, n, v, ao, .95, .25, .42);
  // fuzz that catches the light at the edges
  float nv = sat(dot(normalize(vNor), v));
  c += alb * pow(1. - nv, 2.2) * (uSky * .35 + uKeyCol * .10) * ao;
  finish(c);
}`;

const PROP = `
uniform vec3 uPencilC, uPencilA;
uniform float uPencilH, uPencil;
void main() {
  vec3 n = normalize(vNor), v = normalize(uEye - vPos);
  float ao = vBake.x;
  vec3 alb = vec3(1., .565, .040);
  float rough = .22, gloss = 1.;
  if (uPencil > .5) {
    float t = dot(vObj - uPencilC, uPencilA);
    float tip = uPencilH - t, back = t + uPencilH;
    vec3 wood = vec3(.80, .52, .30), lead = vec3(.028, .030, .040);
    // the paint ends in scallops where the hexagon meets the cone
    vec3 u = normalize(cross(uPencilA, vec3(0., 1., 0.))), w = cross(u, uPencilA), q = vObj - uPencilC;
    float wave = cos(atan(dot(q, w), dot(q, u)) * 6.) * .012;
    float cone = smoothstep(.003, -.003, tip - .185 - wave);
    alb = mix(alb, wood, cone); rough = mix(rough, .8, cone); gloss = mix(gloss, .4, cone);
    float g = smoothstep(.003, -.003, tip - .062);
    alb = mix(alb, lead, g); gloss = mix(gloss, 1.2, g);
    if (back < .178) { alb = vec3(.62, .64, .68); rough = .28; gloss = 6.; }
    if (back < .082) { alb = vec3(.86, .245, .235); rough = .9; gloss = .35; }
  }
  finish(shade(alb, n, v, ao, rough, gloss, .12));
}`;

export type Material = 'SKIN' | 'HAIR' | 'KNIT' | 'PROP';
const BODIES: Record<Material, string> = { SKIN, HAIR, KNIT, PROP };
export const fragment = (material: Material): string => `#version 300 es\n${COMMON}${BODIES[material]}`;
