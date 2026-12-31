// Análisis de un cuadro de la escena, sin nada del navegador: corre en un
// Web Worker (trabajador.js) para no trabar la vista previa, o en el hilo
// principal si el navegador no soporta workers de módulo.
//
// Entrada: píxeles RGBA chicos del campo (p. ej. 64×85), objetos detectados en
// coordenadas 0..1 del campo, la vista actual y el estilo elegido.
// Salida: datos simples (se pueden mandar por postMessage).

import { esPedazo, mapaSaliencia, reforzarConObjetos, detectarHorizonte, buscarEstilos, estabilizar, puntuar, consejoEscena, refinarCaja, iou, prepararDatos, conjuntoDe, ESTILOS, NOMBRES, FONDOS } from './escena.js';
import { sugerirPreset } from './presets.js';
import { describir } from './describir.js';

const simple = (m) => (m ? { caja: m.caja, total: m.total, fuera: m.fuera || 0 } : null);

// Mesa (o escritorio) donde está apoyado el sujeto: una "mesa" detectada
// (aunque el detector dude) que contiene el pie del sujeto.
function apoyo(caja, objetos) {
  const px = caja.x + caja.w / 2, py = caja.y + caja.h;
  const mesa = objetos.find((o) => o.categoria === 'dining table' && o.score >= 0.3
    && px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h + 0.03);
  return mesa ? 'la mesa' : null;
}

// Cómo llamar a lo que vio el detector, o null si no está claro. Entre 0,6 y 0,72 se
// equivoca seguido (una abeja "pájaro", llaves "tijeras"): un nombre equivocado es peor
// que ninguno. Un animal dudoso es "animal"; lo que casi nunca confunde pide menos.
const FACILES = new Set(['person', 'boat', 'cup', 'chair', 'couch', 'potted plant', 'cat', 'elephant']);
// Adentro, una taza se reconoce bien aunque dude; un bowl o un florero, no.
function nombreSeguro(o, interior = false) {
  if (!o || o.mancha || !o.categoria) return null;
  const nombre = o.nombre || NOMBRES[o.categoria] || null;
  if (o.score >= (FACILES.has(o.categoria) ? 0.6 : 0.72) || (interior && o.categoria === 'cup' && o.score >= 0.4)) return nombre;
  return o.vivo && o.categoria !== 'person' && o.score >= 0.5 ? 'animal' : null;
}

// Sujeto de un recorte en forma simple, con nombre solo si el detector está seguro.
// crudos: los objetos tal como vinieron del detector (para saber si hay una mesa).
function sujetoDe(m, crudos = [], interior = false) {
  const s = m && m.sujeto;
  if (!s) return null;
  const p = m.principal;
  const nombre = p && s.miembros && s.miembros.includes(p) ? nombreSeguro(p, interior) : null;
  // Una cosa concreta: un objeto detectado (no una persona) o una mancha compacta.
  const objeto = !!p && interior && (p.mancha || !p.vivo) && s.caja.w * s.caja.h < 0.15;
  return { caja: s.caja, nombre, vivo: !!(p && p.vivo), objeto, sobre: p && p.categoria !== 'dining table' ? apoyo(s.caja, crudos) : null };
}

// ---------- Mirar con la ultra gran angular ----------
//
// Con la lente de 0,5× entra el doble de escena. El motor está afinado para lo
// que ve la cámara principal, así que el campo se parte en ventanas de 1×: se
// analiza cada una como siempre y queda la que da la mejor foto. Las cajas
// entran y salen en coordenadas del campo entero.

const adentro = (v) => (c) => c && { ...c, x: (c.x - v.x) / v.w, y: (c.y - v.y) / v.h, w: c.w / v.w, h: c.h / v.h };
const afueraDe = (v) => (c) => c && { ...c, x: v.x + c.x * v.w, y: v.y + c.y * v.h, w: c.w * v.w, h: c.h * v.h };
const ENTERA = { x: 0, y: 0, w: 1, h: 1 };
const caraEn = (m, v, c) => c && { ...m(c), ...(c.ojos ? { ojos: [(c.ojos[0] - v.x) / v.w, (c.ojos[1] - v.y) / v.h] } : {}) };

