// Encuadre de cualquier escena: qué llama la atención, dónde está el
// horizonte y cuál es el mejor recorte (posición + zoom) del campo visual.
// Lógica pura, sin DOM: se testea con node --test.
//
// Coordenadas: todo normalizado al "campo" = lo máximo que ve la cámara con la
// proporción elegida (zoom 1×). x, y en 0..1 desde arriba a la izquierda. Como
// los recortes tienen la misma proporción que el campo, un recorte con zoom z
// mide 1/z de ancho y 1/z de alto en estas coordenadas.

export const NOMBRES = {
  person: 'persona', dog: 'perro', cat: 'gato', bird: 'pájaro', horse: 'caballo', sheep: 'oveja', cow: 'vaca',
  elephant: 'elefante', bear: 'oso', zebra: 'cebra', giraffe: 'jirafa', car: 'auto', bicycle: 'bici',
  motorcycle: 'moto', bus: 'colectivo', truck: 'camión', train: 'tren', boat: 'barco', airplane: 'avión',
  'potted plant': 'planta', cup: 'taza', bottle: 'botella', 'wine glass': 'copa', chair: 'silla', couch: 'sillón',
  'dining table': 'mesa', bed: 'cama', laptop: 'notebook', 'cell phone': 'celular', book: 'libro', clock: 'reloj',
  vase: 'florero', bowl: 'bowl', sandwich: 'sándwich', cake: 'torta', pizza: 'pizza', donut: 'dona',
  apple: 'manzana', banana: 'banana', orange: 'naranja', broccoli: 'brócoli', bench: 'banco', umbrella: 'paraguas',
  tv: 'tele', 'teddy bear': 'peluche', 'sports ball': 'pelota', backpack: 'mochila', handbag: 'cartera',
  'traffic light': 'semáforo', 'fire hydrant': 'hidrante', 'stop sign': 'cartel', keyboard: 'teclado',
  mouse: 'mouse', remote: 'control', scissors: 'tijera', toothbrush: 'cepillo', sink: 'bacha', toilet: 'inodoro',
  refrigerator: 'heladera', oven: 'horno', microwave: 'microondas', kite: 'barrilete', skateboard: 'skate',
  surfboard: 'tabla de surf', 'tennis racket': 'raqueta', frisbee: 'frisbee', skis: 'esquíes', snowboard: 'snowboard',
  'baseball bat': 'bate', 'baseball glove': 'guante', tie: 'corbata', suitcase: 'valija', fork: 'tenedor',
  knife: 'cuchillo', spoon: 'cuchara', carrot: 'zanahoria', 'hot dog': 'pancho', 'parking meter': 'parquímetro',
};

// Seres vivos: el punto fuerte es la cara (arriba), no el centro de la caja.
const VIVIENTES = new Set(['person', 'dog', 'cat', 'bird', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe']);
// Muebles grandes y fondos: rara vez son el sujeto de la foto.
const PESO_CLASE = { person: 1.6, dog: 1.4, cat: 1.4, bird: 1.4, horse: 1.3, 'dining table': 0.4, couch: 0.5, bed: 0.4, tv: 0.7, refrigerator: 0.5, oven: 0.5, sink: 0.5, toilet: 0.5 };

// ---------- Saliencia ----------

function limitar(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

function desenfocar(a, w, h, pasadas = 2) {
  let src = a, dst = new Float32Array(a.length);
  for (let p = 0; p < pasadas; p++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            s += src[yy * w + xx]; n++;
          }
        }
        dst[y * w + x] = s / n;
      }
    }
    [src, dst] = [dst, src];
  }
  return src;
}

const normalizar = (a) => { let m = 0; for (const v of a) if (v > m) m = v; if (m > 0) for (let i = 0; i < a.length; i++) a[i] /= m; return a; };

// Mapa de qué llama la atención, a partir de píxeles RGBA chicos (p. ej. 64×85).
// Mezcla contraste de color contra el color promedio de la escena (lo que
// "se despega" del fondo) con densidad de detalle (bordes y textura).
// También devuelve el brillo medio (0..1).
// Una "persona" sin cara (el detector de caras ya la buscó) y con la cabeza
// afuera de la foto, o de la que el detector duda: una mano, unas piernas, ropa.
// No es un retrato; lo que importa es lo demás de la escena.
export const esPedazo = (o) => o.categoria === 'person' && !!o.sinCara && (o.score < 0.5 || o.y < 0.012);

// Dónde termina el cielo (o el fondo liso de arriba) en cada columna: es el
// contorno de lo que se recorta contra él (torres, cúpulas, árboles, picos).
// Se inunda desde el borde de arriba mientras el color cambie de a poco. Un
// pájaro, el sol o una nubecita no cortan: abajo tiene que haber algo de verdad.
export function contornoCielo(L, A, B, w, h) {
  const n = w * h, cielo = new Uint8Array(n), cola = new Int32Array(n);
  let fin = 0;
  const salto = (i, j) => Math.hypot(L[i] - L[j], 1.4 * (A[i] - A[j]), B[i] - B[j]);
  const rugoso = (i) => {
    const x = i % w, y = (i / w) | 0;
    return Math.max(salto(y * w + Math.max(0, x - 1), y * w + Math.min(w - 1, x + 1)), salto(Math.max(0, y - 1) * w + x, Math.min(h - 1, y + 1) * w + x));
  };
  const entra = (i) => { if (!cielo[i] && rugoso(i) < 0.085) { cielo[i] = 1; cola[fin++] = i; } };
  for (let x = 0; x < w; x++) entra(x);
  for (let k = 0; k < fin; k++) {
    const i = cola[k], x = i % w;
    if (x > 0) entra(i - 1);
    if (x < w - 1) entra(i + 1);
    if (i >= w) entra(i - w);
    if (i < n - w) entra(i + w);
  }
  const alto = Math.max(3, Math.round(0.14 * h)), y = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let k = 0, y0 = h;
    for (let j = 0; j < h; j++) {
      if (cielo[j * w + x]) k = 0;
      else if (++k >= alto) { y0 = j - k + 1; break; }
    }
    y[x] = y0 / h;
  }
  return y;
}

export function mapaSaliencia(rgba, w, h) {
  const n = w * h;
  let L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  let brillo = 0, sat = 0, calidez = 0, verde = 0, azul = 0, brillo2 = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = rgba[j] / 255, g = rgba[j + 1] / 255, b = rgba[j + 2] / 255;
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b; A[i] = r - g; B[i] = 0.5 * (r + g) - b;
    brillo += L[i]; brillo2 += L[i] * L[i];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat += mx > 0 ? (mx - mn) / mx : 0;
    calidez += r - b; verde += g - (r + b) / 2; azul += b - (r + g) / 2;
  }
  brillo /= n;
  // Datos de color para sugerir un preset (ver sugerirPreset en presets.js).
  const color0 = { brillo, saturacion: sat / n, calidez: calidez / n, verde: verde / n, azul: azul / n, contraste: Math.sqrt(Math.max(0, brillo2 / n - brillo * brillo)) };
  const cielo = contornoCielo(L, A, B, w, h);
  L = desenfocar(L, w, h); A = desenfocar(A, w, h); B = desenfocar(B, w, h);
  let mL = 0, mA = 0, mB = 0;
  for (let i = 0; i < n; i++) { mL += L[i]; mA += A[i]; mB += B[i]; }
  mL /= n; mA /= n; mB /= n;
  const color = new Float32Array(n), detalle = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      color[i] = Math.hypot(L[i] - mL, 1.4 * (A[i] - mA), B[i] - mB);
      const gx = L[y * w + Math.min(w - 1, x + 1)] - L[y * w + Math.max(0, x - 1)];
      const gy = L[Math.min(h - 1, y + 1) * w + x] - L[Math.max(0, y - 1) * w + x];
      detalle[i] = Math.hypot(gx, gy);
    }
  }
  normalizar(color);
  // Detalle "crudo" (en unidades de brillo): sirve para medir espacio limpio y textura.
  const detalleCrudo = desenfocar(detalle, w, h, 3);
  const det = normalizar(Float32Array.from(detalleCrudo));
  const mapa = new Float32Array(n);
  for (let i = 0; i < n; i++) { const s = 0.65 * color[i] + 0.35 * det[i]; mapa[i] = s * s; }
  const { relieve, confianza } = relieveEnFranjas(L, A, B, w, h);
  const entorno = centroEntorno(L, A, B, w, h);
  const forma = mapaForma(L, A, B, w, h);
  return { mapa: normalizar(mapa), w, h, brillo, luma: L, detalle: detalleCrudo, color: color0, relieve, confianza, entorno, forma, cielo };
}

// Desenfoque de caja separable de radio r: cuesta lo mismo con cualquier
// radio (sumas corridas). Tres pasadas se parecen a una gaussiana. Los bordes
// repiten el último píxel.
export function cajaBorrosa(a, w, h, r, pasadas = 3) {
  let src = Float32Array.from(a), tmp = new Float32Array(a.length);
  const k = 2 * r + 1;
  for (let p = 0; p < pasadas; p++) {
    for (let y = 0; y < h; y++) {
      const f = y * w;
      let s = 0;
      for (let d = -r; d <= r; d++) s += src[f + Math.min(w - 1, Math.max(0, d))];
      for (let x = 0; x < w; x++) {
        tmp[f + x] = s / k;
        s += src[f + Math.min(w - 1, x + r + 1)] - src[f + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += tmp[Math.min(h - 1, Math.max(0, d)) * w + x];
      for (let y = 0; y < h; y++) {
        src[y * w + x] = s / k;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
  return src;
}

// Saliencia centro-entorno: cuánto se aparta cada punto del color de su
// alrededor, no de la media de toda la escena. Con medio cielo y medio pasto
// ninguna de las dos mitades "se despega", y una taza sobre la mesa sí. Dos
// escalas de entorno (chica y mediana) para objetos de distintos tamaños.
// En unidades de color (sin normalizar): sirve para comparar entre escenas.
export function centroEntorno(L, A, B, w, h) {
  const rc = Math.max(1, Math.round(w / 64)), r1 = Math.max(2, Math.round(w / 14)), r2 = Math.max(4, Math.round(w / 7));
  const canales = [L, A, B];
  const c = canales.map((C) => cajaBorrosa(C, w, h, rc, 1));
  const s1 = canales.map((C) => cajaBorrosa(C, w, h, r1));
  const s2 = canales.map((C) => cajaBorrosa(C, w, h, r2));
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) {
    const a = Math.hypot(c[0][i] - s1[0][i], 1.4 * (c[1][i] - s1[1][i]), c[2][i] - s1[2][i]);
    const b = Math.hypot(c[0][i] - s2[0][i], 1.4 * (c[1][i] - s2[1][i]), c[2][i] - s2[2][i]);
    d[i] = 0.5 * (a + b);
  }
  return d;
}

// ---------- Forma entera: qué NO es fondo ----------

// Distancia de "barrera mínima" de cada punto al borde de la imagen: el camino
// hacia el borde que menos cambia de color, y cuánto cambia. El cielo, el mar o
// la mesa llegan al borde sin cambios (0); una flor, un árbol o una silla no, y
// se marcan enteros, no solo su parte más llamativa. Tres pasadas alcanzan.
export function barreraMinima(C, w, h, pasadas = 3) {
  const n = w * h, D = new Float32Array(n).fill(1e9), U = Float32Array.from(C), I = Float32Array.from(C);
  for (let x = 0; x < w; x++) D[x] = D[n - 1 - x] = 0;
  for (let y = 0; y < h; y++) D[y * w] = D[y * w + w - 1] = 0;
  const relajar = (i, j) => {
    const v = C[i], u = U[j] > v ? U[j] : v, l = I[j] < v ? I[j] : v;
    if (u - l < D[i]) { D[i] = u - l; U[i] = u; I[i] = l; }
  };
  for (let p = 0; p < pasadas; p++) {
    if (p % 2 === 0) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; relajar(i, i - 1); relajar(i, i - w); }
    else for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; relajar(i, i + 1); relajar(i, i + w); }
  }
  return D;
}

// Cuánto se aparta cada punto del color de los cuatro bordes. Se descarta el
// borde más distinto: un sujeto que toca un costado no cuenta como fondo.
function distanciaAlBorde(canales, w, h) {
  const k = Math.max(2, Math.round(w * 0.08)), n = w * h, suma = new Float32Array(n), max = new Float32Array(n);
  for (const [x0, y0, x1, y1] of [[0, 0, w, k], [0, h - k, w, h], [0, 0, k, h], [w - k, 0, w, h]]) {
    const est = canales.map((C) => {
      let m = 0, m2 = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = C[y * w + x]; m += v; m2 += v * v; }
      const c = (x1 - x0) * (y1 - y0); m /= c;
      return [m, 1 / (Math.sqrt(Math.max(0, m2 / c - m * m)) + 0.05)];
    });
    for (let i = 0; i < n; i++) {
      let t = 0;
      for (let q = 0; q < 3; q++) { const d = (canales[q][i] - est[q][0]) * est[q][1]; t += d * d; }
      const d = Math.min(4, Math.sqrt(t));
      suma[i] += d; if (d > max[i]) max[i] = d;
    }
  }
  for (let i = 0; i < n; i++) suma[i] = (suma[i] - max[i]) / 12;
  return suma;
}

// Umbral de Otsu para valores 0..1: el que mejor separa figura de fondo.
function otsu(a) {
  const H = new Float64Array(64), n = a.length;
  let sum = 0, nb = 0, sb = 0, mejor = -1, t = 0;
  for (const v of a) H[Math.min(63, Math.floor(v * 64))]++;
  for (let i = 0; i < 64; i++) sum += i * H[i];
  for (let i = 0; i < 63; i++) {
    nb += H[i]; sb += i * H[i];
    if (!nb || nb === n) continue;
    const v = nb * (n - nb) * (sb / nb - (sum - sb) / (n - nb)) ** 2;
    if (v > mejor) { mejor = v; t = (i + 1) / 64; }
  }
  return t;
}

// Mapa de forma (0..1) y su umbral. fuerza: diferencia de color real de lo más
// marcado con el fondo; si es casi cero no hay forma ninguna.
export function mapaForma(L, A, B, w, h) {
  const n = w * h, [dl, da, db] = [L, A, B].map((C) => barreraMinima(C, w, h)), borde = distanciaAlBorde([L, A, B], w, h);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = dl[i] + da[i] + db[i];
  const alto = (a) => Math.max(1e-3, Float32Array.from(a).sort()[Math.floor(n * 0.99)]);
  const fuerza = alto(s), fb = alto(borde), mapa = new Float32Array(n);
  // Con raíz: los pétalos blancos no desaparecen al lado del centro amarillo.
  for (let i = 0; i < n; i++) mapa[i] = 0.5 * Math.sqrt(Math.min(1, s[i] / fuerza)) + 0.5 * Math.min(1, borde[i] / fb);
  return { mapa, w, h, umbral: otsu(mapa), fuerza, A, B };
}

// Manchas del mapa centro-entorno: regiones conexas que se despegan de su
// alrededor. Cada una con su caja (0..1), su contraste medio y si toca el
// borde del campo. Son los candidatos a sujeto cuando el detector no reconoce
// nada (un mate, unas llaves, una roca).
export function manchas(entorno, w, h, { minimo = 0.07 } = {}) {
  let max = 0;
  for (const v of entorno) if (v > max) max = v;
  const umbral = Math.max(minimo, 0.42 * max);
  const visto = new Uint8Array(w * h), lista = [], cola = new Int32Array(w * h);
  for (let i0 = 0; i0 < w * h; i0++) {
    if (visto[i0] || entorno[i0] < umbral) continue;
    let ini = 0, fin = 0, x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0, s = 0, pico = 0;
    cola[fin++] = i0; visto[i0] = 1;
    while (ini < fin) {
      const i = cola[ini++], x = i % w, y = (i - x) / w, v = entorno[i];
      n++; s += v; if (v > pico) pico = v;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (!visto[j] && entorno[j] >= umbral) { visto[j] = 1; cola[fin++] = j; }
      }
    }
    if (n < 3) continue;
    // La caja se agranda una celda: el umbral se queda con el núcleo de la mancha.
    const ax0 = Math.max(0, x0 - 1), ay0 = Math.max(0, y0 - 1), ax1 = Math.min(w - 1, x1 + 1), ay1 = Math.min(h - 1, y1 + 1);
    const caja = { x: ax0 / w, y: ay0 / h, w: (ax1 + 1 - ax0) / w, h: (ay1 + 1 - ay0) / h };
    const bordes = (x0 === 0) + (y0 === 0) + (x1 === w - 1) + (y1 === h - 1);
    lista.push({ caja, contraste: s / n, pico, celdas: n, llenado: n / ((x1 + 1 - x0) * (y1 + 1 - y0)), bordes });
  }
  return lista;
}

