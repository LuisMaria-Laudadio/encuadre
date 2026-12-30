// Cuentas de la cámara, sin DOM (se prueban en Node: tests/camara.test.mjs).
//
// - Zoom híbrido: la lente (constraint `zoom`) hace la parte centrada del zoom
//   y el digital (recorte del campo) el resto, para el encuadre fino y el
//   seguimiento. Todo lo que está en coordenadas 0..1 del campo se reescala
//   cuando cambia la lente.
// - Foto en alta: el mismo recorte del video, llevado a los píxeles de la foto
//   de ImageCapture.takePhoto(), y una comprobación de que se parecen.
// - Quietud: el giro del teléfono (devicemotion) para disparar sin trepidación.

// Botones de zoom sin lente (zoom solo digital), como siempre.
export const ZOOMS_DIGITALES = [1, 1.5, 2, 3];
// Con lente, los de la cámara del iPhone: 0,5× (ultra gran angular), 1×, 2×, 3×, 5×.
const ZOOMS_LENTE = [0.5, 1, 2, 3, 5];

const limitar = (v, a, b) => Math.min(b, Math.max(a, v));

// El rango de `getCapabilities().zoom`, si sirve: tiene que estar en "veces"
// con 1 = la cámara principal (iOS: 0,5 a 10; Android: 1 a 8). Las webcams con
// PTZ informan otras unidades (100 a 500): esas se ignoran y queda el digital.
export function rangoZoom(cap) {
  if (!cap || typeof cap.max !== 'number' || !Number.isFinite(cap.max)) return null;
  const min = typeof cap.min === 'number' && Number.isFinite(cap.min) ? cap.min : 1; // una sola lente: iOS no informa el mínimo
  if (min > 1 + 1e-6 || min <= 0 || cap.max <= 1.05 || cap.max > 20) return null;
  return { min, max: cap.max };
}

// Botones de zoom (zoom total, con 1 = la principal) que entran en `totalMax`.
export function botonesZoom(rango, totalMax) {
  const base = rango ? ZOOMS_LENTE.filter((z) => z >= rango.min - 0.05) : ZOOMS_DIGITALES;
  return base.filter((z) => z <= totalMax + 1e-6);
}

// La lente pasa de un zoom a otro `f` veces mayor: el zoom es centrado, así que
// lo que estaba en x del campo queda en 0.5 + (x − 0.5)·f, y los tamaños por f.
export function escalarCaja(c, f) {
  if (f === 1) return c;
  return { ...c, x: 0.5 + (c.x - 0.5) * f, y: 0.5 + (c.y - 0.5) * f, w: c.w * f, h: c.h * f };
}

export const centrada = (w, h = w) => ({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });

// Que una vista entre en el campo (una lente que cambió pudo dejarla afuera).
export function dentroDelCampo(c) {
  const w = Math.min(1, c.w), h = Math.min(1, c.h);
  return { x: limitar(c.x, 0, 1 - w), y: limitar(c.y, 0, 1 - h), w, h };
}

// Zoom de lente para encuadrar `caja` (en el campo actual, visto con la lente
// en `actual`): el mayor zoom centrado que todavía la contiene, con `margen`
// de aire para seguirla cuando se mueve la mano, sin pasarse del zoom total
// pedido y dentro del rango. Si la caja entra en el 1×, no se baja del 1× (la
// principal es la mejor lente). Cambios chicos (< 4 %) no valen el salto.
export function opticoPara(caja, actual, rango, margen = 0.2) {
  if (!rango) return actual;
  const b = escalarCaja(caja, 1 / actual); // en el campo del 1×
  const medio = Math.max(0.5 - b.x, b.x + b.w - 0.5, 0.5 - b.y, b.y + b.h - 0.5);
  if (!(medio > 0)) return actual;
  let z = Math.min(1 / (2 * medio * (1 + margen)), 1 / Math.max(b.w, b.h));
  if (medio <= 0.5) z = Math.max(1, z);
  else z = 1 / (2 * medio); // no entra en el 1×: hace falta la más abierta que la contenga
  z = limitar(z, rango.min, rango.max);
  return Math.abs(z / actual - 1) < 0.04 ? actual : z;
}

