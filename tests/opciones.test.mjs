// Opciones de encuadre de una misma escena (js/opciones.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcionesEncuadre, proximaOpcion, seRepite, nombrarToma, textoToma, OPCIONES_MAX } from '../js/opciones.js';

const c = (x, y, w) => ({ x, y, w, h: w });
const resultado = (extra = {}) => ({
  estilo: 'recomendado', sugerido: { caja: c(0.38, 0.15, 0.57), total: 90 },
  consejo: { mostrarSugerencia: true, puntaje: 50, aviso: null },
  disponibles: ['recomendado', 'cielo', 'tierra', 'simetrico', 'detalle'],
  estilos: {
    recomendado: { caja: c(0.38, 0.15, 0.57), total: 90 }, cielo: { caja: c(0.2, 0.01, 0.8), total: 88 },
    tierra: { caja: c(0.31, 0.33, 0.67), total: 85 }, simetrico: { caja: c(0.05, 0.4, 0.57), total: 74 }, detalle: { caja: c(0.36, 0.16, 0.6), total: 89 },
  }, ...extra,
});

test('la primera opción es la recomendada y las otras son fotos distintas', () => {
  const l = opcionesEncuadre(resultado());
  assert.equal(l[0].estilo, 'recomendado');
  assert.equal(l[0].principal, true);
  assert.equal(l.length, OPCIONES_MAX);
  assert.ok(!l.some((o) => o.estilo === 'detalle'), 'casi igual a la primera: no es otra opción');
});

test('solo se ofrecen estilos disponibles y que no sean mucho peores', () => {
  const r = resultado({ disponibles: ['recomendado', 'tierra', 'simetrico'] });
  r.estilos.tierra.total = 20;
  assert.deepEqual(opcionesEncuadre(r).map((o) => o.estilo), ['recomendado', 'simetrico']);
});

test('si la vista ya está bien, la primera es la vista entera', () => {
  const l = opcionesEncuadre(resultado({ consejo: { mostrarSugerencia: false, puntaje: 64, aviso: null } }));
  assert.deepEqual(l[0].caja, c(0, 0, 1));
  assert.ok(l.length > 1);
});

test('con un aviso (sin sujeto, torcido…) no se ofrece otra', () => {
  for (const aviso of ['sinSujeto', 'torcido', 'noEntra', 'pocaLuz']) {
    assert.equal(opcionesEncuadre(resultado({ consejo: { mostrarSugerencia: false, puntaje: 18, aviso } })).length, 1, aviso);
  }
});

test('volver a buscar no repite: primero las no vistas y después da la vuelta', () => {
  const l = opcionesEncuadre(resultado());
  const vistas = [];
  const orden = [];
  for (let k = 0; k < 4; k++) { const i = proximaOpcion(l, vistas); orden.push(i); vistas.push(l[i].caja); }
  assert.deepEqual(orden, [0, 1, 2, 0]);
  assert.equal(proximaOpcion(l.slice(0, 1), [l[0].caja]), 0, 'con una sola, esa');
});

test('el nombre dice qué clase de foto es, con poco texto', () => {
  const t = (o) => textoToma(nombrarToma(o));
  assert.equal(t({ tipo: 'persona', texto: 'persona a contraluz' }), 'Retrato');
  assert.equal(t({ tipo: 'paisaje', texto: 'luz naranja' }), 'Paisaje · luz naranja');
  assert.equal(t({ tipo: 'paisaje', texto: 'detalles rojos y grises' }), 'Paisaje');
  assert.equal(t({ tipo: 'paisaje', texto: 'luz naranja', estilo: 'cielo' }), 'Paisaje · más cielo');
  assert.equal(t({ tipo: 'objeto', texto: 'taza sobre la mesa' }), 'Objeto · taza sobre la mesa');
  assert.equal(t({ tipo: 'objeto', texto: 'objeto rojo sobre la mesa' }), 'Objeto · rojo sobre la mesa');
  assert.equal(t({ tipo: 'objeto', texto: 'gato anaranjado', vivo: true }), 'Gato anaranjado');
  assert.equal(t({ tipo: 'objeto', texto: '' }), 'Objeto');
  assert.equal(t({ tipo: 'algo nuevo', texto: 'barco' }), 'Barco');
  assert.equal(t({ tipo: 'paisaje', texto: 'luz', aviso: 'sinSujeto' }), '');
});

test('el retoque de una alternativa no la puede volver igual a la primera', () => {
  const c = (x, y, w = 0.56) => ({ x, y, w, h: w }), ops = [{ caja: c(0.35, 0.25) }, { caja: c(0.1, 0.05) }];
  assert.equal(seRepite(c(0.33, 0.22), c(0.1, 0.05), ops), true);
  assert.equal(seRepite(c(0.12, 0.07), c(0.1, 0.05), ops), false);
  assert.equal(seRepite(c(0.34, 0.24), c(0.35, 0.25), ops), false); // retocar la propia está bien
});
