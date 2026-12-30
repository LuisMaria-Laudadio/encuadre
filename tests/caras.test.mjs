import test from 'node:test';
import assert from 'node:assert/strict';
import { buscarCaras, aFracciones } from '../js/detector.js';
import { buscarEstilos, mapaSaliencia, reforzarConObjetos, cabezaDe, esPedazo, FOCO_CARAS, FOCO_MAX } from '../js/escena.js';
import { opcionesEncuadre } from '../js/opciones.js';

const W = 64, H = 85;
const cara = (x, y, w, h, score = 0.9) => ({ x, y, w, h, score, ojos: [x + w / 2, y + 0.3 * h] });
const persona = (x, y, w, h, c, score = 0.8) => ({ categoria: 'person', score, x, y, w, h, ...(c ? { cara: c } : {}) });
function resultado(objetos) {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = objetos.some((p) => x / W >= p.x && x / W < p.x + p.w && y / H >= p.y && y / H < p.y + p.h);
    rgba.set(o ? [200, 90, 60, 255] : [150, 160, 170, 255], (y * W + x) * 4);
  }
  const sal = reforzarConObjetos(mapaSaliencia(rgba, W, H), objetos);
  return buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0 });
}
const adentro = (a, c) => a.x >= c.x - 0.01 && a.y >= c.y - 0.01 && a.x + a.w <= c.x + c.w + 0.01 && a.y + a.h <= c.y + c.h + 0.01;

test('una cara que llena la foto entra entera, con el foco sin tomar toda la pantalla', () => {
  const p = persona(0.1, 0.05, 0.85, 0.95, cara(0.25, 0.25, 0.5, 0.45));
  const r = resultado([p]), c = r.estilos.recomendado.caja;
  assert.equal(r.datos.tipo, 'persona');
  assert.ok(adentro(p.cara, c), JSON.stringify(c));
  assert.ok(c.w <= FOCO_CARAS + 1e-6);
});

test('los ojos quedan cerca del tercio de arriba, aunque el brazo levantado estire la caja', () => {
  const p = persona(0.3, 0.05, 0.45, 0.9, cara(0.45, 0.35, 0.13, 0.12));
  const c = resultado([p]).estilos.recomendado.caja, v = (p.cara.ojos[1] - c.y) / c.h;
  assert.ok(v > 0.24 && v < 0.44, `ojos en ${v}`);
  assert.ok(c.w <= FOCO_MAX.persona + 1e-6);
});

test('dos personas juntas: entran las dos caras, también si el detector las vio como una sola', () => {
  const a = cara(0.2, 0.25, 0.2, 0.2), b = cara(0.55, 0.22, 0.2, 0.2);
  for (const objetos of [[persona(0.1, 0.15, 0.35, 0.85, a), persona(0.48, 0.12, 0.35, 0.88, b)], [{ ...persona(0.1, 0.12, 0.75, 0.88, a), junto: [b] }]]) {
    const c = resultado(objetos).estilos.recomendado.caja;
    assert.ok(adentro(a, c) && adentro(b, c), JSON.stringify(c));
  }
});

test('un grupo es un solo sujeto: entran todos de costado a costado', () => {
  const lejos = [persona(0.2, 0.35, 0.14, 0.4, cara(0.25, 0.37, 0.05, 0.045)), persona(0.4, 0.33, 0.14, 0.42, cara(0.44, 0.35, 0.05, 0.045)), persona(0.6, 0.36, 0.14, 0.39)];
  const c = resultado(lejos).estilos.recomendado.caja;
  for (const p of lejos) assert.ok(adentro(p, c), JSON.stringify([p, c]));
  assert.ok(c.w < 0.75, `un grupo lejos no necesita la foto entera: ${c.w}`);
  const cerca = [persona(0.02, 0.1, 0.48, 0.9, cara(0.15, 0.2, 0.2, 0.17)), persona(0.5, 0.12, 0.48, 0.88, cara(0.62, 0.22, 0.2, 0.17))];
  const r = resultado(cerca);
  for (const p of cerca) assert.ok(adentro(p, r.estilos.recomendado.caja), JSON.stringify(r.estilos.recomendado.caja));
});

test('ni alguien chico del fondo, ni la misma persona vista dos veces, ni un rodete agrandan el cuadro', () => {
  const p = persona(0.3, 0.1, 0.4, 0.88, cara(0.42, 0.16, 0.15, 0.13)), solo = resultado([p]).estilos.recomendado.caja.w;
  for (const objetos of [
    [p, persona(0.88, 0.4, 0.08, 0.2, cara(0.9, 0.41, 0.03, 0.03))],
    [p, persona(0.02, 0.08, 0.96, 0.9, null, 0.5)],
    [{ ...p, junto: [cara(0.62, 0.06, 0.12, 0.1, 0.54)] }],
  ]) assert.ok(resultado(objetos).estilos.recomendado.caja.w <= solo + 0.03, JSON.stringify(objetos[1] || objetos[0].junto));
});

