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

/** Half width and half depth of what the lamp sees when it draws the shadow map. */
export const LAMP = { span: 2.35, deep: 4 } as const;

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
const float SLOPE = ${(LAMP.span / LAMP.deep) ** 2};
float sat(float x) { return clamp(x, 0., 1.); }
vec3 sat3(vec3 x) { return clamp(x, 0., 1.); }

/** Light that arrives from everywhere: sky, floor and the coloured backdrop behind her. */
vec3 ambient(vec3 n) {
  float up = sat(n.y * .5 + .5);
  float back = sat(.5 - n.z * .5);
  return mix(uGround, uSky, up * up * (3. - 2. * up)) + uBack * (back * back * 1.6 + .12);
}
/**
 * Soft shadow of a big lamp: sixteen bilinear taps that add up to a smooth 7x7 tent over a small map (Castano's weights),
 * so the edge has no steps. Each tap follows the plane of the surface, which keeps curved skin from shading itself.
 */
float shadow(vec3 n) {
  float size = float(textureSize(uShadowTex, 0).x);
  vec3 c = (uShadowMat * vec4(vPos + n * .030, 1.)).xyz * .5 + .5, m = mat3(uShadowMat) * n;
  vec2 lean = clamp(-SLOPE * m.xy / min(m.z, -.05), -2.5, 2.5), uv = c.xy * size, base = floor(uv + .5), f = uv + .5 - base;
  vec4 wu = vec4(6. - 5. * f.x, 28. - 11. * f.x, 17. + 11. * f.x, 1. + 5. * f.x), wv = vec4(6. - 5. * f.y, 28. - 11. * f.y, 17. + 11. * f.y, 1. + 5. * f.y);
  vec4 ou = vec4(5. - 4. * f.x, 16. - 4. * f.x, 5. + 7. * f.x, f.x) / wu + vec4(-3., -1., 1., 3.), ov = vec4(5. - 4. * f.y, 16. - 4. * f.y, 5. + 7. * f.y, f.y) / wv + vec4(-3., -1., 1., 3.);
  float s = 0.;
  for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) {
    vec2 at = (base - .5 + vec2(ou[i], ov[j])) / size;
    s += wu[i] * wv[j] * texture(uShadowTex, vec3(at, c.z - .0016 + dot(at - c.xy, lean)));
  }
  // past the edge of the map there is only the lower body, always in the light
  vec2 edge = abs(c.xy - .5);
  return mix(s / 2704., 1., smoothstep(.40, .47, max(edge.x, edge.y)));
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

const vec3 EYE_C = vec3(.368, -.120, .80);
const float EYE_YAW = .30;
const float MOUTH_Y = -.505;
/** Place and radius. The left cheek repeats them a little shifted, so they do not look stamped. */
const vec3 FRECKLE[5] = vec3[5](vec3(.150, -.300, .0085), vec3(.212, -.338, .0105), vec3(.278, -.322, .0080), vec3(.338, -.352, .0100), vec3(.262, -.378, .0070));

struct Paint { vec3 alb; float relief, gloss, cavity, glint; vec4 eye; };
float px; // size of a screen pixel on the face

float cover(float d) { return 1. - smoothstep(-.7 * px, .7 * px, d); }
float ellipseD(vec2 p, vec2 r) {
  vec2 k = p / r;
  float a = length(k), b = length(k / r);
  return b < 1e-4 ? -min(r.x, r.y) : a * (a - 1.) / b;
}
float smax(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h * h * k * .25; }
float taper(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = sat(dot(pa, ba) / dot(ba, ba));
  return length(pa - ba * h) - mix(ra, rb, h);
}