const mediana = (a) => { const s = Float32Array.from(a).sort(); return s[s.length >> 1]; };

// Lo que "sobresale de su franja": cuánto se aparta cada punto del color
// típico (mediana) de su fila. Un paisaje se arma en franjas horizontales
// (cielo, mar, pasto): ni las franjas ni el horizonte sobresalen, y un faro,
// un árbol, el sol o un barco sí. El mapa global de arriba se normaliza contra
// su propio máximo, así que en una escena vacía igual "encuentra" algo; este
// no se normaliza y sirve como medida absoluta de si hay un sujeto.
// Devuelve el mapa (en unidades de color) y la confianza de que haya sujeto (0..1).
export function relieveEnFranjas(L, A, B, w, h) {
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fila = (C) => mediana(C.subarray(y * w, y * w + w));
    const mL = fila(L), mA = fila(A), mB = fila(B);
    for (let x = 0; x < w; x++) { const i = y * w + x; d[i] = Math.hypot(L[i] - mL, 1.4 * (A[i] - mA), B[i] - mB); }
  }
  const relieve = desenfocar(d, w, h, 1);
  // Media de los 6 puntos más altos: alcanza con una manchita (un barco lejos),
  // pero no con un píxel suelto de ruido.
  const top = Float32Array.from(relieve).sort().subarray(Math.max(0, relieve.length - 6));
  const pico = top.reduce((s, v) => s + v, 0) / (top.length || 1);
  return { relieve, confianza: limitar((pico - 0.1) / 0.15) };
}

// Suma los objetos detectados al mapa (lo que el modelo reconoce pesa más).
export function reforzarConObjetos(sal, objetos) {
  const { mapa, w, h } = sal;
  for (const o of objetos) {
    const imp = Math.min(1, o.score) * (PESO_CLASE[o.categoria] || 1);
    const x0 = Math.max(0, Math.floor(o.x * w)), x1 = Math.min(w, Math.ceil((o.x + o.w) * w));
    const y0 = Math.max(0, Math.floor(o.y * h)), y1 = Math.min(h, Math.ceil((o.y + o.h) * h));
    const cx = (o.x + o.w / 2) * w, cy = (o.y + o.h / 2) * h, rx = (o.w * w) / 2, ry = (o.h * h) / 2;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
        if (d < 1) mapa[y * w + x] += 0.6 * imp * (1 - d * 0.5);
      }
    }
  }
  normalizar(mapa);
  return sal;
}

// Imagen integral para sumar rectángulos de un mapa en O(1).
// Cuántas líneas rectas largas hay, paradas y acostadas: ventanas, cornisas,
// columnas y esquinas las tienen; un cerro, un árbol o una flor, casi no.
export function lineasRectas(L, w, h, cielo = null) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (cielo && y / h < cielo[x] - 0.02) continue;
    const i = y * w + x;
    gx[i] = L[i + 1] - L[i - 1] + 0.5 * (L[i + 1 - w] - L[i - 1 - w] + L[i + 1 + w] - L[i - 1 + w]);
    gy[i] = L[i + w] - L[i - w] + 0.5 * (L[i + w - 1] - L[i - w - 1] + L[i + w + 1] - L[i - w + 1]);
  }
  const largo = Math.round(0.11 * Math.max(w, h)), mapa = new Float32Array(w * h);
  // Sigue el borde celda a celda; puede correrse una de costado cada cuatro,
  // siempre para el mismo lado (una pared en perspectiva, no una curva).
  const contar = (g, o, P, Q, dp, dq) => {
    const usado = new Uint8Array(w * h);
    const sigue = (p, q, s) => {
      if (p < 1 || p >= P - 1 || q >= Q - 1) return false;
      const i = p * dp + q * dq;
      return !usado[i] && g[i] * s > 0.1 && Math.abs(o[i]) < 0.45 * Math.abs(g[i]);
    };
    let n = 0;
    for (let p = 1; p < P - 1; p++) for (let q = 1; q < Q - 1; q++) {
      const s = Math.sign(g[p * dp + q * dq]);
      if (!s || !sigue(p, q, s)) continue;
      const tramo = [p * dp + q * dq];
      let a = p, b = q, lado = 0, rectas = 3;
      for (;;) {
        if (sigue(a, b + 1, s)) rectas++;
        else if (rectas >= 3 && lado >= 0 && sigue(a + 1, b + 1, s)) { a++; lado = 1; rectas = 0; }
        else if (rectas >= 3 && lado <= 0 && sigue(a - 1, b + 1, s)) { a--; lado = -1; rectas = 0; }
        else break;
        tramo.push(a * dp + ++b * dq);
      }
      if (tramo.length >= largo) { n++; for (const i of tramo) usado[i] = mapa[i] = 1; }
    }
    return n;
  };
  return { paradas: contar(gx, gy, w, h, 1, w), acostadas: contar(gy, gx, h, w, w, 1), mapa };
}

export function integral({ mapa, w, h }) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let fila = 0;
    for (let x = 0; x < w; x++) {
      fila += mapa[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + fila;
    }
  }
  return { I, w, h, total: I[(w + 1) * (h + 1) - 1] };
}

// Suma del mapa en un rectángulo normalizado (con interpolación en los bordes).
export function sumaRect(int, x0, y0, x1, y1) {
  const { I, w, h } = int;
  const val = (x, y) => {
    x = Math.max(0, Math.min(w, x * w)); y = Math.max(0, Math.min(h, y * h));
    const xi = Math.min(w - 1, Math.floor(x)), yi = Math.min(h - 1, Math.floor(y));
    const fx = x - xi, fy = y - yi, W = w + 1;
    const a = I[yi * W + xi], b = I[yi * W + xi + 1], c = I[(yi + 1) * W + xi], d = I[(yi + 1) * W + xi + 1];
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  };
  return Math.max(0, val(x1, y1) - val(x0, y1) - val(x1, y0) + val(x0, y0));
}

// ---------- Horizonte / línea principal ----------

// Busca una línea casi horizontal y larga (mar, mesa, borde de una pared).
// Devuelve { angulo (grados, + = baja hacia la derecha), y (altura en el centro),
// pendiente (en coordenadas normalizadas), cobertura (0..1 del ancho) } o null.
export function detectarHorizonte(rgba, w, h) {
  const n = w * h, L = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  const G = desenfocar(L, w, h, 1);
  const mag = new Float32Array(n), horiz = new Uint8Array(n);
  let maxMag = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = G[i - w + 1] + 2 * G[i + 1] + G[i + w + 1] - G[i - w - 1] - 2 * G[i - 1] - G[i + w - 1];
      const gy = G[i + w - 1] + 2 * G[i + w] + G[i + w + 1] - G[i - w - 1] - 2 * G[i - w] - G[i - w + 1];
      mag[i] = Math.hypot(gx, gy);
      horiz[i] = Math.abs(gy) > 2 * Math.abs(gx) ? 1 : 0;
      if (mag[i] > maxMag) maxMag = mag[i];
    }
  }
  if (maxMag < 20) return null; // escena casi plana
  const umbral = Math.max(0.2 * maxMag, 18);
  const ANG = 20, nA = ANG * 2 + 1;
  const acc = new Float32Array(nA * h);
  const tans = Array.from({ length: nA }, (_, k) => Math.tan(((k - ANG) * Math.PI) / 180));
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!horiz[i] || mag[i] < umbral) continue;
      for (let k = 0; k < nA; k++) {
        const yc = Math.round(y - tans[k] * (x - w / 2));
        if (yc >= 0 && yc < h) acc[k * h + yc] += 1;
      }
    }
  }
  let mejor = -1, kM = 0, yM = 0;
  for (let k = 0; k < nA; k++) for (let y = 0; y < h; y++) if (acc[k * h + y] > mejor) { mejor = acc[k * h + y]; kM = k; yM = y; }
  // Cobertura: en cuántas columnas hay un borde fuerte sobre la línea.
  let cols = 0;
  for (let x = 1; x < w - 1; x++) {
    const yl = Math.round(yM + tans[kM] * (x - w / 2));
    let ok = false;
    for (let dy = -1; dy <= 1 && !ok; dy++) {
      const yy = yl + dy;
      if (yy > 0 && yy < h - 1) { const i = yy * w + x; ok = horiz[i] && mag[i] >= umbral; }
    }
    if (ok) cols++;
  }
  const cobertura = cols / (w - 2);
  if (cobertura < 0.5) return null;
  // Ajuste fino por mínimos cuadrados con los bordes cercanos a la línea
  // (la votación solo da el ángulo con 1° de resolución y empata en bordes gruesos).
  let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let x = 1; x < w - 1; x++) {
    const yl = yM + tans[kM] * (x - w / 2);
    for (let yy = Math.max(1, Math.floor(yl) - 2); yy <= Math.min(h - 2, Math.ceil(yl) + 2); yy++) {
      const i = yy * w + x;
      if (!horiz[i] || mag[i] < umbral) continue;
      const p = mag[i], X = x - w / 2;
      sw += p; sx += p * X; sy += p * yy; sxx += p * X * X; sxy += p * X * yy;
    }
  }
  const den = sw * sxx - sx * sx;
  const b = Math.abs(den) > 1e-9 ? (sw * sxy - sx * sy) / den : tans[kM];
  const a = (sy - b * sx) / sw;
  return { angulo: (Math.atan(b) * 180) / Math.PI, y: (a + 0.5) / h, pendiente: (b * w) / h, cobertura };
}

// ---------- Búsqueda del mejor encuadre ----------

const area = (r) => Math.max(0, r.w) * Math.max(0, r.h);
function interseccion(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}
export const iou = (a, b) => { const i = area(interseccion(a, b)); return i / (area(a) + area(b) - i || 1); };
const gauss = (d, s) => Math.exp(-(d * d) / (2 * s * s));