test('una cara floja en un cuerpo dudoso no convierte la escena en retrato', () => {
  assert.notEqual(resultado([persona(0.4, 0.4, 0.15, 0.2, cara(0.43, 0.42, 0.07, 0.07, 0.55), 0.35)]).datos.tipo, 'persona');
});

test('en un retrato se ofrece otra toma: el primer plano, más cerrada y con la cabeza entera', () => {
  const p = persona(0.25, 0.1, 0.5, 0.9, cara(0.42, 0.18, 0.16, 0.14));
  const r = resultado([p]);
  assert.ok(r.disponibles.includes('primerplano'), String(r.disponibles));
  const pp = r.estilos.primerplano;
  assert.ok(pp.caja.w < 0.72 * r.estilos.recomendado.caja.w + 1e-6 && adentro(cabezaDe(p), pp.caja));
  const ops = opcionesEncuadre({ estilo: 'recomendado', sugerido: r.estilos.recomendado, consejo: { mostrarSugerencia: true }, estilos: r.estilos, disponibles: r.disponibles });
  assert.ok(ops.some((o) => o.estilo === 'primerplano'));
});

test('sin cara no hay primer plano', () => {
  assert.ok(!resultado([persona(0.25, 0.1, 0.5, 0.9)]).disponibles.includes('primerplano'));
});

test('buscarCaras: solo mira adentro de las personas y devuelve la cara en coordenadas de la foto', async () => {
  globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  const imagen = { data: new Uint8ClampedArray(320 * 427 * 4), width: 320, height: 427 };
  const vistas = [];
  const ds = await buscarCaras(imagen, [
    { categoria: 'cat', score: 0.9, x: 10, y: 10, w: 100, h: 100 },
    { categoria: 'person', score: 0.8, x: 100, y: 100, w: 100, h: 300 },
  ], async (img) => {
    vistas.push(img);
    return [{ x: 50, y: 30, w: 40, h: 40, score: 0.9, puntos: [[0.4, 0.3], [0.6, 0.3]] }];
  });
  assert.equal(vistas.length, 1);
  assert.equal(ds[0].cara, undefined);
  const f = aFracciones(ds[1], 320, 427).cara;
  assert.ok(f.ojos[0] > 100 / 320 && f.ojos[0] < 200 / 320 && f.y > 0.15 && f.y < 0.4, JSON.stringify(f));
});

test('a una persona nunca se la describe con un color', async () => {
  const { describir } = await import('../js/describir.js');
  for (const c of [[20, 20, 20], [240, 240, 240], [210, 120, 90]]) {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) rgba.set([...c, 255], i * 4);
    const d = describir(rgba, W, H, { sujeto: { caja: { x: 0.2, y: 0.1, w: 0.6, h: 0.8 }, nombre: 'persona' } });
    assert.match(d.texto, /^persona( a contraluz)?$/);
  }
});

test('un nombre dudoso no se dice: el animal es "animal" y la cosa queda sin nombre', async () => {
  const { crearAnalizador } = await import('../js/analisis.js');
  const ver = (categoria, nombre, score) => {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rgba.set(x > 20 && x < 44 && y > 30 && y < 60 ? [200, 60, 40, 255] : [90, 140, 80, 255], (y * W + x) * 4);
    return crearAnalizador().analizar({ rgba, w: W, h: H, objetos: [{ categoria, nombre, score, x: 0.33, y: 0.36, w: 0.35, h: 0.35 }], afuera: 0, suavizar: false }).objetos[0].nombre;
  };
  assert.equal(ver('bird', 'pájaro', 0.63), 'animal');
  assert.equal(ver('bird', 'pájaro', 0.81), 'pájaro');
  assert.equal(ver('scissors', 'tijera', 0.65), null);
  assert.equal(ver('boat', 'barco', 0.65), 'barco');
});

test('una mano o unas piernas no son un retrato; alguien de espaldas sí', async () => {
  const { crearAnalizador } = await import('../js/analisis.js');
  const tipo = (p) => {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rgba.set(x / W > p.x && x / W < p.x + p.w && y / H > p.y && y / H < p.y + p.h ? [200, 120, 90, 255] : [90, 140, 80, 255], (y * W + x) * 4);
    return crearAnalizador().analizar({ rgba, w: W, h: H, objetos: [p], afuera: 0, suavizar: false }).tipo;
  };
  assert.notEqual(tipo({ ...persona(0.05, 0, 0.45, 0.75, null, 0.89), sinCara: true }), 'persona');
  assert.equal(tipo({ ...persona(0.25, 0.12, 0.45, 0.85, null, 0.9), sinCara: true }), 'persona');
  // Si el detector de caras no llegó a cargar, no se descarta a nadie.
  assert.equal(esPedazo(persona(0.05, 0, 0.45, 0.75, null, 0.89)), false);
});