/** One eye with its lashes and brow. Side is -1 for the left of the screen; t.x grows towards the temple. */
void paintEye(vec3 p, float side, vec3 vl, inout Paint o) {
  vec3 q = vec3(p.x * side, p.yz) - EYE_C;
  vec3 U = vec3(cos(EYE_YAW), 0., -sin(EYE_YAW)), N = vec3(sin(EYE_YAW), 0., cos(EYE_YAW));
  vec2 e = vec2(dot(q, U), q.y);
  if (abs(e.x) > .42 || e.y < -.42 || e.y > .5) return;
  vec2 t = vec2(e.x, e.y - .09 * e.x);
  float lid = side < 0. ? uLids.x : uLids.y, low = uLids.z, grow = uLids.w, arc = uLook.z, xx = t.x * t.x;

  // the opening: taller above than below, and both lids can cover it
  vec2 R = vec2(.188, t.y > 0. ? .205 : .166) * grow;
  float dE = ellipseD(t, R);
  float shut = mix(-.090 + 1.5 * xx, .030 - 2.9 * xx, arc), shutS = mix(3., -5.8, arc) * t.x;
  float lidY = mix(.222 * grow - 1.3 * xx, shut, lid), lidS = mix(-2.6 * t.x, shutS, lid);
  float lo = max(low, lid * lid * lid);
  float lowY = mix(-.215 * grow + .5 * xx, shut, lo), lowS = mix(t.x, shutS, lo);
  float dU = (t.y - lidY) / sqrt(1. + lidS * lidS), dL = (lowY - t.y) / sqrt(1. + lowS * lowS);
  float d = smax(dE, max(dU, dL), .07 * (1. - lid)+ .001), closed = smoothstep(.72, 1., lid);

  // socket and lid: a hint of shade that seats the eye
  float around = exp(-dot(t / vec2(.27, .28), t / vec2(.27, .28)) * 1.7);
  o.alb *= 1. - vec3(.05, .11, .11) * around;
  o.alb *= 1. - vec3(.03, .10, .10) * smoothstep(.02, -.03, dE) * step(0., dU);
  float crease = abs(max(dE, dU) - .060) - .002;
  float creaseMask = smoothstep(.04, .15, t.y + .10 * lid) * smoothstep(.22, .12, abs(t.x)) * (1. - .8 * closed);
  o.alb *= 1. - vec3(.10, .20, .22) * smoothstep(.014, -.002, crease) * creaseMask;

  // lash line: thick above and towards the temple, a breath below
  float upper = smoothstep(-.30, .70, (t.y + .02) / .2), outer = smoothstep(-1., 1., t.x / R.x);
  float thick = mix(mix(.0015 + .0045 * smoothstep(.1, .3, low), .020 + .012 * outer, upper), .013 + .005 * outer, closed);
  float xc = R.x * .95 * R.x * .95, shutC = mix(-.090 + 1.5 * xc, .030 - 2.9 * xc, arc);
  vec2 wa = vec2(R.x * mix(.93, .97, closed), mix(min(.074, mix(.222 * grow - 1.3 * xc, shutC, lid)), shutC, closed));
  vec2 wb = wa + mix(vec2(.070, .034), mix(vec2(.050, .012), vec2(.040, -.030), arc), smoothstep(.3, 1., lid));
  float lash = min(d - thick, taper(t, wa, wb, mix(.026, .0165, smoothstep(.3, .9, lid)), .003));
  o.alb *= 1. - vec3(.10, .17, .17) * smoothstep(.05, 0., lash) * upper;
  float lashA = cover(lash);
  o.alb = mix(o.alb, vec3(.018, .010, .012), lashA);
  o.gloss = mix(o.gloss, .5, lashA);

  float a = cover(d);
  if (a > 0.) {
    vec3 W = vec3(dot(vec3(vl.x * side, vl.yz), U), vl.y, dot(vec3(vl.x * side, vl.yz), N));
    vec2 look = vec2(uLook.x * side, uLook.y) * vec2(.056, .050) - vec2(.006, .002);
    vec2 i = t - look + (W.xy / max(W.z, .35) + vec2(.309, 0.)) * .030;
    float iris = .149 * mix(1., grow, .5), r = length(i * vec2(1., .97)) / iris;
    float under = min(lidY, .205 * grow * sqrt(max(0., 1. - xx / (R.x * R.x)))) - t.y;
    float shade = smoothstep(-.03, .115, under);
    vec3 c = vec3(.90, .88, .89) * (1. - .34 * smoothstep(-.09, 0., dE)) * mix(vec3(.46, .44, .54), vec3(1.), shade);
    // iris: deep brown under the lid, amber where the light comes out below
    float ang = atan(i.y, i.x), fibre = sin(ang * 23. + sin(ang * 7.) * 2.);
    float glow = smoothstep(.45, -.95, i.y / iris + .18 * i.x * side / iris) * smoothstep(1.02, .62, r);
    vec3 ir = mix(vec3(.036, .013, .008), vec3(.56, .205, .045), glow) * (1. + .10 * fibre * smoothstep(.45, .7, r));
    ir *= mix(1., .30, smoothstep(.80, .99, r));
    float wI = px / iris;
    ir = mix(vec3(.006, .004, .006), ir, smoothstep(uLook.w - .06, uLook.w + .06, r));
    ir *= mix(.5, 1., shade);
    c = mix(ir, c, smoothstep(1. - wI, 1. + wI + .02, r));
    // the same two glints in both eyes: the window of the studio and its echo on the floor
    vec2 s = vec2(t.x * side, t.y) - vec2(uLook.x, uLook.y) * vec2(.030, .026) + vl.xy * .03;
    float big = cover(length((s - vec2(-.050, .064)) * vec2(1., .88)) - .037), small = cover(length(s - vec2(.054, -.058)) - .0145);
    float haze = exp(-dot(s - vec2(.015, -.095), s - vec2(.015, -.095)) * 260.) * smoothstep(1., .85, r) * smoothstep(.50, .75, r);
    o.eye = vec4(mix(o.eye.rgb, c, a), max(o.eye.a, a));
    o.glint += (big + small * .62 + haze * .10) * a;
  }

  // brow: a soft stroke in relief
  vec4 b = side < 0. ? uBrow[0] : uBrow[1];
  float k = sat((e.x + .180) / .375);
  float by = .298 + mix(mix(b.x, b.y, smoothstep(0., 1., k * 2.)), b.z, smoothstep(0., 1., k * 2. - 1.)) + .050 * sin(k * PI) - .030 * k;
  float bw = b.w * mix(.0275, .0095, smoothstep(.2, 1., k)) * smoothstep(-.45, .25, k);
  float bd = length(vec2(e.x + .180 - .375 * k, e.y - by)) - bw, browA = 1. - smoothstep(-.004 - px, .003 + px, bd);
  o.alb = mix(o.alb, vec3(.036, .019, .016), browA * .94);
  o.gloss = mix(o.gloss, .45, browA);
  o.relief += .011 * (1. - smoothstep(-bw, .006, bd)) * smoothstep(1., .7, k);
}

