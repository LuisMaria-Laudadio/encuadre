// Editor: ajustes, efectos y marcos sobre el revelado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, componer, efectosDe, pasosDe, aplicarColor, cssFiltro, revelar } from '../js/presets.js';

const natural = PRESETS[0];
const dorado = PRESETS.find((p) => p.id === 'dorado');

test('calidez: más rojo y menos azul, o al revés', () => {
  const gris = [0.5, 0.5, 0.5];
  const [r, , b] = aplicarColor(gris, pasosDe(componer(natural, { calidez: 60 })));
  assert.ok(r > 0.5 && b < 0.5);
  const [r2, , b2] = aplicarColor(gris, pasosDe(componer(natural, { calidez: -60 })));
  assert.ok(r2 < 0.5 && b2 > 0.5);
});

test('ajustes en cero no cambian el look', () => {
  const p = componer(dorado, { brillo: 0, contraste: 0 });
  assert.deepEqual(p.filtros, dorado.filtros);
  assert.ok(Math.abs(p.vineta - dorado.vineta) < 0.01);
});

test('brillo y saturación van en el sentido correcto', () => {
  const c = [0.6, 0.4, 0.3];
  assert.ok(aplicarColor(c, pasosDe(componer(natural, { brillo: 50 })))[0] > 0.6);
  const des = aplicarColor(c, pasosDe(componer(natural, { saturacion: -100 })));
  assert.ok(Math.abs(des[0] - des[2]) < 0.01);
});

test('efectos: cada look trae los suyos y se pueden cambiar', () => {
  const film = PRESETS.find((p) => p.id === 'film');
  assert.deepEqual(efectosDe(film), { grano: 50, vineta: 33, fecha: true });
  const p = componer(film, {}, { grano: 0, vineta: 0, fecha: false });
  assert.equal(p.grano, 0); assert.equal(p.vineta, 0); assert.equal(p.fecha, false);
});

test('la vista en vivo ignora la calidez (no es un filtro de CSS)', () => {
  assert.doesNotMatch(cssFiltro(componer(natural, { calidez: 40, brillo: 20 })), /calidez/);
});

test('revelar sin arrays por pixel da lo mismo que aplicarColor', () => {
  const w = 4, h = 1, d = new Uint8ClampedArray([200, 120, 60, 255, 30, 90, 200, 255, 128, 128, 128, 255, 250, 250, 10, 255]);
  const ctx = { getImageData: () => ({ data: d }), putImageData() {} };
  const p = { ...componer(dorado, { calidez: 30 }), vineta: 0, grano: 0, fecha: false };
  const esperado = [];
  for (let i = 0; i < d.length; i += 4) esperado.push(...aplicarColor([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255], pasosDe(p)).map((v) => Math.round(v * 255)));
  revelar(ctx, w, h, p);
  const obtenido = [];
  for (let i = 0; i < d.length; i += 4) obtenido.push(d[i], d[i + 1], d[i + 2]);
  obtenido.forEach((v, i) => assert.ok(Math.abs(v - esperado[i]) <= 1, `${i}: ${v} vs ${esperado[i]}`));
});
