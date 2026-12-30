// Tests de las cuentas de la cámara: zoom híbrido, recorte de la foto en alta y quietud.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rangoZoom, botonesZoom, escalarCaja, centrada, dentroDelCampo, opticoPara, recorteFoto, espejarRect,
  tamanoSalida, grises, parecido, elegirVersion, magnitudGiro, suavizar, umbralQuieto, ZOOMS_DIGITALES,
  APUNTAR_MS, decidirApuntado, guiaHacia, pasoGuia, GUIA, seguirSuave, cadaLectura, transformFoco, contenida,
} from '../js/camara.js';

const cerca = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const cajaCerca = (a, b, eps = 1e-9) => { for (const k of ['x', 'y', 'w', 'h']) cerca(a[k], b[k], eps); };

test('rangoZoom: acepta el del iPhone y Android, ignora webcams PTZ y datos rotos', () => {
  assert.deepEqual(rangoZoom({ min: 0.5, max: 10 }), { min: 0.5, max: 10 });
  assert.deepEqual(rangoZoom({ min: 1, max: 8, step: 0.1 }), { min: 1, max: 8 });
  assert.deepEqual(rangoZoom({ max: 5 }), { min: 1, max: 5 }); // una sola lente: iOS no informa min
  assert.equal(rangoZoom(undefined), null);
  assert.equal(rangoZoom({ min: 100, max: 500 }), null);
  assert.equal(rangoZoom({ min: 1, max: 1 }), null);
  assert.equal(rangoZoom({ min: 1, max: NaN }), null);
});

test('botonesZoom: sin lente son los de siempre; con lente aparece el 0,5×', () => {
  assert.deepEqual(botonesZoom(null, 2), [1, 1.5, 2]);
  assert.deepEqual(botonesZoom(null, 3), ZOOMS_DIGITALES);
  assert.deepEqual(botonesZoom({ min: 0.5, max: 10 }, 30), [0.5, 1, 2, 3, 5]);
  assert.deepEqual(botonesZoom({ min: 1, max: 2 }, 4), [1, 2, 3]);
});

test('escalarCaja: el centro no se mueve, ida y vuelta da lo mismo, f = 1 no toca nada', () => {
  const c = { x: 0.2, y: 0.3, w: 0.4, h: 0.4, otro: 1 };
  assert.equal(escalarCaja(c, 1), c);
  const d = escalarCaja(c, 2);
  cajaCerca(d, { x: -0.1, y: 0.1, w: 0.8, h: 0.8 });
  assert.equal(d.otro, 1);
  cajaCerca(escalarCaja(d, 0.5), c);
  cajaCerca(escalarCaja(centrada(0.5), 2), { x: 0, y: 0, w: 1, h: 1 }); // el recorte central a ×2 es todo el campo de la lente ×2
});

test('dentroDelCampo: una vista que quedó afuera vuelve adentro', () => {
  cajaCerca(dentroDelCampo({ x: -0.2, y: 0.9, w: 1.3, h: 0.5 }), { x: 0, y: 0.5, w: 1, h: 0.5 });
});

test('opticoPara: caja centrada → casi todo con la lente; en el borde → digital', () => {
  const r = { min: 0.5, max: 10 };
  // Caja de ×4 centrada: la lente hace 4/1,2 = 3,33 y el digital el resto.
  const z = opticoPara(centrada(0.25), 1, r);
  cerca(z, 1 / (0.25 * 1.2), 1e-9);
  // Pegada a una esquina: no hay zoom centrado que la contenga más que el 1×.
  assert.equal(opticoPara({ x: 0, y: 0, w: 0.25, h: 0.25 }, 1, r), 1);
  // Nunca más que el zoom total pedido (con margen 0 la lente hace todo).
  cerca(opticoPara(centrada(0.5), 1, r, 0), 2);
  // Respeta el máximo de la lente.
  assert.equal(opticoPara(centrada(0.05), 1, { min: 1, max: 3 }), 3);
  // Sin rango no cambia nada.
  assert.equal(opticoPara(centrada(0.25), 1.7, null), 1.7);
});

