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
  return { mapa: normalizar(mapa), w, h, brillo, luma: L, detalle: detalleCrudo, color: color0, relieve, confianza };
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

function prepararObjetos(objetos) {
  const lista = objetos
    // En paisajes el detector inventa bastante (un velero "avión", una montaña
    // entera "avión", una flor "torta"): a lo que no es un ser vivo se le
    // exige más confianza y que no ocupe media foto (eso es fondo, no sujeto).
    .filter((o) => area(o) > 0.002 && (VIVIENTES.has(o.categoria) ? o.score >= 0.35 : o.score >= 0.55 && area(o) <= 0.4))
    .map((o) => ({ ...o, vivo: VIVIENTES.has(o.categoria), imp: o.score * Math.sqrt(area(o)) * (PESO_CLASE[o.categoria] || 1) }))
    .sort((a, b) => b.imp - a.imp);
  const max = lista.length ? lista[0].imp : 0;
  return lista.filter((o) => o.imp >= 0.15 * max);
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
const PUNTOS_OBJETO = [[1 / 3, 1 / 3, 1], [2 / 3, 1 / 3, 1], [1 / 3, 2 / 3, 1], [2 / 3, 2 / 3, 1], [0.5, 0.5, 0.88]];
const PUNTOS_VIVO = [[1 / 3, 1 / 3, 1], [2 / 3, 1 / 3, 1], [0.5, 1 / 3, 0.97], [0.5, 0.45, 0.85]];
const PUNTOS_TERCIOS = [[1 / 3, 1 / 3, 1], [2 / 3, 1 / 3, 1], [1 / 3, 2 / 3, 1], [2 / 3, 2 / 3, 1]];
const PUNTOS_CENTRO = [[0.5, 0.5, 1], [0.5, 1 / 3, 0.95], [0.5, 2 / 3, 0.9]];

const CAMPO = { x: 0, y: 0, w: 1, h: 1 };
const PESOS = { sujeto: 2.5, cortes: 2.5, tamano: 2, ubicacion: 2.5, bordes: 1.2, horizonte: 1, zoom: 1.5 };
// Debajo de esta confianza (ver relieveEnFranjas) no hay sujeto: no se inventa uno.
export const CONFIANZA_MINIMA = 0.15;
export const ZOOMS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3];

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
  detalle: { nombre: 'Detalle', q: [0.25, 0.95], zoomMin: 2, extra: 'textura', pesos: { textura: 3, tamano: 1, bordes: 0.6, zoom: 0.4 } },
};

// Todo lo que la búsqueda necesita, calculado una vez por cuadro.
// anchoCampo: ancho del campo en píxeles de la cámara (para saber cuánta
// definición se pierde con el zoom); sin él se supone una cámara de celular.
export function prepararDatos({ sal, objetos = [], horizonte = null, anchoCampo = 1500 }) {
  const objs = prepararObjetos(objetos);
  const confianza = sal.confianza ?? 1;
  return {
    int: integral(sal), intDet: integral({ mapa: sal.detalle, w: sal.w, h: sal.h }),
    luma: sal.luma, w: sal.w, h: sal.h, objetos: objs, anchoCampo,
    sujetoSal: objs.length || confianza < CONFIANZA_MINIMA ? null : sujetoPorSaliencia(sal), horizonte,
    confianza: objs.length ? 1 : confianza,
  };
}

// Cuánto cuesta el zoom: poco si sobra definición, mucho si la foto va a
// quedar chica. Un ×2 sobre un campo de 1080 px da una foto de 540 px.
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

