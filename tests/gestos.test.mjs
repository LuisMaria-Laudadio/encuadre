// Toque, doble toque y pellizco (js/gestos.js): que no se pisen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escucharGestos } from '../js/gestos.js';

function visor(opciones = {}) {
  const oyentes = {}, hechos = [];
  const el = {
    addEventListener: (t, f) => { oyentes[t] = f; },
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 100, width: 400, height: 500 }),
  };
  escucharGestos(el, {
    toque: (u, v) => { hechos.push(`toque ${u} ${v}`); return !!opciones.usa; },
    dobleToque: () => hechos.push('doble'),
    pellizco: (p, f) => hechos.push(p === 'mover' ? `x${f.toFixed(2)}` : p),
    activo: opciones.activo,
  });
  const ev = (tipo, t, x, y, id = 1) => oyentes[tipo]({ pointerId: id, clientX: x, clientY: y, timeStamp: t, button: 0 });
  const tocar = (t, x = 200, y = 350) => { ev('pointerdown', t, x, y); ev('pointerup', t + 60, x, y); };
  return { ev, tocar, hechos };
}

test('un toque se avisa enseguida, con la posición en el visor', () => {
  const v = visor(); v.tocar(0);
  assert.deepEqual(v.hechos, ['toque 0.5 0.5']);
});

test('dos toques seguidos son un doble toque; tres no son dos dobles', () => {
  const v = visor(); v.tocar(0); v.tocar(200); v.tocar(400);
  assert.deepEqual(v.hechos, ['toque 0.5 0.5', 'doble', 'toque 0.5 0.5']);
});

test('lejos o tarde son dos toques sueltos', () => {
  const v = visor(); v.tocar(0); v.tocar(600); v.tocar(800, 40, 120);
  assert.equal(v.hechos.filter((h) => h === 'doble').length, 0);
  assert.equal(v.hechos.length, 3);
});

test('un toque que ya se usó (acercarse) no arma un doble toque', () => {
  const v = visor({ usa: true }); v.tocar(0); v.tocar(200);
  assert.ok(!v.hechos.includes('doble'));
});

test('arrastrar o mantener no es un toque', () => {
  const v = visor();
  v.ev('pointerdown', 0, 200, 350); v.ev('pointermove', 50, 240, 350); v.ev('pointerup', 90, 240, 350);
  v.ev('pointerdown', 1000, 200, 350); v.ev('pointerup', 1900, 200, 350);
  assert.deepEqual(v.hechos, []);
});

test('el pellizco da la proporción y no deja un toque al soltar', () => {
  const v = visor();
  v.ev('pointerdown', 0, 150, 300, 1); v.ev('pointerdown', 20, 250, 300, 2);
  v.ev('pointermove', 40, 350, 300, 2);
  v.ev('pointerup', 80, 350, 300, 2); v.ev('pointermove', 85, 160, 300, 1); v.ev('pointerup', 90, 160, 300, 1);
  assert.deepEqual(v.hechos, ['inicio', 'x2.00', 'fin']);
  v.tocar(150);
  assert.equal(v.hechos.at(-1), 'toque 0.5 0.5', 'el toque siguiente es uno solo');
});

test('si el sistema corta el gesto, el pellizco termina', () => {
  const v = visor();
  v.ev('pointerdown', 0, 150, 300, 1); v.ev('pointerdown', 20, 250, 300, 2); v.ev('pointercancel', 30, 150, 300, 1); v.ev('pointercancel', 31, 250, 300, 2);
  assert.deepEqual(v.hechos, ['inicio', 'fin']);
});

test('apagado no escucha nada', () => {
  const v = visor({ activo: () => false }); v.tocar(0);
  assert.deepEqual(v.hechos, []);
});