// Muebles y fondos: pueden estar en la foto, pero casi nunca son "el sujeto".
export const FONDOS = new Set(['dining table', 'chair', 'couch', 'bed', 'bench', 'refrigerator', 'oven', 'sink', 'toilet', 'tv']);
// Cosas de adentro: si el detector ve alguna (aunque dude), es un interior.
const INTERIOR = new Set(['chair', 'couch', 'bed', 'dining table', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave',
  'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'cup', 'bottle', 'wine glass', 'bowl', 'potted plant', 'backpack', 'handbag', 'scissors']);
// Toca el borde del campo: lo más probable es que siga afuera (cortado).
const tocaBorde = (o, m = 0.012) => o.x < m || o.y < m || o.x + o.w > 1 - m || o.y + o.h > 1 - m;

// Valor medio de un mapa (por su integral) adentro de una caja.
const mediaEn = (int, fig, r) => { const a = area(r) * fig.w * fig.h; return a > 1e-6 ? sumaRect(int, r.x, r.y, r.x + r.w, r.y + r.h) / a : 0; };
// Lo más alto del mapa de figura adentro de una caja (0 si no hay mapa).
function picoEn(fig, r) {
  if (!fig) return 0;
  let m = 0;
  const x0 = Math.max(0, Math.floor(r.x * fig.w)), x1 = Math.min(fig.w, Math.ceil((r.x + r.w) * fig.w));
  const y0 = Math.max(0, Math.floor(r.y * fig.h)), y1 = Math.min(fig.h, Math.ceil((r.y + r.h) * fig.h));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m = Math.max(m, fig.mapa[y * fig.w + x]);
  return m;
}
// Más clara y más texturada que su alrededor: una ventana, una pantalla o
// una lámpara, no un objeto (el sol es claro pero liso).
function pareceVentana(fig, r) {
  // Algo chico (una taza blanca) también es más claro y con bordes adentro: no cuenta.
  if (!fig || !fig.intLuma || !fig.intDet || area(r) < 0.015) return false;
  const claro = mediaEn(fig.intLuma, fig, r) - anillo(fig.intLuma, fig, r);
  const textura = mediaEn(fig.intDet, fig, r) / Math.max(1e-4, anillo(fig.intDet, fig, r));
  return claro > 0.08 && textura > 1.1;
}

// Anillo alrededor de una caja (del ancho de la mitad de su lado mayor).
function anillo(int, fig, r) {
  const e = 0.5 * Math.max(r.w, r.h) + 0.02;
  const R = { x: Math.max(0, r.x - e), y: Math.max(0, r.y - e) };
  R.w = Math.min(1, r.x + r.w + e) - R.x; R.h = Math.min(1, r.y + r.h + e) - R.y;
  const a = (area(R) - area(r)) * fig.w * fig.h;
  return a > 1e-6 ? (sumaRect(int, R.x, R.y, R.x + R.w, R.y + R.h) - sumaRect(int, r.x, r.y, r.x + r.w, r.y + r.h)) / a : 0;
}

// Objetos detectados que cuentan para el encuadre, el más importante primero.
// imp = cuánto "manda" en la foto: confianza, tamaño y clase. Se baja a lo que
// es fondo (mesa, silla, sillón) y a lo que toca el borde (una persona cortada
// al costado no es el sujeto; meterla entera tampoco se puede).
function prepararObjetos(objetos, fig = null, interior = false) {
  const lista = objetos
    // Una "cara" floja en un cuerpo dudoso es una estatua, un tronco o una mano.
    .map((o) => (o.cara && o.score < 0.5 && o.cara.score < 0.75 ? { ...o, cara: undefined } : o))
    // En paisajes el detector inventa bastante (un velero "avión", una montaña
    // entera "avión", una flor "torta"): a lo que no es un ser vivo se le
    // exige más confianza y que no ocupe media foto (eso es fondo, no sujeto).
    // Una detección floja (0,3 a 0,55) de algo chico vale si además se despega
    // de su alrededor: el detector dice "hay una cosa acá" aunque dude qué es.
    .filter((o) => {
      if (area(o) <= 0.002) return false;
      if (o.cara) return true;
      if (VIVIENTES.has(o.categoria)) return o.score >= 0.35;
      if (o.score >= 0.7) return true; // de cerca llena la foto, y es el tema
      if (vehiculoCerca(o) || (LLENAN.has(o.categoria) && o.score >= 0.5)) return true;
      if (o.score >= 0.55) return area(o) <= 0.4;
      return o.score >= 0.3 && area(o) <= 0.15 && !FONDOS.has(o.categoria) && fig && picoEn(fig, o) >= 0.35 * fig.pico;
    })
    .map((o) => {
      const vivo = VIVIENTES.has(o.categoria);
      // Clase: los seres vivos mandan, salvo con poca confianza (una silla "persona").
      let peso = PESO_CLASE[o.categoria] || 1;
      // EfficientDet-Lite0 ve "personas" en sillas, mochilas y abrigos: con
      // poca confianza un ser vivo no manda (pero igual no se lo corta).
      // Si llena la foto es otra cosa: alguien de cerca, que se ve sin cuerpo.
      if (vivo && o.score < 0.5 && area(o) < 0.2) peso = Math.min(peso, 0.45);
      if (FONDOS.has(o.categoria)) peso = Math.min(peso, 0.4);
      // Cortado en el borde (una persona de fondo al costado): no manda.
      if (tocaBorde(o) && area(o) < 0.25 && !o.cara) peso = Math.min(peso, 1) * 0.3;
      if (o.score < 0.55 && !vivo && interior && pareceVentana(fig, o)) peso *= 0.55;
      // El tamaño pesa poco (raíz cúbica larga): una taza sobre la mesa
      // también puede ser el sujeto, aunque al lado haya algo más grande.
      // Con la cara a la vista es una persona, aunque el detector dude del cuerpo.
      const score = o.cara ? Math.max(o.score, 0.65) : o.score;
      if (o.cara) peso = Math.max(peso, PESO_CLASE.person || 1);
      return { ...o, score, vivo, imp: score * area(o) ** 0.3 * peso };
    })
    .sort((a, b) => b.imp - a.imp);
  // Gente chiquita atrás o adentro de un auto que llena la foto: el tema es el auto.
  const auto = lista.find(vehiculoCerca);
  if (auto) {
    for (const o of lista) if (o.categoria === 'person' && area(o) < 0.15 * area(auto)) o.imp = Math.min(o.imp, 0.5 * auto.imp);
    lista.sort((a, b) => b.imp - a.imp);
  }
  const max = lista.length ? lista[0].imp : 0;
  return lista.filter((o) => o.imp >= 0.15 * max);
}

// Mapa de "figura": lo que se despega de su alrededor (centro-entorno) y a la
// vez de su franja (relieveEnFranjas). Las ventanas de una pared, el cielo o
// el pasto forman franjas y no cuentan; una taza, un árbol o el sol, sí.
export function mapaFigura(sal) {
  if (!sal.entorno || !sal.relieve) return null;
  const { w, h } = sal, mapa = new Float32Array(w * h);
  let pico = 0;
  for (let i = 0; i < mapa.length; i++) { mapa[i] = Math.sqrt(sal.entorno[i] * sal.relieve[i]); if (mapa[i] > pico) pico = mapa[i]; }
  return {
    mapa, w, h, pico, int: integral({ mapa, w, h }),
    intLuma: sal.luma ? integral({ mapa: sal.luma, w, h }) : null, intDet: sal.detalle ? integral({ mapa: sal.detalle, w, h }) : null,
  };
}

// Candidatos a sujeto sacados de la imagen (sin el detector): manchas
// compactas del mapa de figura. Se descartan las que tocan el borde (cortadas),
// las muy alargadas (bordes de mesas, el horizonte) y las que ocupan media foto.
export function sujetosPorFigura(fig, { interior = false } = {}) {
  if (!fig || fig.pico < 0.1) return [];
  const escala = (fig.w / 64) ** 2;
  return manchas(fig.mapa, fig.w, fig.h)
    .filter((m) => m.celdas >= 3 * escala && area(m.caja) <= 0.3)
    .map((m) => {
      const { caja } = m, alargada = Math.max(caja.w / caja.h, (caja.h / caja.w) * 0.75);
      let k = 1;
      if (m.bordes) k *= 0.3;
      if (alargada > 3) k *= 0.4;
      if (m.llenado < 0.35) k *= 0.6;
      if (interior && pareceVentana(fig, caja)) k *= 0.55;
      // Un poquito de preferencia por lo que no está pegado al borde.
      const cx = caja.x + caja.w / 2, cy = caja.y + caja.h / 2;
      k *= 0.85 + 0.15 * gauss(Math.hypot(cx - 0.5, cy - 0.55), 0.35);
      return { ...caja, mancha: true, vivo: false, score: null, contraste: m.contraste, imp: 0.5 * (m.contraste / fig.pico) * area(caja) ** 0.3 * k };
    })
    .sort((a, b) => b.imp - a.imp);
}

// La masa de la foto: la caja que junta casi todo lo que no es fondo (mapa de
// forma más lo que el detector cree ver, aunque dude), y su centro. En una
// flor, una silla o un árbol es la cosa entera; en un paisaje ancho abarca
// casi todo, y entonces no hay nada que cerrar.
export function masaDe(sal, objetos = [], horizonte = null) {
  const f = sal.forma;
  if (!f || f.fuerza < 0.06) return null;
  const { w, h } = f, E = new Float32Array(w * h);
  // Las franjas parejas (el resplandor del atardecer, el pasto) cuentan poco.
  for (let i = 0; i < E.length; i++) E[i] = Math.max(0, f.mapa[i] - f.umbral) * (sal.relieve ? 0.2 + 0.8 * limitar(sal.relieve[i] / 0.07) : 1);
  // Las nubes blancas o grises tampoco: acompañan, no son el tema.
  const hasta = horizonte ? Math.floor(limitar(horizonte.y - 0.03) * h) * w : 0;
  let azul = 0;
  for (let i = 0; i < hasta; i++) if (f.B[i] < -0.07 && f.A[i] < 0.02) azul++;
  // Solo con cielo azul a la vista: una pared clara no es una nube.
  if (azul > 0.35 * hasta) {
    for (let i = 0; i < hasta; i++) if (sal.luma[i] > 0.55 && Math.abs(f.A[i]) + Math.abs(f.B[i]) < 0.12) E[i] *= 0.35;
  }
  const visto = new Float32Array(w * h); // varias cajas sobre lo mismo cuentan una vez
  for (const o of objetos) {
    if (o.score < 0.35 || area(o) < 0.003 || area(o) > 0.5 || FONDOS.has(o.categoria)) continue;
    const cx = (o.x + o.w / 2) * w, cy = (o.y + o.h / 2) * h, rx = (o.w * w) / 2, ry = (o.h * h) / 2;
    for (let y = Math.max(0, Math.floor(o.y * h)); y < Math.min(h, Math.ceil((o.y + o.h) * h)); y++) {
      for (let x = Math.max(0, Math.floor(o.x * w)); x < Math.min(w, Math.ceil((o.x + o.w) * w)); x++) {
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1) visto[y * w + x] = Math.max(visto[y * w + x], 0.4 * o.score);
      }
    }
  }
  for (let i = 0; i < E.length; i++) E[i] += visto[i];
  const mx = new Float64Array(w), my = new Float64Array(h);
  let t = 0, sx = 0, sy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = E[y * w + x]; mx[x] += v; my[y] += v; t += v; sx += v * (x + 0.5); sy += v * (y + 0.5); }
  if (t < 1e-3) return null;
  // Se dejan afuera las puntas con poco: una nube suelta no agranda el sujeto.
  const corte = (m, p) => { let s = 0; for (let i = 0; i < m.length; i++) { if (s + m[i] >= p * t) return i + (p * t - s) / m[i]; s += m[i]; } return m.length; };
  const cajaDe = (p) => { const x = corte(mx, p) / w, y = corte(my, p) / h; return { x, y, w: corte(mx, 1 - p) / w - x, h: corte(my, 1 - p) / h - y }; };
  let caja = cajaDe(0.04), entera = false;
  // Algo que el detector ve (aunque dude) y que contiene la masa: la masa es
  // una parte (el centro de la flor, la nariz del peluche) y la cosa, la caja entera.
  for (const o of objetos) {
    if (o.score < 0.35 || area(o) < 1.15 * area(caja) || area(o) > 12 * area(caja) || area(interseccion(o, caja)) < 0.75 * area(caja)) continue;
    const ux = Math.min(o.x, caja.x), uy = Math.min(o.y, caja.y);
    caja = { x: ux, y: uy, w: Math.max(o.x + o.w, caja.x + caja.w) - ux, h: Math.max(o.y + o.h, caja.y + caja.h) - uy };
    entera = true;
    break;
  }
  const a0 = Math.max(0, caja.x), b0 = Math.max(0, caja.y);
  caja = { x: a0, y: b0, w: Math.min(1, caja.x + caja.w) - a0, h: Math.min(1, caja.y + caja.h) - b0 };
  let n = 0;
  for (let y = Math.floor(caja.y * h); y < (caja.y + caja.h) * h && y < h; y++) for (let x = Math.floor(caja.x * w); x < (caja.x + caja.w) * w && x < w; x++) if (E[y * w + x] > 0) n++;
  // Con las puntas finas (la aguja de una torre, un tallo), si no agrandan mucho la caja.
  const a = cajaDe(0.01), amplia = area(a) < 1.6 * area(caja) ? a : null;
  return { ...caja, entera, amplia, punto: [sx / t / w, sy / t / h], llenado: n / (area(caja) * w * h), energia: { mapa: E, w, h } };
}

