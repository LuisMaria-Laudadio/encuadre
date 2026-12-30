import { FOCO_MIN } from '../js/escena.js';
// Tests de la elección del sujeto: manchas centro-entorno, detecciones dudosas,
// fondos y bordes, zoom en interiores y paisajes, y el mosaico del detector.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapaSaliencia, reforzarConObjetos, detectarHorizonte, buscarEstilos, prepararDatos, mapaFigura, sujetosPorFigura,
  manchas, cajaBorrosa, ZOOM_PAISAJE, tipoEscena,
} from '../js/escena.js';
import { fusionarDetecciones, recortarImagen, yaEstaClaro } from '../js/detector.js';
import { describir, conArticulo } from '../js/describir.js';
import { crearAnalizador } from '../js/analisis.js';

const W = 64, H = 85;
const CIELO = [120, 170, 230], PASTO = [70, 120, 60], MESA = [180, 120, 70], PARED = [200, 196, 190];

// Imagen RGBA: franjas horizontales [{ hasta, c }] y rectángulos de color encima.
function imagen({ franjas = [{ hasta: 1, c: PARED }], rects = [] } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = franjas.find((f) => y < f.hasta * H)?.c || franjas[franjas.length - 1].c;
      for (const r of rects) if (x >= r.x * W && x < (r.x + r.w) * W && y >= r.y * H && y < (r.y + r.h) * H) c = r.c;
      const i = (y * W + x) * 4;
      px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
    }
  }
  return px;
}

const dentro = (o, c, m = 0) => o.x >= c.x + m * c.w - 1e-9 && o.y >= c.y + m * c.h - 1e-9 && o.x + o.w <= c.x + c.w * (1 - m) + 1e-9 && o.y + o.h <= c.y + c.h * (1 - m) + 1e-9;

// Escritorio: pared arriba, mesa abajo, una taza chica sobre la mesa.
const TAZA = { x: 0.62, y: 0.6, w: 0.07, h: 0.08 };
const escritorio = () => imagen({ franjas: [{ hasta: 0.5, c: PARED }, { hasta: 1, c: MESA }], rects: [{ ...TAZA, c: [245, 245, 240] }] });

test('cajaBorrosa promedia sin cambiar una imagen lisa', () => {
  const a = new Float32Array(20 * 10).fill(0.4);
  const b = cajaBorrosa(a, 20, 10, 3);
  for (const v of b) assert.ok(Math.abs(v - 0.4) < 1e-6);
});

test('centro-entorno: un objeto chico se despega; las franjas de cielo y pasto, no', () => {
  const px = imagen({ franjas: [{ hasta: 0.55, c: CIELO }, { hasta: 1, c: PASTO }], rects: [{ x: 0.3, y: 0.62, w: 0.08, h: 0.07, c: [220, 40, 40] }] });
  const sal = mapaSaliencia(px, W, H);
  assert.ok(sal.entorno && sal.entorno.length === W * H);
  const fig = mapaFigura(sal);
  const cands = sujetosPorFigura(fig);
  assert.ok(cands.length >= 1, 'debería encontrar la manchita roja');
  const c = cands[0];
  assert.ok(Math.abs(c.x + c.w / 2 - 0.34) < 0.06 && Math.abs(c.y + c.h / 2 - 0.655) < 0.06, JSON.stringify(c));
  assert.ok(c.w < 0.25 && c.h < 0.25, 'la caja es la del objeto, no la de la franja');
});

test('manchas: lo que toca el borde se marca (está cortado)', () => {
  const px = imagen({ rects: [{ x: 0, y: 0.4, w: 0.1, h: 0.1, c: [30, 30, 30] }] });
  const sal = mapaSaliencia(px, W, H);
  const m = manchas(sal.entorno, W, H);
  assert.ok(m.some((k) => k.bordes > 0));
});

test('interior: una taza detectada con dudas se elige, con zoom y con aire', () => {
  const px = escritorio();
  const sal = mapaSaliencia(px, W, H);
  const objetos = [
    { ...TAZA, score: 0.42, categoria: 'cup' },
    { x: 0, y: 0.48, w: 1, h: 0.52, score: 0.5, categoria: 'dining table' },
  ];
  reforzarConObjetos(sal, objetos);
  const r = buscarEstilos({ sal, objetos, horizonte: detectarHorizonte(px, W, H), zoomMax: 2.88, afuera: 0, anchoCampo: 1440, estilos: ['recomendado'] });
  assert.equal(r.objetos[0].categoria, 'cup', 'la taza manda, no la mesa');
  assert.ok(r.datos.interior);
  const c = r.estilos.recomendado.caja;
  assert.ok(1 / c.w >= 2, `zoom ×${(1 / c.w).toFixed(2)}`);
  assert.ok(dentro(TAZA, c, 0.04), 'la taza entra entera y con aire');
});

