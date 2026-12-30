// Describe en palabras lo que se está encuadrando ("luz naranja", "barco a
// contraluz") y da un consejo creativo ("Encuadrá la luz cálida contra el cielo
// rosado"), a partir de los colores del sujeto y del cielo. Son reglas simples
// sobre la imagen chica, sin un modelo de lenguaje.

// Nombre de un color RGB (0..255) en las formas que se necesitan.
export function nombreColor([r, g, b]) {
  const R = r / 255, G = g / 255, B = b / 255;
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) {
    if (mx === R) h = 60 * (((G - B) / d) % 6);
    else if (mx === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
    if (h < 0) h += 360;
  }
  const c = (fem, masc, pl, calido) => ({ fem, masc, pl, calido, h, s, l });
  if (s < 0.15 || d < 0.06) {
    if (l > 0.8) return c('blanca', 'blanco', 'blancos', null);
    if (l < 0.18) return c('negra', 'negro', 'negros', null);
    return c('gris', 'gris', 'grises', null);
  }
  // Rosa pastel (cielos de atardecer): claro y poco saturado entre violeta y rojo.
  if ((h >= 290 || h < 25) && l > 0.6) return c('rosada', 'rosado', 'rosados', true);
  if (h < 15 || h >= 345) return c('roja', 'rojo', 'rojos', true);
  if (h < 40) return c('naranja', 'anaranjado', 'naranjas', true);
  if (h < 65) return c(l > 0.45 ? 'dorada' : 'ocre', l > 0.45 ? 'dorado' : 'ocre', l > 0.45 ? 'dorados' : 'ocres', true);
  if (h < 170) return c('verde', 'verde', 'verdes', false);
  if (h < 200) return c('celeste', 'celeste', 'celestes', false);
  if (h < 255) return c('azul', 'azul', 'azules', false);
  if (h < 290) return c('violeta', 'violeta', 'violetas', false);
  return c('rosa', 'rosa', 'rosas', true);
}

// Color medio de un rectángulo (coordenadas 0..1) de una imagen RGBA chica.
export function colorMedio(rgba, w, h, r) {
  const x0 = Math.max(0, Math.floor(r.x * w)), x1 = Math.min(w, Math.ceil((r.x + r.w) * w));
  const y0 = Math.max(0, Math.floor(r.y * h)), y1 = Math.min(h, Math.ceil((r.y + r.h) * h));
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * 4;
    sr += rgba[i]; sg += rgba[i + 1]; sb += rgba[i + 2]; n++;
  }
  return n ? [sr / n, sg / n, sb / n] : null;
}

const luz = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

// Colores que dominan un rectángulo, contando píxel por píxel (el promedio
// mezcla: un faro rojo y blanco "promedia" rosado). Devuelve hasta dos
// nombres, el más presente primero; los cromáticos (rojo, verde…) le ganan a
// blanco/gris/negro si ocupan al menos un cuarto del sujeto.
export function coloresDominantes(rgba, w, h, r) {
  const x0 = Math.max(0, Math.floor(r.x * w)), x1 = Math.min(w, Math.ceil((r.x + r.w) * w));
  const y0 = Math.max(0, Math.floor(r.y * h)), y1 = Math.min(h, Math.ceil((r.y + r.h) * h));
  const cuenta = new Map();
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * 4;
    const c = nombreColor([rgba[i], rgba[i + 1], rgba[i + 2]]);
    const k = cuenta.get(c.masc) || { c, n: 0 };
    k.n++; cuenta.set(c.masc, k); n++;
  }
  if (!n) return [];
  const lista = [...cuenta.values()].sort((a, b) => b.n - a.n).map((k) => ({ ...k.c, parte: k.n / n }));
  const cromatico = lista.find((c) => c.calido !== null && c.parte >= 0.25);
  const primero = cromatico || lista[0];
  const segundo = lista.find((c) => c !== primero && c.parte >= 0.25);
  return segundo ? [primero, segundo] : [primero];
}

// Intersección de dos rectángulos (null si no se tocan).
function recortar(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}