// Puntúa un recorte c = {x, y, w, h} con un estilo. Devuelve { total 0..100, partes, sujeto }.
export function puntuar(c, datos, estilo = ESTILOS.recomendado) {
  const { int, objetos, sujetoSal, horizonte } = datos;
  const partes = {};
  const fr = (o) => area(interseccion(o, c)) / (area(o) || 1);

  let grupo = null, principal = null;
  if (objetos.length) {
    principal = objetos[0];
    const dentro = objetos.filter((o) => fr(o) >= 0.9);
    const miembros = dentro.length ? dentro : [principal];
    const caja = miembros.reduce((u, o) => {
      const x = Math.min(u.x, o.x), y = Math.min(u.y, o.y);
      return { x, y, w: Math.max(u.x + u.w, o.x + o.w) - x, h: Math.max(u.y + u.h, o.y + o.h) - y };
    }, { ...miembros[0] });
    let px = 0, py = 0, s = 0;
    for (const o of miembros) {
      px += o.imp * (o.x + o.w / 2);
      py += o.imp * (o.vivo ? o.y + 0.22 * o.h : o.y + o.h / 2);
      s += o.imp;
    }
    grupo = { caja, punto: [px / s, py / s], vivo: miembros.some((o) => o.vivo), miembros };
    // El sujeto principal tiene que entrar; si no, todo lo demás pierde valor.
    partes.sujeto = fr(principal);
    // Cortar a alguien por la mitad es lo peor; cortar un objeto, un poco menos.
    let peor = 0;
    for (const o of objetos) {
      const f = fr(o);
      if (f > 0.06 && f < 0.93) peor = Math.max(peor, (o.vivo ? 1 : 0.6) * Math.min(1, o.imp / principal.imp + 0.3));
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
    partes.zoom = costoZoom(1 / c.w, datos.anchoCampo);
    return { total: Math.round(20 * (0.5 + 0.5 * hz) * partes.zoom), partes, sujeto: null };
  }

  // Tamaño: que el sujeto ocupe la parte que pide el estilo.
  const enCuadro = interseccion(grupo.caja, c);
  const q = area(enCuadro) / area(c);
  const [qMin, qMax] = estilo.q;
  partes.tamano = q < qMin ? q / qMin : q <= qMax ? 1 : Math.max(0, 1 - (q - qMax) / 0.45);

  // Ubicación del punto fuerte (cara o centro) en un punto fuerte del estilo.
  const u = (grupo.punto[0] - c.x) / c.w, v = (grupo.punto[1] - c.y) / c.h;
  const puntos = estilo.puntos || (grupo.vivo ? PUNTOS_VIVO : PUNTOS_OBJETO);
  if (u < 0 || u > 1 || v < 0 || v > 1) partes.ubicacion = 0;
  else {
    let m = 0;
    for (const [pu, pv, p] of puntos) m = Math.max(m, p * gauss(Math.hypot(u - pu, v - pv), 0.08));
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
      for (const t of estilo.horizonte || [1 / 3, 2 / 3]) m = Math.max(m, gauss(vh - t, 0.05));
      partes.horizonte = m;
    } else if (estilo.requiere === 'horizonte') partes.horizonte = 0;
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

  // El zoom digital pierde definición: solo vale si mejora de verdad.
  partes.zoom = costoZoom(1 / c.w, datos.anchoCampo);

  let suma = 0, pesos = 0;
  for (const [k, val] of Object.entries(partes)) {
    const p = estilo.pesos[k] ?? PESOS[k] ?? 0;
    suma += p * val; pesos += p;
  }
  // Un sujeto cortado o mal ubicado arrastra todo el puntaje (no se compensa
  // con bordes limpios o un buen horizonte). En Detalle se recorta a propósito.
  const factor = estilo.extra === 'textura'
    ? 0.8 + 0.2 * partes.ubicacion
    : (0.35 + 0.65 * partes.sujeto) * (0.6 + 0.4 * partes.ubicacion);
  // Lo que queda fuera de lo que ve la cámara es desconocido: se apuesta con cautela.
  const fuera = 1 - area(interseccion(c, CAMPO)) / area(c);
  // Un sujeto que apenas se despega del fondo tampoco da una gran foto.
  const conf = 0.55 + 0.45 * (datos.confianza ?? 1);
  return { total: Math.round((suma / pesos) * 100 * factor * conf * (1 - 0.35 * fuera)), partes, sujeto: grupo, principal, fuera };
}

// Busca el mejor recorte de un estilo: primero una grilla gruesa de todos los
// zooms y posiciones (también algo fuera del campo, para saber hacia dónde mover
// la cámara) y después afina alrededor de los mejores.
// `afuera`: cuánto puede salirse del campo (fracción del lado); 0 = solo adentro.
export function buscar(datos, estilo, { zoomMax = 2, afuera = 0.25 } = {}) {
  const zooms = ZOOMS.filter((z) => z >= (estilo.zoomMin || 1) - 1e-6 && z <= zoomMax + 1e-6);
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
    case 'simetrico': return (m.partes.simetria || 0) >= 0.7;
    case 'detalle': return zoomMax >= 2 && (m.partes.textura || 0) >= 0.45;
    default: return false;
  }
}

// Mejor recorte de cada estilo más el puntaje de la vista actual.
export function buscarEstilos({ sal, objetos = [], horizonte = null, vista = { ...CAMPO }, zoomMax = 2, afuera = 0.25, estilos = Object.keys(ESTILOS), anchoCampo }) {
  const datos = prepararDatos({ sal, objetos, horizonte, anchoCampo });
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
  const mostrar = parecido < 0.85 && (estilo !== 'recomendado' || sugerido.total - actual.total >= 6 + 8 * Math.max(0, z - 1));
  const nombre = resultado.objetos.length ? NOMBRES[resultado.objetos[0].categoria] || resultado.objetos[0].categoria : null;

  let texto, aviso = null;
  const noEntra = resultado.objetos.length && e.extra !== 'textura' && sugerido.partes.sujeto < 0.95;
  if (torcido) { texto = 'Enderezá el celular'; aviso = 'torcido'; }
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
    texto, aviso, listo: !mostrar && !torcido && !noEntra, puntaje: actual.total, mostrarSugerencia: mostrar && !noEntra,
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