// Los objetos que se ven en la ventana, recortados a ella.
function objetosEn(v, objetos) {
  const m = adentro(v), lista = [];
  for (const o of objetos) {
    const x = Math.max(o.x, v.x), y = Math.max(o.y, v.y), w = Math.min(o.x + o.w, v.x + v.w) - x, h = Math.min(o.y + o.h, v.y + v.h) - y;
    if (w <= 0 || h <= 0 || w * h < 0.35 * o.w * o.h) continue;
    const n = { ...o, ...m({ x, y, w, h }) };
    if (o.cara) n.cara = caraEn(m, v, o.cara);
    if (o.junto) n.junto = o.junto.map((c) => caraEn(m, v, c));
    lista.push(n);
  }
  return lista;
}

function pixelesDe(v, rgba, w, h) {
  const W = Math.round(v.w * w), H = Math.round(v.h * h), x0 = Math.min(w - W, Math.round(v.x * w)), y0 = Math.min(h - H, Math.round(v.y * h));
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) px.set(rgba.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + W) * 4), y * W * 4);
  return { rgba: px, w: W, h: H };
}

// El campo entero a la medida de una ventana (promedio de bloques).
function achicar(rgba, w, h, W, H) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W)), y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    for (let c = 0; c < 4; c++) {
      let s = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) s += rgba[(j * w + i) * 4 + c];
      px[(y * W + x) * 4 + c] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return px;
}

// Cuánto interés hay en una caja, de 0 a 1 (1 = la zona más llamativa de ese tamaño).
function densidad(mapa, w, h) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let f = 0; for (let x = 0; x < w; x++) { f += mapa[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + f; } }
  const media = (c) => {
    const x0 = Math.max(0, Math.round(c.x * w)), y0 = Math.max(0, Math.round(c.y * h)), x1 = Math.min(w, Math.round((c.x + c.w) * w)), y1 = Math.min(h, Math.round((c.y + c.h) * h)), W = w + 1;
    return x1 > x0 && y1 > y0 ? (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0)) : 0;
  };
  const vistos = new Map();
  const pico = (l) => {
    const k = Math.round(l * 20) / 20;
    if (vistos.has(k)) return vistos.get(k);
    let m = { v: 0, x: 0.5, y: 0.5 };
    for (let y = 0; y <= 1 - k + 1e-9; y += 0.04) for (let x = 0; x <= 1 - k + 1e-9; x += 0.04) { const v = media({ x, y, w: k, h: k }); if (v > m.v) m = { v, x: x + k / 2, y: y + k / 2 }; }
    vistos.set(k, m);
    return m;
  };
  return { pico, en: (c) => { const p = pico(c.w).v; return p > 0 ? Math.min(1, media(c) / p) : 0; } };
}

// La punta de una torre (o de una montaña alta): si hay una, el cuadro la muestra.
const puntaDe = ({ punta: p }) => (p && p.y > 0.03 && p.y < 0.6 ? p : null);

// Ventana a la medida de un conjunto: cuadrada en fracciones, con aire alrededor.
function ventanaPara(u, lado) {
  const l = Math.min(1, Math.max(lado, 1.3 * Math.max(u.w, u.h))), en = (v) => Math.min(1 - l, Math.max(0, v - l / 2));
  return { x: en(u.x + u.w / 2), y: en(u.y + u.h / 2), w: l, h: l };
}
// El cuadro `c` corrido (o abierto) lo mínimo para que `u` entre con aire. Es el
// mismo objeto si ya estaba bien.
function conAire(u, c) {
  const l = Math.min(1, Math.max(c.w, 1.14 * Math.max(u.w, u.h))), aire = 0.05 * l;
  const lugar = (a, w, x) => Math.min(1 - l, Math.max(0, Math.min(a - Math.min(aire, (l - w) / 2), Math.max(a + w + Math.min(aire, (l - w) / 2) - l, x - (l - c.w) / 2))));
  const x = lugar(u.x, u.w, c.x), y = lugar(u.y, u.h, c.y);
  return Math.abs(x - c.x) + Math.abs(y - c.y) + (l - c.w) < 0.004 ? c : { ...c, x, y, w: l, h: l };
}
const parteDe = (o, c) => (Math.max(0, Math.min(o.x + o.w, c.x + c.w) - Math.max(o.x, c.x)) * Math.max(0, Math.min(o.y + o.h, c.y + c.h) - Math.max(o.y, c.y))) / (o.w * o.h || 1);