// Sustantivos femeninos de los nombres del detector (escena.js, NOMBRES).
const FEMENINOS = new Set(['persona', 'oveja', 'vaca', 'cebra', 'jirafa', 'bici', 'moto', 'planta', 'taza', 'botella', 'copa', 'silla',
  'mesa', 'cama', 'notebook', 'torta', 'pizza', 'dona', 'manzana', 'banana', 'naranja', 'tele', 'mochila', 'cartera', 'tijera',
  'bacha', 'heladera', 'tabla de surf', 'raqueta', 'corbata', 'valija', 'cuchara', 'zanahoria', 'pelota']);
const PLURALES = new Set(['esquíes']);
// "la taza", "el auto", "los esquíes".
export function conArticulo(nombre) {
  if (PLURALES.has(nombre)) return `los ${nombre}`;
  return `${FEMENINOS.has(nombre) ? 'la' : 'el'} ${nombre}`;
}
// "del auto", "de la taza".
const deEl = (frase) => frase.replace(/^el /, 'del ').replace(/^(la|los|las) /, 'de $1 ');

// sujeto: { caja, nombre?, sobre?, objeto? }  horizonte: { y } o null  estilo: id del estilo.
// sobre: dónde está apoyado ("la mesa"). objeto: es una cosa concreta (un
// objeto detectado o una mancha compacta), no una luz o una zona.
// Qué parte del cuadro ocupa el sujeto (0 a 1).
function ocupa(sujeto, cuadro) {
  const ix = Math.max(0, Math.min(sujeto.x + sujeto.w, cuadro.x + cuadro.w) - Math.max(sujeto.x, cuadro.x));
  const iy = Math.max(0, Math.min(sujeto.y + sujeto.h, cuadro.y + cuadro.h) - Math.max(sujeto.y, cuadro.y));
  return (ix * iy) / Math.max(1e-6, cuadro.w * cuadro.h);
}