test('una "persona" dudosa (una silla) no le gana a la taza ni se suma al grupo', () => {
  const px = imagen({ franjas: [{ hasta: 0.5, c: PARED }, { hasta: 1, c: MESA }], rects: [{ ...TAZA, c: [245, 245, 240] }, { x: 0.15, y: 0.3, w: 0.2, h: 0.25, c: [25, 25, 25] }] });
  const sal = mapaSaliencia(px, W, H);
  const objetos = [{ ...TAZA, score: 0.45, categoria: 'cup' }, { x: 0.15, y: 0.3, w: 0.2, h: 0.25, score: 0.42, categoria: 'person' }];
  const d = prepararDatos({ sal, objetos });
  assert.equal(d.objetos[0].categoria, 'cup');
});

test('una persona cortada en el borde no es el sujeto: lo es la botella', () => {
  const px = imagen({ rects: [{ x: 0, y: 0.2, w: 0.2, h: 0.6, c: [200, 150, 130] }, { x: 0.5, y: 0.5, w: 0.06, h: 0.15, c: [200, 30, 30] }] });
  const sal = mapaSaliencia(px, W, H);
  const objetos = [{ x: 0, y: 0.2, w: 0.2, h: 0.6, score: 0.8, categoria: 'person' }, { x: 0.5, y: 0.5, w: 0.06, h: 0.15, score: 0.7, categoria: 'bottle' }];
  const d = prepararDatos({ sal, objetos });
  assert.equal(d.objetos[0].categoria, 'bottle');
});

test('paisaje: el zoom queda moderado aunque el sujeto sea chico', () => {
  const px = imagen({ franjas: [{ hasta: 0.55, c: CIELO }, { hasta: 1, c: PASTO }], rects: [{ x: 0.45, y: 0.5, w: 0.04, h: 0.05, c: [230, 60, 40] }] });
  const sal = mapaSaliencia(px, W, H);
  const horizonte = detectarHorizonte(px, W, H);
  assert.ok(horizonte);
  const r = buscarEstilos({ sal, horizonte, zoomMax: 2.88, afuera: 0, anchoCampo: 1440, estilos: ['recomendado'] });
  assert.ok(!r.datos.interior);
  assert.ok(1 / r.estilos.recomendado.caja.w <= ZOOM_PAISAJE + 1e-6, `zoom ×${(1 / r.estilos.recomendado.caja.w).toFixed(2)}`);
});

test('afuera, entre un barquito pegado al borde y un sol grande, queda el que da mejor foto', () => {
  const px = imagen({ franjas: [{ hasta: 0.55, c: [240, 140, 70] }, { hasta: 1, c: [70, 50, 70] }], rects: [{ x: 0.7, y: 0.36, w: 0.12, h: 0.09, c: [255, 225, 140] }, { x: 0.02, y: 0.6, w: 0.06, h: 0.05, c: [20, 20, 20] }] });
  const sal = mapaSaliencia(px, W, H);
  const objetos = [{ x: 0.02, y: 0.6, w: 0.06, h: 0.05, score: 0.68, categoria: 'boat' }];
  reforzarConObjetos(sal, objetos);
  const r = buscarEstilos({ sal, objetos, horizonte: detectarHorizonte(px, W, H), zoomMax: 2.88, afuera: 0, anchoCampo: 1440, estilos: ['recomendado'] });
  const c = r.estilos.recomendado.caja;
  assert.ok(dentro({ x: 0.7, y: 0.36, w: 0.12, h: 0.09 }, c), `el sol queda en el cuadro: ${JSON.stringify(c)}`);
});

test('mosaico: junta recortes, descarta lo cortado por el recorte y lo repetido', () => {
  const partes = [
    { detecciones: [{ x: 100, y: 100, w: 20, h: 30, score: 0.5, categoria: 'cup' }], x0: 0, y0: 0, w: 320, h: 427 },
    // La misma taza vista en un recorte (más confianza) y una botella cortada por el borde del recorte.
    { detecciones: [{ x: 99, y: 101, w: 21, h: 29, score: 0.7, categoria: 'cup' }, { x: 180, y: 50, w: 12, h: 40, score: 0.6, categoria: 'bottle' }], x0: 0, y0: 0, w: 192, h: 256 },
    // Una botella completa en otro recorte (en sus coordenadas).
    { detecciones: [{ x: 70, y: 40, w: 15, h: 45, score: 0.55, categoria: 'bottle' }], x0: 128, y0: 0, w: 192, h: 256 },
  ];
  const r = fusionarDetecciones(partes, 320, 427);
  assert.equal(r.length, 2, JSON.stringify(r));
  assert.equal(r[0].categoria, 'cup');
  assert.equal(r[0].score, 0.7);
  const b = r.find((d) => d.categoria === 'bottle');
  assert.equal(b.x, 198, 'la botella entera, en píxeles de la imagen completa');
});