// Sujeto cuando no se reconoce ningún objeto: el "centro de masa" de lo llamativo.
// Solo cuenta lo que supera el 45% del máximo: los bordes largos (horizonte,
// paredes) no deben inflar la caja del sujeto.
function sujetoPorSaliencia(sal) {
  const { mapa, w, h } = sal;
  const UMBRAL = 0.45;
  const peso = (v) => Math.max(0, v - UMBRAL);
  let s = 0, sx = 0, sy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = peso(mapa[y * w + x]); s += v; sx += v * (x + 0.5); sy += v * (y + 0.5); }
  if (s <= 1e-6) return null;
  const cx = sx / s, cy = sy / s;
  let vx = 0, vy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = peso(mapa[y * w + x]); vx += v * (x + 0.5 - cx) ** 2; vy += v * (y + 0.5 - cy) ** 2; }
  const dx = (1.5 * Math.sqrt(vx / s)) / w, dy = (1.5 * Math.sqrt(vy / s)) / h;
  const caja = { x: Math.max(0, cx / w - dx), y: Math.max(0, cy / h - dy), w: 0, h: 0 };
  caja.w = Math.min(1, cx / w + dx) - caja.x; caja.h = Math.min(1, cy / h + dy) - caja.y;
  return { caja, punto: [cx / w, cy / h], vivo: false };
}

// Puntos fuertes de la composición: [u, v, peso].
const PUNTOS_OBJETO = [[1 / 3, 1 / 3, 1], [2 / 3, 1 / 3, 1], [1 / 3, 2 / 3, 1], [2 / 3, 2 / 3, 1], [0.5, 0.5, 0.95]];
// Retrato: los ojos sobre la línea del tercio de arriba (centrado o a un costado).
const PUNTOS_PERSONA = [[0.5, 1 / 3, 1], [1 / 3, 1 / 3, 0.97], [2 / 3, 1 / 3, 0.97]];
const PUNTOS_VIVO = [[1 / 3, 1 / 3, 1], [2 / 3, 1 / 3, 1], [0.5, 1 / 3, 0.97], [0.5, 0.45, 0.85]];
const PUNTOS_TERCIOS = [[1 / 3, 1 / 3, 1], [2 / 3, 1 / 3, 1], [1 / 3, 2 / 3, 1], [2 / 3, 2 / 3, 1]];
const PUNTOS_LLENO = [[0.5, 0.5, 1]];
const PUNTOS_CENTRO = [[0.5, 0.5, 1], [0.5, 1 / 3, 0.95], [0.5, 2 / 3, 0.9]];

const CAMPO = { x: 0, y: 0, w: 1, h: 1 };
const PESOS = { sujeto: 2.5, cortes: 2.5, tamano: 2, ubicacion: 2.5, bordes: 1.2, horizonte: 1, zoom: 1.5, aire: 1.2, punta: 3 };
// Debajo de esta confianza (ver relieveEnFranjas) no hay sujeto: no se inventa uno.
export const CONFIANZA_MINIMA = 0.15;
export const ZOOMS = [1, 1.12, 1.25, 1.37, 1.5, 1.75, 2, 2.25, 2.5, 3];
export const ZOOM_PAISAJE = 2.5;

// Estilos de encuadre. Cada uno cambia qué se premia:
//   q: fracción de la foto que debería ocupar el sujeto.
//   horizonte: dónde debería caer la línea del horizonte (fracción de la altura).
//   pesos: importancia de cada criterio (se suman a PESOS).
//   extra: criterio propio del estilo (limpieza, simetría o textura).
export const ESTILOS = {
  recomendado: { nombre: 'Recomendado', q: [0.06, 0.5], horizonte: [1 / 3, 2 / 3], pesos: {} },
  cielo: { nombre: 'Más cielo', requiere: 'horizonte', q: [0.02, 0.45], horizonte: [2 / 3], pesos: { horizonte: 4 } },
  tierra: { nombre: 'Más tierra', requiere: 'horizonte', q: [0.02, 0.45], horizonte: [1 / 3], pesos: { horizonte: 4 } },
  minimalista: { nombre: 'Minimalista', q: [0.003, 0.1], horizonte: [1 / 3, 2 / 3], puntos: PUNTOS_TERCIOS, extra: 'limpieza',
    pesos: { limpieza: 4, ubicacion: 3.5, tamano: 2.5, bordes: 2 } },
  simetrico: { nombre: 'Simétrico', q: [0.05, 0.6], horizonte: [1 / 3, 0.5, 2 / 3], puntos: PUNTOS_CENTRO, extra: 'simetria', centrado: true,
    pesos: { simetria: 5 } },
  // Solo con una cara a la vista: cabeza y hombros.
  primerplano: { nombre: 'Primer plano', persona: true, q: [0.05, 1], pesos: {} },
  detalle: { nombre: 'Detalle', q: [0.25, 0.95], zoomMin: 2, extra: 'textura', pesos: { textura: 3, tamano: 1, bordes: 0.6, zoom: 0.4 } },
};

// Reconocido de verdad: seguro (más si es chiquito), que no sea un mueble del fondo ni algo cortado
// en un borde.
// Una persona que llena la foto se detecta con menos confianza (le falta cuerpo), pero es el tema.
const personaCerca = (o) => o.categoria === 'person' && o.score >= 0.4 && area(o) >= 0.2;
// Un vehículo que ocupa buena parte de la foto es el tema aunque el detector
// dude entre auto y camioneta.
// ("Avión" y "barco" los inventa más: ahí se le pide más confianza.)
const VEHICULOS = { car: 0.45, truck: 0.45, bus: 0.45, train: 0.45, motorcycle: 0.45, airplane: 0.62, boat: 0.62 };
const vehiculoCerca = (o) => o.score >= (VEHICULOS[o.categoria] || 2) && area(o) >= 0.3;
const esFirme = (o) => personaCerca(o) || vehiculoCerca(o) || o.score >= (area(o) < 0.015 ? 0.65 : o.vivo ? 0.5 : 0.55) && !FONDOS.has(o.categoria) && !(tocaBorde(o) && area(o) < 0.2);
// Masa repartida por casi todo el cuadro y con huecos: una habitación, no una cosa.
const desparramada = (m) => !m.entera && (m.llenado < 0.45 || (m.w > 0.7 && m.h > 0.55 && m.llenado < 0.55));
// Una detección no muy segura que es un pedazo de algo más grande y compacto
// (dos lápices de un vaso lleno, "cepillo").
const esParte = (o, m, energia) => !!m && !o.vivo && o.score < 0.65 && m.llenado > 0.65 && m.w < 0.85
  && area(o) < 0.5 * area(m) && area(interseccion(o, m)) > 0.4 * area(o)
  && sumaRect(energia, o.x, o.y, o.x + o.w, o.y + o.h) < 0.6 * energia.total;

// Lo que suele verse chico en medio de un paisaje, y ahí el paisaje cuenta.
const LEJANOS = new Set(['boat', 'airplane', 'kite', 'car', 'bus', 'truck', 'train', 'surfboard', 'skis', 'snowboard']);

// Lo que de cerca suele llenar la foto y el detector no confunde con un fondo.
const LLENAN = new Set(['car', 'truck', 'bus', 'train', 'motorcycle', 'bicycle', 'cup', 'bowl']);

// Todo lo que la búsqueda necesita, calculado una vez por cuadro.
// anchoCampo: ancho del campo en píxeles de la cámara (para saber cuánta
// definición se pierde con el zoom); sin él se supone una cámara de celular.
export function prepararDatos({ sal, objetos = [], horizonte = null, anchoCampo = 1500, zoomMax = 3, tele = 0 }) {
  // Un reloj sin nada más de adentro es el de una torre: ni es un interior ni
  // es el tema, es un pedazo del edificio.
  if (!objetos.some((o) => o.score >= 0.3 && o.categoria !== 'clock' && INTERIOR.has(o.categoria))) objetos = objetos.filter((o) => o.categoria !== 'clock' || area(o) > 0.05);
  const fig = mapaFigura(sal);
  // Interior: algo de adentro con confianza, o dos cosas aunque sean dudosas
  // (una sola detección floja de "reloj" en un faro no alcanza).
  const deAdentro = objetos.filter((o) => o.score >= 0.3 && INTERIOR.has(o.categoria));
  const interior = deAdentro.some((o) => o.score >= 0.45) || deAdentro.length >= 2;
  const detectados = prepararObjetos(objetos, fig, interior);
  const confianza = sal.confianza ?? 1;
  // Candidatos: lo que reconoce el detector y las manchas que se despegan
  // del fondo (que no sean algo ya detectado). Lo reconocido pesa un poco
  // más: el detector dice qué es, la mancha solo que llama la atención.
  let objs = detectados;
  const masa = confianza >= CONFIANZA_MINIMA ? masaDe(sal, objetos, horizonte) : null;
  // Con algo reconocido de verdad, manda eso. Si no, la masa de la foto (la
  // cosa entera), salvo adentro cuando la masa es toda la habitación: ahí se
  // busca una cosa suelta.
  const energia = masa ? integral(masa.energia) : null;
  const reconocido = detectados.some((o) => (esFirme(o) || (interior && !o.vivo && !FONDOS.has(o.categoria) && o.score >= 0.4 && !tocaBorde(o))) && !esParte(o, masa, energia));
  if (!reconocido && masa && !(interior && desparramada(masa))) {
    objs = [{ x: masa.x, y: masa.y, w: masa.w, h: masa.h, punto: masa.punto, amplia: masa.amplia, masa: true, mancha: true, vivo: false, score: null, imp: 1 }];
  } else if (confianza >= CONFIANZA_MINIMA) {
    const manchas = sujetosPorFigura(fig, { interior }).filter((m) => !detectados.some((o) => area(interseccion(o, m)) > 0.5 * area(m)));
    const todos = [...detectados.map((o) => ({ ...o, imp: 1.3 * o.imp })), ...manchas].sort((a, b) => b.imp - a.imp);
    const max = todos.length ? todos[0].imp : 0;
    objs = todos.filter((o) => !o.mancha || o.imp >= 0.3 * max).slice(0, 10);
  }
  const datos = {
    int: integral(sal), intDet: integral({ mapa: sal.detalle, w: sal.w, h: sal.h }),
    luma: sal.luma, w: sal.w, h: sal.h, objetos: objs, anchoCampo, zoomMax, tele,
    interior, energia, cielo: sal.cielo, punta: null,
    sujetoSal: objs.length || confianza < CONFIANZA_MINIMA ? null : sujetoPorSaliencia(sal), horizonte,
    confianza: detectados.length ? 1 : confianza,
  };
  if (objs.length && objs[0].masa && !interior) {
    const l = lineasRectas(sal.luma, sal.w, sal.h, sal.cielo);
    const todas = l.paradas + l.acostadas;
    // Las paradas mandan: el agua, los surcos y las capas de un cerro son casi todas acostadas.
    datos.edificio = l.paradas >= 20 || (l.paradas >= 13 && todas >= 25) || (l.paradas >= 5 && todas >= 42);
    // La fachada está donde están las líneas, aunque una parte quede en sombra.
    if (datos.edificio) datos.fachada = integral({ mapa: l.mapa, w: sal.w, h: sal.h });
    const m = objs[0], p = datos.punta = puntaDe(sal.cielo, m);
    // La punta es fina y la masa no la ve: una torre llega hasta ella.
    if (p && p.torre && p.y < m.y) {
      const sube = m.y - p.y, a = m.amplia;
      objs[0] = { ...m, y: p.y, h: m.h + sube, punto: m.punto && [m.punto[0], m.punto[1] - sube / 2], amplia: a && a.y > p.y ? { ...a, y: p.y, h: a.y + a.h - p.y } : a };
    }
  }
  datos.tipo = tipoEscena(datos);
  return datos;
}

// Qué clase de foto es, para encuadrarla distinto:
//   persona: alguien detectado con confianza y de un tamaño de retrato (una
//     figura chiquita en un paisaje grande sigue siendo paisaje).
//   objeto: una cosa concreta (detectada o una mancha compacta), sobre todo adentro.
//   paisaje: horizonte y nada de adentro, o nada concreto.
// La punta de lo que se recorta contra el cielo, dentro de la masa principal:
// { x, y, torre }. `torre`: angosta y alta (una torre, una cúpula, un árbol), no
// un cerro. null si no hay cielo arriba o lo que asoma está lejos de la masa.
export function puntaDe(cielo, masa) {
  if (!cielo || !masa) return null;
  const n = cielo.length, a = masa.amplia || masa;
  const desde = Math.max(0, Math.floor(a.x * n)), hasta = Math.min(n - 1, Math.ceil((a.x + a.w) * n) - 1);
  let k = -1;
  for (let i = desde; i <= hasta; i++) if (k < 0 || cielo[i] < cielo[k]) k = i;
  if (k < 0 || cielo[k] < a.y - 0.2 || cielo[k] > a.y + 0.5 * a.h) return null;
  let i0 = k, i1 = k;
  while (i0 > 0 && cielo[i0 - 1] < cielo[k] + 0.12) i0--;
  while (i1 < n - 1 && cielo[i1 + 1] < cielo[k] + 0.12) i1++;
  // (con cielo a los dos lados: una ladera que sube hasta el borde no es una torre).
  const torre = (i1 - i0 + 1) / n <= 0.36 && i0 > 0 && i1 < n - 1;
  // Pegada al borde de arriba solo cuenta si es una torre: si no, no hay cielo.
  return cielo[k] < 0.012 && !torre ? null : { x: (k + 0.5) / n, y: cielo[k], torre, base: a.y + a.h };
}

