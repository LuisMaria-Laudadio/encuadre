// Tests del motor de encuadre de escenas con imágenes sintéticas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parejaDe, puntaDe, lineasRectas } from '../js/escena.js';
import { mapaSaliencia, reforzarConObjetos, detectarHorizonte, buscarEncuadre, buscarEstilos, consejoEscena, iou, costoZoom, ladoFoco, FOCO_MAX,
} from '../js/escena.js';

const W = 60, H = 80; // 3:4, como el mapa chico que arma la app

// Imagen RGBA sintética: fondo, y una lista de rectángulos de color.
function imagen({ fondo = [200, 190, 180], rects = [], horizonte = null } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = fondo;
      if (horizonte) {
        const yh = (horizonte.y + Math.tan((horizonte.angulo * Math.PI) / 180) * (x - W / 2) / H) * H;
        c = y < yh ? [120, 170, 230] : [210, 190, 150];
      }
      for (const r of rects) if (x >= r.x * W && x < (r.x + r.w) * W && y >= r.y * H && y < (r.y + r.h) * H) c = r.c;
      const i = (y * W + x) * 4;
      px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
    }
  }
  return px;
}

const centro = (c) => [c.x + c.w / 2, c.y + c.h / 2];

test('un objeto chico en una esquina: sugiere zoom y lo ubica en un tercio', () => {
  const obj = { x: 0.68, y: 0.6, w: 0.12, h: 0.1 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...obj, c: [200, 30, 30] }] }), W, H);
  const objetos = [{ ...obj, score: 0.9, categoria: 'cup' }];
  reforzarConObjetos(sal, objetos);
  const r = buscarEncuadre({ sal, objetos, zoomMax: 3 });
  assert.ok(r.mejor.total > r.actual.total + 6, `${r.mejor.total} vs ${r.actual.total}`);
  assert.ok(r.mejor.caja.w < 0.8, 'debería hacer zoom');
  const c = r.mejor.caja;
  const u = (obj.x + obj.w / 2 - c.x) / c.w, v = (obj.y + obj.h / 2 - c.y) / c.h;
  const enPuntoFuerte = [[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3], [0.5, 0.5]].some(([a, b]) => Math.hypot(u - a, v - b) < 0.12);
  assert.ok(enPuntoFuerte, `objeto en (${u.toFixed(2)}, ${v.toFixed(2)}) del recorte`);
  const k = consejoEscena({ resultado: r, sugerido: r.mejor, vista: { x: 0, y: 0, w: 1, h: 1 }, horizonte: null });
  assert.equal(k.mostrarSugerencia, true);
  assert.match(k.texto, /zoom ×/i);
});

test('no corta a un animal por la mitad', () => {
  const perro = { x: 0.05, y: 0.35, w: 0.4, h: 0.45 }, gato = { x: 0.55, y: 0.45, w: 0.35, h: 0.35 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...perro, c: [180, 120, 60] }, { ...gato, c: [90, 90, 90] }] }), W, H);
  const objetos = [{ ...perro, score: 0.9, categoria: 'dog' }, { ...gato, score: 0.85, categoria: 'cat' }];
  reforzarConObjetos(sal, objetos);
  const r = buscarEncuadre({ sal, objetos, zoomMax: 3 });
  assert.equal(r.mejor.partes.cortes, 1, JSON.stringify(r.mejor.partes));
  assert.ok(r.mejor.partes.sujeto > 0.99);
});

test('el foco nunca toma casi toda la pantalla, y con el foco ya puesto no propone más cambios', () => {
  const obj = { x: 0.13, y: 0.1, w: 0.4, h: 0.48 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...obj, c: [30, 60, 200] }] }), W, H);
  const objetos = [{ ...obj, score: 0.9, categoria: 'vase' }];
  reforzarConObjetos(sal, objetos);
  const desde = (vista) => { const r = buscarEstilos({ sal, objetos, zoomMax: 3, vista }), foco = r.estilos.recomendado; return { foco, k: consejoEscena({ resultado: r, sugerido: foco, vista, horizonte: null }) }; };
  const { foco, k } = desde({ x: 0, y: 0, w: 1, h: 1 });
  assert.ok(foco.caja.w <= 0.7 + 1e-6, `ocupa ${foco.caja.w}`);
  assert.equal(k.mostrarSugerencia, true);
  assert.equal(desde(foco.caja).k.listo, true);
});

