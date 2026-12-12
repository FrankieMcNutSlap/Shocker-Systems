// Trainer for Shocker's neural evaluation (768 -> H x2 -> 8 output buckets).
//   g++ -O3 -march=native -fopenmp -o train train.cpp
//   ./train --out net.bin --epochs 20 --hidden 256 data1.txt data2.txt ...
// Data lines: <fen>;<cp white view>[;<result 1|0.5|0 white view>]
// Feature index for perspective P (0 white, 1 black), square s (0 = a8 .. 63 = h1):
//   ((pieceColor ^ P) * 6 + type - 1) * 64 + (P ? s ^ 56 : s)
// Output (side to move): o = b2[k] + w2[k] . [crelu(acc_stm), crelu(acc_opp)], cp = o * SCALE.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <vector>
#include <string>
#include <random>
#include <algorithm>
#include <fstream>
#include <omp.h>

static const int NIN = 768, NB = 8;
static const float SCALE = 400.0f;
struct Sample { uint16_t f[2][32]; uint8_t n, stm, bucket; float target, base; };

static int H = 256;
static float LAMBDA = 0.7f;

static bool RESIDUAL = false;
static bool parse(const std::string &line, Sample &s) {
  // fields: fen ; cp ; [result (-1 = unknown)] ; [classic eval cp, residual mode]
  std::vector<std::string> fld;
  size_t st = 0, p;
  while ((p = line.find(';', st)) != std::string::npos) { fld.push_back(line.substr(st, p - st)); st = p + 1; }
  fld.push_back(line.substr(st));
  if (fld.size() < 2) return false;
  size_t a = fld[0].size();
  float cp = atof(fld[1].c_str());
  float res = fld.size() > 2 ? atof(fld[2].c_str()) : -1;
  float base = 0;
  if (RESIDUAL) { if (fld.size() < 4) return false; base = atof(fld[3].c_str()); }
  if (fabsf(cp) > 2500) return false;
  int sq = 0, n = 0, nonking = 0;
  size_t i = 0;
  for (; i < a && line[i] != ' '; i++) {
    char c = line[i];
    if (c == '/') continue;
    if (c >= '1' && c <= '8') { sq += c - '0'; continue; }
    int color = (c >= 'a') ? 1 : 0;
    const char *P = "pnbrqk";
    const char *q = strchr(P, color ? c : c + 32);
    if (!q || n >= 32) return false;
    int type = (int)(q - P);  // 0..5
    if (type != 5) nonking++;
    s.f[0][n] = (uint16_t)(((color ^ 0) * 6 + type) * 64 + sq);
    s.f[1][n] = (uint16_t)(((color ^ 1) * 6 + type) * 64 + (sq ^ 56));
    n++; sq++;
  }
  if (sq != 64) return false;
  s.n = n;
  s.stm = line[i + 1] == 'b' ? 1 : 0;
  s.bucket = std::min(7, nonking / 4);
  float t = 1.0f / (1.0f + expf(-cp / SCALE));
  if (res >= 0) t = LAMBDA * t + (1 - LAMBDA) * res;
  s.target = s.stm ? 1 - t : t;
  s.base = (s.stm ? -base : base) / SCALE;
  return true;
}

struct Net {
  std::vector<float> w1, b1, w2, b2;
  void init(int h, unsigned seed) {
    std::mt19937 rng(seed);
    std::normal_distribution<float> d1(0.0f, 0.12f), d2(0.0f, 1.0f / sqrtf(2.0f * h));
    w1.resize((size_t)NIN * h); b1.assign(h, 0.1f); w2.resize((size_t)NB * 2 * h); b2.assign(NB, 0.0f);
    for (auto &x : w1) x = d1(rng) * 0.25f;
    for (auto &x : w2) x = d2(rng);
  }
};

