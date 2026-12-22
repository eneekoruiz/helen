// Sculpts Helen as signed distance fields and bakes them into one small binary mesh.
//   g++ -O3 -march=native -fopenmp -o /tmp/av/sculpt sculpt.cpp && /tmp/av/sculpt ../../public/helen/helen.mesh
// Units: the cranium radius is about 1. x right (as seen on screen), y up, z towards the viewer.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <queue>
#include <string>
#include <unordered_map>
#include <vector>

using std::vector;
struct V {
  float x, y, z;
};
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return std::sqrt(dot(a, a)); }
static inline V norm(V a) {
  float l = len(a);
  return l > 1e-12f ? a * (1 / l) : V{0, 1, 0};
}
static inline float clampf(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
static inline float mixf(float a, float b, float t) { return a + (b - a) * t; }
static inline float smooth(float a, float b, float v) {
  float t = clampf((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
static const float PI = 3.14159265f;

// ---------------------------------------------------------------- distance fields
static inline float smin(float a, float b, float k) {
  float h = std::max(k - std::fabs(a - b), 0.f) / k;
  return std::min(a, b) - h * h * h * k * (1.f / 6.f);
}
static inline float smax(float a, float b, float k) { return -smin(-a, -b, k); }
static inline float ell(V p, V c, V r) {
  V q = {(p.x - c.x) / r.x, (p.y - c.y) / r.y, (p.z - c.z) / r.z};
  V g = {q.x / r.x, q.y / r.y, q.z / r.z};
  float a = len(q), b = len(g);
  return b < 1e-6f ? -std::min(r.x, std::min(r.y, r.z)) : a * (a - 1) / b;
}
static inline float ball(V p, V c, float r) { return len(p - c) - r; }
static inline float capsule(V p, V a, V b, float ra, float rb) {
  V pa = p - a, ba = b - a;
  float h = clampf(dot(pa, ba) / dot(ba, ba), 0, 1);
  return len(pa - ba * h) - mixf(ra, rb, h);
}
static inline V rotY(V p, float a) {
  float c = std::cos(a), s = std::sin(a);
  return {c * p.x + s * p.z, p.y, -s * p.x + c * p.z};
}
static inline V rotX(V p, float a) {
  float c = std::cos(a), s = std::sin(a);
  return {p.x, c * p.y - s * p.z, s * p.y + c * p.z};
}
static inline V rotZ(V p, float a) {
  float c = std::cos(a), s = std::sin(a);
  return {c * p.x - s * p.y, s * p.x + c * p.y, p.z};
}

// ---------------------------------------------------------------- head
static const V SKULL_C = {0, .17f, -.10f}, SKULL_R = {.92f, .90f, .96f};

static float headOnly(V p) {
  V m = {std::fabs(p.x), p.y, p.z};
  float d = ell(p, SKULL_C, SKULL_R);
  d = smin(d, ell(p, {0, -.27f, .10f}, {.735f, .56f, .72f}), .34f);                  // lower face
  d = smin(d, ell(m, {.36f, -.33f, .37f}, {.335f, .27f, .325f}), .26f);              // cheeks
  d = smin(d, ell(p, {0, -.705f, .43f}, {.25f, .155f, .215f}), .28f);                // chin
  d = smin(d, ell(p, {0, -.505f, .735f}, {.20f, .11f, .09f}), .16f);                 // muzzle, so the lips have volume
  d = smax(d, -ell(m, {.38f, -.08f, 1.14f}, {.29f, .23f, .22f}), .24f);              // soft hollow for the eyes
  d = smin(d, capsule(p, {0, -.05f, .81f}, {0, -.25f, .885f}, .030f, .042f), .14f);  // nose bridge
  d = smin(d, ell(p, {0, -.268f, .905f}, {.066f, .052f, .060f}), .07f);              // nose tip
  return d;
}
static float ear(V p) {
  V m = {std::fabs(p.x), p.y, p.z};
  V q = rotY(m - V{.915f, -.21f, -.03f}, .42f);
  q = rotX(q, .12f);
  float outer = ell(q, {0, .02f, 0}, {.075f, .205f, .145f});
  outer = smin(outer, ell(q, {-.005f, -.155f, .035f}, {.055f, .075f, .075f}), .07f);
  float inner = ell(q, {.075f, .035f, .015f}, {.062f, .135f, .088f});
  float d = smax(outer, -inner, .05f);
  d = smin(d, ell(q, {.012f, -.02f, .075f}, {.035f, .05f, .03f}), .04f);  // tragus
  return d;
}
static float headSkin(V p) { return smin(headOnly(p), ear(p), .07f); }

// ---------------------------------------------------------------- hair
static float skullR(V dir) {
  V q = {dir.x / SKULL_R.x, dir.y / SKULL_R.y, dir.z / SKULL_R.z};
  return 1.f / len(q);
}
/** Point over the skull: azimuth from the front towards the right of the screen, elevation, height over the scalp. */
static V over(V aeh) {
  float az = aeh.x * PI / 180, el = aeh.y * PI / 180;
  V d = {std::sin(az) * std::cos(el), std::sin(el), std::cos(az) * std::cos(el)};
  return SKULL_C + d * (skullR(d) + aeh.z);
}
/** A clump of hair: a path with a flattened section that swells and then tapers to a point. */
struct Lock {
  static const int N = 28;
  V p[N + 1], n[N + 1], t[N + 1], lo, hi;
  float w, h, start, peak, groove, tone, melt;
};
static vector<Lock> LOCKS;
static V bezier(const V* c, float t) {
  float s = 1 - t;
  return c[0] * (s * s * s) + c[1] * (3 * s * s * t) + c[2] * (3 * s * t * t) + c[3] * (t * t * t);
}
struct Look {
  float w, h, start = .55f, peak = .38f, groove = .016f, tone = .5f;
};
/** Control points are (azimuth, elevation, height) on the scalp, or plain space when free is set. */
static void lock(V a, V b, V c, V d, Look k, bool free = false) {
  Lock l;
  V q[4] = {a, b, c, d};
  l.w = k.w;
  l.h = k.h;
  l.start = k.start;
  l.peak = k.peak;
  l.groove = k.groove;
  l.tone = k.tone;
  l.melt = free ? .05f : .022f;
  l.lo = {9, 9, 9};
  l.hi = {-9, -9, -9};
  for (int i = 0; i <= Lock::N; i++) {
    V v = bezier(q, i / (float)Lock::N);
    l.p[i] = free ? v : over(v);
  }
  for (int i = 0; i <= Lock::N; i++) {
    l.t[i] = norm(l.p[std::min(i + 1, Lock::N)] - l.p[std::max(i - 1, 0)]);
    V o = l.p[i] - (free ? V{0, l.p[i].y, -.1f} : SKULL_C);
    l.n[i] = norm(o - l.t[i] * dot(o, l.t[i]));
    float r = std::max(k.w, k.h) + .02f;
    V v = l.p[i];
    l.lo = {std::min(l.lo.x, v.x - r), std::min(l.lo.y, v.y - r), std::min(l.lo.z, v.z - r)};
    l.hi = {std::max(l.hi.x, v.x + r), std::max(l.hi.y, v.y + r), std::max(l.hi.z, v.z + r)};
  }
  LOCKS.push_back(l);
}
static float lockD(const Lock& l, V p, V* dir = nullptr) {
  V o = {std::max({l.lo.x - p.x, 0.f, p.x - l.hi.x}), std::max({l.lo.y - p.y, 0.f, p.y - l.hi.y}),
         std::max({l.lo.z - p.z, 0.f, p.z - l.hi.z})};
  float far = len(o);
  if (far > .2f) return far + .02f;
  float best = 1e9f, at = 0;
  for (int i = 0; i < Lock::N; i++) {
    V a = l.p[i], ab = l.p[i + 1] - a, ap = p - a;
    float h = clampf(dot(ap, ab) / dot(ab, ab), 0, 1);
    V q = ap - ab * h;
    float d = dot(q, q);
    if (d < best) {
      best = d;
      at = i + h;
    }
  }
  int i = std::min((int)at, Lock::N - 1);
  float f = at - i, t = at / Lock::N;
  V c = l.p[i] + (l.p[i + 1] - l.p[i]) * f, tan = norm(l.t[i] + (l.t[i + 1] - l.t[i]) * f), n = norm(l.n[i] + (l.n[i + 1] - l.n[i]) * f),
    side = cross(tan, n), q = p - c;
  if (dir) *dir = tan * -1.f;
  float swell =
      t < l.peak ? mixf(l.start, 1, smooth(0, l.peak, t)) : std::pow(std::max(0.f, 1 - std::pow((t - l.peak) / (1 - l.peak), 1.8f)), .95f);
  float w = std::max(l.w * swell, .015f),
        h = std::max(l.h * (t < l.peak ? mixf(.8f, 1, smooth(0, l.peak, t)) : mixf(.30f, 1, std::pow(swell, .7f))), .015f),
        r = std::min(w, h);
  float s = dot(q, side), u = dot(q, n), e = dot(q, tan);
  V k = {s / w, u / h, e / r};
  float A = len(k), B = len(V{s / (w * w), u / (h * h), e / (r * r)});
  float d = B < 1e-5f ? -r : A * (A - 1) / B;
  if (l.groove > 0) {
    float x = s / w, g = std::exp(-std::pow((x - .30f) * w / .026f, 2.f)) + .8f * std::exp(-std::pow((x + .38f) * w / .024f, 2.f));
    d += l.groove * g * smooth(-.4f, .5f, u / h) * smooth(.012f, .06f, w);
  }
  return d;
}
static const V BUN_C = {.02f, 1.34f, -.30f};
static const V BUN_AXIS = norm(V{.08f, .95f, -.24f});
static V BUN_U, BUN_W;

static float capD(V p) {
  float d = ell(p, {0, .19f, -.16f}, {1.025f, .985f, 1.03f});
  d = smin(d, ell(p, {0, -.26f, -.40f}, {.80f, .58f, .58f}), .32f);
  // strands run from the hairline to the bun, like meridians around its axis
  V q = p - SKULL_C;
  float h = dot(q, BUN_AXIS), ang = std::atan2(dot(q, BUN_W), dot(q, BUN_U)), rad = std::sqrt(std::max(0.f, dot(q, q) - h * h));
  float a = ang + .09f * std::sin(3 * ang + .7f) + .10f * std::sin(2.4f * h + 1.f);
  float big = std::pow(.5f + .5f * std::cos(a * 14), 7.f),
        mid = std::pow(.5f + .5f * std::cos(a * 14 + 2.4f + .8f * std::sin(ang * 5)), 9.f), fade = smooth(.12f, .50f, rad);
  d += (.044f * big + .020f * mid) * fade;
  d = smin(d, ell(p, BUN_C - BUN_AXIS * .30f, {.30f, .20f, .30f}), .18f);  // gathers into the bun
  // the hairline: high over the forehead, in front of the ears, thin at the edge
  V m = {std::fabs(p.x), p.y, p.z};
  float face = ell(p, {0, -.40f, .92f}, {.84f, 1.16f, .86f});
  d = smax(d, -face, .13f);
  d = smax(d, -ell(m, {1.00f, -.25f, .03f}, {.36f, .25f, .23f}), .07f);
  d = smax(d, -(p.y + .72f), .14f);
  return d;
}
static float hairD(V p) {
  float d = capD(p);
  for (const Lock& l : LOCKS) d = smin(d, lockD(l, p), l.melt);
  return d;
}
static void combHair() {
  // fringe, parted on the right of the screen; the last clumps lie on top
  lock({20, 68, .08f}, {-10, 62, .15f}, {-52, 46, .16f}, {-70, -2, .07f}, {.19f, .080f, .6f, .45f, .016f, .42f});
  lock({20, 65, .10f}, {0, 57, .19f}, {-26, 38, .19f}, {-47, 7, .055f}, {.20f, .086f, .55f, .47f, .018f, .60f});
  lock({21, 62, .10f}, {12, 50, .17f}, {-2, 32, .16f}, {-23, 11, .050f}, {.165f, .078f, .5f, .47f, .016f, .48f});
  lock({22, 60, .09f}, {21, 46, .14f}, {14, 31, .12f}, {-1, 17, .045f}, {.095f, .056f, .5f, .42f, .0f, .66f});
  lock({25, 68, .08f}, {48, 62, .14f}, {68, 42, .15f}, {76, -4, .07f}, {.17f, .076f, .6f, .45f, .016f, .40f});
  lock({25, 64, .10f}, {39, 54, .18f}, {50, 36, .17f}, {60, 6, .055f}, {.175f, .082f, .55f, .47f, .018f, .56f});
  lock({24, 61, .09f}, {29, 48, .15f}, {34, 34, .15f}, {46, 12, .050f}, {.125f, .064f, .5f, .44f, .012f, .70f});
  // two locks that fall along the cheeks and flip out at the end
  lock({-.70f, .62f, .50f}, {-1.10f, .16f, .50f}, {-.74f, -.34f, .72f}, {-.98f, -.74f, .52f}, {.120f, .056f, .35f, .42f, .010f, .58f},
       true);
  lock({.72f, .60f, .49f}, {1.11f, .16f, .49f}, {.77f, -.30f, .70f}, {.99f, -.64f, .52f}, {.110f, .054f, .35f, .42f, .010f, .46f}, true);
  lock({-.68f, .56f, .54f}, {-.98f, .10f, .58f}, {-.66f, -.18f, .76f}, {-.80f, -.50f, .68f}, {.055f, .036f, .4f, .40f, .0f, .72f}, true);
  lock({.70f, .54f, .53f}, {.99f, .10f, .57f}, {.69f, -.14f, .75f}, {.82f, -.42f, .67f}, {.050f, .034f, .4f, .40f, .0f, .30f}, true);
}
static float bunD(V p) {
  V q = p - BUN_C;
  float h = dot(q, BUN_AXIS), x = dot(q, BUN_U), z = dot(q, BUN_W), r = std::sqrt(x * x + z * z), ang = std::atan2(z, x);
  float d = ell(V{r, h, 0}, {0, .02f, 0}, {.480f, .420f, 0.480f});
  // the hair coils round from the base to the crown: a few deep turns with fine strands along them
  float lift = std::atan2(h, r), phase = 3.f * ang + 4.2f * lift + .40f * std::sin(ang * 2 + 1),
        edge = 1 - smooth(1.05f, 1.45f, std::fabs(lift));
  d += (.074f * std::pow(.5f + .5f * std::cos(phase), 4.f) + .013f * std::pow(.5f + .5f * std::cos(phase * 3 + 1.2f), 3.f)) * edge - .018f;
  V k = {(r - .325f) / .115f, (h + .285f) / .085f, 0};
  float across = std::atan2(k.y, k.x) + .5f * std::sin(ang * 2);
  float wrap = (len(k) - 1) * .085f + .012f * std::pow(.5f + .5f * std::cos(across * 3 + 1), 3.f);
  return smin(d, wrap, .03f) * .85f;
}
static const V PENCIL_DIR = norm(V{.90f, .37f, .10f});
static const V PENCIL_C = {.05f, 1.33f, -.24f};
static const float PENCIL_HALF = 1.0f, PENCIL_R = .078f;
static V PU, PW;
static float pencilD(V p) {
  V q = p - PENCIL_C;
  float t = dot(q, PENCIL_DIR), x = dot(q, PU), y = dot(q, PW);
  float a = std::atan2(y, x), r = std::sqrt(x * x + y * y);
  float sector = PI / 3, k = a - sector * std::floor(a / sector + .5f);
  float hex = r * std::cos(k) - PENCIL_R * .93f, round = r - PENCIL_R;
  float body = mixf(hex, round, .35f);
  float tip = PENCIL_HALF, cone = .23f;
  if (t > tip - cone) {
    float s = (tip - t) / cone;
    body = (r - PENCIL_R * std::max(0.f, s) * .98f - .004f) * .95f;
  }
  float d = std::max(body, std::max(t - tip, -t - PENCIL_HALF));
  float back = -PENCIL_HALF;
  float ferrule =
      std::max(r - PENCIL_R * 1.06f + .006f * std::pow(std::fabs(std::sin((t - back) * 90)), 2.f), std::fabs(t - (back + .13f)) - .055f);
  float rubber = smax(r - PENCIL_R * 1.02f, std::fabs(t - (back + .04f)) - .05f, .035f);
  d = std::max(d, -(t - (back + .10f)));
  return std::min(d, std::min(ferrule, rubber));
}
static float earringD(V p) {
  V m = {std::fabs(p.x), p.y, p.z};
  return ball(m, {.940f, -.425f, .02f}, .050f);
}

// ---------------------------------------------------------------- body
static float neckD(V p) { return capsule(p, {0, -.45f, -.10f}, {0, -1.45f, -.14f}, .37f, .40f); }
/** Ribbed roll neck: the profile goes up inside, rolls over the edge and folds down wider at the bottom. */
static float collarD(V p) {
  V q = p - V{0, 0, -.12f};
  float r = std::sqrt(q.x * q.x + q.z * q.z * 1.02f), a = std::atan2(q.x, q.z);
  float y = p.y - .016f * std::cos(a * 2 + .4f) + .045f * std::cos(a);
  auto wall = [&](float r0, float y0, float r1, float y1, float t0, float t1) {
    V k = {r - r0, y - y0, 0}, e = {r1 - r0, y1 - y0, 0};
    float h = clampf(dot(k, e) / dot(e, e), 0, 1);
    return len(k - e * h) - mixf(t0, t1, h);
  };
  float d = smin(wall(.47f, -1.34f, .450f, -.915f, .060f, .070f), wall(.465f, -.900f, .545f, -1.185f, .080f, .094f), .05f);
  float rib = std::pow(.5f + .5f * std::cos(a * 34), .8f);
  return d + .020f * (1 - rib) * smooth(.40f, .50f, r);
}
static float bodyD(V p) {
  V m = {std::fabs(p.x), p.y, p.z};
  float d = capsule(p, {0, -1.78f, -.14f}, {0, -6, -.08f}, .56f, .92f);
  d = smin(d, capsule(m, {.08f, -1.49f, -.15f}, {.68f, -1.75f, -.15f}, .28f, .30f), .24f);    // shoulders
  d = smin(d, capsule(m, {.78f, -1.86f, -.14f}, {1.01f, -3.1f, -.02f}, .285f, .255f), .10f);  // arms
  d = smin(d, capsule(m, {1.01f, -3.1f, -.02f}, {.90f, -5.6f, .25f}, .255f, .22f), .08f);
  float fold = std::sin((p.y * 1.3f + std::fabs(p.x) * 1.9f) * 9) * std::exp(-9 * (m.x - .74f) * (m.x - .74f)) * smooth(-3.2f, -2.5f, p.y) *
               (1 - smooth(-2.30f, -1.95f, p.y));
  return d + .014f * fold;
}

// ---------------------------------------------------------------- meshing
struct Mesh {
  vector<V> v, n, t;
  vector<uint32_t> f;
  vector<uint8_t> ao, extra;
};
typedef std::function<float(V)> Field;

static Mesh surfaceNets(const Field& f, V lo, V hi, float cell) {
  int nx = (int)std::ceil((hi.x - lo.x) / cell) + 1, ny = (int)std::ceil((hi.y - lo.y) / cell) + 1,
      nz = (int)std::ceil((hi.z - lo.z) / cell) + 1;
  vector<float> g((size_t)nx * ny * nz);
  auto at = [&](int x, int y, int z) -> float& { return g[((size_t)z * ny + y) * nx + x]; };
#pragma omp parallel for schedule(dynamic)
  for (int z = 0; z < nz; z++)
    for (int y = 0; y < ny; y++)
      for (int x = 0; x < nx; x++) at(x, y, z) = f({lo.x + x * cell, lo.y + y * cell, lo.z + z * cell});
  vector<int> id((size_t)nx * ny * nz, -1);
  Mesh m;
  for (int z = 0; z < nz - 1; z++)
    for (int y = 0; y < ny - 1; y++)
      for (int x = 0; x < nx - 1; x++) {
        float c[8];
        int s = 0;
        for (int i = 0; i < 8; i++) {
          c[i] = at(x + (i & 1), y + ((i >> 1) & 1), z + ((i >> 2) & 1));
          s += c[i] < 0;
        }
        if (s == 0 || s == 8) continue;
        V sum = {0, 0, 0};
        int n = 0;
        for (int i = 0; i < 8; i++)
          for (int b = 1; b <= 4; b <<= 1)
            if (!(i & b)) {
              int j = i | b;
              if ((c[i] < 0) != (c[j] < 0)) {
                float t = c[i] / (c[i] - c[j]);
                V p = {(float)(i & 1), (float)((i >> 1) & 1), (float)((i >> 2) & 1)};
                if (b == 1)
                  p.x += t;
                else if (b == 2)
                  p.y += t;
                else
                  p.z += t;
                sum = sum + p;
                n++;
              }
            }
        sum = sum * (1.f / n);
        id[((size_t)z * ny + y) * nx + x] = (int)m.v.size();
        m.v.push_back({lo.x + (x + sum.x) * cell, lo.y + (y + sum.y) * cell, lo.z + (z + sum.z) * cell});
      }
  auto cellId = [&](int x, int y, int z) { return id[((size_t)z * ny + y) * nx + x]; };
  auto quad = [&](int a, int b, int c, int d, bool flip) {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) std::swap(b, d);
    V ac = m.v[a] - m.v[c], bd = m.v[b] - m.v[d];
    if (dot(ac, ac) < dot(bd, bd)) {
      uint32_t t[6] = {(uint32_t)a, (uint32_t)b, (uint32_t)c, (uint32_t)a, (uint32_t)c, (uint32_t)d};
      m.f.insert(m.f.end(), t, t + 6);
    } else {
      uint32_t t[6] = {(uint32_t)a, (uint32_t)b, (uint32_t)d, (uint32_t)b, (uint32_t)c, (uint32_t)d};
      m.f.insert(m.f.end(), t, t + 6);
    }
  };
  for (int z = 1; z < nz - 1; z++)
    for (int y = 1; y < ny - 1; y++)
      for (int x = 1; x < nx - 1; x++) {
        bool in = at(x, y, z) < 0;
        if (in != (at(x + 1, y, z) < 0)) quad(cellId(x, y - 1, z - 1), cellId(x, y, z - 1), cellId(x, y, z), cellId(x, y - 1, z), !in);
        if (in != (at(x, y + 1, z) < 0)) quad(cellId(x - 1, y, z - 1), cellId(x - 1, y, z), cellId(x, y, z), cellId(x, y, z - 1), !in);
        if (in != (at(x, y, z + 1) < 0)) quad(cellId(x - 1, y - 1, z), cellId(x, y - 1, z), cellId(x, y, z), cellId(x - 1, y, z), !in);
      }
  return m;
}
/** The pencil is turned on a lathe: exact edges for a tenth of the triangles. */
static Mesh turnPencil() {
  const float T = PENCIL_HALF, R = PENCIL_R, C = .23f;
  const int S = 36;
  // along the pencil, radius, and how hexagonal it is there
  const float ring[][3] = {{-T - .012f, 0, 0},
                           {-T - .010f, R * .55f, 0},
                           {-T + .004f, R * .90f, 0},
                           {-T + .026f, R * 1.02f, 0},
                           {-T + .078f, R * 1.02f, 0},
                           {-T + .080f, R * 1.07f, 0},
                           {-T + .092f, R * 1.09f, 0},
                           {-T + .104f, R * 1.04f, 0},
                           {-T + .116f, R * 1.09f, 0},
                           {-T + .140f, R * 1.09f, 0},
                           {-T + .152f, R * 1.04f, 0},
                           {-T + .164f, R * 1.09f, 0},
                           {-T + .178f, R * 1.07f, 0},
                           {-T + .180f, R, 1},
                           {-T + .5f, R, 1},
                           {0, R, 1},
                           {T - .5f, R, 1},
                           {T - C - .012f, R, 1},
                           {T - C + .015f, R * .93f, .25f},
                           {T - C + .035f, R * .85f, 0},
                           {T - .062f, R * .285f, 0},
                           {T - .012f, R * .085f, 0},
                           {T, 0, 0}};
  const int N = sizeof ring / sizeof *ring;
  Mesh m;
  for (int i = 0; i < N; i++)
    for (int j = 0; j < S; j++) {
      float a = 2 * PI * j / S, sector = PI / 3, k = a - sector * std::floor(a / sector + .5f), hex = .93f / std::cos(k),
            round = std::min(hex, 1.035f);
      float r = ring[i][1] * mixf(1, round, ring[i][2]);
      m.v.push_back(PENCIL_C + PENCIL_DIR * ring[i][0] + PU * (r * std::cos(a)) + PW * (r * std::sin(a)));
    }
  for (int i = 0; i + 1 < N; i++)
    for (int j = 0; j < S; j++) {
      uint32_t a = i * S + j, b = i * S + (j + 1) % S, c = a + S, d = b + S;
      if (i) {
        uint32_t t[3] = {a, b, c};
        m.f.insert(m.f.end(), t, t + 3);
      }
      if (i + 2 < N) {
        uint32_t t[3] = {b, d, c};
        m.f.insert(m.f.end(), t, t + 3);
      }
    }
  // face normals gathered per vertex; hard edges come from the close rings
  m.n.assign(m.v.size(), V{0, 0, 0});
  for (size_t i = 0; i < m.f.size(); i += 3) {
    V n = cross(m.v[m.f[i + 1]] - m.v[m.f[i]], m.v[m.f[i + 2]] - m.v[m.f[i]]);
    for (int k = 0; k < 3; k++) m.n[m.f[i + k]] = m.n[m.f[i + k]] + n;
  }
  float turn = 0;
  for (size_t i = 0; i < m.v.size(); i++) turn += dot(m.n[i], m.v[i] - PENCIL_C - PENCIL_DIR * dot(m.v[i] - PENCIL_C, PENCIL_DIR));
  if (turn < 0) {
    for (size_t i = 0; i < m.f.size(); i += 3) std::swap(m.f[i + 1], m.f[i + 2]);
    for (V& n : m.n) n = n * -1.f;
  }
  for (int i = 0; i < N; i += N - 1)
    for (int j = 0; j < S; j++) m.n[i * S + j] = PENCIL_DIR * (i ? 1.f : -1.f);
  for (V& n : m.n) n = norm(n);
  return m;
}
static V gradient(const Field& f, V p, float e) {
  // tetrahedron differences
  V k[4] = {{1, -1, -1}, {-1, -1, 1}, {-1, 1, -1}, {1, 1, 1}}, g = {0, 0, 0};
  for (V d : k) g = g + d * f(p + d * e);
  return g * (1 / (4 * e));
}
static void project(Mesh& m, const Field& f, int steps, float maxStep) {
#pragma omp parallel for schedule(dynamic, 256)
  for (size_t i = 0; i < m.v.size(); i++)
    for (int s = 0; s < steps; s++) {
      float d = f(m.v[i]);
      V g = gradient(f, m.v[i], .003f);
      float l2 = std::max(dot(g, g), .05f);
      V mv = g * (d / l2);
      float l = len(mv);
      if (l > maxStep) mv = mv * (maxStep / l);
      m.v[i] = m.v[i] - mv;
    }
}
static void normals(Mesh& m, const Field& f, float e) {
  m.n.resize(m.v.size());
#pragma omp parallel for schedule(dynamic, 256)
  for (size_t i = 0; i < m.v.size(); i++) m.n[i] = norm(gradient(f, m.v[i], e));
}

// Quadric edge collapse with a priority queue.
struct Q {
  double a[10] = {0};
  void add(V n, double d, double w) {
    double x = n.x, y = n.y, z = n.z;
    a[0] += w * x * x;
    a[1] += w * x * y;
    a[2] += w * x * z;
    a[3] += w * x * d;
    a[4] += w * y * y;
    a[5] += w * y * z;
    a[6] += w * y * d;
    a[7] += w * z * z;
    a[8] += w * z * d;
    a[9] += w * d * d;
  }
  void add(const Q& o) {
    for (int i = 0; i < 10; i++) a[i] += o.a[i];
  }
  double err(V p) const {
    double x = p.x, y = p.y, z = p.z;
    return a[0] * x * x + 2 * a[1] * x * y + 2 * a[2] * x * z + 2 * a[3] * x + a[4] * y * y + 2 * a[5] * y * z + 2 * a[6] * y +
           a[7] * z * z + 2 * a[8] * z + a[9];
  }
  bool best(V& p) const {
    double A = a[0], B = a[1], C = a[2], D = a[4], E = a[5], F = a[7];
    double det = A * (D * F - E * E) - B * (B * F - E * C) + C * (B * E - D * C);
    if (std::fabs(det) < 1e-10) return false;
    double x = -a[3], y = -a[6], z = -a[8];
    p.x = (float)((x * (D * F - E * E) - B * (y * F - E * z) + C * (y * E - D * z)) / det);
    p.y = (float)((A * (y * F - E * z) - x * (B * F - E * C) + C * (B * z - y * C)) / det);
    p.z = (float)((A * (D * z - y * E) - B * (B * z - y * C) + x * (B * E - D * C)) / det);
    return true;
  }
};
static void simplify(Mesh& m, size_t target, const Field& weight) {
  size_t nv = m.v.size(), nf = m.f.size() / 3;
  vector<Q> q(nv);
  vector<vector<uint32_t>> vf(nv);
  vector<char> dead(nf, 0), gone(nv, 0);
  vector<uint32_t> stamp(nv, 0);
  for (size_t i = 0; i < nf; i++) {
    V a = m.v[m.f[i * 3]], b = m.v[m.f[i * 3 + 1]], c = m.v[m.f[i * 3 + 2]];
    V n = cross(b - a, c - a);
    double w = len(n);
    if (w < 1e-14) w = 1e-14;
    n = n * (float)(1 / w);
    double d = -dot(n, a);
    w *= weight((a + b + c) * (1.f / 3));
    for (int k = 0; k < 3; k++) {
      q[m.f[i * 3 + k]].add(n, d, w);
      vf[m.f[i * 3 + k]].push_back((uint32_t)i);
    }
  }
  // the rim of a cut stays where it is: a stiff plane across every open edge
  std::unordered_map<uint64_t, int> uses;
  auto edge = [](uint32_t a, uint32_t b) { return ((uint64_t)std::min(a, b) << 32) | std::max(a, b); };
  for (size_t i = 0; i < nf; i++)
    for (int k = 0; k < 3; k++) uses[edge(m.f[i * 3 + k], m.f[i * 3 + (k + 1) % 3])]++;
  for (size_t i = 0; i < nf; i++)
    for (int k = 0; k < 3; k++) {
      uint32_t a = m.f[i * 3 + k], b = m.f[i * 3 + (k + 1) % 3];
      if (uses[edge(a, b)] != 1) continue;
      V e = m.v[b] - m.v[a], n = cross(m.v[m.f[i * 3 + 1]] - m.v[m.f[i * 3]], m.v[m.f[i * 3 + 2]] - m.v[m.f[i * 3]]), w = norm(cross(e, n));
      double k2 = dot(e, e) * 8, d = -dot(w, m.v[a]);
      q[a].add(w, d, k2);
      q[b].add(w, d, k2);
    }
  struct E {
    double c;
    uint32_t a, b, sa, sb;
    V p;
    bool operator<(const E& o) const { return c > o.c; }
  };
  std::priority_queue<E> pq;
  auto push = [&](uint32_t a, uint32_t b) {
    Q s = q[a];
    s.add(q[b]);
    V mid = (m.v[a] + m.v[b]) * .5f, p = mid;
    V o;
    double L = len(m.v[a] - m.v[b]);
    if (s.best(o) && len(o - mid) < L * 1.2)
      p = o;
    else {
      double ea = s.err(m.v[a]), eb = s.err(m.v[b]), em = s.err(mid);
      if (ea <= eb && ea <= em)
        p = m.v[a];
      else if (eb <= em)
        p = m.v[b];
    }
    pq.push({std::max(0., s.err(p)) + 1e-9 * L * L, a, b, stamp[a], stamp[b], p});
  };
  for (size_t i = 0; i < nf; i++)
    for (int k = 0; k < 3; k++) {
      uint32_t a = m.f[i * 3 + k], b = m.f[i * 3 + (k + 1) % 3];
      if (a < b) push(a, b);
    }
  size_t alive = nf;
  while (alive > target && !pq.empty()) {
    E e = pq.top();
    pq.pop();
    if (gone[e.a] || gone[e.b] || stamp[e.a] != e.sa || stamp[e.b] != e.sb) continue;
    // link condition and flips
    vector<uint32_t> na, nb;
    for (uint32_t t : vf[e.a])
      if (!dead[t])
        for (int k = 0; k < 3; k++) na.push_back(m.f[t * 3 + k]);
    for (uint32_t t : vf[e.b])
      if (!dead[t])
        for (int k = 0; k < 3; k++) nb.push_back(m.f[t * 3 + k]);
    std::sort(na.begin(), na.end());
    na.erase(std::unique(na.begin(), na.end()), na.end());
    std::sort(nb.begin(), nb.end());
    nb.erase(std::unique(nb.begin(), nb.end()), nb.end());
    int common = 0;
    for (uint32_t x : na)
      if (x != e.a && x != e.b && std::binary_search(nb.begin(), nb.end(), x)) common++;
    if (common > 2) continue;
    bool flip = false;
    for (int side = 0; side < 2 && !flip; side++) {
      uint32_t v = side ? e.b : e.a, w = side ? e.a : e.b;
      for (uint32_t t : vf[v]) {
        if (dead[t]) continue;
        uint32_t* i = &m.f[t * 3];
        if (i[0] == w || i[1] == w || i[2] == w) continue;
        V p[3], r[3];
        for (int k = 0; k < 3; k++) {
          p[k] = m.v[i[k]];
          r[k] = i[k] == v ? e.p : p[k];
        }
        V n0 = cross(p[1] - p[0], p[2] - p[0]), n1 = cross(r[1] - r[0], r[2] - r[0]);
        float l0 = len(n0), l1 = len(n1);
        if (l1 < 1e-12f || dot(n0, n1) < .35f * l0 * l1) {
          flip = true;
          break;
        }
      }
    }
    if (flip) continue;
    m.v[e.a] = e.p;
    q[e.a].add(q[e.b]);
    gone[e.b] = 1;
    stamp[e.a]++;
    for (uint32_t t : vf[e.b]) {
      if (dead[t]) continue;
      uint32_t* i = &m.f[t * 3];
      if (i[0] == e.a || i[1] == e.a || i[2] == e.a) {
        dead[t] = 1;
        alive--;
        continue;
      }
      for (int k = 0; k < 3; k++)
        if (i[k] == e.b) i[k] = e.a;
      vf[e.a].push_back(t);
    }
    vector<uint32_t> keep, ring;
    for (uint32_t t : vf[e.a])
      if (!dead[t]) {
        keep.push_back(t);
        for (int k = 0; k < 3; k++)
          if (m.f[t * 3 + k] != e.a) ring.push_back(m.f[t * 3 + k]);
      }
    vf[e.a] = keep;
    vf[e.b].clear();
    std::sort(ring.begin(), ring.end());
    ring.erase(std::unique(ring.begin(), ring.end()), ring.end());
    for (uint32_t r : ring) push(std::min(e.a, r), std::max(e.a, r));
  }
  vector<int> map(nv, -1);
  vector<V> v;
  vector<uint32_t> f;
  for (size_t i = 0; i < nf; i++)
    if (!dead[i])
      for (int k = 0; k < 3; k++) {
        uint32_t a = m.f[i * 3 + k];
        if (map[a] < 0) {
          map[a] = (int)v.size();
          v.push_back(m.v[a]);
        }
        f.push_back(map[a]);
      }
  m.v = v;
  m.f = f;
}
/** Drops the floating crumbs a smooth cut can leave. */
static void biggestIslands(Mesh& m, float keepRatio) {
  vector<int> parent(m.v.size());
  for (size_t i = 0; i < parent.size(); i++) parent[i] = (int)i;
  std::function<int(int)> find = [&](int x) {
    while (parent[x] != x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (size_t i = 0; i < m.f.size(); i += 3) {
    int a = find(m.f[i]), b = find(m.f[i + 1]), c = find(m.f[i + 2]);
    parent[b] = a;
    parent[find(c)] = a;
  }
  std::unordered_map<int, size_t> size;
  for (size_t i = 0; i < m.f.size(); i += 3) size[find(m.f[i])]++;
  size_t top = 0;
  for (auto& s : size) top = std::max(top, s.second);
  vector<uint32_t> f;
  for (size_t i = 0; i < m.f.size(); i += 3)
    if (size[find(m.f[i])] >= top * keepRatio) f.insert(f.end(), m.f.begin() + i, m.f.begin() + i + 3);
  m.f = f;
}
/** Drops the triangles nobody will ever see: buried in another part, or on a side that never turns to the camera. */
static void cull(Mesh& m, const std::function<bool(V, V)>& hidden) {
  vector<char> h(m.v.size());
#pragma omp parallel for schedule(dynamic, 256)
  for (size_t i = 0; i < m.v.size(); i++) h[i] = hidden(m.v[i], m.n[i]);
  vector<uint32_t> f;
  for (size_t i = 0; i < m.f.size(); i += 3)
    if (!h[m.f[i]] || !h[m.f[i + 1]] || !h[m.f[i + 2]]) f.insert(f.end(), m.f.begin() + i, m.f.begin() + i + 3);
  m.f = f;
}
/** Neighbouring triangles together and vertices numbered by first use: cache friendly and it packs to one or two bytes per index. */
static void reorder(Mesh& m) {
  size_t nf = m.f.size() / 3;
  vector<vector<uint32_t>> vf(m.v.size());
  for (size_t i = 0; i < nf; i++)
    for (int k = 0; k < 3; k++) vf[m.f[i * 3 + k]].push_back((uint32_t)i);
  vector<char> done(nf, 0);
  vector<uint32_t> out;
  out.reserve(m.f.size());
  std::queue<uint32_t> front;
  size_t seed = 0;
  while (out.size() < m.f.size()) {
    if (front.empty()) {
      while (seed < nf && done[seed]) seed++;
      if (seed >= nf) break;
      front.push((uint32_t)seed);
      done[seed] = 1;
    }
    uint32_t t = front.front();
    front.pop();
    for (int k = 0; k < 3; k++) out.push_back(m.f[t * 3 + k]);
    for (int k = 0; k < 3; k++)
      for (uint32_t o : vf[m.f[t * 3 + k]])
        if (!done[o]) {
          int shared = 0;
          for (int a = 0; a < 3; a++)
            for (int b = 0; b < 3; b++) shared += m.f[t * 3 + a] == m.f[o * 3 + b];
          if (shared >= 2) {
            done[o] = 1;
            front.push(o);
          }
        }
  }
  vector<int> map(m.v.size(), -1);
  Mesh r;
  for (uint32_t& i : out) {
    if (map[i] < 0) {
      map[i] = (int)r.v.size();
      r.v.push_back(m.v[i]);
      if (!m.n.empty()) r.n.push_back(m.n[i]);
    }
    i = map[i];
  }
  r.f = out;
  m = r;
}

// ---------------------------------------------------------------- scene for the light bake
struct Grid {
  V lo;
  float cell;
  int nx, ny, nz;
  vector<float> g;
  float operator()(V p) const {
    float x = (p.x - lo.x) / cell, y = (p.y - lo.y) / cell, z = (p.z - lo.z) / cell;
    if (x < 0 || y < 0 || z < 0 || x >= nx - 1 || y >= ny - 1 || z >= nz - 1) return .3f;
    int i = (int)x, j = (int)y, k = (int)z;
    float fx = x - i, fy = y - j, fz = z - k;
    auto at = [&](int a, int b, int c) { return g[((size_t)c * ny + b) * nx + a]; };
    float a = mixf(mixf(at(i, j, k), at(i + 1, j, k), fx), mixf(at(i, j + 1, k), at(i + 1, j + 1, k), fx), fy),
          b = mixf(mixf(at(i, j, k + 1), at(i + 1, j, k + 1), fx), mixf(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), fx), fy);
    return mixf(a, b, fz);
  }
};
static Grid sample(const Field& f, V lo, V hi, float cell) {
  Grid g;
  g.lo = lo;
  g.cell = cell;
  g.nx = (int)((hi.x - lo.x) / cell) + 2;
  g.ny = (int)((hi.y - lo.y) / cell) + 2;
  g.nz = (int)((hi.z - lo.z) / cell) + 2;
  g.g.resize((size_t)g.nx * g.ny * g.nz);
#pragma omp parallel for schedule(dynamic)
  for (int z = 0; z < g.nz; z++)
    for (int y = 0; y < g.ny; y++)
      for (int x = 0; x < g.nx; x++) g.g[((size_t)z * g.ny + y) * g.nx + x] = f({lo.x + x * cell, lo.y + y * cell, lo.z + z * cell});
  return g;
}
static float radical(uint32_t b) {
  b = (b << 16) | (b >> 16);
  b = ((b & 0x55555555u) << 1) | ((b & 0xAAAAAAAAu) >> 1);
  b = ((b & 0x33333333u) << 2) | ((b & 0xCCCCCCCCu) >> 2);
  b = ((b & 0x0F0F0F0Fu) << 4) | ((b & 0xF0F0F0F0u) >> 4);
  b = ((b & 0x00FF00FFu) << 8) | ((b & 0xFF00FF00u) >> 8);
  return b * 2.3283064365386963e-10f;
}
static void bakeAO(Mesh& m, const Grid& scene, float reach) {
  m.ao.resize(m.v.size());
  const int N = 144;
#pragma omp parallel for schedule(dynamic, 64)
  for (size_t i = 0; i < m.v.size(); i++) {
    V n = m.n[i], t = norm(std::fabs(n.y) < .9f ? cross(n, V{0, 1, 0}) : cross(n, V{1, 0, 0})), b = cross(n, t);
    float open = 0, rot = (float)((i * 2654435761u) % 1000) / 1000;
    for (int s = 0; s < N; s++) {
      float u = (s + .5f) / N, v = radical(s) + rot;
      float r = std::sqrt(u), a = 2 * PI * v;
      V d = t * (r * std::cos(a)) + b * (r * std::sin(a)) + n * std::sqrt(1 - u);
      float dist = .022f, vis = 1;
      V o = m.v[i] + n * .012f;
      for (int k = 0; k < 28 && dist < reach; k++) {
        float h = scene(o + d * dist);
        if (h < .004f) {
          vis = smooth(0, reach, dist) * .85f;
          break;
        }
        dist += std::max(h * .9f, .012f);
      }
      open += vis;
    }
    m.ao[i] = (uint8_t)std::lround(clampf(open / N, 0, 1) * 255);
  }
}
/** How thin the flesh is under each point: ears and nose let light through. */
static void bakeThin(Mesh& m, const Field& f) {
  m.extra.resize(m.v.size());
#pragma omp parallel for schedule(dynamic, 64)
  for (size_t i = 0; i < m.v.size(); i++) {
    float s = 0;
    for (int k = 1; k <= 6; k++) {
      float d = .035f * k;
      s += clampf(-f(m.v[i] - m.n[i] * d) / d, 0, 1);
    }
    m.extra[i] = (uint8_t)std::lround(clampf(1 - s / 6, 0, 1) * 255);
  }
}
/** Which lock a point belongs to: gives each one its own tone and the direction its strands run in. */
static void bakeStrands(Mesh& m) {
  m.extra.resize(m.v.size());
  m.t.resize(m.v.size());
  for (size_t i = 0; i < m.v.size(); i++) {
    V p = m.v[i], cap = norm(BUN_C - p);
    vector<std::pair<float, std::pair<V, float>>> near = {{capD(p), {cap, .5f}}};
    float best = near[0].first;
    for (const Lock& l : LOCKS) {
      V t;
      float d = lockD(l, p, &t);
      if (d < .1f) near.push_back({d, {t, l.tone}});
      best = std::min(best, d);
    }
    V dir = {0, 0, 0};
    float tone = 0, sum = 0;
    for (auto& k : near) {
      float w = std::exp(-(k.first - best) / .010f);
      dir = dir + k.second.first * (dot(k.second.first, cap) < 0 ? -w : w);
      tone += k.second.second * w;
      sum += w;
    }
    m.t[i] = norm(dir - m.n[i] * dot(dir, m.n[i]));
    m.extra[i] = (uint8_t)std::lround(tone / sum * 255);
  }
}

// ---------------------------------------------------------------- file
static void put(vector<uint8_t>& o, const void* p, size_t n) {
  const uint8_t* b = (const uint8_t*)p;
  o.insert(o.end(), b, b + n);
}
static void oct(V n, int8_t* o) {
  float s = std::fabs(n.x) + std::fabs(n.y) + std::fabs(n.z);
  float x = n.x / s, y = n.y / s;
  if (n.z < 0) {
    float ox = x;
    x = (1 - std::fabs(y)) * (x >= 0 ? 1 : -1);
    y = (1 - std::fabs(ox)) * (y >= 0 ? 1 : -1);
  }
  o[0] = (int8_t)std::lround(clampf(x, -1, 1) * 127);
  o[1] = (int8_t)std::lround(clampf(y, -1, 1) * 127);
}

struct Part {
  std::string name;
  Mesh m;
};
int main(int argc, char** argv) {
  const char* out = argc > 1 ? argv[1] : "helen.mesh";
  float q = argc > 2 ? (float)atof(argv[2]) : 1;  // cell multiplier for quick looks
  BUN_U = norm(cross(BUN_AXIS, V{0, 0, 1}));
  BUN_W = cross(BUN_U, BUN_AXIS);
  PU = norm(cross(PENCIL_DIR, V{0, 1, 0}));
  PW = cross(PU, PENCIL_DIR);
  combHair();

  typedef std::function<bool(V, V)> Hidden;
  auto run = [&](
                 const char* name, const Field& f, V lo, V hi, float cell, size_t tris, float e, const Hidden& hidden,
                 const Field& weight = [](V) { return 1.f; }) {
    Part p;
    p.name = name;
    p.m = surfaceNets(f, lo, hi, cell * q);
    biggestIslands(p.m, .02f);
    project(p.m, f, 2, cell * q);
    normals(p.m, f, e);
    size_t raw = p.m.f.size() / 3;
    cull(p.m, hidden);
    size_t seen = p.m.f.size() / 3;
    simplify(p.m, std::min(seen, tris), weight);
    project(p.m, f, 2, cell * q * .5f);
    reorder(p.m);
    normals(p.m, f, e);
    fprintf(stderr, "%-8s %7zu, %3zu%% seen -> %6zu tris, %6zu verts\n", name, raw, seen * 100 / raw, p.m.f.size() / 3, p.m.v.size());
    return p;
  };
  // the head turns less than 45 degrees, the body hardly at all
  const float HEAD_BACK = -.76f, BODY_BACK = -.35f;
  vector<Part> parts;
  parts.push_back(run("head", headSkin, {-1.2f, -1.2f, -1.2f}, {1.2f, 1.2f, 1.2f}, .020f, 7000, .006f,
                      [&](V p, V n) { return n.z < HEAD_BACK || hairD(p) < -.03f; }));
  // the tips are tiny, so without a push the simplifier would square them off
  auto tips = [](V p) {
    float w = 1;
    for (const Lock& l : LOCKS) {
      V d = p - l.p[Lock::N];
      w += 60 * std::exp(-dot(d, d) / .012f);
    }
    return w;
  };
  parts.push_back(run(
      "hair", hairD, {-1.35f, -1.25f, -1.4f}, {1.35f, 1.55f, 1.35f}, .014f, 19500, .005f,
      [&](V p, V n) { return n.z < HEAD_BACK || headSkin(p) < -.02f || bunD(p) < -.05f; }, tips));
  parts.push_back(run("bun", bunD, {-.65f, .85f, -.95f}, {.70f, 1.95f, .35f}, .013f, 7000, .006f,
                      [&](V p, V n) { return n.z < HEAD_BACK || hairD(p) < -.05f; }));
  parts.push_back({"pencil", turnPencil()});
  reorder(parts.back().m);
  parts.push_back(
      run("studs", earringD, {-1.1f, -.52f, -.1f}, {1.1f, -.33f, .12f}, .010f, 420, .004f, [&](V, V n) { return n.z < HEAD_BACK; }));
  parts.push_back(run("neck", neckD, {-.6f, -1.5f, -.75f}, {.6f, -.10f, .45f}, .04f, 300, .01f,
                      [&](V p, V n) { return n.z < BODY_BACK || headSkin(p) < -.08f; }));
  parts.push_back(run("collar", collarD, {-.85f, -1.62f, -1.0f}, {.85f, -.65f, .75f}, .013f, 8000, .006f,
                      [&](V p, V n) { return n.z < BODY_BACK || p.z < -.42f; }));
  parts.push_back(run("body", bodyD, {-1.5f, -5.2f, -1.2f}, {1.5f, -.95f, 1.2f}, .032f, 3000, .012f,
                      [&](V p, V n) { return n.z < BODY_BACK || neckD(p) < .02f; }));

  Field all = [](V p) { return std::min({headSkin(p), hairD(p), bunD(p), pencilD(p), collarD(p), bodyD(p), neckD(p)}); };
  Grid scene = sample(all, {-1.7f, -3.2f, -1.5f}, {1.7f, 2.1f, 1.5f}, .026f);
  for (Part& p : parts) {
    bakeAO(p.m, scene, 1.1f);
    if (p.name == "hair")
      bakeStrands(p.m);
    else if (p.name == "head")
      bakeThin(p.m, headSkin);
    else
      p.m.extra.assign(p.m.v.size(), 128);
    if (p.m.t.empty()) p.m.t.assign(p.m.v.size(), V{0, 1, 0});
  }

  std::string head = "{\"parts\":[";
  vector<uint8_t> data;
  size_t tv = 0, tf = 0;
  for (Part& p : parts) {
    Mesh& m = p.m;
    V lo = {9, 9, 9}, hi = {-9, -9, -9};
    for (V v : m.v) {
      lo = {std::min(lo.x, v.x), std::min(lo.y, v.y), std::min(lo.z, v.z)};
      hi = {std::max(hi.x, v.x), std::max(hi.y, v.y), std::max(hi.z, v.z)};
    }
    while (data.size() % 4) data.push_back(0);
    size_t vo = data.size();
    for (size_t i = 0; i < m.v.size(); i++) {
      uint16_t u[3] = {(uint16_t)std::lround((m.v[i].x - lo.x) / (hi.x - lo.x) * 65535),
                       (uint16_t)std::lround((m.v[i].y - lo.y) / (hi.y - lo.y) * 65535),
                       (uint16_t)std::lround((m.v[i].z - lo.z) / (hi.z - lo.z) * 65535)};
      int8_t o[2], t[2];
      oct(m.n[i], o);
      oct(m.t[i], t);
      uint8_t e[2] = {m.ao[i], m.extra[i]};
      put(data, u, 6);
      put(data, o, 2);
      put(data, e, 2);
      put(data, t, 2);
    }
    size_t io = data.size();
    uint32_t high = 0;
    for (uint32_t i : m.f) {
      uint32_t c = high - i;
      if (c == 0) high++;
      while (c > 127) {
        data.push_back((uint8_t)(c & 127) | 128);
        c >>= 7;
      }
      data.push_back((uint8_t)c);
    }
    char b[512];
    snprintf(b, sizeof b,
             "%s{\"name\":\"%s\",\"vertices\":%zu,\"indices\":%zu,\"vertexOffset\":%zu,\"indexOffset\":%zu,\"min\":[%.5f,%.5f,%.5f],"
             "\"max\":[%.5f,%.5f,%.5f]}",
             tv ? "," : "", p.name.c_str(), m.v.size(), m.f.size(), vo, io, lo.x, lo.y, lo.z, hi.x, hi.y, hi.z);
    head += b;
    tv += m.v.size();
    tf += m.f.size() / 3;
  }
  char b[256];
  snprintf(b, sizeof b, "],\"pencil\":{\"center\":[%.5f,%.5f,%.5f],\"axis\":[%.5f,%.5f,%.5f],\"half\":%.3f}}", PENCIL_C.x, PENCIL_C.y,
           PENCIL_C.z, PENCIL_DIR.x, PENCIL_DIR.y, PENCIL_DIR.z, PENCIL_HALF);
  head += b;
  while (head.size() % 4) head += ' ';
  FILE* fp = fopen(out, "wb");
  if (!fp) return 1;
  uint32_t h[2] = {0x314E4C48u, (uint32_t)head.size()};
  fwrite(h, 4, 2, fp);
  fwrite(head.data(), 1, head.size(), fp);
  fwrite(data.data(), 1, data.size(), fp);
  fclose(fp);
  fprintf(stderr, "%zu verts, %zu tris, %.0f KB\n", tv, tf, (8 + head.size() + data.size()) / 1024.);
}
