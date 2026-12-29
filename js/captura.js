// Cuentas del disparo, sin DOM (se prueban en Node: tests/captura.test.mjs).
//
// - Calzar la foto en alta con lo que se veía: takePhoto() llega un rato
//   después del toque y puede ver un poco más o menos que el video, así que el
//   mismo recorte cae corrido (con zoom se nota mucho). Se busca el
//   corrimiento y la escala que mejor coinciden con el cuadro del toque.
// - Para qué lado estaba el teléfono, para que una foto sacada con el celular
//   acostado quede apaisada aunque la pantalla tenga la rotación bloqueada.
// - Agrandar y dar nitidez, con cuidado, a los recortes chicos del zoom digital.

// Un pedazo de `grande` (GW×GH), centrado en (cx, cy) y con `e` pixeles de paso,
// contra la referencia entera. Correlación de Pearson: no le importan el
// brillo ni el contraste. Lo que cae afuera (o vale −1) no cuenta.
function coincide(ref, W, H, grande, GW, GH, cx, cy, e) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = 0; y < H; y++) {
    const gy = cy + (y - (H - 1) / 2) * e, y0 = Math.floor(gy), fy = gy - y0;
    if (y0 < 0 || y0 + 1 >= GH) continue;
    for (let x = 0; x < W; x++) {
      const gx = cx + (x - (W - 1) / 2) * e, x0 = Math.floor(gx), fx = gx - x0;
      if (x0 < 0 || x0 + 1 >= GW) continue;
      const i = y0 * GW + x0;
      const p = grande[i], q = grande[i + 1], r = grande[i + GW], s = grande[i + GW + 1];
      if (p < 0 || q < 0 || r < 0 || s < 0) continue;
      const a = ref[y * W + x], b = (p * (1 - fx) + q * fx) * (1 - fy) + (r * (1 - fx) + s * fx) * fy;
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
  }
  if (n < W * H * 0.6) return -1;
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va > 1e-6 && vb > 1e-6 ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : 0;
}

// Pico de una parábola que pasa por tres puntos: afina a menos de un pixel.
const pico = (a, b, c) => { const d = a - 2 * b + c; return d < -1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0; };

// `ref`: lo que se veía (W×H, grises). `grande`: la foto alrededor de ese
// recorte (GW×GH), en la misma escala y con el recorte esperado en el centro.
// Devuelve { dx, dy, escala, parecido, antes }: el corrimiento en fracciones del
// recorte y cuánto más grande hay que tomarlo. `antes` es el parecido sin mover.
export function calzar(ref, W, H, grande, GW, GH) {
  const cx0 = (GW - 1) / 2, cy0 = (GH - 1) / 2;
  const antes = coincide(ref, W, H, grande, GW, GH, cx0, cy0, 1);
  // Primero a los saltos, con la mitad de los puntos; después fino.
  const w2 = W >> 1, h2 = H >> 1, G2W = GW >> 1, G2H = GH >> 1;
  const r2 = mitad(ref, W, H), g2 = mitad(grande, GW, GH);
  const mx = (GW - W) >> 2, my = (GH - H) >> 2;
  let m = { p: -2, dx: 0, dy: 0, e: 1 };
  for (const e of [1, 0.96, 1.04, 0.92, 1.08]) {
    for (let dy = -my; dy <= my; dy++) for (let dx = -mx; dx <= mx; dx++) {
      const p = coincide(r2, w2, h2, g2, G2W, G2H, (G2W - 1) / 2 + dx, (G2H - 1) / 2 + dy, e);
      if (p > m.p) m = { p, dx: dx * 2, dy: dy * 2, e };
    }
  }
  const en = (dx, dy, e) => coincide(ref, W, H, grande, GW, GH, cx0 + dx, cy0 + dy, e);
  let f = { p: en(m.dx, m.dy, m.e), dx: m.dx, dy: m.dy, e: m.e };
  for (const [paso, pe] of [[1, 0.02], [0.5, 0.01], [0.5, 0.005]]) {
    for (let vuelta = 0; vuelta < 6; vuelta++) {
      const c = f;
      for (const [dx, dy, de] of [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, -1, 0], [1, 1, 0], [-1, 1, 0], [1, -1, 0]]) {
        const t = { dx: c.dx + dx * paso, dy: c.dy + dy * paso, e: c.e + de * pe };
        const p = en(t.dx, t.dy, t.e);
        if (p > f.p) f = { p, ...t };
      }
      if (f === c) break;
    }
  }
  const dx = f.dx + 0.5 * pico(en(f.dx - 0.5, f.dy, f.e), f.p, en(f.dx + 0.5, f.dy, f.e));
  const dy = f.dy + 0.5 * pico(en(f.dx, f.dy - 0.5, f.e), f.p, en(f.dx, f.dy + 0.5, f.e));
  const escala = f.e + 0.005 * pico(en(f.dx, f.dy, f.e - 0.005), f.p, en(f.dx, f.dy, f.e + 0.005));
  return { dx: dx / W, dy: dy / H, escala, parecido: f.p, antes };
}

