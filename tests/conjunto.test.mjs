// Dos o más cosas que van juntas, mirando con la ultra gran angular (0,5×).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conjuntoDe } from '../js/escena.js';
import { crearAnalizador } from '../js/analisis.js';

const cosa = (categoria, x, y, w, h, score = 0.8) => ({ categoria, nombre: categoria, x, y, w, h, score, vivo: ['bird', 'sheep'].includes(categoria) });
const clases = (c) => c && c.miembros.length;

test('conjuntoDe: dos barcos sí; uno lejísimos, otro diminuto o la misma cosa vista dos veces, no', () => {
  const barco = cosa('boat', 0.3, 0.4, 0.12, 0.15);
  assert.equal(clases(conjuntoDe([barco, cosa('boat', 0.5, 0.42, 0.1, 0.12)])), 2);
  assert.equal(conjuntoDe([barco, cosa('boat', 0.85, 0.42, 0.1, 0.12)]), null);
  assert.equal(conjuntoDe([barco, cosa('boat', 0.45, 0.42, 0.03, 0.03)]), null);
  assert.equal(conjuntoDe([barco, cosa('boat', 0.31, 0.41, 0.11, 0.14)]), null);
  assert.equal(conjuntoDe([barco]), null);
  assert.equal(conjuntoDe([]), null);
});

test('conjuntoDe: cosas distintas solo si están pegadas; una fila se arma de vecino en vecino', () => {
  const botella = cosa('bottle', 0.3, 0.3, 0.1, 0.35);
  assert.equal(clases(conjuntoDe([botella, cosa('cup', 0.43, 0.45, 0.1, 0.2)])), 2);
  assert.equal(conjuntoDe([botella, cosa('cup', 0.6, 0.45, 0.1, 0.2)]), null);
  const fila = [0.1, 0.3, 0.5, 0.7].map((x) => cosa('bird', x, 0.5, 0.1, 0.1));
  assert.equal(clases(conjuntoDe(fila)), 4);
});

// Un fondo liso con las cosas pintadas.
const W = 128, H = 170;
function escena(cosas) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const y = Math.floor(i / W) / H; px.set(y < 0.5 ? [120, 170, 220, 255] : [40, 80, 110, 255], i * 4); }
  for (const o of cosas) for (let y = Math.round(o.y * H); y < (o.y + o.h) * H; y++) for (let x = Math.round(o.x * W); x < (o.x + o.w) * W; x++) if (x < W && y < H) px.set([235, 90, 40, 255], (y * W + x) * 4);
  return px;
}
const analizar = (cosas, a = crearAnalizador()) => ({ a, r: a.analizar({ rgba: escena(cosas), w: W, h: H, objetos: cosas, zoomMax: 16, base: 0.5, suavizar: false, afuera: 0, nivel: 0 }) });
const cuadro = (r) => (r.sugerido && r.consejo.mostrarSugerencia ? r.sugerido.caja : r.entera);
const parte = (o, c) => (Math.max(0, Math.min(o.x + o.w, c.x + c.w) - Math.max(o.x, c.x)) * Math.max(0, Math.min(o.y + o.h, c.y + c.h) - Math.max(o.y, c.y))) / (o.w * o.h);

for (const [nombre, cosas] of Object.entries({
  'dos barcos': [cosa('boat', 0.3, 0.42, 0.12, 0.14), cosa('boat', 0.52, 0.44, 0.1, 0.11, 0.6)],
  'dos barcos que no entran en una ventana de 1×': [cosa('boat', 0.12, 0.4, 0.26, 0.2), cosa('boat', 0.55, 0.42, 0.26, 0.18)],
  'tres pájaros': [cosa('bird', 0.2, 0.5, 0.12, 0.1), cosa('bird', 0.38, 0.5, 0.12, 0.1), cosa('bird', 0.58, 0.5, 0.12, 0.1)],
  'algo grande de lo que el detector duda': [cosa('umbrella', 0.15, 0.2, 0.7, 0.6, 0.38)],
})) {
  test(`0,5×: ${nombre} quedan enteros, también después del retoque`, () => {
    const { a, r } = analizar(cosas), c = cuadro(r);
    for (const o of cosas) assert.ok(parte(o, c) > 0.92, `cortado: ${JSON.stringify(o)} en ${JSON.stringify(c)}`);
    const z = a.analizar({ refinar: c, afuera: 0 }).refinada;
    for (const o of cosas) assert.ok(parte(o, z.caja) > 0.92, `el retoque lo cortó: ${JSON.stringify(z.caja)}`);
  });
}

test('0,5×: una cosa sola sigue con el cuadro chico', () => {
  const { r } = analizar([cosa('boat', 0.44, 0.42, 0.12, 0.14)]);
  assert.ok(cuadro(r).w <= 0.5, `cuadro de ${cuadro(r).w}`);
});