export function ventanasDe(lado, objetos = [], picos = [], punta = null) {
  const libre = 1 - lado, lista = [];
  const sumar = (x, y) => {
    x = Math.min(libre, Math.max(0, x)); y = Math.min(libre, Math.max(0, y));
    if (lista.every((v) => Math.hypot(v.x - x, v.y - y) > 0.09)) lista.push({ x, y, w: lado, h: lado });
  };
  // Primero alrededor de lo que se reconoció, después el resto de la escena.
  for (const o of objetos.filter((q) => q.score >= 0.5 && Math.max(q.w, q.h) < 0.9 * lado).slice(0, 3)) sumar(o.x + o.w / 2 - lado / 2, o.y + o.h / 2 - lado / 2);
  if (punta) sumar(punta.x - lado / 2, punta.y - 0.12);
  for (const p of picos) sumar(p.x - lado / 2, p.y - lado / 2);
  for (const y of [0.5, 0, 1]) for (const x of [0.5, 0, 1]) sumar(x * libre, y * libre);
  return lista;
}

// ---------- El gusto ----------
//
// El motor conoce reglas (no cortar, tercios, horizonte) y la red aprendió de
// fotos de verdad (gusto.js). El motor propone cuadros; la red, que los mira
// enteros, desempata y los acomoda. La nota de la red solo compara recortes de una
// misma escena, así que se mide contra los demás candidatos: cuántos desvíos por
// encima del promedio. Así vale igual si se reentrena y cambia la escala.
export const PESO_GUSTO = 10; // puntos de las reglas por cada desvío
const TOPE_GUSTO = 3;         // una nota rarísima no puede tapar todas las reglas
const ACERCAR = 6; // entre cuadros chicos, a igual belleza, el que usa más zoom (por cada vez que se duplica)
const DESVIO_MINIMO = 1;      // si le gustan todos parecido, que no invente diferencias

// Cuántos recortes mira la red por búsqueda: con SIMD cuestan ~1 ms; sin SIMD, ~10.
const RECORTES = { rapida: 100, lenta: 50 };
const PISO = 22;
const ANIMALES = new Set(['bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe']);
const horizonteFirme = (h) => (h && h.cobertura >= 0.6 && Math.abs(h.angulo) < 6 && h.y > 0.15 && h.y < 0.8 ? h : null);

// Una cara no se corta, y la principal no se queda afuera por más linda que sea la otra foto.
function cuidarCaras(objetos) {
  const caras = (objetos || []).filter((o) => o.categoria === 'person' && o.score >= 0.4).flatMap((o) => [o.cara, ...(o.junto || [])]).filter((q) => q && q.h > 0.03);
  const mayor = [...caras].sort((a, b) => b.w * b.h - a.w * a.h)[0];
  return (c) => (caras.some((q) => { const f = parteDe(q, c); return f > 0.03 && f < 0.97; }) ? -30 : 0) + (mayor && parteDe(mayor, c) <= 0.03 ? -20 : 0);
}