export function tipoEscena(datos) {
  const p = datos.objetos[0];
  if (p && p.cara && (p.cara.h >= 0.06 || p.h >= 0.3)) return 'persona';
  if (p && p.categoria === 'person' && p.score >= 0.5 && (p.h >= 0.3 || area(p) >= 0.05)) return 'persona';
  // De cerca el detector duda más (le falta cuerpo), pero una caja así de grande no es fondo.
  if (p && p.categoria === 'person' && p.score >= 0.4 && area(p) >= 0.2) return 'persona';
  if (!p) return 'paisaje';
  // Algo reconocido que llena la foto es el tema, aunque atrás haya un horizonte (o parezca).
  if (p.categoria && p.score >= 0.5 && area(p) >= 0.2) return 'objeto';
  // Un animal de cerca, una torta o un florero también, con horizonte o sin él.
  if (p.categoria && p.categoria !== 'person' && esFirme(p) && area(p) >= (p.vivo || LEJANOS.has(p.categoria) ? 0.08 : 0.02)) return 'objeto';
  if (datos.horizonte && !datos.interior) return 'paisaje';
  return 'objeto';
}

// Sujeto confiable: lo reconoce el detector con confianza, o es una mancha clara adentro.
const confiable = (p, datos) => !!p && (p.masa || (!p.mancha && p.score >= (datos.interior ? 0.4 : 0.55)) || (p.mancha && datos.interior));

// Cuánto cuesta el zoom: poco si sobra definición, mucho si la foto va a
// quedar chica. Un ×2 sobre un campo de 1080 px da una foto de 540 px.
// El de un cuadro: con la medida del teleobjetivo no se pierde nada.
const costoDe = (c, datos) => (datos.tele && Math.abs(c.w * datos.tele - 1) < 0.02 ? 1 : costoZoom(1 / c.w, datos.anchoCampo));
export function costoZoom(z, anchoCampo = 1500) {
  const salida = anchoCampo / z;
  const k = 0.2 + 0.3 * limitar((1100 - salida) / 600);
  return limitar(1 - k * (z - 1));
}

// Detalle medio (por celda del mapa) dentro de un rectángulo.
const detalleMedio = (datos, r) => (area(r) > 1e-6 ? sumaRect(datos.intDet, r.x, r.y, r.x + r.w, r.y + r.h) / (area(r) * datos.w * datos.h) : 0);

// Espejo izquierda-derecha: compara el brillo de cada punto con su reflejo.
// Una zona lisa es "simétrica" sin gracia: se exige algo de estructura.
function simetria(c, datos) {
  const { luma, w, h } = datos;
  const lum = (x, y) => luma[Math.min(h - 1, Math.max(0, Math.floor(y * h))) * w + Math.min(w - 1, Math.max(0, Math.floor(x * w)))];
  const NX = 10, NY = 16;
  let dif = 0, n = 0, s = 0, s2 = 0;
  for (let j = 0; j < NY; j++) {
    const y = c.y + ((j + 0.5) / NY) * c.h;
    if (y < 0 || y > 1) continue;
    for (let i = 0; i < NX; i++) {
      const u = (i + 0.5) / (2 * NX);
      const xa = c.x + u * c.w, xb = c.x + (1 - u) * c.w;
      if (xa < 0 || xb > 1) continue;
      const a = lum(xa, y), b = lum(xb, y);
      dif += Math.abs(a - b); s += a + b; s2 += a * a + b * b; n++;
    }
  }
  if (n < 40) return 0;
  const media = s / (2 * n), desvio = Math.sqrt(Math.max(0, s2 / (2 * n) - media * media));
  return limitar(1 - dif / n / 0.07) * limitar(desvio / 0.06);
}

// Energía media (mapa de forma) sobre los lados del recorte que caen adentro
// del campo: alta si el filo corta algo por la mitad.
function energiaEnFilo(c, int) {
  const g = 0.02, x1 = c.x + c.w, y1 = c.y + c.h;
  let s = 0, a = 0;
  const lado = (ax, ay, bx, by) => { s += sumaRect(int, ax, ay, bx, by); a += (bx - ax) * (by - ay); };
  if (c.x > 0.01) lado(c.x, c.y, c.x + g, y1);
  if (x1 < 0.99) lado(x1 - g, c.y, x1, y1);
  if (c.y > 0.01) lado(c.x, c.y, x1, c.y + g);
  if (y1 < 0.99) lado(c.x, y1 - g, x1, y1);
  return a > 0 ? s / (a * int.w * int.h) : 0;
}