test('el tamaño del foco depende de la distancia: lo que está lejos se encuadra más cerrado', () => {
  const lado = (h, tipo = 'objeto') => ladoFoco({ tipo, objetos: [{ x: 0.3, y: 0.3, w: h / 2, h }] });
  assert.ok(lado(0.15) < lado(0.3) && lado(0.3) < lado(0.45));
  assert.equal(lado(0.95), FOCO_MAX.objeto);
  assert.equal(lado(0.95, 'persona'), FOCO_MAX.persona);
});

test('detecta el horizonte, su altura y su inclinación', () => {
  const recto = detectarHorizonte(imagen({ horizonte: { y: 0.5, angulo: 0 } }), W, H);
  assert.ok(recto, 'debería encontrar el horizonte');
  assert.ok(Math.abs(recto.y - 0.5) < 0.04 && Math.abs(recto.angulo) <= 1, JSON.stringify(recto));
  const torcido = detectarHorizonte(imagen({ horizonte: { y: 0.4, angulo: 6 } }), W, H);
  assert.ok(torcido && Math.abs(torcido.angulo - 6) <= 1.5, JSON.stringify(torcido));
  assert.equal(detectarHorizonte(imagen(), W, H), null, 'una imagen lisa no tiene horizonte');
});

test('horizonte al medio sin sujeto: lo lleva a un tercio', () => {
  const px = imagen({ horizonte: { y: 0.5, angulo: 0 }, rects: [{ x: 0.45, y: 0.62, w: 0.1, h: 0.08, c: [240, 60, 40] }] });
  const sal = mapaSaliencia(px, W, H);
  const horizonte = detectarHorizonte(px, W, H);
  const r = buscarEncuadre({ sal, horizonte, zoomMax: 2 });
  const c = r.mejor.caja, vh = (0.5 - c.y) / c.h;
  assert.ok(Math.abs(vh - 1 / 3) < 0.1 || Math.abs(vh - 2 / 3) < 0.1, `horizonte en ${vh.toFixed(2)} del recorte`);
});

test('horizonte torcido pide enderezar', () => {
  const px = imagen({ horizonte: { y: 0.4, angulo: 6 } });
  const sal = mapaSaliencia(px, W, H);
  const horizonte = detectarHorizonte(px, W, H);
  const r = buscarEncuadre({ sal, horizonte });
  const k = consejoEscena({ resultado: r, sugerido: r.mejor, vista: { x: 0, y: 0, w: 1, h: 1 }, horizonte });
  assert.match(k.texto, /Enderezá/);
  assert.equal(k.listo, false);
});

test('iou', () => {
  assert.equal(iou({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 }), 1);
  assert.equal(iou({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }), 0);
});

test('si el sujeto no entra en ningún recorte, pide alejarse', () => {
  const perro = { x: -0.1, y: 0.2, w: 1.2, h: 0.6 };
  const sal = mapaSaliencia(imagen({ rects: [{ x: 0, y: 0.2, w: 1, h: 0.6, c: [180, 120, 60] }] }), W, H);
  const objetos = [{ ...perro, score: 0.9, categoria: 'dog' }];
  const r = buscarEncuadre({ sal, objetos });
  const k = consejoEscena({ resultado: r, sugerido: r.mejor, vista: { x: 0, y: 0, w: 1, h: 1 }, horizonte: null });
  assert.match(k.texto, /Alejate/);
  assert.equal(k.listo, false);
});

test('con acelerómetro, manda el sensor y no el horizonte', () => {
  const px = imagen({ horizonte: { y: 0.4, angulo: 6 } });
  const sal = mapaSaliencia(px, W, H);
  const horizonte = detectarHorizonte(px, W, H);
  const r = buscarEncuadre({ sal, horizonte });
  const k = consejoEscena({ resultado: r, sugerido: r.mejor, vista: { x: 0, y: 0, w: 1, h: 1 }, horizonte, nivel: 0.5 });
  assert.doesNotMatch(k.texto, /Enderezá/);
});