// Recorte de la foto de takePhoto() (en sus píxeles) que corresponde a `rect`
// del video (en píxeles del video). Si las proporciones difieren, la foto se
// recorta centrada a la del video primero (el video suele ser un recorte
// centrado del sensor). Si una está girada respecto de la otra, null: no se
// puede saber para qué lado, mejor el cuadro del video.
export function recorteFoto(rect, video, foto) {
  if (!video.w || !video.h || !foto.w || !foto.h) return null;
  const vr = video.w / video.h, fr = foto.w / foto.h;
  const girada = (vr > 1.05 && fr < 0.95) || (vr < 0.95 && fr > 1.05);
  if (girada) return null;
  let cx = 0, cy = 0, cw = foto.w, ch = foto.h;
  if (fr > vr) { cw = foto.h * vr; cx = (foto.w - cw) / 2; } else { ch = foto.w / vr; cy = (foto.h - ch) / 2; }
  const sx = cw / video.w, sy = ch / video.h;
  return { x: cx + rect.x * sx, y: cy + rect.y * sy, w: rect.w * sx, h: rect.h * sy };
}

// El mismo rectángulo en una imagen espejada horizontalmente.
export const espejarRect = (r, ancho) => ({ ...r, x: ancho - r.x - r.w });

// Tamaño del canvas de la foto: sin achicar, salvo que pase de `ladoMax` de
// lado o `areaMax` de área (iOS no crea canvas de más de 16,7 MP y limita la
// memoria total de canvas).
export function tamanoSalida(w, h, ladoMax = 4096, areaMax = 4096 * 3072) {
  const s = Math.min(1, ladoMax / Math.max(w, h), Math.sqrt(areaMax / (w * h)));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

// Luminancia de una imagen RGBA chica.
export function grises(rgba) {
  const n = rgba.length >> 2, g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

// Parecido entre dos imágenes del mismo tamaño (correlación de Pearson, de −1
// a 1): no le importan el brillo ni el contraste, que en la foto procesada
// cambian. `desvio` es el de la referencia: si es casi 0 (cielo liso) no hay
// con qué comparar.
export function parecido(a, b) {
  const n = Math.min(a.length, b.length);
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  const desvio = Math.sqrt(saa / n);
  return { r: saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0, desvio };
}

// Elige entre las versiones de la foto (directa y, en la frontal, espejada) la
// que coincide con lo que mostraba el video. null = ninguna: usar el video.
export function elegirVersion(ref, versiones, minimo = 0.5) {
  let mejor = null;
  for (const v of versiones) {
    const p = parecido(ref, v.gris);
    if (!mejor || p.r > mejor.parecido) mejor = { ...v, parecido: p.r, desvio: p.desvio };
  }
  if (!mejor) return null;
  if (mejor.desvio < 4) return versiones[0]; // escena lisa: no se puede comparar, va la directa
  return mejor.parecido >= minimo ? mejor : null;
}

// Giro del teléfono en °/s (rotationRate de devicemotion), o null sin dato.
export function magnitudGiro(r) {
  if (!r) return null;
  const a = r.alpha, b = r.beta, g = r.gamma;
  if (a == null && b == null && g == null) return null;
  return Math.hypot(a || 0, b || 0, g || 0);
}

// Promedio móvil por tiempo (sube y baja igual con 30 o 100 eventos por segundo).
export function suavizar(antes, v, dt, tau = 120) {
  if (antes == null || !(dt > 0) || dt > 500) return v;
  return antes + (v - antes) * (1 - Math.exp(-dt / tau));
}

// Cuánto giro se tolera para decir "quieto": con más zoom, menos (el temblor
// se amplifica en la foto).
export const umbralQuieto = (zoom) => Math.max(3, 10 / Math.sqrt(Math.max(1, zoom)));

// ---------- Seguir y apuntar a la toma ----------

export const limitarAlCampo = (c) => ({ x: Math.min(1 - c.w, Math.max(0, c.x)), y: Math.min(1 - c.h, Math.max(0, c.y)), w: c.w, h: c.h });

// Cuánto se sale el cuadro del campo de la cámara (en fracción del campo).
export function desvio(c) {
  const m = limitarAlCampo(c);
  return Math.max(Math.abs(c.x - m.x), Math.abs(c.y - m.y));
}

// ¿Hace falta que la persona mueva el celular para que la toma entre en el
// campo? `ms`: hace cuánto que se le está pidiendo. Lo que falta se mide en
// partes de la toma: si es poco, conviene acercarse igual al borde del campo
// (el corrimiento casi no se nota) antes que dejar la app esperando. Pasado
// APUNTAR_MS se acepta bastante más. Si falta más de un tercio, el sujeto
// quedaría cortado: se sigue pidiendo.
export const APUNTAR_MS = 1200;
export function decidirApuntado(c, ms) {
  const m = limitarAlCampo(c);
  const falta = Math.max(Math.abs(c.x - m.x) / c.w, Math.abs(c.y - m.y) / c.h);
  return falta > (ms >= APUNTAR_MS ? 0.33 : 0.12);
}

// Guía para centrar la toma: de la mira (el centro del visor) al centro del
// cuadro `d` (0..1 de la pantalla). `falta`: distancia en partes del ancho.
export const GUIA = { minima: 0.07, centro: 0.05, suelta: 0.08, firme: 260, espera: 9000, avance: 5000 };
export function guiaHacia(d, ancho, alto) {
  const dx = (d.x + d.w / 2 - 0.5) * ancho, dy = (d.y + d.h / 2 - 0.5) * alto, largo = Math.hypot(dx, dy);
  const partes = [];
  // Solo se nombra un lado si pesa: "arriba y a la izquierda" cuando va en diagonal.
  if (Math.abs(dy) > 0.38 * largo) partes.push(dy > 0 ? 'abajo' : 'arriba');
  if (Math.abs(dx) > 0.38 * largo) partes.push(dx > 0 ? 'a la derecha' : 'a la izquierda');
  const hacia = partes.length === 1 && partes[0][1] !== ' ' ? 'hacia ' + partes[0] : partes.join(' y ');
  return { dx, dy, falta: largo / ancho, hacia };
}

// Un paso de la guía: se da por centrada recién cuando la mira se queda un
// momento sobre el centro (y no se suelta por un temblor). Si no hay avance por
// un rato, no se insiste más. Devuelve { fin, centrada }.
export function pasoGuia(g, falta, ahora) {
  if (g.vence === undefined) { g.vence = ahora + GUIA.espera; g.menor = falta; g.desde = 0; }
  if (falta < g.menor - 0.02) { g.menor = falta; g.vence = Math.max(g.vence, ahora + GUIA.avance); }
  if (falta > (g.desde ? GUIA.suelta : GUIA.centro)) g.desde = 0;
  else if (!g.desde) g.desde = ahora;
  const centrada = !!g.desde && ahora - g.desde >= GUIA.firme;
  return { centrada, fin: centrada || (!g.desde && ahora >= g.vence) };
}

// El cuadro que se muestra: va hacia el objetivo de a poco en cada cuadro de
// pantalla (el seguimiento lo mide unas 11 veces por segundo, y dibujarlo tal
// cual lo haría avanzar a saltos). Otra `epoca` = otra toma: arranca de cero.
export function seguirSuave(antes, objetivo, ahora, epoca, tau = 60) {
  if (!antes || antes.epoca !== epoca) return { ...objetivo, t: ahora, epoca };
  const k = 1 - Math.exp(-Math.max(0, ahora - antes.t) / tau);
  return { ...objetivo, x: antes.x + (objetivo.x - antes.x) * k, y: antes.y + (objetivo.y - antes.y) * k, t: ahora, epoca };
}

// Cada cuánto leer un cuadro de la cámara: leerlo frena el hilo de la interfaz,
// así que en un teléfono donde cuesta se lee menos seguido (hasta un 10 % del tiempo).
export const cadaLectura = (costo, minimo) => Math.min(250, Math.max(minimo, (costo || 0) * 10));

// ¿`a` está adentro de `b`?
export const contenida = (a, b, e = 1e-3) => a.x >= b.x - e && a.y >= b.y - e && a.x + a.w <= b.x + b.w + e && a.y + a.h <= b.y + b.h + e;

// Transformación CSS (origen 0 0) para que una capa dibujada con la vista
// `desde` acompañe al video cuando la vista pasa a ser `v`.
export function transformFoco(desde, v, ancho, alto, espejo = false) {
  const sx = desde.w / v.w, sy = desde.h / v.h;
  let x = (desde.x - v.x) / v.w;
  if (espejo) x = 1 - sx - x;
  const y = (desde.y - v.y) / v.h;
  return `translate3d(${(x * ancho).toFixed(2)}px,${(y * alto).toFixed(2)}px,0) scale(${sx.toFixed(5)},${sy.toFixed(5)})`;
}