// Puntúa un recorte c = {x, y, w, h} con un estilo. Devuelve { total 0..100, partes, sujeto }.
export function puntuar(c, datos, estilo = ESTILOS.recomendado) {
  const { int, objetos, sujetoSal, horizonte } = datos;
  const partes = {};
  const fr = (o) => area(interseccion(o, c)) / (area(o) || 1);

  // Qué parte de lo que importa de la escena queda adentro.
  const parte = (i) => sumaRect(i, c.x, c.y, c.x + c.w, c.y + c.h) / (i.total || 1);
  const contenido = !datos.energia ? 1 : datos.fachada ? 0.5 * (parte(datos.energia) + parte(datos.fachada)) : parte(datos.energia);
  let grupo = null, principal = null, varios = null, pareja = null;
  if (objetos.length) {
    principal = objetos[0];
    // El grupo: lo que entra entero y pesa algo al lado del principal (una
    // manchita del fondo no agranda el sujeto).
    const cerca = (o) => Math.hypot(o.x + o.w / 2 - principal.x - principal.w / 2, o.y + o.h / 2 - principal.y - principal.h / 2) < 0.3;
    // Un ser vivo dudoso (casi siempre una silla o un abrigo) no se suma al grupo: solo no se lo corta.
    const dudoso = (o) => o.vivo && o.score < 0.5;
    const dentro = objetos.filter((o) => fr(o) >= 0.9 && (o === principal || (o.imp >= 0.6 * principal.imp && cerca(o) && !dudoso(o) && !o.mancha === !principal.mancha)));
    // Una manada va entera: los de la misma clase, aunque estén más lejos.
    if (principal.score >= 0.5) for (const o of objetos) if (o !== principal && o.vivo && o.categoria === principal.categoria && o.categoria !== 'person' && o.score >= 0.5 && !dentro.includes(o)) dentro.push(o);
    pareja = estilo === ESTILOS.recomendado ? parejaDe(datos) : null;
    if (pareja) for (const o of pareja.miembros) if (!dentro.includes(o)) dentro.push(o);
    const miembros = dentro.length ? dentro : [principal];
    const caja = miembros.reduce((u, o) => {
      const x = Math.min(u.x, o.x), y = Math.min(u.y, o.y);
      return { x, y, w: Math.max(u.x + u.w, o.x + o.w) - x, h: Math.max(u.y + u.h, o.y + o.h) - y };
    }, { ...miembros[0] });
    let px = 0, py = 0, s = 0;
    for (const o of miembros) {
      px += o.imp * (o.x + o.w / 2);
      // Personas: los ojos (cerca de la parte de arriba de la caja); otros animales: la cabeza.
      py += o.imp * (o.categoria === 'person' ? o.y + 0.1 * o.h : o.vivo ? o.y + 0.22 * o.h : o.y + o.h / 2);
      s += o.imp;
    }
    if (datos.cabezasDe !== principal) { datos.cabezasDe = principal; datos.cabezas = cabezasDe(datos); }
    varios = datos.tipo === 'persona' && estilo === ESTILOS.recomendado ? grupoDe(datos) : null;
    const cabezas = varios ? varios.cabezas : datos.tipo === 'persona' ? datos.cabezas : null;
    // La línea de los ojos: la de la cara, y en el medio si son varios.
    const ojos = varios ? [varios.x + varios.w / 2, varios.ojos] : cabezas && [cabezas.x + cabezas.w / 2, cabezas.w > 1.3 * cabezaDe(principal).w ? cabezas.y + 0.45 * cabezas.h : principal.cara.ojos[1]];
    grupo = { caja, punto: ojos || principal.punto || [px / s, py / s], vivo: miembros.some((o) => o.vivo), miembros, cabezas };
    // Un grupo: el que peor queda de costado es el que cuenta.
    const costados = varios ? Math.min(...varios.gente.map((o) => Math.max(0, Math.min(o.x + o.w, c.x + c.w) - Math.max(o.x, c.x)) / o.w)) : 1;
    // El sujeto principal tiene que entrar; si no, todo lo demás pierde valor.
    // A una persona grande se la puede cortar abajo: alcanza con la cabeza y
    // buena parte del cuerpo (retrato).
    if (datos.tipo === 'persona' && principal.categoria === 'person') {
      const cabeza = cabezas || { x: principal.x, y: principal.y, w: principal.w, h: 0.3 * principal.h };
      const visible = Math.max(0, Math.min(c.y + c.h, principal.y + principal.h) - Math.max(c.y, principal.y)) / principal.h;
      // Con la cara ubicada, cortarla (o cortar la de al lado) es lo peor que puede pasar.
      partes.sujeto = cabezas ? limitar(1 - 3 * (1 - Math.min(fr(cabeza), costados))) : Math.min(fr(principal) + 0.6, fr(cabeza) * limitar(visible / 0.45));
    } else if (principal.masa && datos.tipo === 'paisaje') partes.sujeto = limitar(contenido / (datos.edificio ? 0.88 : 0.8));
    else partes.sujeto = principal.amplia ? Math.min(fr(principal), 0.2 + 0.8 * limitar(fr(principal.amplia) / 0.97)) : fr(principal);
    // De dos cosas que van juntas, manda la que peor queda (algo menos que el principal).
    if (pareja) partes.sujeto = Math.min(partes.sujeto, 0.3 + 0.7 * Math.min(...pareja.miembros.map(fr)));
    // Cortar a alguien por la mitad es lo peor; cortar un objeto, un poco menos.
    let peor = 0;
    for (const o of objetos) {
      // En un retrato se puede cortar abajo; lo feo es partir a alguien de costado.
      const costado = datos.tipo === 'persona' && o.categoria === 'person' && o.score >= 0.5 && o.y < c.y + c.h && o.y + o.h > c.y;
      const f = costado ? Math.max(0, Math.min(o.x + o.w, c.x + c.w) - Math.max(o.x, c.x)) / o.w : fr(o);
      // Cerrando sobre un objeto, cortar el fondo (una silla, la ventana) importa poco.
      const fondo = datos.tipo === 'objeto' && o !== principal && !(o.vivo && !dudoso(o)) ? 0.4 : 1;
      if (f > 0.06 && f < 0.93) peor = Math.max(peor, fondo * (o.vivo ? (dudoso(o) ? 0.6 : 1) : o.mancha ? 0.25 : 0.6) * Math.min(1, o.imp / principal.imp + 0.3));
    }
    partes.cortes = 1 - peor;
  } else if (sujetoSal) {
    grupo = sujetoSal;
    partes.sujeto = fr(sujetoSal.caja);
    partes.cortes = 1;
  } else {
    // Sin sujeto (cielo, mar o pasto vacíos): un puntaje bajo, que solo mira
    // que el horizonte quede en un tercio y que no se haga zoom al vacío.
    let hz = 0.5;
    if (horizonte) {
      const vh = (horizonte.y + horizonte.pendiente * (c.x + c.w / 2 - 0.5) - c.y) / c.h;
      hz = Math.max(gauss(vh - 1 / 3, 0.06), gauss(vh - 2 / 3, 0.06));
    }
    partes.zoom = costoDe(c, datos);
    return { total: Math.round(20 * (0.5 + 0.5 * hz) * partes.zoom), partes, sujeto: null };
  }

  // Tamaño: que el sujeto ocupe la parte que pide el estilo.
  const enCuadro = interseccion(grupo.caja, c);
  const q = area(enCuadro) / area(c);
  // Un sujeto que ni con todo el zoom llega al tamaño pedido (una taza en la
  // mesa): lo mejor que se puede es acercarlo lo más posible.
  const zm = datos.zoomMax || 3;
  const tipo = datos.tipo || 'objeto';
  if (estilo === ESTILOS.recomendado && tipo !== 'paisaje' && grupo.miembros) {
    // Cerrado sobre el sujeto: su lado mayor ocupa una buena parte del cuadro
    // (objeto: 55 a 92 %; persona: 55 a 80 %, con aire sobre la cabeza).
    const lado = Math.max(grupo.caja.w, grupo.caja.h) / c.w;
    const [l0, l1] = tipo === 'persona' ? [0.55, 0.8] : principal.masa ? [0.82, 1.02] : [0.55, 0.92];
    const lMin = Math.min(l0, 0.97 * Math.max(grupo.caja.w, grupo.caja.h) * zm);
    partes.tamano = lado < lMin ? (lado / lMin) ** 1.5 : lado <= l1 ? 1 : Math.max(0, 1 - (lado - l1) / 0.3);
  } else if (estilo === ESTILOS.recomendado && principal && principal.masa) {
    // Paisaje: que lo que importa llene la foto, sin apretarlo.
    const lado = Math.max(grupo.caja.w, grupo.caja.h) / c.w;
    partes.tamano = lado < 1 ? lado ** 1.5 : lado <= 1.2 ? 1 : Math.max(0, 1 - (lado - 1.2) / 0.3);
  } else {
    const [qMin, qMax] = [Math.min(estilo.q[0], Math.max(1e-4, 0.95 * area(grupo.caja) * zm * zm)), estilo.q[1]];
    partes.tamano = q < qMin ? q / qMin : q <= qMax ? 1 : Math.max(0, 1 - (q - qMax) / 0.45);
  }

  // Ubicación del punto fuerte (cara o centro) en un punto fuerte del estilo.
  // Algo que desborda el cuadro (una flor de cerca) va al medio: corrido a un
  // tercio parece un error y no una elección.
  const desborda = estilo === ESTILOS.recomendado && tipo === 'objeto' && principal && principal.masa && Math.max(principal.w, principal.h) > 1.05 * c.w;
  // (su punto: entre lo que más llama la atención y el centro de la cosa).
  const punto = pareja ? [pareja.x + pareja.w / 2, pareja.y + pareja.h / 2] : desborda ? [(grupo.punto[0] + principal.x + principal.w / 2) / 2, (grupo.punto[1] + principal.y + principal.h / 2) / 2] : grupo.punto;
  const u = (punto[0] - c.x) / c.w, v = (punto[1] - c.y) / c.h;
  // Un grupo va al medio, con los ojos en el tercio de arriba o, si entran de
  // cuerpo entero, con el mismo aire arriba que abajo.
  const vEntero = varios && varios.h <= c.h ? (varios.ojos - varios.y + (c.h - varios.h) / 2) / c.h : 1 / 3;
  const puntos = desborda ? PUNTOS_LLENO : pareja ? PUNTOS_CENTRO : varios ? [[0.5, varios.h <= c.h ? vEntero : 1 / 3, 1]] : estilo.puntos || (datos.tipo === 'persona' ? PUNTOS_PERSONA : grupo.vivo ? PUNTOS_VIVO : PUNTOS_OBJETO);
  if (u < 0 || u > 1 || v < 0 || v > 1) partes.ubicacion = 0;
  else {
    let m = 0;
    for (const [pu, pv, p] of puntos) m = Math.max(m, p * gauss(Math.hypot(u - pu, v - pv), datos.tipo === 'persona' ? 0.08 : 0.11));
    partes.ubicacion = m;
  }

  // Bordes limpios: poco "ruido llamativo" pegado a los bordes del recorte.
  const total = sumaRect(int, c.x, c.y, c.x + c.w, c.y + c.h);
  if (total > 1e-6) {
    const b = 0.07;
    const interior = sumaRect(int, c.x + b * c.w, c.y + b * c.h, c.x + (1 - b) * c.w, c.y + (1 - b) * c.h);
    partes.bordes = limitar(1 - ((total - interior) / total - 0.12) / 0.35);
  } else partes.bordes = 0.5;

  // Horizonte donde lo pide el estilo (un tercio, o el medio si es simétrico).
  if (horizonte) {
    const yh = horizonte.y + horizonte.pendiente * (c.x + c.w / 2 - 0.5);
    const vh = (yh - c.y) / c.h;
    if (vh > 0.06 && vh < 0.94) {
      let m = estilo.requiere === 'horizonte' ? 0.05 : 0.3;
      // Entre un cuarto y dos quintos da igual: lo que se evita es partir la foto al medio.
      const llano = estilo.requiere || estilo.extra ? 0 : 0.07;
      for (const t of estilo.horizonte || [1 / 3, 2 / 3]) m = Math.max(m, gauss(Math.max(0, Math.abs(vh - t) - llano), 0.05));
      partes.horizonte = m;
    } else if (estilo.requiere === 'horizonte') partes.horizonte = 0;
    // Pegado al borde de abajo o de arriba: ni está ni deja de estar.
    else if (estilo === ESTILOS.recomendado && datos.punta && vh > -0.02 && vh < 1.06) partes.horizonte = 0.1;
  }

  // Criterio propio del estilo.
  if (estilo.extra === 'limpieza') {
    // Espacio negativo: lo que rodea al sujeto tiene que ser liso (cielo, agua, pared).
    const sub = interseccion(grupo.caja, c);
    const aFuera = area(c) - Math.max(0, area(sub));
    const dFuera = sumaRect(datos.intDet, c.x, c.y, c.x + c.w, c.y + c.h) - (area(sub) > 0 ? sumaRect(datos.intDet, sub.x, sub.y, sub.x + sub.w, sub.y + sub.h) : 0);
    partes.limpieza = aFuera > 1e-6 ? limitar(1 - dFuera / (aFuera * datos.w * datos.h) / 0.03) : 0;
  } else if (estilo.extra === 'simetria') {
    partes.simetria = simetria(c, datos);
  } else if (estilo.extra === 'textura') {
    partes.textura = limitar(detalleMedio(datos, c) / 0.05);
  }

  // El zoom digital pierde definición: solo vale si mejora de verdad. Con un
  // sujeto chico (que a 1× ni llega al tamaño pedido) se acepta más: sin
  // zoom esa foto no tiene sujeto.
  // En un paisaje (horizonte y nada de adentro) el zoom se mantiene moderado.
  // Con un sujeto confiable (persona u objeto) el zoom cuesta poco: la foto
  // sale de takePhoto (~12 MP) y un ×2,5 sigue teniendo buena definición.
  const chico = area(grupo.caja) < estilo.q[0] && (datos.interior || !horizonte);
  const firme = datos.tipo !== 'paisaje' && confiable(principal || grupo, datos);
  partes.zoom = 1 - (firme ? 0.3 : chico || (principal && principal.masa) ? 0.55 : 1) * (1 - costoDe(c, datos));

  // Persona más grande que el cuadro: si se corta, que no sea en el cuello,
  // los codos o las rodillas (proporciones de alguien parado).
  if (datos.tipo === 'persona' && principal && principal.categoria === 'person') {
    const pb = principal, abajo = c.y + c.h, cab = cabezaDe(pb);
    if (abajo < pb.y + pb.h - 0.01 && abajo > pb.y) {
      const t = (abajo - pb.y) / pb.h;
      let m = 0;
      for (const j of [0.17, 0.42, 0.72]) m = Math.max(m, gauss(t - j, 0.035));
      partes.cortes = Math.min(partes.cortes ?? 1, 1 - 0.8 * m);
    }
    // Aire sobre la cabeza.
    if (cab) partes.aire = cab.y - c.y < 0.01 * c.h && c.y > 0.002 ? 0.2 : 1;
    else if (pb.y - c.y < 0.04 * c.h) partes.aire = Math.min(partes.aire ?? 1, 0.2);
  }

  // Aire: que el sujeto no quede pegado al borde del cuadro (ni con la
  // cabeza cortada por un pelito). En Detalle se recorta a propósito.
  if (estilo.extra !== 'textura' && !(principal && principal.masa && tipo === 'paisaje')) {
    const g = grupo.cabezas || grupo.caja;
    // A una persona se la puede cortar abajo (retrato): ahí no se pide aire.
    const abajo = datos.tipo === 'persona' ? Infinity : c.y + c.h - g.y - g.h;
    const m = Math.min(g.x - c.x, g.y - c.y, c.x + c.w - g.x - g.w, abajo) / c.w;
    partes.aire = Math.min(partes.aire ?? 1, m >= 0 ? limitar(0.3 + 0.7 * m / 0.06) : 0);
  }

  // Lo que se recorta contra el cielo va con su punta: ni la torre, ni la cúpula,
  // ni el pico cortados por el borde de arriba.
  if (datos.punta && principal && principal.masa && estilo === ESTILOS.recomendado) {
    const n = datos.cielo.length, i0 = Math.max(0, Math.ceil((c.x + 0.04 * c.w) * n)), i1 = Math.min(n - 1, Math.floor((c.x + 0.96 * c.w) * n) - 1);
    let corte = 0;
    for (let i = i0; i <= i1; i++) if (datos.cielo[i] >= datos.punta.y - 1e-6) corte = Math.max(corte, c.y + 0.03 - datos.cielo[i]);
    partes.punta = 1 - limitar(corte / 0.1);
    // Y si es una torre, que esté en el cuadro.
    if (datos.punta.torre && (datos.punta.x < c.x + 0.08 * c.w || datos.punta.x > c.x + 0.92 * c.w)) partes.punta = 0;
  }

  let suma = 0, pesos = 0;
  for (const [k, val] of Object.entries(partes)) {
    // Persona u objeto: cerrar bien sobre el sujeto pesa más que en un paisaje.
    const p = k === 'tamano' && estilo === ESTILOS.recomendado && datos.tipo && datos.tipo !== 'paisaje' ? 3.2 : estilo.pesos[k] ?? PESOS[k] ?? 0;
    suma += p * val; pesos += p;
  }
  // Un sujeto cortado o mal ubicado arrastra todo el puntaje (no se compensa
  // con bordes limpios o un buen horizonte). En Detalle se recorta a propósito.
  let contexto = 1;
  if (datos.energia && tipo !== 'persona' && estilo === ESTILOS.recomendado) {
    // Paisaje: el cuadro tiene que quedarse con lo que importa de la escena, no
    // con un pedazo (el sol sin el bote, el barrilete sin la playa).
    if (tipo === 'paisaje') {
      partes.contenido = limitar(contenido / (datos.edificio ? 0.88 : 0.72));
      suma += 2.5 * partes.contenido; pesos += 2.5;
      if (!principal || !principal.masa) contexto = 0.4 + 0.6 * limitar(contenido / 0.35);
    }
    // Afuera o sobre una mesa, lo que acompaña (el café al lado de la torta) también cuenta.
    else if (tipo === 'objeto' && principal && !principal.masa && !datos.interior) {
      partes.contenido = limitar(contenido / 0.7);
      suma += 1.5 * partes.contenido; pesos += 1.5;
    }
    // Que el filo del cuadro no pase por el medio de cosas que llaman la atención.
    partes.filo = 1 - limitar(energiaEnFilo(c, datos.energia) / 0.25);
    const pf = tipo === 'paisaje' ? 1.5 : 2.5;
    suma += pf * partes.filo; pesos += pf;
  }
  const factor = estilo.extra === 'textura'
    ? 0.8 + 0.2 * partes.ubicacion
    : (0.35 + 0.65 * partes.sujeto) * (0.7 + 0.3 * (partes.punta ?? 1)) * (datos.tipo === 'persona' ? 0.6 + 0.4 * partes.ubicacion : 0.75 + 0.25 * partes.ubicacion);
  // Lo que queda fuera de lo que ve la cámara es desconocido: se apuesta con cautela.
  const fuera = 1 - area(interseccion(c, CAMPO)) / area(c);
  // Un sujeto que apenas se despega del fondo tampoco da una gran foto.
  const conf = 0.55 + 0.45 * (datos.confianza ?? 1);
  return { total: Math.round((suma / pesos) * 100 * factor * contexto * conf * (1 - 0.35 * fuera)), partes, sujeto: grupo, principal, fuera };
}

// Busca el mejor recorte de un estilo: primero una grilla gruesa de todos los
// zooms y posiciones (también algo fuera del campo, para saber hacia dónde mover
// la cámara) y después afina alrededor de los mejores.
// `afuera`: cuánto puede salirse del campo (fracción del lado); 0 = solo adentro.
// El foco nunca ocupa casi toda la pantalla: como mucho esta parte del lado.
export const FOCO_MAX = { objeto: 0.46, persona: 0.54, paisaje: 0.46 };
// Una cara que llena la foto, o varias juntas: el foco se abre lo justo para no cortarlas.
export const FOCO_CARAS = 0.72;
export const FOCO_MIN = 0.4;
export const FOCO_GRUPO = 0.8;
export const FOCO_TORRE = 0.64; // una torre en un paisaje
// Tamaño del foco según la distancia: algo lejos se ve chico y el foco se
// cierra sobre eso; algo cerca se ve grande y el foco se abre, hasta el tope.
// Varias personas juntas son un solo sujeto: { x, y, w, h, cabezas, ojos, gente }.
// Cuenta quien tiene un tamaño parecido al principal; alguien del fondo o
// un desconocido cortado en el borde de la foto, no. null si hay uno solo.
export function grupoDe(datos) {
  const p = datos.objetos[0];
  if (!p || p.categoria !== 'person') return null;
  if (datos.grupoDe === p) return datos.grupo;
  const alto = (o) => (o.cara ? o.cara.h : 0);
  // La misma persona vista dos veces: una caja casi adentro de la otra, con una sola cara entre las dos.
  const misma = (o) => {
    if (o.cara && p.cara) return false;
    const w = Math.min(o.x + o.w, p.x + p.w) - Math.max(o.x, p.x), h = Math.min(o.y + o.h, p.y + p.h) - Math.max(o.y, p.y);
    return w > 0 && h > 0 && w * h > 0.7 * Math.min(area(o), area(p));
  };
  const cuenta = (o) => o !== p && o.categoria === 'person' && (o.cara || o.score >= 0.45) && !misma(o)
    && (area(o) >= 0.25 * area(p) || (alto(o) >= 0.6 * alto(p) && alto(p) > 0))
    && !(alto(o) && alto(p) && alto(o) < 0.4 * alto(p))
    && !(!o.cara && (o.x < 0.012 || o.x + o.w > 0.988) && area(o) < 0.5 * area(p));
  const gente = [p, ...datos.objetos.filter(cuenta)];
  const juntas = (p.junto || []).filter((c) => p.cara && c.h > 0.55 * p.cara.h && c.score >= 0.6); // un rodete también parece una cara
  const cabeza = (o) => cabezaDe(o) || { x: o.x + 0.2 * o.w, y: o.y, w: 0.6 * o.w, h: Math.min(0.2 * o.h, 0.7 * o.w) };
  const unir = (l) => l.reduce((u, o) => { const x = Math.min(u.x, o.x), y = Math.min(u.y, o.y); return { x, y, w: Math.max(u.x + u.w, o.x + o.w) - x, h: Math.max(u.y + u.h, o.y + o.h) - y }; });
  datos.grupoDe = p; datos.grupo = null;
  if (gente.length + juntas.length > 1) {
    const cabezas = [...gente.map(cabeza), ...juntas.map((cara) => cabezaDe({ cara }))];
    const ojos = [...gente.map((o) => (o.cara ? o.cara.ojos[1] : cabeza(o).y + 0.5 * cabeza(o).h)), ...juntas.map((c) => c.ojos[1])];
    datos.grupo = { ...unir([...gente, ...cabezas]), cabezas: unir(cabezas), ojos: ojos.reduce((a, b) => a + b) / ojos.length, gente };
  }
  return datos.grupo;
}