test('opticoPara: desde 0,5× vuelve a la principal si la caja entra en el 1×; si no, se queda abierta', () => {
  const r = { min: 0.5, max: 10 };
  // A 0,5× el campo del 1× es el centro de tamaño 0,5. Una caja de 0,45 centrada entra: ≥ 1.
  assert.ok(opticoPara(centrada(0.45), 0.5, r) >= 1);
  // Una caja que ocupa casi todo el campo de 0,5×: hace falta la ultra gran angular.
  cerca(opticoPara(centrada(0.9), 0.5, r), 0.5 / 0.9, 1e-9);
  // Cambio chiquito: no vale el salto de lente.
  assert.equal(opticoPara(centrada(2 / (2.05 * 1.2)), 2, r), 2);
});

test('opticoPara + escalarCaja: después del cambio la caja queda dentro del campo de la lente', () => {
  const r = { min: 0.5, max: 10 };
  for (const caja of [centrada(0.3), { x: 0.4, y: 0.35, w: 0.2, h: 0.2 }, { x: 0.1, y: 0.6, w: 0.3, h: 0.3 }]) {
    const z = opticoPara(caja, 1, r), c = escalarCaja(caja, z);
    assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9, JSON.stringify({ caja, z, c }));
  }
});

test('recorteFoto: misma proporción → el mismo rectángulo normalizado', () => {
  const r = recorteFoto({ x: 480, y: 0, w: 1080, h: 1440 }, { w: 1920, h: 1440 }, { w: 4032, h: 3024 });
  cajaCerca(r, { x: 1008, y: 0, w: 2268, h: 3024 }, 1e-6);
});

test('recorteFoto: video 16:9 y foto 4:3 → primero el recorte centrado de la foto', () => {
  // El video 1280×720 es la franja central (4032×2268) de la foto 4032×3024.
  const r = recorteFoto({ x: 0, y: 0, w: 1280, h: 720 }, { w: 1280, h: 720 }, { w: 4032, h: 3024 });
  cajaCerca(r, { x: 0, y: 378, w: 4032, h: 2268 }, 1e-6);
  const m = recorteFoto({ x: 370, y: 0, w: 540, h: 720 }, { w: 1280, h: 720 }, { w: 4032, h: 3024 });
  cajaCerca(m, { x: 370 * 3.15, y: 378, w: 540 * 3.15, h: 2268 }, 1e-6);
});

test('recorteFoto: foto girada respecto del video → null (se usa el video)', () => {
  assert.equal(recorteFoto({ x: 0, y: 0, w: 1080, h: 1920 }, { w: 1080, h: 1920 }, { w: 4032, h: 3024 }), null);
  assert.equal(recorteFoto({ x: 0, y: 0, w: 10, h: 10 }, { w: 0, h: 0 }, { w: 4032, h: 3024 }), null);
});

test('espejarRect', () => {
  assert.deepEqual(espejarRect({ x: 100, y: 5, w: 300, h: 9 }, 1000), { x: 600, y: 5, w: 300, h: 9 });
});

test('tamanoSalida: no achica lo normal, pone tope a lo gigante', () => {
  assert.deepEqual(tamanoSalida(540, 720), { w: 540, h: 720 });
  assert.deepEqual(tamanoSalida(3024, 4032), { w: 3024, h: 4032 });
  const g = tamanoSalida(6048, 8064); // 48 MP
  assert.ok(g.h <= 4096 && g.w * g.h <= 4096 * 3072 + 4096, JSON.stringify(g));
  const c = tamanoSalida(6000, 6000); // 1:1 de 36 MP: el área manda
  assert.ok(c.w * c.h <= 4096 * 3072 + 4096 && c.w === c.h, JSON.stringify(c));
});

