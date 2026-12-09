// Tests de los estilos de encuadre (paisajes y fotos "aesthetic"), del filtro
// sugerido y del analizador que corre en el Worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapaSaliencia, reforzarConObjetos, detectarHorizonte, buscarEstilos } from '../js/escena.js';
import { sugerirPreset } from '../js/presets.js';
import { crearAnalizador } from '../js/analisis.js';

const W = 60, H = 80;
const CIELO = [120, 170, 230], TIERRA = [70, 120, 60];

// Imagen sintética: cielo/tierra opcionales, fondo liso y rectángulos de color.
function imagen({ fondo = [200, 190, 180], horizonte = null, rects = [] } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = horizonte === null ? fondo : y < horizonte * H ? CIELO : TIERRA;
      for (const r of rects) if (x >= r.x * W && x < (r.x + r.w) * W && y >= r.y * H && y < (r.y + r.h) * H) c = r.c;
      const i = (y * W + x) * 4;
      px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
    }
  }
  return px;
}

const vHorizonte = (caja, y) => (y - caja.y) / caja.h;

test('Más cielo deja el horizonte abajo y Más tierra arriba', () => {
  const px = imagen({ horizonte: 0.5, rects: [{ x: 0.6, y: 0.42, w: 0.08, h: 0.08, c: [40, 30, 30] }] });
  const sal = mapaSaliencia(px, W, H);
  const horizonte = detectarHorizonte(px, W, H);
  assert.ok(horizonte, 'debería ver el horizonte');
  const r = buscarEstilos({ sal, horizonte, zoomMax: 3 });
  const vc = vHorizonte(r.estilos.cielo.caja, horizonte.y), vt = vHorizonte(r.estilos.tierra.caja, horizonte.y);
  assert.ok(Math.abs(vc - 2 / 3) < 0.1, `cielo: horizonte en ${vc.toFixed(2)}`);
  assert.ok(Math.abs(vt - 1 / 3) < 0.1, `tierra: horizonte en ${vt.toFixed(2)}`);
});

test('Minimalista: sujeto chico rodeado de espacio liso', () => {
  const obj = { x: 0.55, y: 0.6, w: 0.07, h: 0.06 };
  const sal = mapaSaliencia(imagen({ fondo: [215, 220, 225], rects: [{ ...obj, c: [30, 30, 35] }] }), W, H);
  const r = buscarEstilos({ sal, zoomMax: 3 });
  assert.ok(r.disponibles.includes('minimalista'), `disponibles: ${r.disponibles}`);
  const m = r.estilos.minimalista, rec = r.estilos.recomendado;
  const q = (c) => (obj.w * obj.h) / (c.w * c.h);
  assert.ok(q(m.caja) < 0.12, `el sujeto ocupa ${(q(m.caja) * 100).toFixed(0)}%`);
  assert.ok(q(m.caja) <= q(rec.caja) + 1e-9, 'más espacio que el recomendado');
  assert.ok(m.partes.limpieza > 0.7, `limpieza ${m.partes.limpieza}`);
});

test('Simétrico: con una escena espejada propone un recorte centrado en el eje', () => {
  const rects = [
    { x: 0.1, y: 0.3, w: 0.15, h: 0.4, c: [60, 60, 70] }, { x: 0.75, y: 0.3, w: 0.15, h: 0.4, c: [60, 60, 70] },
    { x: 0.44, y: 0.4, w: 0.12, h: 0.25, c: [190, 60, 50] },
  ];
  const sal = mapaSaliencia(imagen({ fondo: [225, 215, 200], rects }), W, H);
  const r = buscarEstilos({ sal, zoomMax: 3 });
  assert.ok(r.disponibles.includes('simetrico'), `disponibles: ${r.disponibles}`);
  const c = r.estilos.simetrico.caja;
  assert.ok(Math.abs(c.x + c.w / 2 - 0.5) < 0.04, `eje en ${(c.x + c.w / 2).toFixed(2)}`);
  assert.ok(r.estilos.simetrico.partes.simetria > 0.8);
});