test('mosaico: recortarImagen copia la región pedida', () => {
  const img = { width: 4, height: 4, data: new Uint8ClampedArray(64).map((_, i) => i) };
  const r = recortarImagen(img, 0.5, 0.5, 0.5);
  assert.equal(r.width, 2); assert.equal(r.height, 2); assert.equal(r.x0, 2); assert.equal(r.y0, 2);
  assert.deepEqual(Array.from(r.data.subarray(0, 4)), [40, 41, 42, 43]);
});

test('describir: nombre con artículo, "sobre la mesa" y consejo de cuadro cerrado', () => {
  assert.equal(conArticulo('taza'), 'la taza');
  assert.equal(conArticulo('auto'), 'el auto');
  assert.equal(conArticulo('esquíes'), 'los esquíes');
  const px = escritorio();
  const d = describir(px, W, H, { sujeto: { caja: TAZA, nombre: 'taza', objeto: true, sobre: 'la mesa' }, cuadro: { x: 0.45, y: 0.4, w: 0.4, h: 0.4 } });
  assert.equal(d.texto, 'taza sobre la mesa');
  assert.equal(d.consejo, 'Mantené firme el celular y sacá la foto');
  const sin = describir(px, W, H, { sujeto: { caja: TAZA, objeto: true }, cuadro: { x: 0.2, y: 0.2, w: 0.75, h: 0.75 } });
  assert.equal(sin.texto, 'objeto blanco');
  assert.match(sin.consejo, /del objeto blanco/, 'chico en un cuadro abierto: pide aire, no cerrar');
});

test('analizador: el sujeto elegido viaja en el resultado y las manchas no se cuelan en objetos', () => {
  const a = crearAnalizador();
  const objetos = [{ ...TAZA, score: 0.42, categoria: 'cup', nombre: 'taza' }, { x: 0, y: 0.48, w: 1, h: 0.52, score: 0.5, categoria: 'dining table', nombre: 'mesa' }];
  const r = a.analizar({ rgba: escritorio(), w: W, h: H, objetos, zoomMax: 2.88, afuera: 0, anchoCampo: 1440, suavizar: false });
  assert.ok(r.sujeto && r.sujeto.caja, 'hay sujeto');
  assert.equal(r.sujeto.nombre, 'taza');
  assert.ok(r.objetos.every((o) => o.categoria), 'solo objetos del detector');
  assert.match(r.descripcion.texto, /^taza/);
  assert.ok(r.consejo.mostrarSugerencia);
});

test('persona: retrato con los ojos cerca del tercio de arriba, aire sobre la cabeza y sin cortar en las rodillas', () => {
  const P = { x: 0.55, y: 0.3, w: 0.18, h: 0.5 };
  const px = imagen({ franjas: [{ hasta: 0.6, c: PARED }, { hasta: 1, c: [150, 150, 150] }], rects: [{ ...P, c: [60, 80, 150] }] });
  const sal = mapaSaliencia(px, W, H);
  const objetos = [{ ...P, score: 0.9, categoria: 'person' }];
  reforzarConObjetos(sal, objetos);
  const r = buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0, anchoCampo: 1440, estilos: ['recomendado'] });
  assert.equal(r.datos.tipo, 'persona');
  const c = r.estilos.recomendado.caja;
  const vOjos = (P.y + 0.1 * P.h - c.y) / c.h;
  assert.ok(Math.abs(vOjos - 1 / 3) < 0.12, `ojos en ${vOjos.toFixed(2)} del cuadro`);
  assert.ok(P.y - c.y > 0.04 * c.h, 'aire sobre la cabeza');
  const abajo = c.y + c.h;
  if (abajo < P.y + P.h) {
    const t = (abajo - P.y) / P.h;
    assert.ok(Math.abs(t - 0.72) > 0.05 && Math.abs(t - 0.17) > 0.05, `corta en ${t.toFixed(2)} de la altura`);
  }
  assert.ok(1 / c.w > 1.2, 'cierra sobre la persona');
});