// Imagen de prueba: un patrón con un "sujeto" a la izquierda.
function patron(w, h, espejo = false, brillo = 0, contraste = 1) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xx = espejo ? w - 1 - x : x;
    const v = 60 + 120 * Math.exp(-((xx - w * 0.25) ** 2 + (y - h * 0.4) ** 2) / 40) + 30 * Math.sin(y * 0.4);
    const i = (y * w + x) * 4;
    px[i] = px[i + 1] = px[i + 2] = (v - 128) * contraste + 128 + brillo; px[i + 3] = 255;
  }
  return px;
}

test('parecido: no le importa el brillo ni el contraste, sí el espejo', () => {
  const ref = grises(patron(32, 40));
  assert.ok(parecido(ref, grises(patron(32, 40, false, 25, 1.3))).r > 0.99);
  assert.ok(parecido(ref, grises(patron(32, 40, true))).r < 0.6);
});

test('elegirVersion: elige la que coincide, rechaza si ninguna, acepta en escenas lisas', () => {
  const ref = grises(patron(32, 40));
  const directa = { id: 'directa', gris: grises(patron(32, 40, true)) };
  const espejada = { id: 'espejada', gris: grises(patron(32, 40, false, 10)) };
  assert.equal(elegirVersion(ref, [directa, espejada]).id, 'espejada');
  assert.equal(elegirVersion(ref, [directa]), null);
  const liso = new Float32Array(32 * 40).fill(120);
  assert.equal(elegirVersion(liso, [directa]).id, 'directa');
});

test('quietud: magnitud del giro, suavizado por tiempo y umbral según el zoom', () => {
  assert.equal(magnitudGiro(null), null);
  assert.equal(magnitudGiro({ alpha: null, beta: null, gamma: null }), null);
  cerca(magnitudGiro({ alpha: 3, beta: 4, gamma: 0 }), 5);
  assert.equal(suavizar(null, 20, 16), 20);
  assert.equal(suavizar(5, 20, 1000), 20); // un hueco largo: arranca de nuevo
  // Igual de rápido con eventos cada 16 ms o cada 50 ms.
  let a = 30, b = 30;
  for (let t = 0; t < 400; t += 16) a = suavizar(a, 0, 16);
  for (let t = 0; t < 400; t += 50) b = suavizar(b, 0, 50);
  assert.ok(Math.abs(a - b) < 0.5 && a < 1.5, `${a} ${b}`);
  assert.equal(umbralQuieto(1), 10);
  assert.ok(umbralQuieto(4) < umbralQuieto(1) && umbralQuieto(100) === 3);
});

test('apuntar: si falta poco se acerca igual, y después de un rato acepta más; si el sujeto quedaría cortado, sigue pidiendo', () => {
  const c = (x, y = 0.3) => ({ x, y, w: 0.4, h: 0.4 });
  assert.equal(decidirApuntado(c(0.3), 0), false); // entra
  assert.equal(decidirApuntado(c(0.64), 0), false); // se sale un 10 % de la toma
  assert.equal(decidirApuntado(c(0.70), 0), true); // un 25 %: primero se pide
  assert.equal(decidirApuntado(c(0.70), APUNTAR_MS - 1), true);
  assert.equal(decidirApuntado(c(0.70), APUNTAR_MS), false); // y pasado el tope, se acerca
  assert.equal(decidirApuntado(c(0.80), 60000), true); // la mitad afuera: sería una foto cortada
  assert.equal(decidirApuntado(c(0.3, -0.1), 0), true); // también hacia arriba
  assert.equal(decidirApuntado({ x: 0, y: 0, w: 1, h: 1 }, 0), false);
});

test('seguirSuave: llega al objetivo sin saltos y arranca de cero con otra toma', () => {
  const obj = { x: 0.5, y: 0.2, w: 0.4, h: 0.4 };
  let m = seguirSuave(null, { ...obj, x: 0.4 }, 0, 1);
  cerca(m.x, 0.4);
  let antes = m.x, mayor = 0;
  for (let t = 16; t <= 500; t += 16) { m = seguirSuave(m, obj, t, 1); assert.ok(m.x >= antes); mayor = Math.max(mayor, m.x - antes); antes = m.x; }
  cerca(m.x, 0.5, 1e-3);
  assert.ok(mayor < 0.03, `avanza parejo, no de golpe: ${mayor}`);
  cerca(seguirSuave(m, { ...obj, x: 0.1 }, 520, 2).x, 0.1);
});

