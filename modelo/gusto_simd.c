// Las cuentas de js/gusto.js en WebAssembly con SIMD: el mismo resultado, varias
// veces más rápido. modelo/compilar_simd.sh lo compila y lo mete en js/gusto.js.
// Todo en planos (canal por canal), con la memoria que reparte gusto.js.
#include <wasm_simd128.h>
#define V v128_t
#define CARGAR wasm_v128_load
#define EXP(n) __attribute__((export_name(#n)))
static inline V mas(V s, V w, V x) { return wasm_f32x4_add(s, wasm_f32x4_mul(w, x)); }

static void tope6(float *y, int n) {
  V c = wasm_f32x4_splat(0), s = wasm_f32x4_splat(6);
  int i = 0;
  for (; i + 3 < n; i += 4) wasm_v128_store(y + i, wasm_f32x4_pmin(s, wasm_f32x4_pmax(c, CARGAR(y + i))));
  for (; i < n; i++) y[i] = y[i] < 0 ? 0 : y[i] > 6 ? 6 : y[i];
}

// 1x1: de a 4 canales de salida y 8 puntos, todo en registros.
EXP(punto) void punto(const float *x, const float *w, const float *b, float *y, int n, int ent, int sal, int tope) {
  int o = 0;
  for (; o + 3 < sal; o += 4) {
    const float *w0 = w + o * ent, *w1 = w0 + ent, *w2 = w1 + ent, *w3 = w2 + ent;
    float *y0 = y + o * n, *y1 = y0 + n, *y2 = y1 + n, *y3 = y2 + n;
    int i = 0;
    for (; i + 7 < n; i += 8) {
      V a0 = wasm_f32x4_splat(b[o]), a1 = wasm_f32x4_splat(b[o + 1]), a2 = wasm_f32x4_splat(b[o + 2]), a3 = wasm_f32x4_splat(b[o + 3]), c0 = a0, c1 = a1, c2 = a2, c3 = a3;
      const float *p = x + i;
      for (int k = 0; k < ent; k++, p += n) {
        V u = CARGAR(p), v = CARGAR(p + 4), q = wasm_v128_load32_splat(w0 + k);
        a0 = mas(a0, q, u); c0 = mas(c0, q, v);
        q = wasm_v128_load32_splat(w1 + k); a1 = mas(a1, q, u); c1 = mas(c1, q, v);
        q = wasm_v128_load32_splat(w2 + k); a2 = mas(a2, q, u); c2 = mas(c2, q, v);
        q = wasm_v128_load32_splat(w3 + k); a3 = mas(a3, q, u); c3 = mas(c3, q, v);
      }
      wasm_v128_store(y0 + i, a0); wasm_v128_store(y0 + i + 4, c0); wasm_v128_store(y1 + i, a1); wasm_v128_store(y1 + i + 4, c1);
      wasm_v128_store(y2 + i, a2); wasm_v128_store(y2 + i + 4, c2); wasm_v128_store(y3 + i, a3); wasm_v128_store(y3 + i + 4, c3);
    }
    for (; i + 3 < n; i += 4) {
      V a0 = wasm_f32x4_splat(b[o]), a1 = wasm_f32x4_splat(b[o + 1]), a2 = wasm_f32x4_splat(b[o + 2]), a3 = wasm_f32x4_splat(b[o + 3]);
      const float *p = x + i;
      for (int k = 0; k < ent; k++, p += n) {
        V u = CARGAR(p);
        a0 = mas(a0, wasm_v128_load32_splat(w0 + k), u); a1 = mas(a1, wasm_v128_load32_splat(w1 + k), u);
        a2 = mas(a2, wasm_v128_load32_splat(w2 + k), u); a3 = mas(a3, wasm_v128_load32_splat(w3 + k), u);
      }
      wasm_v128_store(y0 + i, a0); wasm_v128_store(y1 + i, a1); wasm_v128_store(y2 + i, a2); wasm_v128_store(y3 + i, a3);
    }
    for (; i < n; i++) for (int j = 0; j < 4; j++) {
      float s = b[o + j]; const float *q = w0 + j * ent;
      for (int k = 0; k < ent; k++) s += q[k] * x[k * n + i];
      y0[j * n + i] = s;
    }
  }
  for (; o < sal; o++) for (int i = 0; i < n; i++) {
    float s = b[o];
    for (int k = 0; k < ent; k++) s += w[o * ent + k] * x[k * n + i];
    y[o * n + i] = s;
  }
  if (tope) tope6(y, n * sal);
}

// Un plano con borde de ceros (d = 1: también arriba y a la izquierda).
static void bordear(const float *x, float *p, int h, int w, int d) {
  int W = w + 2, t = W * (h + 2);
  for (int i = 0; i < t; i++) p[i] = 0;
  for (int j = 0; j < h; j++) { float *q = p + (j + d) * W + d; for (int i = 0; i < w; i++) q[i] = x[j * w + i]; }
}

static inline float uno(const float *p, int W, const float *q) {
  return q[0] * p[0] + q[1] * p[1] + q[2] * p[2] + q[3] * p[W] + q[4] * p[W + 1] + q[5] * p[W + 2] + q[6] * p[2 * W] + q[7] * p[2 * W + 1] + q[8] * p[2 * W + 2];
}
static inline V pares(const float *p) { return wasm_i32x4_shuffle(CARGAR(p), CARGAR(p + 4), 0, 2, 4, 6); }