test('una persona chiquita en un paisaje grande sigue siendo paisaje', () => {
  const P = { x: 0.5, y: 0.5, w: 0.03, h: 0.07 };
  const px = imagen({ franjas: [{ hasta: 0.55, c: CIELO }, { hasta: 1, c: PASTO }], rects: [{ ...P, c: [200, 40, 40] }] });
  const sal = mapaSaliencia(px, W, H);
  const objetos = [{ ...P, score: 0.8, categoria: 'person' }];
  const r = buscarEstilos({ sal, objetos, horizonte: detectarHorizonte(px, W, H), zoomMax: 2.88, afuera: 0, anchoCampo: 1440, estilos: ['recomendado'] });
  assert.equal(r.datos.tipo, 'paisaje');
  assert.ok(1 / r.estilos.recomendado.caja.w <= ZOOM_PAISAJE + 1e-6);
});

test('objeto: con sujeto confiable el cuadro cierra (lado mayor cerca de la mitad del cuadro)', () => {
  const O = { x: 0.4, y: 0.45, w: 0.14, h: 0.18 };
  const px = imagen({ franjas: [{ hasta: 0.4, c: PARED }, { hasta: 1, c: MESA }], rects: [{ ...O, c: [30, 90, 160] }] });
  const sal = mapaSaliencia(px, W, H);
  const objetos = [{ ...O, score: 0.8, categoria: 'vase' }];
  reforzarConObjetos(sal, objetos);
  const a = crearAnalizador();
  const r = a.analizar({ rgba: px, w: W, h: H, objetos: objetos.map((o) => ({ ...o, nombre: 'florero' })), zoomMax: 2.88, afuera: 0, anchoCampo: 1440, suavizar: false });
  assert.equal(r.tipo, 'objeto');
  assert.ok(r.consejo.mostrarSugerencia);
  const lado = Math.max(O.w, O.h) / r.sugerido.caja.w;
  // Con algo tan chico manda el zoom máximo que todavía da una foto (la mitad del campo).
  assert.ok(Math.abs(r.sugerido.caja.w - FOCO_MIN) < 0.01 && lado <= 0.7, `el florero ocupa ${(lado * 100).toFixed(0)} % del cuadro`);
});

test('tipo de escena: de cerca, la persona es persona y el objeto es objeto aunque parezca haber horizonte', () => {
  const horizonte = { y: 0.5, pendiente: 0, angulo: 0, fuerza: 1 };
  const con = (o) => tipoEscena({ objetos: o ? [o] : [], horizonte });
  assert.equal(con({ categoria: 'person', score: 0.46, x: 0, y: 0, w: 0.8, h: 1 }), 'persona');
  assert.equal(con({ categoria: 'person', score: 0.46, x: 0.4, y: 0.4, w: 0.1, h: 0.2 }), 'paisaje', 'un bulto lejano y dudoso no');
  assert.equal(con({ categoria: 'sandwich', score: 0.75, x: 0, y: 0, w: 1, h: 0.9 }), 'objeto');
  assert.equal(con({ categoria: 'boat', score: 0.8, x: 0.4, y: 0.4, w: 0.1, h: 0.1 }), 'paisaje', 'un barquito en el mar es paisaje');
  assert.equal(con(null), 'paisaje');
});

test('mosaico: solo se busca más si la imagen entera no muestra un sujeto claro', () => {
  const claro = (categoria, score, w, h) => yaEstaClaro([{ categoria, score, x: 0, y: 0, w, h }], 320, 427);
  assert.equal(claro('person', 0.9, 160, 300), true);
  assert.equal(claro('person', 0.43, 160, 300), false, 'dudoso');
  assert.equal(claro('cup', 0.8, 20, 25), false, 'chiquito');
  assert.equal(claro('dining table', 0.9, 300, 200), false, 'un mueble no es el tema');
});

test('una persona de cerca con poca confianza sigue siendo el sujeto, y el foco no le corta la cabeza', () => {
  const p = { categoria: 'person', score: 0.46, x: 0.1, y: 0.06, w: 0.75, h: 0.94 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...p, c: [220, 90, 40] }] }), W, H);
  reforzarConObjetos(sal, [p]);
  const r = buscarEstilos({ sal, objetos: [p], zoomMax: 2.88, afuera: 0 });
  assert.equal(r.datos.tipo, 'persona');
  assert.ok(r.estilos.recomendado.caja.y <= p.y + 0.01, `empieza en ${r.estilos.recomendado.caja.y}`);
});