test('cadaLectura: donde leer la cámara cuesta, se lee menos seguido', () => {
  assert.equal(cadaLectura(undefined, 90), 90);
  assert.equal(cadaLectura(3, 90), 90);
  assert.equal(cadaLectura(15, 90), 150);
  assert.equal(cadaLectura(80, 90), 250);
});

test('transformFoco: el hueco del foco queda pegado a la toma durante todo el zoom', () => {
  const desde = { x: 0, y: 0, w: 1, h: 1 }, toma = { x: 0.3, y: 0.4, w: 0.4, h: 0.4 }, W = 390, H = 520;
  const leer = (t) => t.match(/-?[\d.]+(?=px|,|\))/g).map(Number);
  // Un punto de la escena, como lo pone el video y como lo pone la capa.
  for (const espejo of [false, true]) for (const v of [desde, { x: 0.15, y: 0.2, w: 0.7, h: 0.7 }, toma]) {
    const en = (px, u) => { const s = (px - u.x) / u.w; return espejo ? 1 - s : s; };
    const [tx, ty, , sx, sy] = leer(transformFoco(desde, v, W, H, espejo).replace(',0)', ',0px)'));
    for (const [px, py] of [[0.3, 0.4], [0.7, 0.8]]) {
      cerca(en(px, desde) * W * sx + tx, en(px, v) * W, 0.05);
      cerca(((py - desde.y) / desde.h) * H * sy + ty, ((py - v.y) / v.h) * H, 0.05);
    }
  }
  assert.equal(contenida(toma, desde), true);
  assert.equal(contenida(desde, toma), false);
});

test('guía: dice hacia dónde mover el celular, con un lado o con los dos', () => {
  const g = (x, y) => guiaHacia({ x: x - 0.25, y: y - 0.25, w: 0.5, h: 0.5 }, 390, 520);
  assert.equal(g(0.8, 0.5).hacia, 'a la derecha');
  assert.equal(g(0.2, 0.52).hacia, 'a la izquierda');
  assert.equal(g(0.5, 0.2).hacia, 'hacia arriba');
  assert.equal(g(0.3, 0.7).hacia, 'abajo y a la izquierda');
  assert.ok(g(0.5, 0.5).falta < 1e-9);
  assert.ok(Math.abs(g(0.7, 0.5).falta - 0.2) < 1e-9);
});

test('guía: se da por centrada al quedarse un momento; un temblor no la suelta; sin avance, no insiste', () => {
  const g = {};
  assert.equal(pasoGuia(g, 0.3, 0).fin, false);
  assert.equal(pasoGuia(g, 0.04, 1000).fin, false); // recién llega
  assert.equal(pasoGuia(g, 0.07, 1100).fin, false); // tiembla, sigue adentro
  assert.equal(pasoGuia(g, 0.04, 1000 + GUIA.firme).centrada, true);
  const paso = {};
  pasoGuia(paso, 0.3, 0); pasoGuia(paso, 0.03, 100);
  assert.equal(pasoGuia(paso, 0.2, 200).centrada, false); // pasó de largo
  assert.equal(pasoGuia(paso, 0.2, 5000).fin, false);
  const quieta = {};
  pasoGuia(quieta, 0.3, 0);
  assert.equal(pasoGuia(quieta, 0.3, GUIA.espera - 1).fin, false);
  assert.deepEqual(pasoGuia(quieta, 0.3, GUIA.espera), { centrada: false, fin: true });
  const lenta = {};
  pasoGuia(lenta, 0.3, 0); pasoGuia(lenta, 0.2, GUIA.espera - 100); // va avanzando: se la espera
  assert.equal(pasoGuia(lenta, 0.2, GUIA.espera + 10).fin, false);
});
