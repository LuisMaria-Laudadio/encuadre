// La red del gusto: da lo mismo que la original y el analizador la usa bien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pesos from '../js/gusto_pesos.js';
import { crearGusto, entradaDe, POR_TAMANO } from '../js/gusto.js';
import { crearAnalizador } from '../js/analisis.js';

const casos = JSON.parse(fs.readFileSync(new URL('./gusto_casos.json', import.meta.url)));
const pintar = (w, h, color) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([...color(x, y), 255], (y * w + x) * 4); return { rgba: px, w, h }; };

test('gusto: las notas son las de la red entrenada (casos generados al exportar)', () => {
  const imagen = pintar(240, 320, (x, y) => [(x * 7 + y * 3) % 256, (Math.floor((x * x) / 50) + y) % 256, (y * 2 + Math.floor(x / 30) * 40) % 256]);
  const nota = crearGusto(pesos).mirar(imagen);
  casos.cajas.forEach((c, i) => { const cruda = nota(c) + POR_TAMANO * Math.log(c.w); assert.ok(Math.abs(cruda - casos.notas[i]) < 0.03, `${cruda} ≠ ${casos.notas[i]}`); });
});

test('gusto: también mira imágenes acostadas y grandes, y siempre da un número', () => {
  const g = crearGusto(pesos);
  for (const [w, h] of [[320, 240], [512, 683], [320, 320], [288, 512]]) {
    const nota = g.mirar(pintar(w, h, (x, y) => [x % 256, y % 256, 90]));
    for (const c of [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.4, y: 0.6, w: 0.3, h: 0.3 }]) assert.ok(Number.isFinite(nota(c)), `${w}x${h}`);
  }
});

test('gusto: el recorte se lee del lugar justo', () => {
  const imagen = pintar(100, 100, (x) => (x < 50 ? [0, 0, 0] : [255, 255, 255]));
  assert.ok(entradaDe(imagen, { x: 0, y: 0, w: 0.45, h: 0.45 }, 8, 6).every((v) => v === -1));
  assert.ok(entradaDe(imagen, { x: 0.55, y: 0.5, w: 0.45, h: 0.45 }, 8, 6).every((v) => v > 0.999));
});

// Un paisaje liso con dos cosas iguales: las reglas no tienen favorita.
const W = 128, H = 170, cosas = [[0.2, 0.45], [0.7, 0.45]];
const escena = (w, h) => pintar(w, h, (x, y) => (cosas.some(([a, b]) => x / w >= a && x / w < a + 0.1 && y / h >= b && y / h < b + 0.1) ? [230, 80, 40] : y < h / 2 ? [120, 170, 220] : [40, 80, 110]));
const datos = () => ({ rgba: escena(W, H).rgba, w: W, h: H, imagen: escena(256, 340), objetos: [], zoomMax: 16, base: 0.5, suavizar: false, afuera: 0, nivel: 0 });
const cuadro = (r) => (r.consejo.mostrarSugerencia ? r.sugerido.caja : r.entera);
const prefiere = (x) => ({ mirar: () => (c) => -20 * Math.abs(c.x + c.w / 2 - x) });

test('analizador: entre cuadros parecidos para las reglas, decide la red', () => {
  const medio = (x) => { const c = cuadro(crearAnalizador({ gusto: prefiere(x) }).analizar(datos())); return c.x + c.w / 2; };
  assert.ok(medio(0.25) < 0.45, `quedó en ${medio(0.25)}`);
  assert.ok(medio(0.75) > 0.55, `quedó en ${medio(0.75)}`);
});

test('analizador: la red no puede romper lo importante: dos cosas juntas no se parten', () => {
  const objetos = [0.32, 0.5].map((x) => ({ categoria: 'boat', nombre: 'barco', x, y: 0.42, w: 0.12, h: 0.14, score: 0.8 }));
  const a = crearAnalizador({ gusto: prefiere(0.2) }), c = cuadro(a.analizar({ ...datos(), objetos }));
  for (const o of objetos) assert.ok(o.x >= c.x && o.x + o.w <= c.x + c.w, JSON.stringify(c));
});

test('analizador: el retoque del motor no deshace lo que eligió la red', () => {
  const a = crearAnalizador({ gusto: prefiere(0.75) }), c = cuadro(a.analizar(datos()));
  const z = a.analizar({ refinar: c, afuera: 0 }).refinada.caja;
  assert.ok(z.x + z.w / 2 > c.x + c.w / 2 - 0.03, `${JSON.stringify(c)} → ${JSON.stringify(z)}`);
});

test('gusto: con SIMD da lo mismo que en JS puro, aunque se alternen imágenes', () => {
  const rapida = crearGusto(pesos), js = crearGusto(pesos, { simd: false });
  assert.ok(rapida.simd && !js.simd);
  const imagenes = [[512, 683], [340, 256], [240, 320]].map(([w, h], k) => pintar(w, h, (x, y) => [(x * (k + 3)) % 256, (y * 5 + x) % 256, (x * y) % 256]));
  const a = imagenes.map((i) => rapida.mirar(i)), b = imagenes.map((i) => js.mirar(i));
  for (const c of [{ x: 0.5, y: 0.4, w: 0.3, h: 0.3 }, { x: 0, y: 0, w: 1, h: 1 }, { x: 0.1, y: 0.2, w: 0.7, h: 0.7 }]) for (const k of [0, 1, 2, 0]) assert.ok(Math.abs(a[k](c) - b[k](c)) < 1e-3);
});

test('analizador: volver a Recomendado da la misma foto que la primera vez', () => {
  const a = crearAnalizador({ gusto: prefiere(0.75) }), igual = (r, c) => assert.deepEqual(cuadro(r), c);
  const c = cuadro(a.analizar(datos()));
  a.analizar({ estilo: 'minimalista', afuera: 0 });
  igual(a.analizar({ estilo: 'recomendado', afuera: 0 }), c);
  // Y si se buscó primero con otro estilo, al pasar a Recomendado también decide la red.
  const b = crearAnalizador({ gusto: prefiere(0.75) });
  b.analizar({ ...datos(), estilo: 'minimalista' });
  igual(b.analizar({ estilo: 'recomendado', afuera: 0 }), c);
});

test('analizador: si la red corre la vista de 1x, se muestra el cuadro corrido', () => {
  for (const x of [0.4, 0.45, 0.55, 0.6]) {
    const r = crearAnalizador({ gusto: { mirar: () => (c) => -30 * Math.abs(c.x + c.w / 2 - x) - 30 * Math.abs(c.w - 0.5) } }).analizar(datos());
    if (!r.consejo.mostrarSugerencia) assert.ok(Math.abs(r.sugerido.caja.x - r.entera.x) + Math.abs(r.sugerido.caja.w - r.entera.w) < 0.02, JSON.stringify([r.sugerido.caja, r.entera]));
  }
});

test('analizador: por más que le guste a la red, no corta la cara ni deja afuera a la persona', () => {
  const persona = { categoria: 'person', nombre: 'persona', x: 0.36, y: 0.35, w: 0.2, h: 0.5, score: 0.9, cara: { x: 0.42, y: 0.37, w: 0.08, h: 0.08, ojos: [0.46, 0.405] } };
  for (const x of [0.15, 0.3, 0.7, 0.85]) {
    const c = cuadro(crearAnalizador({ gusto: prefiere(x) }).analizar({ ...datos(), objetos: [persona] })), q = persona.cara;
    assert.ok(q.x >= c.x && q.y >= c.y && q.x + q.w <= c.x + c.w && q.y + q.h <= c.y + c.h, `${x}: ${JSON.stringify(c)}`);
  }
});