// probados: [{ nota, a, r, v, extra }]. mirar: caja del campo → nota de la red.
// Devuelve { p, caja, puntos } con el mejor cuadro (en el campo entero).
function elegirConGusto(probados, mirar, { menor = 0.1, peso = PESO_GUSTO, recortes = RECORTES.lenta, caras = () => 0 } = {}) {
  // menor: lo más chico que puede proponer (sin nada reconocido, un pedacito es una mancha).
  const vistos = new Map();
  const gusto = (c) => {
    const k = [c.x, c.y, c.w].map((n) => Math.round(n * 200)).join();
    if (!vistos.has(k)) vistos.set(k, mirar(c));
    return vistos.get(k);
  };
  const buenos = [...probados].sort((x, y) => y.nota - x.nota).slice(0, 7), lista = [];
  const reglasDe = (p, caja) => { const total = p.a.nota(adentro(p.v)(caja)); return { total, reglas: total + p.extra(caja) + caras(caja) }; };
  const evaluar = (p, caja) => ({ p, caja, ...reglasDe(p, caja), gusto: gusto(caja) });
  for (const p of buenos) {
    if (p.r.consejo.aviso) continue;
    const cajas = [ENTERA, ...[p.r.sugerido, ...Object.values(p.r.estilos)].filter(Boolean).map((s) => s.caja)].map(afueraDe(p.v)), distintas = [];
    for (const { x, y, w, h } of cajas) if (distintas.every((o) => Math.abs(o.x - x) + Math.abs(o.y - y) + Math.abs(o.w - w) > 0.05)) distintas.push({ x, y, w, h });
    for (const c of distintas.slice(0, 5)) if (c.w >= menor) lista.push(evaluar(p, c));
  }
  if (!lista.length) return null;
  // (Darle más cuadros de una grilla empeora: la red encuentra cielos con ramas o
  // pedazos de roca que las reglas no propondrían.)
  const media = lista.reduce((s, o) => s + o.gusto, 0) / lista.length;
  const desvio = Math.max(DESVIO_MINIMO, Math.sqrt(lista.reduce((s, o) => s + (o.gusto - media) ** 2, 0) / lista.length));
  const relativa = (g) => TOPE_GUSTO * Math.tanh((g - media) / desvio / TOPE_GUSTO); // se aplana, pero no pierde el orden
  const puntos = (o) => o.reglas + peso * relativa(o.gusto) + ACERCAR * Math.max(0, Math.log2(0.6 / o.caja.w));
  const orden = () => lista.sort((x, y) => puntos(y) - puntos(x));
  // Los mejores se mueven un poco para cada lado, y un poco más abiertos o cerrados.
  // Se sale desde lugares distintos de la escena, no tres veces del mismo.
  for (const [paso, cuantos] of recortes >= 100 ? [[0.12, 4], [0.06, 3], [0.03, 2]] : [[0.12, 3], [0.06, 2]]) {
    const salidas = [];
    for (const o of orden()) if (salidas.length < cuantos && salidas.every((q) => iou(q.caja, o.caja) < 0.6)) salidas.push(o);
    for (const o of salidas) {
      const c = o.caja, l = c.w;
      for (const [dx, dy, k] of [[paso, 0, 1], [-paso, 0, 1], [0, paso, 1], [0, -paso, 1], [0, 0, 1 + paso], [0, 0, 1 - paso]]) {
        const w = Math.min(1, l * k), x = Math.min(1 - w, Math.max(0, c.x + dx * l + (l - w) / 2)), y = Math.min(1 - w, Math.max(0, c.y + dy * l + (l - w) / 2));
        if (vistos.size < recortes && w >= menor && Math.abs(x - c.x) + Math.abs(y - c.y) + Math.abs(w - l) > 0.004) lista.push(evaluar(o.p, { x, y, w, h: w }));
      }
    }
  }
  const m = orden()[0];
  return { ...m, puntos: puntos(m), notaGusto: (c) => relativa(gusto(c)) };
}