test('Detalle: acerca al menos ×2 a la zona con textura', () => {
  const rects = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if ((i + j) % 2) rects.push({ x: 0.2 + i * 0.04, y: 0.5 + j * 0.03, w: 0.04, h: 0.03, c: [240, 200, 60] });
  const sal = mapaSaliencia(imagen({ fondo: [40, 60, 40], rects }), W, H);
  const r = buscarEstilos({ sal, zoomMax: 3 });
  const c = r.estilos.detalle.caja;
  assert.ok(c.w <= 0.5 + 1e-9, `zoom ×${(1 / c.w).toFixed(1)}`);
  assert.ok(c.x < 0.44 && c.x + c.w > 0.24 && c.y < 0.68 && c.y + c.h > 0.5, 'encuadra la textura');
});

test('los estilos que necesitan horizonte no aparecen sin horizonte', () => {
  const sal = mapaSaliencia(imagen({ rects: [{ x: 0.3, y: 0.3, w: 0.2, h: 0.2, c: [200, 30, 30] }] }), W, H);
  const r = buscarEstilos({ sal, zoomMax: 3 });
  assert.equal(r.estilos.cielo, undefined);
  assert.ok(!r.disponibles.includes('cielo') && !r.disponibles.includes('tierra'));
});

test('filtro sugerido según los colores de la escena', () => {
  const color = (rgb) => mapaSaliencia(imagen({ fondo: rgb }), W, H).color;
  assert.equal(sugerirPreset(color([240, 150, 70])).id, 'dorado');
  assert.equal(sugerirPreset(color([60, 130, 220])).id, 'mar');
  assert.equal(sugerirPreset(color([60, 150, 60])).id, 'bosque');
  assert.equal(sugerirPreset(color([180, 182, 185])).id, 'niebla');
  assert.equal(sugerirPreset(color([25, 22, 20])).id, 'film');
});

test('analizador: ignora un "avión" que ocupa media foto y recalcula solo con la vista', () => {
  const a = crearAnalizador();
  const px = imagen({ horizonte: 0.55, rects: [{ x: 0.62, y: 0.47, w: 0.08, h: 0.06, c: [30, 25, 25] }] });
  const falso = { x: 0.05, y: 0.1, w: 0.9, h: 0.7, score: 0.45, categoria: 'airplane', nombre: 'avión' };
  const r = a.analizar({ rgba: px, w: W, h: H, objetos: [falso], zoomMax: 3 });
  assert.equal(r.objetos.length, 0, 'el falso positivo no cuenta');
  assert.ok(r.sugerido && r.consejo.texto, 'hay sugerencia');
  assert.ok(JSON.stringify(r).length < 20000, 'el resultado es chico (viaja por postMessage)');
  const r2 = a.analizar({ w: W, h: H, vista: r.sugerido.caja, zoomMax: 3 });
  assert.ok(r2.consejo.puntaje >= r.consejo.puntaje, `${r2.consejo.puntaje} >= ${r.consejo.puntaje}`);
  const r3 = a.analizar({ w: W, h: H, zoomMax: 3, estilo: 'cielo' });
  assert.equal(r3.estilo, 'cielo');
});

test('con afuera = 0 (botón Mejor foto) todos los cuadros quedan dentro de lo que ve la cámara', () => {
  // Sujeto pegado al borde: sin la restricción, el mejor cuadro se saldría.
  const px = imagen({ horizonte: 0.5, rects: [{ x: 0.9, y: 0.55, w: 0.1, h: 0.12, c: [240, 120, 40] }] });
  const sal = mapaSaliencia(px, W, H);
  const r = buscarEstilos({ sal, horizonte: detectarHorizonte(px, W, H), zoomMax: 3, afuera: 0 });
  for (const [id, m] of Object.entries(r.estilos)) {
    if (!m) continue;
    const c = m.caja;
    assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9, `${id}: ${JSON.stringify(c)}`);
  }
});
