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

// sujeto: { caja, nombre? }  horizonte: { y } o null  estilo: id del estilo.
// Qué parte del cuadro ocupa el sujeto (0 a 1).
function ocupa(sujeto, cuadro) {
  const ix = Math.max(0, Math.min(sujeto.x + sujeto.w, cuadro.x + cuadro.w) - Math.max(sujeto.x, cuadro.x));
  const iy = Math.max(0, Math.min(sujeto.y + sujeto.h, cuadro.y + cuadro.h) - Math.max(sujeto.y, cuadro.y));
  return (ix * iy) / Math.max(1e-6, cuadro.w * cuadro.h);
}

export function describir(rgba, w, h, { sujeto, horizonte = null, estilo = 'recomendado', cuadro = null }) {
  if (!sujeto || !sujeto.caja) return null;
  const cs = colorMedio(rgba, w, h, sujeto.caja);
  const fondo = colorMedio(rgba, w, h, { x: 0, y: 0, w: 1, h: 1 });
  if (!cs || !fondo) return null;
  const col = nombreColor(cs);
  // Cielo: lo que está arriba del horizonte, o la franja de arriba.
  const yh = horizonte ? Math.max(0.05, Math.min(0.9, horizonte.y)) : 0.22;
  const cc = colorMedio(rgba, w, h, { x: 0, y: 0, w: 1, h: yh * 0.8 });
  const cielo = cc && (horizonte || luz(cc) > 0.45) ? nombreColor(cc) : null;
  const silueta = luz(cs) < luz(fondo) - 0.18;
  const brilla = luz(cs) > luz(fondo) + 0.12;

  let texto;
  if (sujeto.nombre) texto = silueta ? `${sujeto.nombre} a contraluz` : `${sujeto.nombre} en tonos ${col.pl}`;
  else if (silueta) texto = 'silueta a contraluz';
  else if (brilla) texto = `luz ${col.fem}`;
  else texto = `detalles ${col.pl}`;

  const corto = sujeto.nombre ? `el ${sujeto.nombre}` : silueta ? 'la silueta' : brilla ? `la luz ${col.calido ? 'cálida' : col.fem}` : 'los detalles';
  // Sujeto chico en un cuadro grande: pedir que se cierre más (salvo en minimalista).
  const chico = cuadro && estilo !== 'minimalista' && estilo !== 'detalle' && ocupa(sujeto.caja, cuadro) < 0.07;
  let consejo;
  if (chico) consejo = `Aislá ${sujeto.nombre ? `el ${sujeto.nombre}` : `lo ${col.masc}`}: cerrá más el cuadro`;
  else if (estilo === 'minimalista') consejo = 'Dejá aire alrededor: el espacio vacío también cuenta';
  else if (estilo === 'simetrico') consejo = 'Alineá el eje al centro y mantené el celular derecho';
  else if (estilo === 'detalle') consejo = 'Acercate a la textura y dejá afuera lo que distraiga';
  else if (silueta && cielo) consejo = `Medí la luz en el cielo ${cielo.masc}: la silueta queda negra y limpia`;
  else if (col.calido && cielo && cielo.calido === false) consejo = `Encuadrá ${corto} contra el cielo ${cielo.masc}: cálido contra frío`;
  else if (cielo && cielo.masc !== col.masc) consejo = `Encuadrá ${corto} contra el cielo ${cielo.masc}`;
  else consejo = `Dejá que ${corto} mande en la foto`;
  return { texto, consejo, color: col.masc, cielo: cielo ? cielo.masc : null };
}
