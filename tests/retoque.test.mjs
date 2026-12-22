// Enderezar (geometría del recorte), look Auto y tope de tamaño del revelado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recorteEnderezado, enderezar, medidaRevelado, AREA_MAX, estadisticas, lookAuto, presetAuto, componer, revelarPixeles, revelar, PRESETS, AJUSTES } from '../js/presets.js';

function esquinasEnOriginal(cw, ch, grados) {
  const t = (-grados * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const x = (sx * cw) / 2, y = (sy * ch) / 2; return [x * c - y * s, x * s + y * c]; });
}

test('enderezar: sin giro no recorta nada', () => {
  assert.deepEqual(recorteEnderezado(3000, 4000, 0), { escala: 1, w: 3000, h: 4000 });
});

test('enderezar: el recorte entra entero en la foto girada, es el más grande y mantiene la proporción', () => {
  for (const [w, h] of [[3000, 4000], [4000, 3000], [1080, 1920], [1000, 1000]]) {
    for (const g of [-10, -7.3, -2, -0.4, 0.4, 1, 5, 10]) {
      const r = recorteEnderezado(w, h, g);
      for (const [x, y] of esquinasEnOriginal(r.w, r.h, g)) assert.ok(Math.abs(x) <= w / 2 + 1e-6 && Math.abs(y) <= h / 2 + 1e-6, `${w}x${h} ${g}°: borde vacío`);
      assert.ok(Math.abs(r.w / r.h - w / h) < 0.003);
      assert.ok(esquinasEnOriginal(r.w * 1.01, r.h * 1.01, g).some(([x, y]) => Math.abs(x) > w / 2 || Math.abs(y) > h / 2), 'se podía recortar menos');
    }
  }
  assert.deepEqual(recorteEnderezado(3000, 4000, 4), recorteEnderezado(3000, 4000, -4));
  assert.ok(recorteEnderezado(3000, 4000, 10).escala > 0.75);
});

test('enderezar: rota en el centro con el ángulo pedido', () => {
  const ops = [];
  const crear = (w, h) => ({ width: w, height: h, getContext: () => ({ translate: (x, y) => ops.push(['t', x, y]), rotate: (a) => ops.push(['r', a]), drawImage: (_, x, y) => ops.push(['d', x, y]), setTransform() {} }) });
  const src = { width: 400, height: 300 };
  assert.equal(enderezar(src, 0, crear), src);
  const c = enderezar(src, 5, crear), r = recorteEnderezado(400, 300, 5);
  assert.equal(c.width, r.w); assert.equal(c.height, r.h);
  assert.deepEqual(ops[0], ['t', r.w / 2, r.h / 2]);
  assert.ok(Math.abs(ops[1][1] - (5 * Math.PI) / 180) < 1e-9);
  assert.deepEqual(ops[2], ['d', -200, -150]);
  assert.ok(AJUSTES.some((a) => a.id === 'enderezar' && a.geometria));
  assert.deepEqual(componer(PRESETS[0], { enderezar: 4.5 }).filtros, []);
});

test('revelado: nunca más de 16 MP ni más grande que el lado pedido', () => {
  const m = medidaRevelado(6048, 8064);
  assert.ok(m.w * m.h <= AREA_MAX && Math.abs(m.w / m.h - 0.75) < 0.002);
  const conMarco = medidaRevelado(6048, 8064, Infinity, 1.35);
  assert.ok(conMarco.w * conMarco.h * 1.35 <= AREA_MAX);
  assert.deepEqual(medidaRevelado(1200, 1600, 800), { w: 600, h: 800 });
  assert.deepEqual(medidaRevelado(300, 400, 800), { w: 300, h: 400 });
});

function imagen(n, f) { const d = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) d.set([...f(i / (n - 1)).map(Math.round), 255], i * 4); return d; }
const gris = (a, b) => (t) => { const v = (a + (b - a) * t) * 255; return [v, v, v]; };
const suave = (aj) => { for (const [k, v] of Object.entries(aj)) assert.ok(Number.isInteger(v) && Math.abs(v) <= 35, `${k}=${v}`); };

test('estadísticas: media, percentiles, saturación y calidez', () => {
  const e = estadisticas(imagen(1000, gris(0, 1)));
  assert.ok(Math.abs(e.media - 0.5) < 0.01 && e.p02 < 0.03 && e.p98 > 0.97 && e.saturacion === 0 && e.calidez === 0);
  const azul = estadisticas(imagen(100, () => [40, 80, 200]));
  assert.ok(azul.calidez < -0.5 && azul.saturacion > 0.6);
});

test('look Auto: una foto bien expuesta y gris no se toca', () => {
  assert.deepEqual(lookAuto(estadisticas(imagen(1000, gris(0.04, 0.96)))), { brillo: 0, contraste: 0, saturacion: 0, calidez: 0 });
});

test('look Auto: aclara la oscura, oscurece apenas la clara y estira la chata', () => {
  const oscura = lookAuto(estadisticas(imagen(1000, gris(0.02, 0.45)))); suave(oscura);
  assert.ok(oscura.brillo > 10 && oscura.contraste === 0, 'oscura: solo brillo');
  const clara = lookAuto(estadisticas(imagen(1000, gris(0.45, 1)))); suave(clara);
  assert.ok(clara.brillo < 0 && clara.brillo >= -20);
  const chata = lookAuto(estadisticas(imagen(1000, gris(0.35, 0.65)))); suave(chata);
  assert.ok(chata.contraste >= 20);
});

test('look Auto: más color si está apagada, saca el tinte azul, respeta B y N y atardeceres', () => {
  const apagada = lookAuto(estadisticas(imagen(1000, (t) => [120 + 30 * t, 110 + 20 * t, 100 + 10 * t]))); suave(apagada);
  assert.ok(apagada.saturacion > 0);
  const azulada = lookAuto(estadisticas(imagen(1000, (t) => [60 + 100 * t, 90 + 100 * t, 150 + 100 * t]))); suave(azulada);
  assert.ok(azulada.calidez > 0);
  assert.equal(lookAuto(estadisticas(imagen(500, gris(0.1, 0.9)))).saturacion, 0);
  const atardecer = lookAuto(estadisticas(imagen(1000, (t) => [200 + 50 * t, 110 + 60 * t, 40 + 40 * t]))); suave(atardecer);
  assert.ok(atardecer.calidez <= 0 && atardecer.calidez >= -10);
});

test('look Auto: el resultado acerca la oscura a una exposición media', () => {
  const d = imagen(1000, gris(0.02, 0.45));
  const antes = estadisticas(d).media;
  const p = presetAuto(lookAuto(estadisticas(d)));
  assert.equal(p.id, 'auto');
  revelarPixeles(d, 1000, 1, p);
  const despues = estadisticas(d).media;
  assert.ok(despues > antes * 1.1 && despues < 0.55, `${antes} → ${despues}`);
});

test('revelar (canvas) y revelarPixeles (worker) dan lo mismo', () => {
  const base = imagen(64, (t) => [255 * t, 128, 255 * (1 - t)]);
  const p = { ...componer(PRESETS.find((x) => x.id === 'film'), { calidez: 20 }), fecha: false };
  const a = new Uint8ClampedArray(base), b = new Uint8ClampedArray(base);
  revelar({ getImageData: () => ({ data: a }), putImageData() {} }, 8, 8, p);
  revelarPixeles(b, 8, 8, p);
  assert.deepEqual(a, b);
});