function mitad(g, w, h) {
  const W = w >> 1, H = h >> 1, r = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x;
    const a = g[i], b = g[i + 1], c = g[i + w], d = g[i + w + 1];
    r[y * W + x] = a < 0 || b < 0 || c < 0 || d < 0 ? -1 : (a + b + c + d) / 4;
  }
  return r;
}

// El recorte corregido con lo que encontró `calzar`, sin salirse de la imagen.
// Si no mejora nada (o es un cambio que no se nota) queda el de siempre.
export function corregirRecorte(r, c, ancho, alto) {
  if (!c || c.parecido < 0.5 || c.parecido < c.antes + 0.002) return r;
  const k = Math.min(c.escala, ancho / r.w, alto / r.h), w = r.w * k, h = r.h * k;
  const cx = r.x + r.w / 2 + c.dx * r.w, cy = r.y + r.h / 2 + c.dy * r.h;
  return { x: Math.min(ancho - w, Math.max(0, cx - w / 2)), y: Math.min(alto - h, Math.max(0, cy - h / 2)), w, h };
}

// ---------- Teléfono acostado ----------

// Cuartos de vuelta (en el sentido del reloj) que hay que girar la foto para
// que quede derecha. `g` es accelerationIncludingGravity; `signo`, 1 si el
// equipo informa +9,8 en `y` parado (la norma, Android) o −1 (iOS); `pantalla`,
// el ángulo de la pantalla (0 vertical). Si la pantalla ya giró, la imagen de
// la cámara también, y no hay nada que hacer. Apuntando al piso no se sabe para
// qué lado está, y cabeza abajo no se gira: ante la duda, como se ve.
export function cuartosDeGiro(g, signo = 1, pantalla = 0) {
  if (!g || pantalla % 360 !== 0) return 0;
  const x = g.x * signo, y = g.y * signo;
  if (!(Math.hypot(x, y) > 6)) return 0;
  const a = (Math.atan2(x, y) * 180) / Math.PI; // 90: la parte de arriba quedó a la izquierda
  if (Math.abs(Math.abs(a) - 90) > 35) return 0;
  return a > 0 ? 3 : 1;
}

// ---------- Agrandar con nitidez ----------

// Cuánto agrandar un recorte chico: hasta el doble, sin pasar de `lado` px.
// Más que eso no agrega nada y se nota.
export function factorAgrandar(w, h, lado = 2048, max = 2) {
  const k = Math.min(max, lado / Math.max(w, h));
  return k > 1.1 ? k : 1;
}