// cuadro: el recorte fijado. Si viene, se describe lo que hay adentro: el
// sujeto recortado al cuadro, y el fondo y el cielo del cuadro. Si el sujeto
// queda afuera, no hay nada que describir.
export function describir(rgba, w, h, { sujeto, horizonte = null, estilo = 'recomendado', cuadro = null }) {
  if (!sujeto || !sujeto.caja) return null;
  const marco = cuadro ? recortar(cuadro, { x: 0, y: 0, w: 1, h: 1 }) : { x: 0, y: 0, w: 1, h: 1 };
  const caja = recortar(sujeto.caja, marco);
  if (!marco || !caja || caja.w * caja.h < 0.5 * sujeto.caja.w * sujeto.caja.h) return null;
  const cs = colorMedio(rgba, w, h, caja);
  const fondo = colorMedio(rgba, w, h, marco);
  if (!cs || !fondo) return null;
  // De un objeto se mira el centro de su caja: los bordes son la mesa o la pared.
  const nucleo = sujeto.objeto ? { x: caja.x + caja.w / 4, y: caja.y + caja.h / 4, w: caja.w / 2, h: caja.h / 2 } : caja;
  const dominantes = coloresDominantes(rgba, w, h, nucleo);
  const col = dominantes[0] || nombreColor(cs);
  // Cielo: lo que está arriba del horizonte, o la franja de arriba.
  const yh = horizonte ? Math.max(0.05, Math.min(0.9, horizonte.y)) : 0.22;
  const arriba = recortar({ x: 0, y: 0, w: 1, h: yh * 0.8 }, marco);
  const cc = arriba ? colorMedio(rgba, w, h, arriba) : null;
  const cielo = cc && (horizonte || luz(cc) > 0.45) ? nombreColor(cc) : null;
  const silueta = luz(cs) < luz(fondo) - 0.18;
  const brilla = luz(cs) > luz(fondo) + 0.12;

  const genero = (n) => (FEMENINOS.has(n) ? col.fem : PLURALES.has(n) ? col.pl : col.masc);
  const sobre = sujeto.sobre ? ` sobre ${sujeto.sobre}` : '';
  // Un objeto suelto (sin nombre): "objeto rojo", salvo que sea una luz o una silueta.
  const objeto = !sujeto.nombre && sujeto.objeto && !silueta;
  let texto;
  // En algo chico el color se mezcla con la mesa: mejor solo el nombre.
  const conColor = caja.w * caja.h >= 0.02;
  // A una persona no se le pone color: sería el de la ropa (o el de la piel).
  const persona = sujeto.nombre === 'persona';
  if (persona) texto = silueta ? 'persona a contraluz' : 'persona';
  else if (sujeto.nombre) texto = silueta ? `${sujeto.nombre} a contraluz` : sobre || !conColor ? `${sujeto.nombre}${sobre}` : `${sujeto.nombre} ${genero(sujeto.nombre)}`;
  else if (objeto) texto = `objeto ${col.masc}${sobre}`;
  else if (silueta) texto = 'silueta a contraluz';
  else if (brilla) texto = `luz ${col.fem}`;
  else texto = `detalles ${dominantes.length > 1 ? `${col.pl} y ${dominantes[1].pl}` : col.pl}`;

  const corto = sujeto.nombre ? conArticulo(sujeto.nombre) : objeto ? `el objeto ${col.masc}` : silueta ? 'la silueta' : brilla ? `la luz ${col.calido ? 'cálida' : col.fem}` : 'los detalles';
  const plural = /^(los|las) /.test(corto);
  // Cuánto ocupa el sujeto en el cuadro fijado y cuánto zoom tiene el cuadro.
  const parte = cuadro ? ocupa(caja, marco) : 0;
  const cerrado = cuadro && cuadro.w <= 0.62;
  // Sujeto chico en el cuadro fijado: el cuadro ya es el mejor que se puede
  // (pedir "cerrá más" contradice el "Listo"), así que se aprovecha el aire.
  const chico = cuadro && estilo !== 'minimalista' && estilo !== 'detalle' && parte < 0.07 && !cerrado;
  // Interior (algo apoyado, o un objeto suelto): el consejo habla del objeto, no del "cielo".
  const adentro = !!(sujeto.sobre || objeto || (sujeto.nombre && !horizonte));
  let consejo;
  if (chico) consejo = `Dejá aire alrededor ${deEl(corto)}: el espacio también cuenta`;
  else if (estilo === 'minimalista') consejo = 'Dejá aire alrededor: el espacio vacío también cuenta';
  else if (estilo === 'simetrico') consejo = 'Alineá el eje al centro y mantené el celular derecho';
  else if (estilo === 'detalle') consejo = 'Acercate a la textura y dejá afuera lo que distraiga';
  else if (persona && !silueta && parte >= 0.2) consejo = 'Esperá el gesto justo y sacá la foto';
  // Con el cuadro ya cerrado sobre algo no se pide lo que la app ya hizo, ni se
  // habla de un cielo que ahí suele ser un fondo borroso.
  else if (sujeto.vivo && !silueta && parte >= 0.15) consejo = 'Esperá a que mire para acá y sacá la foto';
  else if (cuadro && (sujeto.nombre || objeto) && (parte >= 0.2 || cerrado)) consejo = 'Mantené firme el celular y sacá la foto';
  else if (adentro) consejo = `Poné ${corto} en un tercio y dejá que respire`;
  else if (silueta && cielo) consejo = `Medí la luz en el cielo ${cielo.masc}: la silueta queda negra y limpia`;
  else if (col.calido && cielo && cielo.calido === false) consejo = `Encuadrá ${corto} contra el cielo ${cielo.masc}: cálido contra frío`;
  else if (cielo && cielo.masc !== col.masc) consejo = `Encuadrá ${corto} contra el cielo ${cielo.masc}`;
  else consejo = `Dejá que ${corto} ${plural ? 'manden' : 'mande'} en la foto`;
  return { texto, consejo, color: col.masc, cielo: cielo ? cielo.masc : null };
}