test('escena vacía (cielo y mar, sin nada): no inventa un sujeto ni hace zoom', () => {
  const px = imagen({ horizonte: { y: 0.62, angulo: 0 } });
  const sal = mapaSaliencia(px, W, H);
  assert.ok(sal.confianza < 0.15, `confianza ${sal.confianza}`);
  const horizonte = detectarHorizonte(px, W, H);
  const r = buscarEncuadre({ sal, horizonte, zoomMax: 2 });
  assert.equal(r.sujeto, null);
  assert.ok(r.actual.total <= 25, `puntaje de un cuadro vacío: ${r.actual.total}`);
  const k = consejoEscena({ resultado: r, sugerido: r.mejor, vista: { x: 0, y: 0, w: 1, h: 1 }, horizonte });
  assert.equal(k.mostrarSugerencia, false);
  assert.equal(k.listo, false);
  assert.equal(k.aviso, 'sinSujeto');
  assert.match(k.texto, /No veo un sujeto claro/);
});

test('con algo que sobresale de su franja sí hay sujeto', () => {
  const px = imagen({ horizonte: { y: 0.62, angulo: 0 }, rects: [{ x: 0.7, y: 0.45, w: 0.08, h: 0.17, c: [40, 60, 30] }] });
  const sal = mapaSaliencia(px, W, H);
  assert.ok(sal.confianza > 0.5, `confianza ${sal.confianza}`);
  assert.ok(buscarEncuadre({ sal, horizonte: detectarHorizonte(px, W, H) }).sujeto);
});

test('el zoom cuesta más cuando la foto va a quedar chica', () => {
  assert.equal(costoZoom(1, 540), 1);
  assert.ok(costoZoom(2, 540) < costoZoom(2, 3000), 'con poca definición el ×2 cuesta más');
  assert.ok(costoZoom(2, 540) <= 0.55);
});

test('los avisos del motor se marcan (la app los muestra en vez de "Listo")', () => {
  const px = imagen({ horizonte: { y: 0.4, angulo: 6 } });
  const sal = mapaSaliencia(px, W, H);
  const horizonte = detectarHorizonte(px, W, H);
  const r = buscarEncuadre({ sal, horizonte });
  const k = consejoEscena({ resultado: r, sugerido: r.mejor, vista: { x: 0, y: 0, w: 1, h: 1 }, horizonte });
  assert.equal(k.aviso, 'torcido');
});

test('algo reconocido que no entra en el foco: se abre lo justo para no partirlo', () => {
  const ver = (o) => {
    const sal = mapaSaliencia(imagen({ rects: [{ ...o, c: [200, 40, 40] }] }), W, H), objetos = [{ score: 0.8, categoria: 'bird', ...o }];
    reforzarConObjetos(sal, objetos);
    return buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0 }).estilos.recomendado.caja;
  };
  const o = { x: 0.2, y: 0.25, w: 0.66, h: 0.5 }, c = ver(o);
  assert.ok(c.x <= o.x + 0.02 && c.x + c.w >= o.x + o.w - 0.02, JSON.stringify(c));
  assert.ok(c.w <= 0.86 + 1e-6, `se abrió de más: ${c.w}`);
  const llena = { x: 0.06, y: 0.2, w: 0.88, h: 0.6 }, t = ver(llena); // una taza que ocupa todo el ancho: con el asa
  assert.ok(t.x <= llena.x + 0.03 && t.x + t.w >= llena.x + llena.w - 0.03, JSON.stringify(t));
});

test('el protagonista manda sobre algo más chico que quedaría más prolijo', () => {
  const grande = { x: 0.23, y: 0.45, w: 0.7, h: 0.46 }, chico = { x: 0.05, y: 0.57, w: 0.2, h: 0.28 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...chico, c: [170, 170, 175] }, { ...grande, c: [200, 30, 30] }] }), W, H);
  const objetos = [{ ...chico, score: 0.63, categoria: 'car' }, { ...grande, score: 0.75, categoria: 'car' }];
  reforzarConObjetos(sal, objetos);
  const c = buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0 }).estilos.recomendado.caja;
  assert.ok(c.x <= grande.x + 0.03 && c.x + c.w >= grande.x + grande.w - 0.03, JSON.stringify(c));
});