void paintMouth(vec3 p, inout Paint o) {
  vec2 m = vec2(p.x - uTeeth.w, p.y - MOUTH_Y);
  if (abs(m.x) > .36 || abs(m.y) > .34) return;
  float w = uLips.z, x = min(abs(m.x) / w, 1.), end = max(abs(m.x) - w, 0.), wide = smoothstep(.06, .14, w);
  // both edges hang from the same smile curve and meet at the corners; round mouths do not smile
  float lift = uLips.w * mix(.15, 1., wide), bend = lift * (x * x - .45), k = mix(2., 2.6, wide);
  float full = sqrt(max(1. - pow(x, k), 0.)), hu = uLips.x + .0035, hl = uLips.y + .0035, yU = bend + hu * full, yL = bend - hl * full;
  float y = m.y - bend, h2 = y > 0. ? hu * hu : hl * hl, inside = min(yU - m.y, m.y - yL);
  float X = x + end / w;
  vec2 g = vec2(k * pow(X, k - 1.) / w - 4. * y / h2 * lift * x / w, 2. * y / h2);
  float d = (y * y / h2 + pow(X, k) - 1.) / max(length(g), 1e-3);
  if (end > 0.) d = max(d, end);
  float open = smoothstep(.008, .035, uLips.x + uLips.y);

  // lips: a line of colour when closed, a soft rim when open, always fuller below
  float below = smoothstep(.012, -.012, y);
  vec2 lo = vec2(m.x / (w * .58 + .016), (m.y - yL + .019) / .023), hi = vec2(m.x / (w * .54 + .012), (m.y - yU - .011) / .015);
  float lip = max(exp(-dot(lo, lo)), .7 * exp(-dot(hi, hi))) * (1. - .45 * uTeeth.z) * (1. - open);
  // the rim is measured from the centre outwards, so it stays round however small the mouth is
  vec2 c0 = vec2(m.x, y), outer = vec2(w, sqrt(h2)) + mix(.022, .030, below);
  float E = max(length(c0 / outer), 1e-3), rim = smoothstep(0., -.018, length(c0) * (1. - 1. / E)) * open;
  o.alb = mix(o.alb, vec3(.70, .185, .150), max(lip * .50, rim * .62));
  o.gloss = mix(o.gloss, 2.2, max(lip * below, rim * below) * .8);
  o.relief += .011 * max(lip, rim * .8);
  // shade under the lower lip and a dimple at each corner
  o.alb *= 1. - vec3(.07, .14, .14) * exp(-pow((m.y - yL + .064) / .028, 2.)) * smoothstep(1., .2, x);
  vec2 dm = vec2(end - .016, m.y - lift * .56);
  o.alb *= 1. - vec3(.16, .32, .34) * exp(-dot(dm, dm) * 3200.) * step(1., x) * (.25 + 9. * max(lift, 0.));

  float a = cover(d - .0028 * (1. - open));
  if (a > 0.) {
    vec3 c = mix(vec3(.30, .060, .050), mix(vec3(.170, .022, .024), vec3(.050, .007, .009), smoothstep(yL, yU, m.y)), open);
    float td = ellipseD(vec2(m.x, m.y - yL - .006), vec2(w * .70, max(hl * .62, .012)));
    c = mix(c, vec3(.72, .175, .160) * mix(.62, 1., smoothstep(0., -.03, td)), cover(td) * uTeeth.y * open);
    float bite = (yU - m.y) - min(.034, hu + hl * .55) * uTeeth.x * smoothstep(1.05, .55, x);
    c = mix(c, vec3(.90, .86, .82), cover(bite) * step(.02, uTeeth.x) * open);
    c *= mix(1., .58, smoothstep(.018, 0., inside) * open);
    o.alb = mix(o.alb, c, a);
    o.cavity = max(o.cavity, a * open);
    o.gloss = mix(o.gloss, .4, a);
    o.relief *= 1. - a * open;
  }
}