// gusto: la red (crearGusto), o null para usar solo las reglas.
export function crearAnalizador({ gusto = null, peso = PESO_GUSTO } = {}) {
  let elegido = null; // lo que decidió la red en el último análisis
  let previo = null;  // la última búsqueda, { d, r }: volver a "Recomendado" da la misma foto
  const recortes = gusto && gusto.simd ? RECORTES.rapida : RECORTES.lenta;
  // Pone el cuadro elegido por la red como sugerencia de esa ventana.
  // (vista: lo que se está viendo; si el elegido es ese mismo cuadro, ya está bien así.)
  function aplicar(p, e, vista = ENTERA) {
    const m = adentro(p.v), caja = m(e.caja), r = p.r, entera = Math.abs(caja.x - vista.x) + Math.abs(caja.y - vista.y) + Math.abs(caja.w - vista.w) < 0.03;
    const s = { ...(r.sugerido || {}), caja, total: Math.round(Math.max(e.total, r.consejo.puntaje || 0)) };
    r.estilos = { ...r.estilos };
    if (r.estilo === 'recomendado') r.estilos.recomendado = s;
    // Las otras opciones también se ordenan con la red.
    for (const [k, o] of Object.entries(r.estilos)) if (o && k !== r.estilo) r.estilos[k] = { ...o, total: Math.round(o.total + peso * (e.notaGusto(afueraDe(p.v)(o.caja)) - e.notaGusto(e.caja)) * 0.5) };
    r.sugerido = s; r.consejo = { ...r.consejo, mostrarSugerencia: !entera };
    elegido = e;
  }
  let uno = crearUno(), ventana = null, entero = null; // la ventana ganadora del último análisis amplio y lo que no se puede partir
  function volver(r) {
    if (!r || !ventana) return r;
    const m = afueraDe(ventana), t = (s) => s && { ...s, caja: m(s.caja) };
    if (r.refinada !== undefined) return { ...r, refinada: t(r.refinada) };
    return {
      ...r, objetos: r.objetos.map(m), sujeto: t(r.sujeto), sugerido: t(r.sugerido), entera: ventana,
      estilos: Object.fromEntries(Object.entries(r.estilos).map(([k, e]) => [k, t(e)])),
      horizonte: r.horizonte && { ...r.horizonte, y: ventana.y + r.horizonte.y * ventana.h },
    };
  }
  // base: con qué zoom se ve el campo (0,5 = la ultra gran angular). `rgba` tiene
  // que venir más grande en la misma proporción.
  function amplio({ base, ...d }) {
    const t0 = Date.now();
    let mejor = null;
    const probados = [];
    const probar = (v, px, extra) => {
      const a = crearUno(), r = a.analizar({ ...d, ...px, objetos: objetosEn(v, d.objetos || []), vista: ENTERA });
      const total = r.sugerido ? r.sugerido.total : r.consejo.puntaje || 0;
      // La persona ya está apuntando a lo que le interesa: lo del medio vale más.
      const lejos = Math.hypot(v.x + v.w / 2 - 0.5, v.y + v.h / 2 - 0.5);
      const suma = (c) => (extra ? extra(c) : 0) - 24 * lejos - (r.consejo.aviso ? 40 : 0);
      const nota = total + suma(afueraDe(v)(r.sugerido ? r.sugerido.caja : ENTERA));
      probados.push({ nota, a, r, v, extra: suma });
      if (!mejor || nota > mejor.nota) mejor = probados[probados.length - 1];
    };
    // Un animal que ocupa buena parte de la foto es el tema aunque el detector dude.
    const animal = (o) => ANIMALES.has(o.categoria) && o.score >= 0.42 && o.w * o.h > 0.2;
    const firmes = (d.objetos || []).filter((o) => (o.score >= 0.5 || animal(o)) && !esPedazo(o) && !FONDOS.has(o.categoria));
    const W = Math.round(d.w * base), H = Math.round(d.h * base), chica = { rgba: achicar(d.rgba, d.w, d.h, W, H), w: W, h: H };
    const sal = reforzarConObjetos(mapaSaliencia(chica.rgba, W, H), firmes), todo = prepararDatos({ sal, objetos: firmes, zoomMax: 3 });
    // Dos o más cosas que van juntas se buscan en la escena entera: partida en
    // ventanas, cada una vería un pedazo.
    // (Algo chico cortado por el borde de la imagen es del fondo.)
    const alBorde = (o) => (o.x < 0.01 || o.y < 0.01 || o.x + o.w > 0.99 || o.y + o.h > 0.99) && o.w * o.h < 0.12;
    const dudosos = (d.objetos || []).filter((o) => o.score >= 0.45 && !esPedazo(o) && !FONDOS.has(o.categoria) && !alBorde(o));
    const orden = todo.objetos.filter((o) => o.categoria && !o.mancha && !o.masa).map((o) => dudosos.find((q) => q.categoria === o.categoria && Math.abs(q.x - o.x) + Math.abs(q.y - o.y) < 0.02)).filter(Boolean);
    const conjunto = conjuntoDe([...orden, ...dudosos.filter((o) => !orden.includes(o))]);
    if (conjunto) d.objetos = d.objetos.map((o) => (conjunto.miembros.includes(o) ? { ...o, conjunto: true } : o));
    // El detector ubica bien las cosas aunque dude del nombre: algo dudoso no
    // manda, pero tampoco se lo parte al medio.
    const bultos = conjunto ? [] : (d.objetos || []).filter((o) => o.score >= 0.33 && (!FONDOS.has(o.categoria) || o.categoria === 'toilet') && o.categoria !== 'person' && !alBorde(o) && Math.max(o.w, o.h) < 0.97);
    const grande = !conjunto && !firmes.length && bultos.filter((o) => Math.max(o.w, o.h) >= 0.7 * base).sort((a, b) => b.score - a.score)[0];
    const juntos = (c) => {
      if (conjunto) {
        const f = conjunto.miembros.map((o) => parteDe(o, c));
        return Math.min(...f) > 0.95 ? 30 : f.some((x) => x > 0.05) ? -40 : 0;
      }
      return bultos.some((o) => { const f = parteDe(o, c); return f > 0.08 && f < 0.92; }) ? -25 : grande && parteDe(grande, c) >= 0.92 ? 12 : 0;
    };
    const conjuntoEn = () => {
      const v = ventanaPara(conjunto || grande, base), px = pixelesDe(v, d.rgba, d.w, d.h);
      return [v, v.w > base * 1.01 ? { rgba: achicar(px.rgba, px.w, px.h, W, H), w: W, h: H } : px];
    };
    // Algo cerca, que no entra en una ventana: se mira el campo entero.
    if ((conjunto || grande) && Math.max((conjunto || grande).w, (conjunto || grande).h) >= 0.9 * base) probar(...conjuntoEn(), juntos);
    else if (firmes.some((o) => Math.max(o.w, o.h) >= 0.9 * base)) probar(ENTERA, { ...chica, tele: d.tele ? d.tele / base : 0 });
    else {
      // Qué llama la atención en toda la escena: una ventana linda de un rincón
      // sin interés no le gana a lo que uno miraría.
      const interes = densidad(sal.mapa, W, H), hz = horizonteFirme(detectarHorizonte(d.rgba, d.w, d.h));
      const picos = [0.3, 0.42].map((l) => interes.pico(l)), punta = puntaDe(todo);
      const ventanas = ventanasDe(base, firmes, picos, punta).map((v) => [v, pixelesDe(v, d.rgba, d.w, d.h)]);
      if (conjunto || grande) ventanas.unshift(conjuntoEn());
      for (const [v, px] of ventanas) {
        probar(v, px, (c) => {
          const entero = firmes.length && firmes.slice(0, 2).some((o) => o.x >= c.x - 0.01 && o.y >= c.y - 0.01 && o.x + o.w <= c.x + c.w + 0.01 && o.y + o.h <= c.y + c.h + 0.01);
          const conPunta = !punta || (punta.x > c.x + 0.2 * c.w && punta.x < c.x + 0.8 * c.w && punta.y > c.y && punta.y < c.y + 0.6 * c.h);
          // Todo por debajo del horizonte: un pedazo de pasto o de agua, sin cielo ni fondo.
          const piso = hz && !firmes.length && !conjunto && !grande && c.w < 0.6 && c.y > hz.y + hz.pendiente * (c.x + c.w / 2 - 0.5) - 0.12 * c.h ? -PISO : 0;
          return juntos(c) + piso + 35 * interes.en(c) + (entero ? 12 : 0) + (conPunta ? 0 : punta.torre ? -18 : -14);
        });
      }
    }
    const e = d.imagen && gusto && (d.estilo || 'recomendado') === 'recomendado' && elegirConGusto(probados, gusto.mirar(d.imagen), { menor: firmes.length || conjunto ? 0.19 : 0.24, peso, recortes, caras: cuidarCaras(d.objetos) });
    if (e) { mejor = e.p; aplicar(mejor, e); }
    uno = mejor.a; ventana = mejor.v;
    // Si igual quedó algo partido o contra el borde, el cuadro se corre lo mínimo
    // y, si no alcanza, se abre lo justo.
    entero = null;
    const r = mejor.r, c = r.sugerido && r.sugerido.caja, u = conjunto || grande, m = adentro(ventana);
    if (c && u && (conjunto ? conjunto.miembros : [u]).some((o) => parteDe(m(o), c) > 0.3)) {
      entero = u;
      const caja = conAire(m(u), c);
      if (caja !== c) {
        if (r.estilos.recomendado && r.estilos.recomendado.caja === c) r.estilos.recomendado = { ...r.estilos.recomendado, caja };
        r.sugerido = { ...r.sugerido, caja };
        r.consejo = { ...r.consejo, mostrarSugerencia: true };
      }
    }
    return { ...volver(mejor.r), ms: Date.now() - t0 };
  }
  // Con la cámara principal o una foto cargada: una sola ventana, el campo entero.
  function simpleConGusto(d) {
    const t0 = Date.now(), r = uno.analizar(d);
    if (!r || !d.imagen || !gusto || (d.estilo || 'recomendado') !== 'recomendado' || r.consejo.aviso || !r.sugerido) return r;
    const p = { nota: 0, a: uno, r, v: ENTERA, extra: () => 0 }, e = elegirConGusto([p], gusto.mirar(d.imagen), { menor: Math.max(0.24, 1 / (d.zoomMax || 3)), peso, recortes, caras: cuidarCaras(d.objetos) });
    if (e) aplicar(p, e, d.vista);
    return { ...r, ms: Date.now() - t0 };
  }
  // El retoque del motor vale si a la red también le gusta.
  function conRetoque(r, pedida) {
    if (!r || !r.refinada || !elegido) return r;
    const nota = (c) => uno.nota(ventana ? adentro(ventana)(c) : c) + peso * elegido.notaGusto(c);
    if (nota(r.refinada.caja) < nota(pedida) + 1) r.refinada = { ...r.refinada, caja: { ...pedida } };
    return r;
  }
  return {
    analizar(d) {
      if (!d.rgba && !d.refinar && gusto && previo && (d.estilo || 'recomendado') === 'recomendado') {
        if ((previo.d.estilo || 'recomendado') === 'recomendado') return { ...previo.r };
        return this.analizar({ ...previo.d, estilo: 'recomendado', vista: d.vista || previo.d.vista });
      }
      const r = this.buscar(d);
      if (d.rgba) previo = { d, r };
      return r;
    },
    buscar(d) {
      if (d.rgba) elegido = null;
      if (d.rgba && d.base && d.base < 0.8) return amplio(d);
      if (d.rgba) { ventana = entero = null; return simpleConGusto(d); }
      if (!ventana) return conRetoque(uno.analizar(d), d.refinar);
      const m = adentro(ventana), r = volver(uno.analizar({ ...d, vista: ENTERA, refinar: d.refinar ? m(d.refinar) : null }));
      conRetoque(r, d.refinar);
      // El retoque no parte lo que el cuadro pedido traía entero.
      if (r && r.refinada && entero && parteDe(entero, d.refinar) > 0.99) r.refinada = { ...r.refinada, caja: conAire(entero, r.refinada.caja) };
      return r;
    },
    reiniciar() { ventana = entero = elegido = previo = null; uno.reiniciar(); },
  };
}