// Dos o tres cosas que van juntas (la torta y el café, dos barcos) son un solo
// tema: { x, y, w, h, miembros }. Cuentan las reconocidas de un tamaño
// parecido al del principal; adentro, además, tienen que estar cerca. null si
// hay una sola, o si juntas no entran en un cuadro.
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };

// Lo mismo, con los objetos de la escena abierta (0,5×) y antes de acercarse:
// el principal y lo que va con él, sea de la misma clase (dos barcos, una
// bandada) o algo parecido en tamaño y pegado (la botella y el vaso).
// `objetos`, del más al menos importante. null si hay uno solo.
export function conjuntoDe(objetos) {
  const p = objetos[0];
  if (!p) return null;
  const separados = (a, b) => Math.hypot(Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)), Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h)));
  const lado = (o) => Math.sqrt(area(o));
  const miembros = [p], resto = objetos.slice(1).filter((o) => area(o) >= 0.2 * area(p) && area(o) <= 5 * area(p));
  let u = p;
  // De a uno, el más cercano a cualquiera de los que ya están (una fila de patos se arma sola).
  while (miembros.length < 6) {
    let mejor = null;
    for (const o of resto) {
      if (miembros.includes(o) || miembros.some((m) => area(interseccion(m, o)) > 0.75 * Math.min(area(m), area(o)))) continue;
      const igual = o.categoria === p.categoria, d = Math.min(...miembros.map((m) => separados(m, o)));
      if (d > (igual ? Math.min(0.22, 1.6 * lado(p)) : Math.min(0.08, 0.5 * lado(p)))) continue;
      const v = union(u, o);
      if (Math.max(v.w, v.h) <= 0.97 && (!mejor || d < mejor.d)) mejor = { o, d, v };
    }
    if (!mejor) break;
    miembros.push(mejor.o); u = mejor.v;
  }
  return miembros.length > 1 ? { x: u.x, y: u.y, w: u.w, h: u.h, miembros } : null;
}

export function parejaDe(datos) {
  const p = datos.objetos[0];
  if (!p || p.masa || p.mancha || datos.tipo === 'persona') return null;
  if (datos.parejaDe === p) return datos.pareja;
  datos.parejaDe = p; datos.pareja = null;
  // Con la ultra gran angular el conjunto ya se armó mirando la escena entera.
  if (p.conjunto) {
    const miembros = datos.objetos.filter((o) => o.conjunto);
    if (miembros.length > 1) datos.pareja = { ...miembros.reduce(union), miembros };
    return datos.pareja;
  }
  let u = { x: p.x, y: p.y, w: p.w, h: p.h };
  const miembros = [p], lejos = (o) => Math.hypot(Math.max(0, Math.max(o.x, u.x) - Math.min(o.x + o.w, u.x + u.w)), Math.max(0, Math.max(o.y, u.y) - Math.min(o.y + o.h, u.y + u.h)));
  for (const o of datos.objetos.slice(1)) {
    if (miembros.length >= 3) break;
    if (o.mancha || o.score < 0.45 || FONDOS.has(o.categoria) || o.imp < 0.4 * p.imp || area(o) < 0.2 * area(p) || area(interseccion(o, u)) > 0.6 * area(o)) continue;
    if (lejos(o) > (datos.interior ? 0.12 : 0.3)) continue;
    const x = Math.min(u.x, o.x), y = Math.min(u.y, o.y), v = { x, y, w: Math.max(u.x + u.w, o.x + o.w) - x, h: Math.max(u.y + u.h, o.y + o.h) - y };
    if (Math.max(v.w, v.h) > 0.98) continue;
    u = v; miembros.push(o);
  }
  if (miembros.length > 1) datos.pareja = { ...u, miembros };
  return datos.pareja;
}

// Lado del cuadro para un grupo: que entren todos de costado a costado, y de
// cuerpo entero si están lejos. Si no hay cuadro que alcance, la foto entera.
function ladoGrupo(g) {
  let lado = Math.max(1.05 * g.w, 1.15 * g.cabezas.h, 0.3);
  const entero = 1.08 * g.h;
  if (entero <= FOCO_CARAS) lado = Math.max(lado, entero);
  else lado = Math.max(lado, Math.min(FOCO_MAX.persona, entero));
  return lado > 0.9 ? 1 : lado;
}

export function ladoFoco(datos) {
  const tope = FOCO_MAX[datos.tipo] || FOCO_MAX.objeto, p = datos.objetos[0];
  if (!p) return tope;
  const varios = datos.tipo === 'persona' && grupoDe(datos);
  if (varios) return ladoGrupo(varios);
  // Algo reconocido (un auto, un pájaro) que no entra: se abre lo justo para no partirlo.
  if (datos.tipo !== 'persona' && p.categoria && p.categoria !== 'person' && p.score >= 0.55) {
    const lado = 1.05 * Math.max(p.w, p.h);
    if (lado > tope) return Math.min(FOCO_CARAS, lado);
  }
  // Una torre más alta que el foco: se abre para que entre lo más posible.
  if (p.masa && datos.punta && datos.punta.torre) {
    const lado = 1.06 * (datos.punta.base - datos.punta.y);
    if (lado > tope) return Math.min(datos.tipo === 'paisaje' ? FOCO_TORRE : FOCO_CARAS, lado);
  }
  if (datos.tipo === 'paisaje') return tope;
  const cerca = Math.min(tope, Math.max(p.w, p.h) / 0.88);
  // Con caras a la vista, el foco nunca es tan chico que las corte.
  const c = datos.tipo === 'persona' && cabezasDe(datos);
  return c ? Math.min(c.varias ? FOCO_GRUPO : FOCO_CARAS, Math.max(cerca, 1.12 * Math.max(c.w, c.h))) : cerca;
}

// Primer plano: la cabeza ocupa poco más de la mitad del cuadro. null si no hay
// cara, si es demasiado chica para acercarse tanto o si el retrato común ya es eso.
function ladoPrimerPlano(datos, zoomMax) {
  const c = datos.tipo === 'persona' && cabezasDe(datos);
  if (!c) return null;
  const lado = Math.max(1 / zoomMax, Math.max(c.w, c.h) / 0.58);
  return Math.max(c.w, c.h) >= 0.06 && lado <= 0.72 * ladoFoco(datos) ? lado : null;
}

// La cabeza (pelo y mentón incluidos) alrededor de la cara detectada, dentro del campo.
export function cabezaDe(o) {
  if (!o || !o.cara) return null;
  const f = o.cara, x = Math.max(0, f.x - 0.12 * f.w), y = Math.max(0, f.y - 0.38 * f.h);
  return { x, y, w: Math.min(1, f.x + 1.12 * f.w) - x, h: Math.min(1, f.y + 1.08 * f.h) - y };
}

// Las cabezas que tienen que entrar juntas: la del principal y las de quienes
// están con él (de tamaño parecido), mientras quepan en el foco.
function cabezasDe(datos) {
  const p = datos.objetos[0];
  let caja = cabezaDe(p);
  if (!caja) return null;
  const otros = [...datos.objetos.filter((o) => o !== p), ...(p.junto || []).map((cara) => ({ cara }))].filter((o) => o.cara && o.cara.h > 0.55 * p.cara.h)
    .map(cabezaDe).sort((a, b) => Math.hypot(a.x - caja.x, a.y - caja.y) - Math.hypot(b.x - caja.x, b.y - caja.y));
  for (const c of otros) {
    const x = Math.min(caja.x, c.x), y = Math.min(caja.y, c.y);
    const u = { x, y, w: Math.max(caja.x + caja.w, c.x + c.w) - x, h: Math.max(caja.y + caja.h, c.y + c.h) - y };
    if (Math.max(u.w, u.h) <= 1.06 * FOCO_GRUPO) caja = { ...u, varias: true }; // a lo sumo se pierde un poco de pelo
  }
  return caja;
}

// El tamaño lo decide la foto: además del cuadro chico se prueban otros más
// abiertos y queda el que da la mejor foto (la cosa entera, con aire). Abrir
// cuesta: si dan casi igual, gana el más chico. En un paisaje cuesta menos,
// porque lo que hay alrededor es parte de la foto.
export const ABIERTOS = [0.54, 0.62, 0.7, 0.78, 0.86, 0.94];
const COSTO_ABRIR = { objeto: 38, paisaje: 36 };
// El teleobjetivo de verdad (tele = desde qué zoom, p. ej. 3) acerca sin perder
// nitidez: si con su medida justa sale una buena foto, gana aunque puntúe algo menos.
const VENTAJA_TELE = 14, TELE_MINIMO = 60;
export function buscar(datos, estilo, opciones = {}) {
  const m = buscarCon(datos, estilo, opciones);
  if (estilo !== ESTILOS.recomendado || datos.tipo === 'persona' || !m || !datos.objetos.length) return m;
  const costo = COSTO_ABRIR[datos.tipo] || COSTO_ABRIR.objeto, neto = (r) => r.total - costo * (r.caja.w - m.caja.w);
  let mejor = m;
  // Casi la foto entera, solo para no partir algo reconocido (una taza con su
  // asa, la torta y el café): lo que desborda igual (un caracol, un montón de
  // lentejas) queda mejor un poco cerrado.
  const p = datos.objetos[0], definida = p.masa && !datos.interior && (datos.edificio || (datos.punta && datos.punta.torre) || (Math.min(p.w, p.h) < 0.7 && p.h > 0.85));
  const hasta = definida || !(p.mancha || p.masa) ? 0.94 : 0.7;
  for (const lado of ABIERTOS) {
    if (lado < m.caja.w + 0.03 || lado > hasta) continue;
    const a = buscarCon(datos, estilo, { ...opciones, abierto: lado });
    if (a && neto(a) > neto(mejor) + 1) mejor = a;
  }
  // Solo para algo concreto que entre entero: un pedazo de montaña a 3× no es una foto.
  if (datos.tele && !p.masa && Math.max(p.w, p.h) < 0.95 / datos.tele) {
    const a = buscarCon(datos, estilo, { ...opciones, abierto: 1 / datos.tele });
    if (a && a.total >= TELE_MINIMO && a.total + VENTAJA_TELE >= mejor.total) mejor = a;
  }
  return mejor;
}

