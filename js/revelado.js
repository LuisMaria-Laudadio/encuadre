// El revelado completo de una foto, sin depender del DOM: corre igual en el
// worker (js/revelador.js, con OffscreenCanvas) que en la página, si el
// navegador no puede. `med` son los medios de cada lado:
//   crear(w, h)              un canvas
//   aBlob(canvas, calidad)   el JPEG
//   pixeles(canvas, receta)  color, viñeta y grano (opcional: otro worker)
import { revelarPixeles, dibujarFecha, enmarcar, enderezar, medidaRevelado } from './presets.js';
import { recorteFoto, espejarRect, tamanoSalida, grises, parecido } from './camara.js';
import { calzar, corregirRecorte, factorAgrandar, agrandar } from './captura.js';

export const LADO_MINI = 240;

// Memoria (iOS limita el total de canvas): cada canvas se suelta apenas se usa.
export const liberar = (c) => { if (c && c.getContext) { c.width = 0; c.height = 0; } };
const lapiz = (c) => { const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return g; };

export function revelarCanvas(c, receta) {
  const g = lapiz(c), img = g.getImageData(0, 0, c.width, c.height);
  revelarPixeles(img.data, c.width, c.height, receta);
  g.putImageData(img, 0, 0);
}

// Revela `src` (canvas o bitmap) a lo sumo de `lado` px. `o`: { receta, giro
// (enderezar, en grados), cuartos (vueltas de 90°), marco, texto, fecha, lado,
// mini }. Devuelve { blob, mini }.
export async function revelarImagen(src, o, med) {
  const m = medidaRevelado(src.width, src.height, o.lado, o.marco !== 'ninguno' ? 1.35 : 1);
  let c = med.crear(m.w, m.h);
  lapiz(c).drawImage(src, 0, 0, m.w, m.h);
  if (o.cuartos) { const r = girar(c, o.cuartos, med.crear); liberar(c); c = r; }
  if (o.giro) { const r = enderezar(c, o.giro, med.crear); liberar(c); c = r; }
  if (med.pixeles) await med.pixeles(c, o.receta); else revelarCanvas(c, o.receta);
  if (o.receta.fecha) dibujarFecha(lapiz(c), c.width, c.height, new Date(o.fecha));
  if (o.marco !== 'ninguno') { const r = enmarcar(c, o.texto, med.crear, o.marco); liberar(c); c = r; }
  const blob = await med.aBlob(c, 0.92);
  let mini = null;
  if (o.mini && blob) {
    const k = medidaRevelado(c.width, c.height, LADO_MINI), cm = med.crear(k.w, k.h);
    lapiz(cm).drawImage(c, 0, 0, k.w, k.h);
    mini = await med.aBlob(cm, 0.8);
    liberar(cm);
  }
  liberar(c);
  if (!blob) throw new Error('no pude armar la imagen');
  return { blob, mini };
}

// Gira en cuartos de vuelta, en el sentido del reloj.
export function girar(src, cuartos, crear) {
  const q = ((cuartos % 4) + 4) % 4, w = src.width, h = src.height;
  const c = q % 2 ? crear(h, w) : crear(w, h), g = lapiz(c);
  g.translate(c.width / 2, c.height / 2);
  g.rotate((q * Math.PI) / 2);
  g.drawImage(src, -w / 2, -h / 2);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

// ---------- La foto recién sacada ----------

// Un pedazo de imagen, chico y en grises. Lo que cae afuera queda en −1.
function grisDe(src, r, espejo, W, H, crear) {
  // En dos pasos: achicar de una 12 MP a 128 px saltea pixeles y no compara bien.
  const a = crear(W * 4, H * 4), ga = lapiz(a);
  if (espejo) { ga.translate(a.width, 0); ga.scale(-1, 1); }
  ga.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, a.width, a.height);
  const b = crear(W, H), gb = lapiz(b);
  gb.drawImage(a, 0, 0, W, H);
  const px = gb.getImageData(0, 0, W, H).data, g = grises(px);
  for (let i = 0; i < g.length; i++) if (px[i * 4 + 3] < 250) g[i] = -1;
  liberar(a); liberar(b);
  return g;
}

const ANCHO_CALCE = 96, AIRE = 0.24; // cuánto alrededor del recorte se busca (12 % de cada lado)