function crearUno() {
  let horizonte = null, sinHorizonte = 0;
  let sugeridos = {};
  let ultimo = null; // último análisis completo: { res, sal, rgba, w, h, objetos }

  function reiniciar() { horizonte = null; sinHorizonte = 0; sugeridos = {}; ultimo = null; }

  // El horizonte se suaviza entre cuadros y tolera que se pierda un momento.
  function seguirHorizonte(hz, suavizar) {
    if (hz && horizonte && suavizar) {
      const a = 0.4, p = horizonte;
      horizonte = { ...hz, y: p.y + (hz.y - p.y) * a, angulo: p.angulo + (hz.angulo - p.angulo) * a, pendiente: p.pendiente + (hz.pendiente - p.pendiente) * a };
    } else if (hz) horizonte = hz;
    else if (++sinHorizonte > 4 || !suavizar) { horizonte = null; sinHorizonte = 0; }
    if (hz) sinHorizonte = 0;
  }

  // rgba ausente = solo cambió la vista o el estilo: se reusa el último análisis.
  // tele: desde qué zoom va el teleobjetivo del teléfono (0 = no tiene o no se sabe).
  // anchoCampo: ancho del campo en píxeles de la cámara (el zoom cuesta más si la foto va a quedar chica).
  function analizar({ rgba = null, w, h, objetos = [], vista = { x: 0, y: 0, w: 1, h: 1 }, zoomMax = 2, estilo = 'recomendado', nivel = null, suavizar = true, refinar = null, afuera = 0.25, anchoCampo, tele = 0 }) {
    const t0 = Date.now();
    // Solo reacomodar un cuadro de tamaño fijo (lo eligió el usuario).
    if (refinar) {
      if (!ultimo) return { refinada: null };
      const m = refinarCaja(ultimo.res.datos, ESTILOS[estilo] || ESTILOS.recomendado, refinar, { afuera });
      const descripcion = describir(ultimo.rgba, ultimo.w, ultimo.h, { sujeto: sujetoDe(m, ultimo.objetos, ultimo.res.datos.interior), horizonte, estilo, cuadro: m.caja });
      return { refinada: { caja: m.caja, total: m.total, fuera: m.fuera || 0 }, descripcion };
    }
    if (rgba) {
      objetos = objetos.filter((o) => !esPedazo(o));
      const sal = reforzarConObjetos(mapaSaliencia(rgba, w, h), objetos);
      seguirHorizonte(detectarHorizonte(rgba, w, h), suavizar);
      ultimo = { sal, res: buscarEstilos({ sal, objetos, horizonte, vista, zoomMax, afuera, anchoCampo, tele }), rgba: new Uint8ClampedArray(rgba), w, h, objetos };
    } else if (!ultimo) return null;
    const { sal, res } = ultimo;
    if (!rgba) res.actual = { caja: vista, ...puntuar(vista, res.datos, ESTILOS.recomendado) };

    const id = ESTILOS[estilo] ? estilo : 'recomendado';
    const e = ESTILOS[id];
    if (rgba) {
      for (const k of Object.keys(res.estilos)) {
        sugeridos[k] = estabilizar(sugeridos[k], res.estilos[k], (caja) => puntuar(caja, res.datos, ESTILOS[k]));
      }
    }
    const sugerido = sugeridos[id] || null;

    let consejo;
    if (!sugerido && id !== 'recomendado') {
      consejo = {
        texto: e.requiere === 'horizonte' ? `${e.nombre} necesita un horizonte a la vista` : `${e.nombre} no encaja con esta escena: probá otro estilo`,
        listo: false, puntaje: res.actual.total, mostrarSugerencia: false, aviso: 'estilo',
      };
    } else {
      consejo = consejoEscena({ resultado: res, sugerido, vista, horizonte, nivel, brillo: sal.brillo, estilo: id });
    }

    const estilos = {};
    for (const [k, m] of Object.entries(sugeridos)) estilos[k] = simple(m);
    if (consejo.nombre && res.objetos[0]) consejo.nombre = nombreSeguro(res.objetos[0]);
    // La descripción habla de lo que queda en el cuadro que se va a mostrar.
    const conCuadro = sugerido && consejo.mostrarSugerencia;
    const sujeto = (conCuadro && sujetoDe(sugerido, ultimo.objetos, res.datos.interior)) || sujetoDe(res.actual, ultimo.objetos, res.datos.interior);
    return {
      // Solo lo que reconoció el detector (las manchas son internas del motor).
      objetos: res.objetos.filter((o) => !o.mancha).map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h, nombre: nombreSeguro(o), categoria: o.categoria, vivo: o.vivo, score: o.score })),
      // El sujeto elegido (objeto o mancha) y su nombre, para marcarlo en la vista.
      sujeto: sujeto ? { caja: sujeto.caja, nombre: sujeto.nombre } : null,
      descripcion: describir(ultimo.rgba, ultimo.w, ultimo.h, { sujeto, horizonte, estilo: id, cuadro: conCuadro ? sugerido.caja : vista }),
      // Tipo de escena: 'persona', 'objeto' o 'paisaje' (cambia cómo se encuadra).
      tipo: res.datos.tipo || 'paisaje',
      horizonte, estilo: id, sugerido: simple(sugerido), estilos, disponibles: res.disponibles, consejo,
      preset: sugerirPreset(sal.color, res.datos.tipo), brillo: sal.brillo, vista, ms: Date.now() - t0,
    };
  }

  // Nota de las reglas para un cuadro cualquiera, con el último análisis.
  const nota = (caja) => (ultimo && puntuar(caja, ultimo.res.datos, ESTILOS.recomendado) || { total: -50 }).total; // null: un cuadro que no se puede usar

  return { analizar, reiniciar, nota };
}
