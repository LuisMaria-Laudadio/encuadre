// El teléfono y la lente que dice el marco.
import test from 'node:test';
import assert from 'node:assert/strict';
import { posibles, telefono, lentesDe, lenteDe, textoCamara, IPHONES } from '../js/equipo.js';

const IP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const P13 = { ancho: 390, alto: 844, densidad: 3 };
const TRES = ['Cámara frontal', 'Cámara trasera', 'Cámara trasera con teleobjetivo', 'Cámara trasera ultra gran angular'];

test('un iPhone 13 Pro se reconoce por la pantalla y las lentes, también acostado', () => {
  assert.equal(telefono({ agente: IP, pantalla: P13, lentes: lentesDe(TRES) }), 'iPhone 13 Pro');
  assert.equal(telefono({ agente: IP, pantalla: { ancho: 844, alto: 390, densidad: 3 }, lentes: lentesDe(['Back Triple Camera']) }), 'iPhone 13 Pro');
  assert.ok(posibles(P13, lentesDe(['Back Camera', 'Back Ultra Wide Camera'])).every((m) => !m.lentes.tele));
});

test('lo que elige la persona manda, y una pantalla desconocida no inventa modelo', () => {
  assert.equal(telefono({ agente: IP, pantalla: P13, elegido: 'iPhone 12 Pro' }), 'iPhone 12 Pro');
  assert.equal(telefono({ agente: IP, pantalla: { ancho: 500, alto: 1000, densidad: 3 } }), 'iPhone');
  assert.equal(lentesDe(['', '']), null);
});

test('Android dice su modelo; una compu, nada', () => {
  assert.equal(telefono({ agente: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A) AppleWebKit/537.36', pantalla: P13 }), 'Pixel 8');
  assert.equal(telefono({ agente: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36', modelo: 'SM-S918B', pantalla: P13 }), 'SM-S918B');
  assert.equal(telefono({ agente: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36', pantalla: P13 }), 'Android');
  assert.equal(telefono({ agente: 'Mozilla/5.0 (Macintosh)', pantalla: P13 }), '');
});

test('la lente sale del zoom de la cámara', () => {
  const m = { varias: true, modelo: 'iPhone 13 Pro' };
  assert.equal(lenteDe({ ...m, optico: 0.5 }), 'ultra');
  assert.equal(lenteDe({ ...m, optico: 1.8 }), 'principal');
  assert.equal(lenteDe({ ...m, optico: 3 }), 'tele');
  assert.equal(lenteDe({ ...m, optico: 3, modelo: 'iPhone 13' }), 'principal');
  assert.equal(lenteDe({ frontal: true }), 'frontal');
  assert.equal(lenteDe({ optico: 2, nombre: 'Back Camera' }), 'principal');
  assert.equal(textoCamara('principal', 'iPhone 13 Pro'), 'Cámara principal  26 mm  ƒ/1,5');
  assert.equal(textoCamara('frontal', 'iPhone 13 Pro'), 'Cámara frontal');
  assert.equal(new Set(IPHONES.map((x) => x.nombre)).size, IPHONES.length);
});
