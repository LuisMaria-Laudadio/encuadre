// Galería persistente: lo que se guarda, cómo se vuelve a armar y que sin
// IndexedDB (o si falla) la app sigue andando solo en memoria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aRegistro, deRegistro, ordenar, unir, pendientes, nombresUnicos, nuevoId, abrirGaleria, aBuffer, aBlob, pedirPersistencia } from '../js/galeria.js';

const foto = (id, fecha, extra = {}) => ({
  id, original: new Blob(['jpg-' + id], { type: 'image/jpeg' }), presetId: 'dorado', ajustes: { brillo: 10, enderezar: -2.5 },
  efectos: { grano: 0, vineta: 42, fecha: false }, marco: 'papel', nombre: `encuadre-${id}.jpg`, version: 7,
  info: { estilo: 'Recomendado', zoom: 1.5, fecha: new Date(fecha), nivel: 3.2, frontal: false },
  url: 'blob:x', blob: new Blob(['revelada']), miniaturas: { natural: 'data:' }, previa: { width: 540 }, historial: [{}], ...extra,
});

test('el registro se puede clonar (IndexedDB) y no lleva canvas, URLs ni la foto revelada', () => {
  const r = structuredClone(aRegistro(foto('a', 1700000000000)));
  assert.equal(typeof r.info.fecha, 'number');
  for (const k of ['url', 'blob', 'miniaturas', 'previa', 'version', 'historial', 'original']) assert.ok(!(k in r), `no guarda ${k}`);
  assert.deepEqual(r.ajustes, { brillo: 10, enderezar: -2.5 });
  assert.equal(r.info.nivel, 3.2);
});

test('ida y vuelta: look, ajustes, efectos, marco y fecha quedan iguales, sin revelar', () => {
  const f = foto('a', 1700000000000, { guardada: true, auto: { brillo: 5 }, presetId: 'auto' });
  const original = new Blob(['jpg']);
  const g = deRegistro(structuredClone(aRegistro(f)), original);
  assert.equal(g.presetId, 'auto'); assert.deepEqual(g.auto, { brillo: 5 });
  assert.deepEqual(g.ajustes, f.ajustes); assert.deepEqual(g.efectos, f.efectos);
  assert.equal(g.marco, 'papel'); assert.equal(g.guardada, true); assert.equal(g.nombre, f.nombre);
  assert.ok(g.info.fecha instanceof Date && +g.info.fecha === +f.info.fecha);
  assert.equal(g.original, original);
  assert.equal(g.url, null); assert.equal(g.blob, null); assert.equal(g.version, 0); assert.deepEqual(g.historial, []);
});

test('ordenar y unir: la más nueva primero y sin repetir', () => {
  const enMemoria = [foto('nueva', 3000)];
  assert.equal(unir(enMemoria, [foto('vieja', 1000), foto('media', 2000), foto('nueva', 3000)]), 2);
  assert.deepEqual(enMemoria.map((f) => f.id), ['nueva', 'media', 'vieja']);
  assert.deepEqual(ordenar([foto('x', 1), foto('y', 5)]).map((f) => f.id), ['y', 'x']);
});

test('pendientes, nombres únicos e ids', () => {
  assert.deepEqual(pendientes([foto('a', 1, { guardada: true }), foto('b', 2), foto('c', 3, { guardada: false })]).map((f) => f.id), ['b', 'c']);
  assert.deepEqual(nombresUnicos(['a.jpg', 'b.jpg', 'a.jpg', 'a.jpg', 'sin']), ['a.jpg', 'b.jpg', 'a-2.jpg', 'a-3.jpg', 'sin']);
  assert.equal(new Set(Array.from({ length: 200 }, () => nuevoId(5))).size, 200);
});

test('Blob ↔ ArrayBuffer para los Safari que no guardan Blobs', async () => {
  const b = new Blob(['hola'], { type: 'image/jpeg' });
  const vuelta = aBlob(structuredClone(await aBuffer(b)));
  assert.equal(vuelta.type, 'image/jpeg'); assert.equal(await vuelta.text(), 'hola');
  assert.equal(aBlob(b), b); assert.equal(aBlob(null), null);
});

const sinTirar = async (g) => {
  assert.equal(await g.disponible(), false);
  assert.deepEqual(await g.cargar(), []);
  assert.equal(await g.agregar(foto('a', 1)), false);
  assert.equal(await g.actualizar(foto('a', 1)), false);
  assert.equal(await g.borrar('a'), false);
};

test('sin IndexedDB, o si falla al abrir, todo responde sin tirar error (solo en memoria)', async () => {
  const avisos = console.warn; console.warn = () => {};
  try {
    await sinTirar(abrirGaleria(null));
    await sinTirar(abrirGaleria({ open() { throw new Error('SecurityError'); } }));
    await sinTirar(abrirGaleria({ open() { const r = {}; setTimeout(() => { r.error = new Error('no'); r.onerror(); }, 1); return r; } }));
  } finally { console.warn = avisos; }
});

test('persistencia: la pide una vez y tolera que no exista', async () => {
  assert.equal(await pedirPersistencia(undefined), false);
  let pedidos = 0;
  const persist = async () => { pedidos++; return true; };
  assert.equal(await pedirPersistencia({ persisted: async () => false, persist }), true);
  assert.equal(await pedirPersistencia({ persisted: async () => true, persist }), true);
  assert.equal(pedidos, 1);
  assert.equal(await pedirPersistencia({ persist: async () => { throw new Error('x'); } }), false);
});