// Agranda una imagen RGBA con Lanczos-3 (más definido que el bilineal del
// navegador) y le da nitidez. Sin halos: cada pixel queda entre el mínimo y el
// máximo de sus vecinos. Las diferencias chicas (ruido) no se marcan.
export function agrandar(d, w, h, W, H, fuerza = 0.6) {
  const pesos = (n, N) => {
    const k = N / n, idx = new Int32Array(N * 6), ps = new Float32Array(N * 6);
    const L = (x) => { if (x === 0) return 1; if (Math.abs(x) >= 3) return 0; const p = Math.PI * x; return (3 * Math.sin(p) * Math.sin(p / 3)) / (p * p); };
    for (let i = 0; i < N; i++) {
      const c = (i + 0.5) / k - 0.5, b = Math.floor(c);
      let s = 0;
      for (let j = 0; j < 6; j++) { const q = b - 2 + j, v = L(c - q); idx[i * 6 + j] = Math.min(n - 1, Math.max(0, q)); ps[i * 6 + j] = v; s += v; }
      for (let j = 0; j < 6; j++) ps[i * 6 + j] /= s;
    }
    return { idx, ps };
  };
  const X = pesos(w, W), Y = pesos(h, H);
  // Horizontal, solo RGB; después vertical.
  const t = new Float32Array(W * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 3, q = x * 6;
    for (let j = 0; j < 6; j++) { const i = (y * w + X.idx[q + j]) * 4, p = X.ps[q + j]; t[o] += d[i] * p; t[o + 1] += d[i + 1] * p; t[o + 2] += d[i + 2] * p; }
  }
  const s = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const q = y * 6;
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < 6; j++) { const i = (Y.idx[q + j] * W + x) * 3, p = Y.ps[q + j]; r += t[i] * p; g += t[i + 1] * p; b += t[i + 2] * p; }
      const o = (y * W + x) * 4;
      s[o] = r; s[o + 1] = g; s[o + 2] = b; s[o + 3] = 255;
    }
  }
  return fuerza ? nitidez(s, W, H, fuerza) : s;
}

// Máscara de enfoque sobre la luminancia (los colores no se tocan), con un
// desenfoque de 5×5, umbral para el ruido y tope local contra los halos.
export function nitidez(d, w, h, fuerza = 0.6, umbral = 2.5) {
  const L = new Float32Array(w * h);
  for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  const t = new Float32Array(w * h), B = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, o = y * w; x < w; x++) {
    const a = o + Math.max(0, x - 2), b = o + Math.max(0, x - 1), c = o + Math.min(w - 1, x + 1), e = o + Math.min(w - 1, x + 2);
    t[o + x] = (L[a] + 4 * L[b] + 6 * L[o + x] + 4 * L[c] + L[e]) / 16;
  }
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - 2) * w, b = Math.max(0, y - 1) * w, c = Math.min(h - 1, y + 1) * w, e = Math.min(h - 1, y + 2) * w, o = y * w;
    for (let x = 0; x < w; x++) B[o + x] = (t[a + x] + 4 * t[b + x] + 6 * t[o + x] + 4 * t[c + x] + t[e + x]) / 16;
  }
  for (let y = 0; y < h; y++) {
    const u = Math.max(0, y - 1) * w, o = y * w, v = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const l = L[o + x], dif = l - B[o + x], m = Math.abs(dif);
      if (m <= umbral) continue;
      const i = Math.max(0, x - 1), k = Math.min(w - 1, x + 1);
      const mn = Math.min(L[u + i], L[u + x], L[u + k], L[o + i], l, L[o + k], L[v + i], L[v + x], L[v + k]);
      const mx = Math.max(L[u + i], L[u + x], L[u + k], L[o + i], l, L[o + k], L[v + i], L[v + x], L[v + k]);
      let n = l + Math.sign(dif) * (m - umbral) * fuerza;
      n = (n < mn ? mn : n > mx ? mx : n) - l;
      const j = (o + x) * 4;
      d[j] += n; d[j + 1] += n; d[j + 2] += n;
    }
  }
  return d;
}
