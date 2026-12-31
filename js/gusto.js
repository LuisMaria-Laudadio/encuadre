// El "gusto": una red chiquita, entrenada por nosotros con miles de fotos de
// paisajes y aesthetic, que mira un recorte y dice cuánto parece una foto
// encuadrada a propósito y no un pedazo cualquiera. Ver modelo/README.md.
//
// Es una MobileNetV2 (0,35) recortada, en JS puro: corre en el Worker, sin
// librerías ni placa gráfica (con SIMD de WebAssembly si el navegador tiene). Los pesos son enteros (gusto_pesos.js).

const ALTO = 96, ANCHO = 72, M = 3; // entrada vertical (acostada: al revés); M x M muestras por punto

// Aprendió comparando la foto entera con pedazos, así que lo grande le gusta de
// más. Eso se descuenta (medido en fotos que no vio): cuánto zoom lo deciden las reglas.
export const POR_TAMANO = 3.1;

function deBase64(base64) {
  const bin = atob(base64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function leerPesos({ bits, capas, base64 }) {
  const bytes = deBase64(base64);
  const vista = new DataView(bytes.buffer);
  let p = 0;
  const flotantes = (n) => { const f = new Float32Array(n); for (let i = 0; i < n; i++, p += 4) f[i] = vista.getFloat32(p, true); return f; };
  return capas.map((c) => {
    const escala = flotantes(c.sal), sesgo = flotantes(c.sal), por = c.n / c.sal, w = new Float32Array(c.n);
    for (let o = 0; o < c.sal; o++) for (let i = 0; i < por; i++) { w[o * por + i] = (bits === 16 ? vista.getInt16(p, true) : vista.getInt8(p)) * escala[o]; p += bits / 8; }
    return { ...c, w, sesgo };
  });
}

const tope6 = (a) => { for (let i = 0; i < a.length; i++) { const v = a[i]; a[i] = v < 0 ? 0 : v > 6 ? 6 : v; } };

// Convolución de 1x1: cada canal de salida es una suma de planos (de a 4, que es lo rápido).
function punto(x, n, c) {
  const { w, sesgo, ent, sal } = c, y = new Float32Array(sal * n);
  for (let o = 0; o < sal; o++) {
    const s = y.subarray(o * n, o * n + n), b = o * ent;
    s.fill(sesgo[o]);
    let k = 0;
    for (; k + 3 < ent; k += 4) {
      const w0 = w[b + k], w1 = w[b + k + 1], w2 = w[b + k + 2], w3 = w[b + k + 3], p0 = k * n, p1 = p0 + n, p2 = p1 + n, p3 = p2 + n;
      for (let i = 0; i < n; i++) s[i] += w0 * x[p0 + i] + w1 * x[p1 + i] + w2 * x[p2 + i] + w3 * x[p3 + i];
    }
    for (; k < ent; k++) { const w0 = w[b + k], p0 = k * n; for (let i = 0; i < n; i++) s[i] += w0 * x[p0 + i]; }
  }
  return y;
}

// 3x3, con borde de ceros. Con paso 2 el borde va solo abajo y a la derecha.
function tres(x, h, w, c) {
  const paso = c.paso, porCanal = c.tipo === 'canal', d = paso === 2 ? 0 : 1, W = w + 2, H = h + 2;
  const hs = paso === 2 ? Math.floor((h - 2) / 2) + 1 : h, ws = paso === 2 ? Math.floor((w - 2) / 2) + 1 : w;
  const y = new Float32Array(c.sal * hs * ws), plano = new Float32Array(W * H), ent = porCanal ? 1 : c.ent;
  for (let k = 0; k < (porCanal ? c.sal : c.ent); k++) {
    plano.fill(0);
    for (let j = 0; j < h; j++) plano.set(x.subarray((k * h + j) * w, (k * h + j + 1) * w), (j + d) * W + d);
    for (let o = porCanal ? k : 0; o < (porCanal ? k + 1 : c.sal); o++) {
      const b = (o * ent + (porCanal ? 0 : k)) * 9, q = c.w, a0 = q[b], a1 = q[b + 1], a2 = q[b + 2], a3 = q[b + 3], a4 = q[b + 4], a5 = q[b + 5], a6 = q[b + 6], a7 = q[b + 7], a8 = q[b + 8];
      for (let j = 0; j < hs; j++) {
        let i0 = j * paso * W, t = (o * hs + j) * ws;
        for (let i = 0; i < ws; i++, i0 += paso, t++) {
          const i1 = i0 + W, i2 = i1 + W;
          y[t] += a0 * plano[i0] + a1 * plano[i0 + 1] + a2 * plano[i0 + 2] + a3 * plano[i1] + a4 * plano[i1 + 1] + a5 * plano[i1 + 2] + a6 * plano[i2] + a7 * plano[i2 + 1] + a8 * plano[i2 + 2];
        }
      }
    }
  }
  const n = hs * ws;
  for (let o = 0; o < c.sal; o++) for (let i = o * n; i < (o + 1) * n; i++) y[i] += c.sesgo[o];
  return { x: y, h: hs, w: ws };
}

function densa(x, c) {
  const y = new Float32Array(c.sal);
  for (let o = 0; o < c.sal; o++) { let s = c.sesgo[o]; for (let i = 0, b = o * c.ent; i < c.ent; i++) s += c.w[b + i] * x[i]; y[o] = s; }
  return y;
}

// La imagen a la mitad, promediando de a 4.
function mitad({ rgba, w, h }) {
  const W = w >> 1, H = h >> 1, px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    const i = (2 * y * w + 2 * x) * 4 + c;
    px[(y * W + x) * 4 + c] = (rgba[i] + rgba[i + 4] + rgba[i + 4 * w] + rgba[i + 4 * w + 4]) / 4;
  }
  return { rgba: px, w: W, h: H };
}

// Un recorte (en fracciones) a la medida de la red: canales separados, de -1 a 1.
export function entradaDe({ rgba, w, h }, c, alto, ancho) {
  const n = alto * ancho, x = new Float32Array(3 * n), H = alto * M, W = ancho * M;
  const xs = new Int32Array(W), fx = new Float32Array(W);
  for (let i = 0; i < W; i++) { const u = Math.min(w - 1, Math.max(0, (c.x + (c.w * i) / (W - 1)) * (w - 1))); xs[i] = Math.min(w - 2, Math.floor(u)); fx[i] = u - xs[i]; }
  for (let j = 0; j < H; j++) {
    const v = Math.min(h - 1, Math.max(0, (c.y + (c.h * j) / (H - 1)) * (h - 1))), y0 = Math.min(h - 2, Math.floor(v)), fy = v - y0, fila = Math.floor(j / M) * ancho;
    for (let i = 0; i < W; i++) {
      const p = (y0 * w + xs[i]) * 4, q = p + 4 * w, a = fx[i], k00 = (1 - a) * (1 - fy), k01 = a * (1 - fy), k10 = (1 - a) * fy, k11 = a * fy, t = fila + Math.floor(i / M);
      x[t] += rgba[p] * k00 + rgba[p + 4] * k01 + rgba[q] * k10 + rgba[q + 4] * k11;
      x[t + n] += rgba[p + 1] * k00 + rgba[p + 5] * k01 + rgba[q + 1] * k10 + rgba[q + 5] * k11;
      x[t + 2 * n] += rgba[p + 2] * k00 + rgba[p + 6] * k01 + rgba[q + 2] * k10 + rgba[q + 6] * k11;
    }
  }
  for (let i = 0; i < x.length; i++) x[i] = x[i] / (M * M * 127.5) - 1;
  return x;
}

// ---------- Lo mismo, con SIMD ----------

// Compilado de modelo/gusto_simd.c con modelo/compilar_simd.sh (no editar a mano).
const SIMD = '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';

// Las mismas cuentas en WebAssembly: { red, mirar }, o null si este navegador no puede.
function conSimd(capas) {
  try {
    const memoria = new WebAssembly.Memory({ initial: 64 });
    const f = new WebAssembly.Instance(new WebAssembly.Module(deBase64(SIMD)), { env: { memory: memoria } }).exports;
    let fin = 16384; // antes de esto, la pila del módulo
    const lugar = (bytes) => {
      const p = fin; fin = (fin + bytes + 79) & ~15;
      const falta = fin - memoria.buffer.byteLength;
      if (falta > 0) memoria.grow(Math.ceil(falta / 65536));
      return p;
    };
    const poner = (a) => { const p = lugar(a.length * 4); new Float32Array(memoria.buffer, p, a.length).set(a); return p; };
    const lista = capas.map((c) => ({ ...c, w: poner(c.w), sesgo: poner(c.sesgo) }));
    const tronco = lista.filter((c) => !c.cabeza), cabeza = { v: lista.filter((c) => c.cabeza === 'v'), a: lista.filter((c) => c.cabeza === 'a') };
    // Tres turnos de lugar para lo que sale de cada capa: entrada, salida y lo guardado para el salto.
    const mayor = 4 * Math.max(...tronco.map((c) => Math.max(c.sal, c.ent))) * (ALTO / 2) * (ANCHO / 2);
    const turnos = [0, 1, 2].map(() => lugar(mayor)), entrada = lugar(3 * ALTO * ANCHO * 4), plano = lugar((ALTO + 4) * (ALTO + 4) * 4), aux = lugar(2 * ALTO * M * 4);
    const correr = (h, w, cual) => {
      let x = entrada, previo = 0;
      for (const c of tronco) {
        if (c.salto === 'guardar') previo = x;
        const y = turnos.find((t) => t !== x && t !== previo);
        if (c.tipo === 'punto') f.punto(x, c.w, c.sesgo, y, h * w, c.ent, c.sal, c.tope ? 1 : 0);
        else {
          f.tres(x, c.w, c.sesgo, y, h, w, c.ent, c.sal, c.paso, c.tipo === 'canal' ? 1 : 0, plano, c.tope ? 1 : 0);
          if (c.paso === 2) { h = Math.floor((h - 2) / 2) + 1; w = Math.floor((w - 2) / 2) + 1; }
        }
        x = y;
        if (c.salto === 'sumar') { f.sumar(x, previo, h * w * c.sal); previo = 0; }
      }
      const [d1, d2] = cabeza[cual], [a, b] = turnos.filter((t) => t !== x);
      f.densa(x, d1.w, d1.sesgo, a, d1.ent, d1.sal, 1);
      f.densa(a, d2.w, d2.sesgo, b, d2.ent, d2.sal, 0);
      return new Float32Array(memoria.buffer, b, 1)[0];
    };
    const base = fin;
    let puesta = null; // la imagen que está en la memoria
    return {
      red(x, h, w, cual) { new Float32Array(memoria.buffer, entrada, x.length).set(x); return correr(h, w, cual); },
      recorte(niveles, k, c, alto, ancho, cual) {
        if (puesta !== niveles) { puesta = niveles; fin = base; for (const n of niveles) n.p = 0; }
        const n = niveles[k];
        if (!n.p) { n.p = lugar(n.rgba.length); new Uint8Array(memoria.buffer, n.p, n.rgba.length).set(n.rgba); }
        f.entrada(n.p, n.w, n.h, c.x, c.y, c.w, c.h, alto, ancho, entrada, aux);
        return correr(alto, ancho, cual);
      },
    };
  } catch { return null; }
}

// pesos: lo que exporta gusto_pesos.js. mirar(imagen) prepara una imagen
// { rgba, w, h } y devuelve una función: caja en fracciones → nota (más es mejor;
// solo sirve para comparar recortes de la misma escena).
// simd: false para usar siempre JS puro (pruebas).
export function crearGusto(pesos, { simd = true } = {}) {
  const capas = leerPesos(pesos), rapida = simd && conSimd(capas), tronco = capas.filter((c) => !c.cabeza);
  const cabeza = { v: capas.filter((c) => c.cabeza === 'v'), a: capas.filter((c) => c.cabeza === 'a') };
  function red(x, h, w, cual) {
    let previo = null;
    for (const c of tronco) {
      if (c.salto === 'guardar') previo = x;
      if (c.tipo === 'punto') x = punto(x, h * w, c); else ({ x, h, w } = tres(x, h, w, c));
      if (c.tope) tope6(x);
      if (c.salto === 'sumar') for (let i = 0; i < x.length; i++) x[i] += previo[i];
    }
    const [d1, d2] = cabeza[cual], y = densa(x, d1);
    for (let i = 0; i < y.length; i++) if (y[i] < 0) y[i] = 0;
    return densa(y, d2)[0];
  }
  return {
    simd: !!rapida,
    red: rapida ? rapida.red : red,
    mirar(imagen) {
      const niveles = [{ rgba: imagen.rgba, w: imagen.w, h: imagen.h }], acostada = imagen.w > imagen.h, alto = acostada ? ANCHO : ALTO, ancho = acostada ? ALTO : ANCHO;
      return (c) => {
        // Un recorte grande se lee de la imagen a la mitad: si no, saltea puntos.
        let k = 0;
        while (Math.max(c.w * niveles[k].w, c.h * niveles[k].h) > 1.5 * ALTO * M && Math.min(niveles[k].w, niveles[k].h) > 200) { k++; if (!niveles[k]) niveles[k] = mitad(niveles[k - 1]); }
        const cual = acostada ? 'a' : 'v';
        return (rapida ? rapida.recorte(niveles, k, c, alto, ancho, cual) : red(entradaDe(niveles[k], c, alto, ancho), alto, ancho, cual)) - POR_TAMANO * Math.log(c.w);
      };
    },
  };
}