static inline float crelu(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

// Forward (and optionally backward into grad). Returns squared error.
static float run(const Net &net, const Sample &s, Net *g) {
  float acc[2][1024];
  for (int p = 0; p < 2; p++) {
    float *a = acc[p];
    memcpy(a, net.b1.data(), H * sizeof(float));
    for (int k = 0; k < s.n; k++) {
      const float *w = &net.w1[(size_t)s.f[p][k] * H];
      for (int j = 0; j < H; j++) a[j] += w[j];
    }
  }
  const float *a0 = acc[s.stm], *a1 = acc[s.stm ^ 1];
  const float *w2 = &net.w2[(size_t)s.bucket * 2 * H];
  float o = net.b2[s.bucket] + s.base;
  for (int j = 0; j < H; j++) o += w2[j] * crelu(a0[j]) + w2[H + j] * crelu(a1[j]);
  float pr = 1.0f / (1.0f + expf(-o));
  float err = pr - s.target;
  if (g) {
    float go = 2 * err * pr * (1 - pr);
    float *gw2 = &g->w2[(size_t)s.bucket * 2 * H];
    g->b2[s.bucket] += go;
    float da[2][1024];
    for (int j = 0; j < H; j++) {
      gw2[j] += go * crelu(a0[j]);
      gw2[H + j] += go * crelu(a1[j]);
      da[s.stm][j] = (a0[j] > 0 && a0[j] < 1) ? go * w2[j] : 0;
      da[s.stm ^ 1][j] = (a1[j] > 0 && a1[j] < 1) ? go * w2[H + j] : 0;
    }
    for (int p = 0; p < 2; p++) {
      const float *d = da[p];
      for (int j = 0; j < H; j++) g->b1[j] += d[j];
      for (int k = 0; k < s.n; k++) {
        float *gw = &g->w1[(size_t)s.f[p][k] * H];
        for (int j = 0; j < H; j++) gw[j] += d[j];
      }
    }
  }
  return err * err;
}

struct Adam {
  std::vector<float> m, v;
  void init(size_t n) { m.assign(n, 0); v.assign(n, 0); }
  void step(std::vector<float> &w, const std::vector<float> &g, float lr, int t, float scale) {
    const float b1 = 0.9f, b2 = 0.999f;
    float c1 = 1 - powf(b1, t), c2 = 1 - powf(b2, t);
    for (size_t i = 0; i < w.size(); i++) {
      float gi = g[i] * scale;
      if (gi == 0 && m[i] == 0) continue;
      m[i] = b1 * m[i] + (1 - b1) * gi;
      v[i] = b2 * v[i] + (1 - b2) * gi * gi;
      w[i] -= lr * (m[i] / c1) / (sqrtf(v[i] / c2) + 1e-8f);
    }
  }
};

static void save(const Net &n, const char *path) {
  FILE *f = fopen(path, "wb");
  int32_t hdr[4] = {0x53484b4f, H, NB, RESIDUAL ? 1 : 0};
  fwrite(hdr, 4, 4, f);
  fwrite(n.w1.data(), 4, n.w1.size(), f);
  fwrite(n.b1.data(), 4, n.b1.size(), f);
  fwrite(n.w2.data(), 4, n.w2.size(), f);
  fwrite(n.b2.data(), 4, n.b2.size(), f);
  fclose(f);
}

int main(int argc, char **argv) {
  const char *out = "net.bin";
  int epochs = 20, batch = 8192;
  float lr = 1e-3f;
  std::vector<std::string> files;
  for (int i = 1; i < argc; i++) {
    std::string a = argv[i];
    if (a == "--out") out = argv[++i];
    else if (a == "--epochs") epochs = atoi(argv[++i]);
    else if (a == "--hidden") H = atoi(argv[++i]);
    else if (a == "--lr") lr = atof(argv[++i]);
    else if (a == "--batch") batch = atoi(argv[++i]);
    else if (a == "--lambda") LAMBDA = atof(argv[++i]);
    else if (a == "--residual") RESIDUAL = true;
    else files.push_back(a);
  }
  std::vector<Sample> data;
  for (auto &fn : files) {
    std::ifstream in(fn);
    std::string line;
    Sample s;
    size_t before = data.size();
    while (std::getline(in, line)) if (parse(line, s)) data.push_back(s);
    fprintf(stderr, "%s: %zu samples\n", fn.c_str(), data.size() - before);
  }
  std::mt19937 rng(12345);
  std::shuffle(data.begin(), data.end(), rng);
  size_t nval = std::min<size_t>(data.size() / 20, 100000);
  std::vector<Sample> val(data.end() - nval, data.end());
  data.resize(data.size() - nval);
  fprintf(stderr, "train %zu  val %zu  hidden %d  lambda %.2f\n", data.size(), val.size(), H, LAMBDA);

  Net net; net.init(H, 7);
  if (RESIDUAL) for (auto &x : net.w2) x *= 0.05f;
  int T = omp_get_max_threads();
  std::vector<Net> grads(T);
  Net gsum; gsum.init(H, 1);
  Adam aw1, ab1, aw2, ab2;
  aw1.init(net.w1.size()); ab1.init(net.b1.size()); aw2.init(net.w2.size()); ab2.init(net.b2.size());
  auto zero = [](Net &g) { std::fill(g.w1.begin(), g.w1.end(), 0); std::fill(g.b1.begin(), g.b1.end(), 0);
                           std::fill(g.w2.begin(), g.w2.end(), 0); std::fill(g.b2.begin(), g.b2.end(), 0); };
  for (auto &g : grads) { g.init(H, 1); }
  auto valLoss = [&]() {
    double s = 0;
    #pragma omp parallel for reduction(+:s)
    for (size_t i = 0; i < val.size(); i++) s += run(net, val[i], nullptr);
    return s / val.size();
  };
  double best = valLoss();
  fprintf(stderr, "epoch 0 val %.6f\n", best);
  int step = 0, bad = 0;
  for (int ep = 1; ep <= epochs; ep++) {
    std::shuffle(data.begin(), data.end(), rng);
    double tl = 0;
    for (size_t st = 0; st + batch <= data.size(); st += batch) {
      double bl = 0;
      #pragma omp parallel reduction(+:bl)
      {
        int t = omp_get_thread_num();
        Net &g = grads[t];
        zero(g);
        #pragma omp for
        for (int i = 0; i < batch; i++) bl += run(net, data[st + i], &g);
      }
      zero(gsum);
      for (int t = 0; t < T; t++) {
        for (size_t i = 0; i < gsum.w1.size(); i++) gsum.w1[i] += grads[t].w1[i];
        for (int i = 0; i < H; i++) gsum.b1[i] += grads[t].b1[i];
        for (size_t i = 0; i < gsum.w2.size(); i++) gsum.w2[i] += grads[t].w2[i];
        for (int i = 0; i < NB; i++) gsum.b2[i] += grads[t].b2[i];
      }
      step++;
      float sc = 1.0f / batch;
      aw1.step(net.w1, gsum.w1, lr, step, sc); ab1.step(net.b1, gsum.b1, lr, step, sc);
      aw2.step(net.w2, gsum.w2, lr, step, sc); ab2.step(net.b2, gsum.b2, lr, step, sc);
      tl += bl;
    }
    double vl = valLoss();
    fprintf(stderr, "epoch %d train %.6f val %.6f lr %.2g\n", ep, tl / data.size(), vl, lr);
    if (vl < best - 1e-7) { best = vl; bad = 0; save(net, out); }
    else if (++bad >= 2) { lr *= 0.3f; bad = 0; if (lr < 2e-5f) break; }
    if (ep % 6 == 0) lr *= 0.5f;
  }
  fprintf(stderr, "best val %.6f -> %s\n", best, out);
  return 0;
}