// Qué pedazo de la foto en alta es lo que se veía (`cuadro`), o null si no
// coincide. La frontal puede venir espejada respecto del video: se prueban las dos.
function ubicar(foto, cuadro, t, crear) {
  const base = recorteFoto(t.rec, { w: t.vw, h: t.vh }, { w: foto.width, h: foto.height });
  if (!base || base.w < t.rec.w * 0.98) return null; // girada, o no gana resolución
  const W = ANCHO_CALCE, H = Math.max(24, Math.round((W * t.rec.h) / t.rec.w));
  const ref = grisDe(cuadro, { x: 0, y: 0, w: cuadro.width, h: cuadro.height }, false, W, H, crear);
  // Escena lisa (cielo): no se puede comparar, va el recorte de siempre.
  if (parecido(ref, ref).desvio < 4) return { r: base, espejo: t.frontal, c: null };
  const GW = 2 * Math.round((W * (1 + AIRE)) / 2), GH = 2 * Math.round((H * (1 + AIRE)) / 2);
  let mejor = null;
  for (const v of t.frontal ? [{ r: base, espejo: true }, { r: espejarRect(base, foto.width), espejo: false }] : [{ r: base, espejo: false }]) {
    const w = (v.r.w * GW) / W, h = (v.r.h * GH) / H;
    const g = grisDe(foto, { x: v.r.x - (w - v.r.w) / 2, y: v.r.y - (h - v.r.h) / 2, w, h }, v.espejo, GW, GH, crear);
    const c = calzar(ref, W, H, g, GW, GH);
    if (!mejor || c.parecido > mejor.c.parecido) mejor = { ...v, c };
  }
  if (mejor.c.parecido < 0.5) return null;
  const c = mejor.espejo ? { ...mejor.c, dx: -mejor.c.dx } : mejor.c;
  return { r: corregirRecorte(mejor.r, c, foto.width, foto.height), espejo: mejor.espejo, c };
}

// De lo que dio la cámara a la foto: elige la mejor fuente (la foto en alta si
// coincide con lo que se veía, o el cuadro del video), la recorta, la deja
// derecha y, si quedó chica por el zoom, la agranda con nitidez. Devuelve
// { original, blob, mini, ancho, alto, alta, calce }.
//   t: { cuadro (lo que se veía, ya recortado y espejado), foto (Blob o null),
//        rec, vw, vh, frontal, cuartos, agrandar }
export async function tomar(t, revelado, med) {
  let c = null, u = null, bmp = null;
  if (t.foto) {
    try {
      bmp = await createImageBitmap(t.foto, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(t.foto));
      u = ubicar(bmp, t.cuadro, t, med.crear);
      if (u) {
        const s = tamanoSalida(u.r.w, u.r.h);
        c = med.crear(s.w, s.h);
        const g = lapiz(c);
        if (u.espejo) { g.translate(s.w, 0); g.scale(-1, 1); }
        g.drawImage(bmp, u.r.x, u.r.y, u.r.w, u.r.h, 0, 0, s.w, s.h);
        g.setTransform(1, 0, 0, 1, 0, 0);
      } else console.warn('La foto en alta no coincide con el video: uso el cuadro del video');
    } catch (e) { console.warn('No pude usar la foto en alta: uso el cuadro del video', e); u = null; liberar(c); c = null; }
    if (bmp && bmp.close) bmp.close();
  }
  if (!c) { c = med.crear(t.cuadro.width, t.cuadro.height); lapiz(c).drawImage(t.cuadro, 0, 0); }
  if (t.cuadro.close) t.cuadro.close();
  if (t.cuartos) { const r = girar(c, t.cuartos, med.crear); liberar(c); c = r; }
  const k = t.agrandar ? factorAgrandar(c.width, c.height) : 1;
  if (k > 1) {
    const W = Math.round(c.width * k), H = Math.round(c.height * k);
    const px = agrandar(lapiz(c).getImageData(0, 0, c.width, c.height).data, c.width, c.height, W, H);
    liberar(c);
    c = med.crear(W, H);
    lapiz(c).putImageData(new ImageData(px, W, H), 0, 0);
  }
  const original = await med.aBlob(c, 0.95);
  if (!original) { liberar(c); throw new Error('no se pudo codificar la foto'); }
  const datos = { original, ancho: c.width, alto: c.height, alta: !!u, calce: u && u.c ? { dx: u.c.dx, dy: u.c.dy, escala: u.c.escala, parecido: u.c.parecido } : null };
  // Sin `revelado`, solo la foto: lo que se muestra lo arma quien llama.
  const r = revelado ? await revelarImagen(c, revelado, med) : null;
  liberar(c);
  return { ...datos, ...r };
}