test('una torre contra el cielo se encuadra con la punta', () => {
  // Torre angosta y alta que se ensancha abajo, sobre el suelo.
  const rects = [{ x: 0, y: 0.86, w: 1, h: 0.14, c: [70, 80, 60] }];
  for (let i = 0; i < 14; i++) rects.push({ x: 0.5 - 0.02 - i * 0.011, y: 0.12 + i * 0.054, w: 0.04 + i * 0.022, h: 0.056, c: [60, 50, 45] });
  const px = imagen({ rects }), sal = mapaSaliencia(px, W, H);
  const n = sal.cielo.length, medio = sal.cielo[n >> 1], costado = sal.cielo[4];
  assert.ok(Math.abs(medio - 0.12) < 0.05, `punta en ${medio}`);
  assert.ok(costado > 0.7, `al costado hay cielo hasta ${costado}`);
  const r = buscarEstilos({ sal, objetos: [], horizonte: detectarHorizonte(px, W, H), zoomMax: 2.88, afuera: 0 });
  const c = r.estilos.recomendado.caja;
  assert.ok(c.y <= 0.13, `cortó la punta: ${JSON.stringify(c)}`);
  assert.ok(c.x < 0.45 && c.x + c.w > 0.55 && c.w <= 0.72 + 1e-6, JSON.stringify(c));
});

test('algo grande y cercano se abre y queda al medio; algo chico sigue con el cuadro chico', () => {
  const ver = (o) => {
    const px = imagen({ rects: [{ ...o, c: [200, 40, 40] }] });
    return buscarEstilos({ sal: mapaSaliencia(px, W, H), objetos: [], horizonte: null, zoomMax: 2.88, afuera: 0 }).estilos.recomendado.caja;
  };
  const g = ver({ x: 0.08, y: 0.1, w: 0.84, h: 0.8 });
  assert.ok(g.w >= 0.6 && g.w <= 0.78 + 1e-6, `grande: ${JSON.stringify(g)}`);
  assert.ok(Math.abs(g.x + g.w / 2 - 0.5) < 0.09 && Math.abs(g.y + g.h / 2 - 0.5) < 0.12, `corrido: ${JSON.stringify(g)}`);
  assert.ok(ver({ x: 0.4, y: 0.4, w: 0.25, h: 0.25 }).w <= 0.54 + 1e-6);
});

test('dos cosas que van juntas son un solo tema: entran las dos', () => {
  const a = { x: 0.12, y: 0.2, w: 0.3, h: 0.24 }, b = { x: 0.52, y: 0.5, w: 0.32, h: 0.26 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...a, c: [90, 50, 30] }, { ...b, c: [220, 190, 40] }] }), W, H);
  const objetos = [{ ...a, score: 0.75, categoria: 'cake' }, { ...b, score: 0.7, categoria: 'cup' }];
  reforzarConObjetos(sal, objetos);
  const r = buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0 }), c = r.estilos.recomendado.caja;
  assert.equal(parejaDe(r.datos).miembros.length, 2);
  for (const o of [a, b]) assert.ok(o.x >= c.x - 0.01 && o.y >= c.y - 0.01 && o.x + o.w <= c.x + c.w + 0.01 && o.y + o.h <= c.y + c.h + 0.01, JSON.stringify(c));
  // Una cosita del fondo no hace pareja.
  assert.equal(parejaDe({ tipo: 'objeto', objetos: [{ ...a, score: 0.75, imp: 1, categoria: 'cake' }, { x: 0.9, y: 0.05, w: 0.05, h: 0.05, score: 0.6, imp: 0.3, categoria: 'cup' }] }), null);
});

test('una ladera que sube hasta el borde no es una torre', () => {
  const n = 64, masa = { x: 0.05, y: 0.15, w: 0.85, h: 0.6 }, cielo = Float32Array.from({ length: n }, (_, i) => Math.min(0.5, 0.15 + i * 0.012));
  assert.equal(puntaDe(cielo, masa).torre, false);
});