void main() {
  vec3 p = vObj, n = normalize(vNor), v = normalize(uEye - vPos), geo = n;
  float ao = vBake.x, thin = vBake.y;
  px = max(max(fwidth(p.x), fwidth(p.y)), 1e-4);
  float nose = 0.;
  Paint o = Paint(vec3(.845, .530, .375), 0., 1., 0., 0., vec4(0.));
  if (uFace > .5) {
    // warmer where blood shows through: cheeks, nose, ears and chin
    vec2 ck = vec2(abs(p.x) - .47, p.y + .375);
    float cheek = exp(-dot(ck, ck) * 20.) * smoothstep(.2, .5, p.z);
    o.alb = mix(o.alb, vec3(.86, .270, .205), cheek * uBlush);
    vec3 nq = p - vec3(0., -.262, .93);
    nose = exp(-dot(nq, nq) * 95.);
    o.alb = mix(o.alb, vec3(.86, .34, .26), nose * .42);
    o.alb = mix(o.alb, vec3(.84, .34, .25), smoothstep(.82, 1., abs(p.x)) * smoothstep(.15, -.05, p.y) * .45);
    vec2 fq = vec2(abs(p.x), p.y) + (p.x < 0. ? vec2(-.012, .010) : vec2(0.));
    float freckle = 0.;
    for (int i = 0; i < 5; i++) freckle = max(freckle, 1. - smoothstep(-.35, .45, length(fq - FRECKLE[i].xy) / FRECKLE[i].z - 1.));
    o.alb = mix(o.alb, vec3(.50, .235, .130), freckle * .42 * step(.3, p.z));
    if (p.z > .2) {
      paintMouth(p, o);
      paintEye(p, p.x < 0. ? -1. : 1., uHeadInv * v, o);
    }
    n = bump(n, o.relief);
  } else {
    o.alb *= vec3(.97, .92, .90);
    ao = mix(ao, 1., .22);
  }

  vec3 alb = o.alb;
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
  c += o.gloss * (uKeyCol * (softbox(r, .62, vec2(.40)) * .030 + specular(n, v, uKeyDir, .36) * .030) * s + ambient(r) * f * occ * .55);
  float rim = pow(1. - nv, 2.6) * sat(dot(n, uRimDir) * .75 + .42) * (1. - .85 * sat(nose * 2.));
  c += uRimCol * rim * occ * (alb * .85 + .05);
  c = mix(c, alb * (uKeyCol * .55 * mix(s, 1., .5) + ambient(vec3(0., 0., 1.)) * ao), o.cavity);

  if (o.eye.a > 0.) {
    vec3 en = normalize(mix(geo, v, .35));
    float lit = sat(dot(en, uKeyDir) * .6 + .5) * mix(s, 1., .30);
    vec3 ec = o.eye.rgb * (uKeyCol * lit * .92 + ambient(en) * mix(ao, 1., .3) + uFillCol * .35);
    ec += (uKeyCol * .75 + uSky * .5 + .15) * o.glint * mix(s, 1., .7);
    c = mix(c, ec, o.eye.a);
  }
  finish(c);
}`;

const HAIR = `
void main() {
  vec3 n = normalize(vNor), v = normalize(uEye - vPos), t = normalize(vTan - n * dot(vTan, n));
  float ao = vBake.x, toneV = vBake.y - .5, s = shadow(n);
  vec3 alb = vec3(.030, .0165, .0175) * (1. + toneV * 1.2);
  float nl = dot(n, uKeyDir), nv = sat(dot(n, v));
  vec3 c = alb * (uKeyCol * sat((nl + .3) / 1.3) * s * 1.3 + (uFillCol * sat(dot(n, uFillDir) * .5 + .5) + ambient(n)) * ao);
  // two bands of sheen across the strands, as on combed hair
  vec3 h = normalize(uKeyDir + v);
  float d1 = dot(normalize(t + n * (.10 + toneV * .25)), h), d2 = dot(normalize(t - n * (.16 - toneV * .25)), h);
  float a1 = pow(max(1. - d1 * d1, 0.), 60.), a2 = pow(max(1. - d2 * d2, 0.), 12.);
  float occ = sat(ao * 1.35 - .20), lit = smoothstep(-.15, .45, nl) * mix(s, 1., .10);
  c += uKeyCol * (vec3(.30, .27, .28) * a1 * .50 + vec3(.30, .135, .095) * a2 * .115) * lit * occ;
  vec3 r = reflect(-v, n);
  float f = .030 + .97 * pow(1. - nv, 5.);
  c += uKeyCol * softbox(r, .34, vec2(.32)) * s * occ * .030;
  c += ambient(r) * f * occ * .70;
  float rim = pow(1. - nv, 2.6) * sat(dot(n, uRimDir) * .8 + .40);
  c += uRimCol * rim * occ * occ * vec3(.34, .32, .38); // squared, or the creases between strands sparkle
  finish(c);
}`;

const KNIT = `
uniform float uCollar;
/** Stocking stitch: columns of leaning loops that meet in a V. */
float stitch(vec2 q) {
  float side = abs(fract(q.x) - .5), y = fract(q.y - side * 1.25);
  float leg = 1. - pow(abs(side - .25) / .25, 2.4), loop = 1. - pow(abs(y - .5) * 2., 3.);
  return sat(leg) * mix(.45, 1., sat(loop));
}
void main() {
  vec3 p = vObj, geo = normalize(vNor), n = geo, v = normalize(uEye - vPos);
  float ao = vBake.x, facing = 1.;
  vec3 alb = vec3(.022, .048, .365);
  vec2 q;
  if (uCollar > .5) q = vec2(atan(p.x, p.z + .12) * 34. / (2. * PI) + .5, p.y / .066);
  else {
    q = vec2(p.x / .098, p.y / .086); facing = smoothstep(.15, .5, abs(n.z));
    ao *= 1. - .22 * smoothstep(.10, .0, abs(smoothstep(.60, .74, abs(p.x) + (p.y + 2.2) * .16) - .5)); // armhole seam
  }
  vec2 fw = fwidth(q);
  float fade = facing * smoothstep(.50, .16, max(fw.x, fw.y)), h = stitch(q);
  n = bump(n, h * .0105 * fade);
  alb *= mix(1., .70 + .42 * h, fade);
  ao *= mix(1., .80 + .24 * h, fade);
  vec3 c = shade(alb, n, v, ao, .95, .12, .45);
  // wool: a short fuzz that glows at the edges and softens the terminator
  float nv = sat(dot(geo, v)), lit = sat(dot(geo, uKeyDir) * .5 + .5) * mix(shadow(geo), 1., .3);
  c += (alb * .9 + vec3(.010, .014, .030)) * pow(1. - nv, 1.8) * (uSky * .7 + uKeyCol * .30 * lit) * ao;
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