function buscarCon(datos, estilo, { zoomMax = 2, afuera = 0.25, abierto = 0 } = {}) {
  // Paisaje (horizonte y nada de adentro): zoom moderado, hasta ×2; el
  // paisaje es parte de la foto. Detalle se acerca igual, es su gracia.
  if (abierto) zoomMax = Math.max(zoomMax, 1 / abierto);
  else if (datos.horizonte && !datos.interior && estilo.extra !== 'textura') zoomMax = Math.min(zoomMax, ZOOM_PAISAJE);
  // Persona cortada por arriba o por un costado (una mano, media cara): cerrar
  // la recorta más todavía; a lo sumo un toque.
  const quien = datos.tipo === 'persona' && datos.objetos[0];
  if (quien && !quien.cara && (quien.y < 0.01 || quien.x < 0.01 || quien.x + quien.w > 0.99)) zoomMax = Math.min(zoomMax, Math.max(1 / FOCO_MAX.persona, estilo.zoomMin || 1));
  const lado = estilo.persona ? ladoPrimerPlano(datos, zoomMax) : abierto || (estilo === ESTILOS.recomendado ? ladoFoco(datos) : FOCO_MAX.persona);
  if (!lado) return null;
  // Más cerrado que esto es un pedacito, no una foto.
  if (!abierto && estilo === ESTILOS.recomendado && datos.tipo !== 'persona') zoomMax = Math.min(zoomMax, 1 / FOCO_MIN);
  const zoomMin = Math.min(zoomMax, Math.max(estilo.zoomMin || 1, 1 / lado));
  // Persona u objeto: el tamaño sale de la distancia, con poco margen. Paisaje: elige la búsqueda.
  const cerrado = estilo.persona || (estilo === ESTILOS.recomendado && datos.tipo !== 'paisaje' && datos.objetos.length);
  const zooms = abierto ? [zoomMin] : cerrado ? (datos.tipo === 'persona' ? [1] : [1, 1.12, 1.25]).map((k) => zoomMin * k).filter((z) => z <= zoomMax + 1e-6)
    : [zoomMin, ...ZOOMS.filter((z) => z > zoomMin + 0.04 && z <= zoomMax + 1e-6)];
  // El zoom máximo de este equipo (p. ej. ×2,16) también se prueba: para un
  // sujeto chico es el que más lo acerca.
  if (!abierto && datos.tipo !== 'persona' && zooms.length && zoomMax - zooms[zooms.length - 1] > 0.05 && zoomMax <= ZOOMS[ZOOMS.length - 1]) zooms.push(zoomMax);
  if (!zooms.length) return null;
  const mejores = [];
  const probar = (c) => {
    const r = puntuar(c, datos, estilo);
    if (mejores.length < 4 || r.total > mejores[mejores.length - 1].total) {
      mejores.push({ caja: c, ...r });
      mejores.sort((a, b) => b.total - a.total);
      if (mejores.length > 4) mejores.pop();
    }
  };
  const PASO = 0.06;
  for (const z of zooms) {
    const s = 1 / z, margen = afuera * s, desde = -margen, rango = 1 - s + 2 * margen;
    const ny = Math.max(1, Math.ceil(rango / PASO));
    const xs = [];
    if (estilo.centrado) {
      for (let eje = 0.3; eje <= 0.7001; eje += 0.025) if (eje - s / 2 >= desde - 1e-9 && eje + s / 2 <= 1 + margen + 1e-9) xs.push(eje - s / 2);
    }
    else for (let i = 0; i <= ny; i++) xs.push(desde + (rango * i) / ny);
    for (let iy = 0; iy <= ny; iy++) {
      const y = desde + (rango * iy) / ny;
      for (const x of xs) probar({ x, y, w: s, h: s });
    }
  }
  for (const m of mejores.slice()) {
    const { x, y, w, h } = m.caja, margen = afuera * w;
    for (let dy = -0.045; dy <= 0.0451; dy += 0.015) {
      for (let dx = estilo.centrado ? -0.015 : -0.045; dx <= (estilo.centrado ? 0.0151 : 0.0451); dx += 0.015) {
        const nx = Math.min(1 - w + margen, Math.max(-margen, x + dx)), ny2 = Math.min(1 - h + margen, Math.max(-margen, y + dy));
        probar({ x: nx, y: ny2, w, h });
      }
    }
  }
  return mejores[0] || null;
}

// Cuándo vale la pena ofrecer cada estilo (si no aplica, no se muestra).
function disponible(id, m, { horizonte, zoomMax }) {
  if (!m) return false;
  switch (id) {
    case 'recomendado': return true;
    case 'cielo': case 'tierra': return !!horizonte && (m.partes.horizonte || 0) > 0.6;
    case 'minimalista': return (m.partes.limpieza || 0) >= 0.6 && m.partes.tamano > 0.6 && m.total >= 45;
    case 'primerplano': return m.partes.sujeto > 0.9;
    case 'simetrico': return (m.partes.simetria || 0) >= 0.7;
    case 'detalle': return zoomMax >= 2 && (m.partes.textura || 0) >= 0.45;
    default: return false;
  }
}

// Afuera, el sujeto más importante no siempre da la mejor foto (un barquito
// pegado al borde al lado de un sol enorme). Se prueba armar el cuadro alrededor de
// cada uno de los primeros candidatos y queda el que da mejor foto, con una
// leve preferencia por el más importante. Deja ese candidato primero.
const PREFERENCIA = 0.7; // cuánto pesa ser lo más importante frente a dar un cuadro más limpio
export function elegirPrincipal(datos, { zoomMax = 2, afuera = 0.25, cuantos = 3 } = {}) {
  const lista = datos.objetos;
  // Adentro (oficina, cocina) manda el orden de importancia: las ventanas y
  // las pantallas dan cuadros "limpios" que le ganarían a la taza.
  if (lista.length < 2 || datos.interior) return lista[0] || null;
  const max = lista[0].imp;
  const candidatos = lista.slice(0, cuantos).filter((o) => o.imp >= 0.4 * max && !(o.vivo && o.score < 0.5));
  let mejor = null;
  for (const c of candidatos) {
    datos.objetos = [c, ...lista.filter((o) => o !== c)];
    const m = buscar(datos, ESTILOS.recomendado, { zoomMax, afuera });
    const t = m ? m.total * (c.imp / max) ** PREFERENCIA : 0;
    if (!mejor || t > mejor.t) mejor = { c, t };
  }
  datos.objetos = mejor ? [mejor.c, ...lista.filter((o) => o !== mejor.c)] : lista;
  return datos.objetos[0];
}

// Mejor recorte de cada estilo más el puntaje de la vista actual.
export function buscarEstilos({ sal, objetos = [], horizonte = null, vista = { ...CAMPO }, zoomMax = 2, afuera = 0.25, estilos = Object.keys(ESTILOS), anchoCampo, tele = 0 }) {
  const datos = prepararDatos({ sal, objetos, horizonte, anchoCampo, zoomMax, tele });
  elegirPrincipal(datos, { zoomMax, afuera });
  datos.tipo = tipoEscena(datos);
  const porEstilo = {};
  for (const id of estilos) {
    const e = ESTILOS[id];
    if (e.requiere === 'horizonte' && !horizonte) continue;
    porEstilo[id] = buscar(datos, e, { zoomMax, afuera });
  }
  const actual = { caja: vista, ...puntuar(vista, datos, ESTILOS.recomendado) };
  const disponibles = estilos.filter((id) => disponible(id, porEstilo[id], { horizonte, zoomMax }));
  return { estilos: porEstilo, disponibles, actual, objetos: datos.objetos, sujeto: actual.sujeto || porEstilo.recomendado?.sujeto || null, datos };
}

// Compatibilidad: solo el estilo recomendado.
export function buscarEncuadre(opciones) {
  const r = buscarEstilos({ ...opciones, estilos: ['recomendado'] });
  const mejor = r.estilos.recomendado && r.estilos.recomendado.total > r.actual.total ? r.estilos.recomendado : r.actual;
  return { mejor, actual: r.actual, objetos: r.objetos, sujeto: r.sujeto, datos: r.datos };
}

// Mantiene la sugerencia estable entre cuadros: solo cambia de recorte si el
// nuevo es claramente mejor que volver a evaluar el anterior.
export function estabilizar(anterior, mejor, rePuntuar) {
  if (!anterior || !mejor) return mejor;
  if (iou(anterior.caja, mejor.caja) > 0.6) return mejor;
  const reevaluado = rePuntuar(anterior.caja);
  return mejor.total > reevaluado.total + 4 ? mejor : { caja: anterior.caja, ...reevaluado };
}

// Consejo para la escena: cómo llegar desde la vista actual al recorte sugerido.
// Con un estilo elegido a mano, se muestra aunque el recomendado ya esté bien.
export function consejoEscena({ resultado, sugerido, vista, horizonte, nivel = null, brillo = 0.5, estilo = 'recomendado' }) {
  if (!resultado.sujeto || !sugerido) {
    if (brillo < 0.16) return { texto: 'Hay muy poca luz: buscá más luz o apoyá el celular', listo: false, puntaje: 0, mostrarSugerencia: false, aviso: 'pocaLuz' };
    return { texto: 'No veo un sujeto claro: buscá algo que se destaque', listo: false, puntaje: resultado.actual ? resultado.actual.total : 0, mostrarSugerencia: false, aviso: 'sinSujeto' };
  }
  const e = ESTILOS[estilo] || ESTILOS.recomendado;
  const actual = estilo === 'recomendado' ? resultado.actual : { caja: vista, ...puntuar(vista, resultado.datos, e) };
  // Inclinación: manda el acelerómetro si hay; si no, solo un horizonte largo
  // y claro (bordes de muebles o lomos de animales engañan con poca inclinación).
  let torcido = 0;
  if (nivel !== null) torcido = Math.abs(nivel) > 3 ? nivel : 0;
  else if (horizonte && horizonte.cobertura >= 0.75 && Math.abs(horizonte.angulo) >= 3 && Math.abs(horizonte.angulo) <= 15) torcido = horizonte.angulo;
  const parecido = iou(sugerido.caja, vista);
  // Cuanto más zoom, más tiene que ganar el recorte para que valga la pena.
  const z = vista.w / sugerido.caja.w;
  // Un objeto chico sobre la mesa necesita el zoom (sin él no hay sujeto): se exige menos.
  const sj = sugerido.sujeto && sugerido.sujeto.caja;
  const dd = resultado.datos;
  const chico = dd && dd.interior && sj && sj.w * sj.h < 0.03;
  // Con un sujeto confiable (persona u objeto) cerrar sobre él ya es la mejora.
  const firme = dd && dd.tipo && dd.tipo !== 'paisaje' && confiable(dd.objetos[0], dd);
  // La vista es más grande que el foco que corresponde: siempre se propone cerrar.
  const grande = z > 1.15;
  const mostrar = parecido < 0.85 && (estilo !== 'recomendado' || grande || sugerido.total - actual.total >= 3 + (firme ? 1.5 : 3) * Math.max(0, z - 1));
  const nombre = resultado.objetos.length ? NOMBRES[resultado.objetos[0].categoria] || resultado.objetos[0].categoria : null;

  let texto, aviso = null;
  // Sujeto cortado por el borde de lo que ve la cámara: ningún recorte lo
  // arregla, hay que mover el celular.
  const s0 = resultado.objetos[0], toca = s0 && !s0.masa && e.extra !== 'textura' ? s0 : null;
  const izq = toca && toca.x <= 0.004, der = toca && toca.x + toca.w >= 0.996;
  const cabeza = toca && toca.categoria === 'person' && toca.h > 0.35 && (toca.cara ? toca.cara.y <= 0.004 : toca.y <= 0.002);
  const costado = toca && izq !== der && toca.w < 0.5;
  const noEntra = resultado.objetos.length && !resultado.objetos[0].masa && e.extra !== 'textura' && Math.max(sugerido.partes.sujeto, actual.partes.sujeto) < 0.95;
  // Un auto o una taza de borde a borde: la cámara no lo ve entero.
  const deBordeABorde = toca && LLENAN.has(toca.categoria) && toca.x <= 0.012 && toca.x + toca.w >= 0.975;
  if (torcido) { texto = 'Enderezá el celular'; aviso = 'torcido'; }
  else if (cabeza) { texto = 'Apuntá un poco más arriba: la cabeza queda cortada'; aviso = 'cortado'; }
  else if (costado) { texto = `Mové el celular a la ${der ? 'derecha' : 'izquierda'}: el sujeto queda cortado`; aviso = 'cortado'; }
  else if (deBordeABorde) { texto = 'Alejate un paso: no entra entero'; aviso = 'noEntra'; }
  else if (noEntra) { texto = 'Alejate un poco: el sujeto no entra entero'; aviso = 'noEntra'; }
  else if (brillo < 0.16) { texto = 'Hay muy poca luz: buscá más luz o apoyá el celular'; aviso = 'pocaLuz'; }
  else if (mostrar) {
    const zoom = vista.w / sugerido.caja.w;
    const dx = (sugerido.caja.x + sugerido.caja.w / 2 - (vista.x + vista.w / 2)) / vista.w;
    const dy = (sugerido.caja.y + sugerido.caja.h / 2 - (vista.y + vista.h / 2)) / vista.h;
    const partes = [];
    if (zoom > 1.12) partes.push(`zoom ×${(Math.round(10 / sugerido.caja.w) / 10).toString().replace('.', ',')}`);
    else if (zoom < 0.88) partes.push('alejate un poco');
    if (Math.abs(dx) > 0.06) partes.push(dx > 0 ? 'mové a la derecha' : 'mové a la izquierda');
    if (Math.abs(dy) > 0.06) partes.push(dy > 0 ? 'apuntá más abajo' : 'apuntá más arriba');
    if (!partes.length) partes.push('seguí el cuadro amarillo');
    texto = partes.join(' · ');
    texto = texto[0].toUpperCase() + texto.slice(1);
  } else texto = '¡Buen encuadre! Sacá la foto';

  return {
    texto, aviso, listo: !mostrar && !torcido && !noEntra && !deBordeABorde && aviso !== 'cortado', puntaje: actual.total, mostrarSugerencia: mostrar && !noEntra,
    zoomSugerido: 1 / sugerido.caja.w, nombre, moverCamara: (sugerido.fuera || 0) > 0.01,
  };
}

// Con el tamaño elegido por el usuario (caja.w), busca la mejor posición cerca
// de donde está el cuadro: "ajustá el tamaño y yo lo acomodo".
export function refinarCaja(datos, estilo, caja, { radio = 0.12, paso = 0.01, afuera = 0.25 } = {}) {
  const s = caja.w, margen = afuera * s;
  let m = { caja, ...puntuar(caja, datos, estilo) };
  for (let dy = -radio; dy <= radio + 1e-9; dy += paso) {
    for (let dx = -radio; dx <= radio + 1e-9; dx += paso) {
      const c = { x: Math.min(1 - s + margen, Math.max(-margen, caja.x + dx)), y: Math.min(1 - s + margen, Math.max(-margen, caja.y + dy)), w: s, h: s };
      // Se prefiere moverse poco: el usuario ya eligió más o menos dónde.
      const r = puntuar(c, datos, estilo);
      const t = r.total - 8 * Math.hypot(dx, dy);
      if (t > m.total - 8 * Math.hypot(m.caja.x - caja.x, m.caja.y - caja.y)) m = { caja: c, ...r };
    }
  }
  return m;
}