test('un auto que llena la foto es el tema: va entero, y si toca los dos bordes pide alejarse', () => {
  const ver = (o) => {
    const sal = mapaSaliencia(imagen({ rects: [{ ...o, c: [40, 90, 190] }] }), W, H), objetos = [{ ...o, score: 0.62, categoria: 'car' }];
    reforzarConObjetos(sal, objetos);
    const vista = { x: 0, y: 0, w: 1, h: 1 }, r = buscarEstilos({ sal, objetos, horizonte: { y: 0.2, pendiente: 0, angulo: 0, fuerza: 1, cobertura: 0.5 }, vista, zoomMax: 2.88, afuera: 0 });
    return { tipo: r.datos.tipo, c: r.estilos.recomendado.caja, k: consejoEscena({ resultado: r, sugerido: r.estilos.recomendado, vista, horizonte: null }) };
  };
  const o = { x: 0.08, y: 0.25, w: 0.8, h: 0.6 }, a = ver(o);
  assert.equal(a.tipo, 'objeto');
  assert.ok(a.c.x <= o.x + 0.02 && a.c.x + a.c.w >= o.x + o.w - 0.02, JSON.stringify(a.c));
  assert.notEqual(a.k.aviso, 'noEntra');
  assert.match(ver({ x: 0, y: 0.2, w: 1, h: 0.65 }).k.texto, /Alejate/);
});

test('el reloj de una torre no es el tema ni convierte la foto en un interior', () => {
  const torre = { x: 0.4, y: 0.15, w: 0.2, h: 0.7 }, reloj = { x: 0.46, y: 0.3, w: 0.08, h: 0.06 };
  const sal = mapaSaliencia(imagen({ rects: [{ ...torre, c: [150, 60, 40] }, { ...reloj, c: [240, 240, 230] }] }), W, H);
  const objetos = [{ ...reloj, score: 0.73, categoria: 'clock' }];
  reforzarConObjetos(sal, objetos);
  const r = buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0 });
  assert.equal(r.datos.interior, false);
  assert.ok(r.objetos.every((o) => o.categoria !== 'clock'));
  assert.ok(r.estilos.recomendado.caja.w >= 0.5 - 1e-6 && r.estilos.recomendado.caja.y <= torre.y + 0.01, JSON.stringify(r.estilos.recomendado.caja));
});

test('auto de cerca con gente chiquita atrás: el tema es el auto, no la persona', () => {
  const auto = { x: 0, y: 0.34, w: 0.99, h: 0.6 }, alguien = { x: 0.19, y: 0.11, w: 0.17, h: 0.33 };
  const ver = (score, categoria = 'car') => {
    const sal = mapaSaliencia(imagen({ rects: [{ ...alguien, c: [200, 190, 160] }, { ...auto, c: [200, 30, 30] }] }), W, H);
    const objetos = [{ ...alguien, score: 0.87, categoria: 'person' }, { ...auto, score, categoria }];
    reforzarConObjetos(sal, objetos);
    return buscarEstilos({ sal, objetos, zoomMax: 2.88, afuera: 0 });
  };
  for (const [score, categoria] of [[0.7, 'car'], [0.5, 'truck']]) {
    const r = ver(score, categoria);
    assert.equal(r.datos.tipo, 'objeto');
    assert.equal(r.objetos[0].categoria, categoria);
    assert.ok(r.estilos.recomendado.caja.w > 0.9, JSON.stringify(r.estilos.recomendado.caja));
  }
});

test('edificio: las ventanas y cornisas lo delatan, y no se corta el costado; un cerro no es edificio', () => {
  const rects = [{ x: 0.12, y: 0.25, w: 0.72, h: 0.6, c: [170, 90, 60] }];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) rects.push({ x: 0.17 + i * 0.17, y: 0.3 + j * 0.18, w: 0.09, h: 0.13, c: [35, 35, 45] });
  const mirar = (px) => {
    const sal = mapaSaliencia(px, W, H);
    return buscarEstilos({ sal, objetos: [], horizonte: { y: 0.85, pendiente: 0, angulo: 0, fuerza: 1, cobertura: 0.6 }, zoomMax: 2.88, afuera: 0 });
  };
  const r = mirar(imagen({ horizonte: 0.85, rects })), c = r.estilos.recomendado.caja;
  assert.equal(r.datos.edificio, true);
  assert.ok(c.x <= 0.13 && c.x + c.w >= 0.83, JSON.stringify(c));
  const l = lineasRectas(Float32Array.from({ length: W * H }, (_, i) => ((i / W) | 0) / H > 0.35 + 0.8 * Math.abs((i % W) / W - 0.5) ? 0.3 : 0.8), W, H);
  assert.ok(l.paradas + l.acostadas < 5, JSON.stringify([l.paradas, l.acostadas]));
});