static void filtro(const float *p, const float *q, float *y, int W, int hs, int ws, int paso) {
  V f[9]; for (int i = 0; i < 9; i++) f[i] = wasm_f32x4_splat(q[i]);
  for (int j = 0; j < hs; j++) {
    const float *r = p + j * paso * W; float *s = y + j * ws; int i = 0;
    if (paso == 1) for (; i + 3 < ws; i += 4, r += 4) {
      V a = CARGAR(s + i);
      for (int k = 0; k < 3; k++) { const float *t = r + k * W; a = mas(mas(mas(a, f[3 * k], CARGAR(t)), f[3 * k + 1], CARGAR(t + 1)), f[3 * k + 2], CARGAR(t + 2)); }
      wasm_v128_store(s + i, a);
    }
    // Lee hasta 10 lugares adelante: el plano tiene lugar de sobra al final.
    else for (; i + 3 < ws; i += 4, r += 8) {
      V a = CARGAR(s + i);
      for (int k = 0; k < 3; k++) { const float *t = r + k * W; a = mas(mas(mas(a, f[3 * k], pares(t)), f[3 * k + 1], pares(t + 1)), f[3 * k + 2], pares(t + 2)); }
      wasm_v128_store(s + i, a);
    }
    for (; i < ws; i++, r += paso) s[i] += uno(r, W, q);
  }
}

// 3x3. porCanal: cada canal con su filtro; si no, todos contra todos.
EXP(tres) void tres(const float *x, const float *w, const float *b, float *y, int h, int an, int ent, int sal, int paso, int porCanal, float *plano, int tope) {
  int hs = paso == 2 ? (h - 2) / 2 + 1 : h, ws = paso == 2 ? (an - 2) / 2 + 1 : an, n = hs * ws;
  for (int o = 0; o < sal; o++) for (int i = 0; i < n; i++) y[o * n + i] = b[o];
  for (int k = 0; k < (porCanal ? sal : ent); k++) {
    bordear(x + k * h * an, plano, h, an, paso == 1);
    if (porCanal) filtro(plano, w + k * 9, y + k * n, an + 2, hs, ws, paso);
    else for (int o = 0; o < sal; o++) filtro(plano, w + (o * ent + k) * 9, y + o * n, an + 2, hs, ws, paso);
  }
  if (tope) tope6(y, n * sal);
}

EXP(sumar) void sumar(float *y, const float *x, int n) { for (int i = 0; i < n; i++) y[i] += x[i]; }

EXP(densa) void densa(const float *x, const float *w, const float *b, float *y, int ent, int sal, int positiva) {
  for (int o = 0; o < sal; o++, w += ent) {
    V a = wasm_f32x4_splat(0); int i = 0;
    for (; i + 3 < ent; i += 4) a = mas(a, CARGAR(w + i), CARGAR(x + i));
    float s = b[o] + wasm_f32x4_extract_lane(a, 0) + wasm_f32x4_extract_lane(a, 1) + wasm_f32x4_extract_lane(a, 2) + wasm_f32x4_extract_lane(a, 3);
    for (; i < ent; i++) s += w[i] * x[i];
    y[o] = positiva && s < 0 ? 0 : s;
  }
}

// El recorte a la medida de la red (igual que entradaDe). aux: 2 * ancho * 3 lugares.
EXP(entrada) void entrada(const unsigned char *px, int w, int h, double cx, double cy, double cw, double ch, int alto, int ancho, float *x, int *aux) {
  int H = alto * 3, W = ancho * 3, n = alto * ancho; float *fx = (float *)(aux + W);
  for (int i = 0; i < 3 * n; i++) x[i] = 0;
  for (int i = 0; i < W; i++) {
    double u = (cx + cw * i / (W - 1)) * (w - 1); u = u < 0 ? 0 : u > w - 1 ? w - 1 : u;
    int k = (int)u; if (k > w - 2) k = w - 2; aux[i] = k * 4; fx[i] = (float)(u - k);
  }
  for (int j = 0; j < H; j++) {
    double v = (cy + ch * j / (H - 1)) * (h - 1); v = v < 0 ? 0 : v > h - 1 ? h - 1 : v;
    int y0 = (int)v; if (y0 > h - 2) y0 = h - 2;
    V fy = wasm_f32x4_splat((float)(v - y0)); const unsigned char *a = px + y0 * w * 4, *b = a + w * 4; float *s = x + j / 3 * ancho;
    for (int t = 0, i = 0; t < ancho; t++) {
      V suma = wasm_f32x4_splat(0);
      for (int m = 0; m < 3; m++, i++) {
        // Dos puntos seguidos (rgba rgba) de cada fila.
        V p = wasm_u16x8_load8x8(a + aux[i]), q = wasm_u16x8_load8x8(b + aux[i]), f = wasm_f32x4_splat(fx[i]);
        V p0 = wasm_f32x4_convert_i32x4(wasm_u32x4_extend_low_u16x8(p)), p1 = wasm_f32x4_convert_i32x4(wasm_u32x4_extend_high_u16x8(p));
        V q0 = wasm_f32x4_convert_i32x4(wasm_u32x4_extend_low_u16x8(q)), q1 = wasm_f32x4_convert_i32x4(wasm_u32x4_extend_high_u16x8(q));
        V r = mas(p0, f, wasm_f32x4_sub(p1, p0)), z = mas(q0, f, wasm_f32x4_sub(q1, q0));
        suma = wasm_f32x4_add(suma, mas(r, fy, wasm_f32x4_sub(z, r)));
      }
      s[t] += wasm_f32x4_extract_lane(suma, 0); s[t + n] += wasm_f32x4_extract_lane(suma, 1); s[t + 2 * n] += wasm_f32x4_extract_lane(suma, 2);
    }
  }
  for (int i = 0; i < 3 * n; i++) x[i] = x[i] / 1147.5f - 1;
}
