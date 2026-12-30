// Presets de color. Cada uno es una lista de funciones de filtro CSS:
// la vista previa usa el mismo texto como `filter:` de CSS, y al sacar la foto
// se aplican las mismas fórmulas (las de la spec Filter Effects) píxel por
// píxel. Así lo que ves en vivo es lo que se guarda, también en Safari, que no
// soporta `ctx.filter` en canvas.

// `velo` es una capa de color semitransparente encima de todo: levanta las
// sombras hacia ese color y apenas tiñe los blancos, como el papel y el rollo.
// Con eso se le da temperatura a un look sin girar los tonos (hue-rotate
// arruinaba la piel) y sin quemar: con cada look, el blanco puro sigue siendo
// blanco o apenas teñido, nunca se pasa (ver tests/looks.test.mjs).
export const PRESETS = [
  { id: 'natural', nombre: 'Natural', filtros: [], vineta: 0, grano: 0 },
  { id: 'dorado', nombre: 'Dorado', filtros: [['sepia', 0.1], ['saturate', 1.14], ['contrast', 1.03], ['brightness', 0.99], ['velo', [255, 176, 84, 0.07]]], vineta: 0.25, grano: 0 },
  { id: 'film', nombre: 'Film 98', filtros: [['sepia', 0.1], ['saturate', 0.92], ['contrast', 0.95], ['brightness', 1.01], ['velo', [214, 160, 118, 0.08]]], vineta: 0.2, grano: 0.1, fecha: true },
  { id: 'mar', nombre: 'Mar', filtros: [['saturate', 1.08], ['contrast', 1.04], ['brightness', 0.985], ['velo', [70, 165, 205, 0.07]]], vineta: 0.12, grano: 0 },
  { id: 'bosque', nombre: 'Bosque', filtros: [['saturate', 0.9], ['contrast', 1.06], ['brightness', 0.96], ['velo', [40, 84, 62, 0.07]]], vineta: 0.22, grano: 0.03 },
  { id: 'niebla', nombre: 'Niebla', filtros: [['saturate', 0.8], ['contrast', 0.84], ['brightness', 1.08], ['velo', [236, 240, 246, 0.12]]], vineta: 0, grano: 0.05 },
  { id: 'mate', nombre: 'Mate', filtros: [['saturate', 0.9], ['contrast', 0.92], ['brightness', 1.02], ['velo', [92, 92, 106, 0.09]]], vineta: 0, grano: 0.04 },
  { id: 'bn', nombre: 'B y N', filtros: [['grayscale', 1], ['contrast', 1.14], ['brightness', 0.96], ['velo', [70, 70, 70, 0.03]]], vineta: 0.3, grano: 0.08 },
];

// Elige un preset según los colores de la escena (ver mapaSaliencia.color).
// `tipo` es el de la escena: con una persona manda la piel, así que solo se
// proponen los looks que la cuidan (nada de Mar ni Bosque, aunque el fondo sea
// azul o verde) y la luz cálida tiene que ser clara, porque la piel ya es cálida.
// Devuelve { id, motivo } o null si no hay nada que destacar.
export function sugerirPreset(c, tipo = null) {
  if (!c) return null;
  if (c.brillo < 0.18) return { id: 'film', motivo: 'poca luz: el grano disimula el ruido' };
  if (tipo === 'persona') {
    if (c.saturacion < 0.16 && c.contraste > 0.2) return { id: 'bn', motivo: 'retrato con poco color' };
    if (c.calidez > 0.2 && c.saturacion > 0.3) return { id: 'dorado', motivo: 'luz cálida, queda bien en la piel' };
    if (c.saturacion > 0.3) return { id: 'film', motivo: 'tonos suaves para la piel' };
    return null;
  }
  if (c.verde > 0.045 && c.saturacion > 0.18 && c.calidez < 0.22) return { id: 'bosque', motivo: 'mucho verde' };
  if (c.calidez > 0.1 && c.saturacion > 0.28) return { id: 'dorado', motivo: 'luz cálida, tipo atardecer' };
  if (c.azul > 0.05 && c.saturacion > 0.2) return { id: 'mar', motivo: 'mucho azul: cielo o agua' };
  if (c.verde > 0.03 && c.saturacion > 0.18) return { id: 'bosque', motivo: 'mucho verde' };
  if (c.saturacion < 0.18 && c.brillo > 0.55) return { id: 'niebla', motivo: 'escena clara y suave' };
  if (c.saturacion < 0.14 && c.contraste < 0.14) return { id: 'niebla', motivo: 'escena suave y apagada' };
  if (c.saturacion < 0.16 && c.contraste > 0.22) return { id: 'bn', motivo: 'mucho contraste y poco color' };
  return null;
}

// Ajustes del editor, de -100 a 100. Se suman al final de los filtros del look.
export const AJUSTES = [
  { id: 'brillo', nombre: 'Brillo', filtro: (v) => ['brightness', 1 + v / 250] },
  { id: 'contraste', nombre: 'Contraste', filtro: (v) => ['contrast', 1 + v / 250] },
  { id: 'saturacion', nombre: 'Saturación', filtro: (v) => ['saturate', 1 + v / 100] },
  { id: 'calidez', nombre: 'Calidez', filtro: (v) => ['calidez', v / 100] },
  // Enderezar no es de color: rota y recorta (ver enderezar). Va en grados.
  { id: 'enderezar', nombre: 'Enderezar', geometria: true },
];
export const ENDEREZAR_MAX = 10; // grados, para cada lado
// Efectos de 0 a 100 (la fecha es sí o no). Cada look trae los suyos.
export const EFECTOS = [
  { id: 'grano', nombre: 'Grano', max: 0.2 },
  { id: 'vineta', nombre: 'Viñeta', max: 0.6 },
  { id: 'fecha', nombre: 'Fecha' },
];
export const MARCOS = [
  { id: 'ninguno', nombre: 'Sin marco' },
  { id: 'papel', nombre: 'Papel' },
  { id: 'fino', nombre: 'Fino' },
  { id: 'negro', nombre: 'Negro' },
];

export function efectosDe(preset) {
  return { grano: Math.round(((preset.grano || 0) / 0.2) * 100), vineta: Math.round(((preset.vineta || 0) / 0.6) * 100), fecha: !!preset.fecha };
}

// Look + ajustes + efectos en un solo "preset" para revelar.
export function componer(preset, ajustes = {}, efectos = null) {
  const e = efectos || efectosDe(preset);
  const extra = AJUSTES.filter((a) => a.filtro && ajustes[a.id]).map((a) => a.filtro(ajustes[a.id]));
  return { ...preset, filtros: [...preset.filtros, ...extra], grano: (e.grano / 100) * 0.2, vineta: (e.vineta / 100) * 0.6, fecha: e.fecha };
}

export function cssFiltro(preset) {
  if (!preset.filtros.length) return 'none';
  return preset.filtros.filter(([f]) => f !== 'calidez' && f !== 'velo').map(([f, v]) => (f === 'hue-rotate' ? `${f}(${v}deg)` : `${f}(${v})`)).join(' ');
}

// Lo que va encima del video en la vista previa: el velo y la viñeta, con la
// misma cuenta que revelarPixeles (círculo hasta la esquina, sombra al cuadrado).
export function cssCapa(preset) {
  const capas = [], v = preset.vineta || 0;
  if (v) capas.push(`radial-gradient(circle farthest-corner at center, transparent ${VINETA_DESDE * 100}%${[0.25, 0.5, 0.75, 1].map((q) => `, rgba(0,0,0,${(v * q * q).toFixed(4)}) ${((VINETA_DESDE + (1 - VINETA_DESDE) * q) * 100).toFixed(2)}%`).join('')})`);
  for (const [f, c] of preset.filtros) if (f === 'velo') { const k = `rgba(${c[0]},${c[1]},${c[2]},${c[3]})`; capas.push(`linear-gradient(${k}, ${k})`); }
  return capas.join(', ') || 'none';
}
const VINETA_DESDE = 0.45; // del centro a la esquina, desde dónde oscurece

// Matriz 3x3 + desplazamiento de cada función (spec Filter Effects 1).
function matriz(f, v) {
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  switch (f) {
    case 'brightness': return { m: I.map((x) => x * v), o: 0 };
    case 'contrast': return { m: I.map((x) => x * v), o: 0.5 - 0.5 * v };
    case 'grayscale': return { m: saturar(1 - Math.min(1, v)), o: 0 };
    case 'saturate': return { m: saturar(v), o: 0 };
    // Calidez (propia, no es de CSS): más rojo y menos azul, o al revés.
    case 'calidez': return { m: [1 + 0.1 * v, 0, 0, 0, 1 + 0.02 * v, 0, 0, 0, 1 - 0.12 * v], o: 0 };
    case 'velo': { const [r, g, b, a] = v; return { m: I.map((x) => x * (1 - a)), o: [(r / 255) * a, (g / 255) * a, (b / 255) * a] }; }
    case 'sepia': {
      const a = 1 - Math.min(1, v);
      return { m: [
        0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a,
        0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a,
        0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a], o: 0 };
    }
    case 'hue-rotate': {
      const r = (v * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      return { m: [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072], o: 0 };
    }
    default: throw new Error('Filtro desconocido: ' + f);
  }
}

function saturar(s) {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
}

const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// Aplica el color de un preset a un pixel [r,g,b] en 0..1 (exportado para tests).
export function aplicarColor(rgb, pasos) {
  let [r, g, b] = rgb;
  for (const { m, o } of pasos) {
    const [or, og, ob] = Array.isArray(o) ? o : [o, o, o];
    const nr = clamp(m[0] * r + m[1] * g + m[2] * b + or);
    const ng = clamp(m[3] * r + m[4] * g + m[5] * b + og);
    const nb = clamp(m[6] * r + m[7] * g + m[8] * b + ob);
    r = nr; g = ng; b = nb;
  }
  return [r, g, b];
}

export function pasosDe(preset) {
  return preset.filtros.map(([f, v]) => matriz(f, v));
}

// Revela la foto: color, viñeta, grano y fecha estilo cámara de rollo.
export function revelar(ctx, w, h, preset, fecha = new Date()) {
  const img = ctx.getImageData(0, 0, w, h);
  revelarPixeles(img.data, w, h, preset);
  ctx.putImageData(img, 0, 0);
  if (preset.fecha) dibujarFecha(ctx, w, h, fecha);
}

// Solo la cuenta sobre los pixeles RGBA (sin canvas): corre igual en un worker.
// El bucle va sin arrays por pixel: corre en vivo mientras se mueve un ajuste.
export function revelarPixeles(d, w, h, preset) {
  const pasos = pasosDe(preset);
  const n = pasos.length;
  const M = new Float32Array(n * 12);
  pasos.forEach(({ m, o }, k) => { M.set(m, k * 12); M.set(Array.isArray(o) ? o : [o, o, o], k * 12 + 9); });
  const vineta = preset.vineta || 0, grano = preset.grano || 0;
  const cx = w / 2, cy = h / 2, rMax2 = cx * cx + cy * cy;
  // El grano mide siempre lo mismo respecto de la foto (como el del rollo): si
  // fuera de un pixel, en una de 12 MP no se vería. Se nota más en los medios
  // tonos que en el negro o el blanco puros.
  const G = grano ? tramaGrano() : null, paso = Math.max(1, Math.max(w, h) / 1600), fuerza = grano * (paso > 1 ? 1.25 : 1);
  const LG = 256, M1 = LG - 1;
  for (let y = 0, i = 0; y < h; y++) {
    const dy2 = (y - cy) * (y - cy);
    const gy = y / paso, gy0 = Math.floor(gy), ty = gy - gy0, f0 = (gy0 & M1) * LG, f1 = ((gy0 + 1) & M1) * LG;
    for (let x = 0; x < w; x++, i += 4) {
      let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      for (let k = 0; k < n * 12; k += 12) {
        const nr = M[k] * r + M[k + 1] * g + M[k + 2] * b + M[k + 9];
        const ng = M[k + 3] * r + M[k + 4] * g + M[k + 5] * b + M[k + 10];
        const nb = M[k + 6] * r + M[k + 7] * g + M[k + 8] * b + M[k + 11];
        r = nr < 0 ? 0 : nr > 1 ? 1 : nr; g = ng < 0 ? 0 : ng > 1 ? 1 : ng; b = nb < 0 ? 0 : nb > 1 ? 1 : nb;
      }
      if (vineta) {
        const t = Math.sqrt(((x - cx) * (x - cx) + dy2) / rMax2);
        if (t > VINETA_DESDE) { const q = (t - VINETA_DESDE) / (1 - VINETA_DESDE), f = 1 - vineta * q * q; r *= f; g *= f; b *= f; }
      }
      if (grano) {
        const gx = x / paso, gx0 = Math.floor(gx), tx = gx - gx0, c0 = gx0 & M1, c1 = (gx0 + 1) & M1;
        const l = 0.3 * r + 0.59 * g + 0.11 * b;
        const z = ((G[f0 + c0] * (1 - tx) + G[f0 + c1] * tx) * (1 - ty) + (G[f1 + c0] * (1 - tx) + G[f1 + c1] * tx) * ty) * fuerza * (0.4 + 2.4 * l * (1 - l));
        r += z; g += z; b += z;
      }
      d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255; // Uint8Clamped recorta solo
    }
  }
}

// Una baldosa de ruido fija (la misma foto da siempre el mismo grano).
let trama = null;
function tramaGrano() {
  if (trama) return trama;
  trama = new Float32Array(256 * 256);
  let semilla = 12345;
  const azar = () => { semilla = (semilla * 1103515245 + 12345) & 0x7fffffff; return (semilla >> 8) / 0x7fffff; };
  // Suma de tres: más parejo que el azar puro, sin puntos sueltos muy marcados.
  for (let i = 0; i < trama.length; i++) trama[i] = (azar() + azar() + azar()) / 1.5 - 1;
  return trama;
}

export function textoFecha(f) {
  const yy = String(f.getFullYear()).slice(-2);
  return `${f.getDate()} ${String(f.getMonth() + 1).padStart(2, '0')} ${yy}`;
}

export function dibujarFecha(ctx, w, h, f) {
  const t = Math.round(Math.min(w, h) * 0.04);
  ctx.save();
  ctx.font = `600 ${t}px "Courier New", ui-monospace, monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(255,120,30,0.9)';
  ctx.shadowBlur = t * 0.35;
  ctx.fillStyle = '#ffb35c';
  ctx.fillText(textoFecha(f), w - t * 1.4, h - t * 1.1);
  ctx.restore();
}

// Marcos. `crear(w, h)` devuelve un canvas (DOM u Offscreen).
// papel: borde claro con una franja abajo que dice con qué se sacó la foto.
// fino: borde blanco parejo. negro: lo mismo que papel, en negro y más angosto.
// datos: { telefono, camara, fecha } (telefono puede faltar: queda la marca).
export function enmarcar(src, datos, crear, estilo = 'papel') {
  const w = src.width, h = src.height;
  if (estilo === 'fino') {
    const b = Math.round(Math.min(w, h) * 0.03);
    const c = crear(w + 2 * b, h + 2 * b), g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, b, b);
    return c;
  }
  const oscuro = estilo === 'negro', { telefono = '', camara = '', fecha = '' } = datos || {};
  const borde = Math.round(w * (oscuro ? 0.035 : 0.045)), abajo = Math.round(w * (oscuro ? 0.15 : 0.19));
  const c = crear(w + 2 * borde, h + borde + abajo);
  const g = c.getContext('2d');
  g.fillStyle = oscuro ? '#0b0b0b' : '#f6f3ec';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, borde, borde);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const tinta = oscuro ? '#f2f2f2' : '#1d1c1a', suave = oscuro ? '#8e8e93' : '#8a857c', familia = 'system-ui, -apple-system, sans-serif';
  // Cada renglón: pedazos [texto, peso]. Si no entra en el ancho, se achica.
  const renglon = (partes, alto, color, y) => {
    const letra = (t, peso) => { g.font = `${peso} ${t}px ${familia}`; };
    const ancho = (t) => partes.reduce((s, [x, peso]) => { letra(t, peso); return s + g.measureText(x).width; }, 0);
    let t = Math.max(1, Math.round(alto));
    const a = ancho(t);
    if (a > w) t = Math.max(1, Math.floor((t * w) / a));
    g.fillStyle = color;
    let x = borde + (w - ancho(t)) / 2;
    for (const [txt, peso] of partes) { letra(t, peso); g.fillText(txt, x, y); x += g.measureText(txt).width; }
  };
  const y0 = h + borde;
  renglon(telefono ? [['Shot on ', 400], [telefono, 700]] : [['encuadre', 600]], abajo * 0.25, tinta, y0 + abajo * 0.47);
  renglon([[[camara, fecha].filter(Boolean).join('   ·   '), 500]], abajo * 0.135, suave, y0 + abajo * 0.73);
  return c;
}

// ---------- Enderezar ----------
// `grados` es la rotación que se le aplica a la foto (positivo: en el sentido
// del reloj, como ctx.rotate). El nivel de la cámara (estado.nivel) dibuja el
// horizonte girado -nivel, así que para dejarlo derecho se rota +nivel.
//
// Rotar deja triángulos vacíos en las esquinas: se recorta el rectángulo más
// grande con la misma proporción que entra entero en la foto girada. Para una
// foto w×h y un recorte s·w × s·h, la esquina (s·w/2, s·h/2) girada tiene que
// caer adentro: s·(w·cos + h·sin) ≤ w y s·(w·sin + h·cos) ≤ h.
export function recorteEnderezado(w, h, grados) {
  const t = (Math.abs(grados) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const escala = Math.min(1, w / (w * c + h * s), h / (w * s + h * c));
  return { escala, w: Math.max(1, Math.floor(w * escala)), h: Math.max(1, Math.floor(h * escala)) };
}

// Devuelve un canvas nuevo con la foto girada y recortada (o la misma si no hay giro).
export function enderezar(src, grados, crear) {
  if (!grados) return src;
  const r = recorteEnderezado(src.width, src.height, grados);
  const c = crear(r.w, r.h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.translate(r.w / 2, r.h / 2);
  g.rotate((grados * Math.PI) / 180);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

// ---------- Tamaños ----------
// iOS no crea canvas de más de 16.777.216 px (y la memoria de canvas es
// limitada): todo lo que se revela pasa por acá. `factor` deja lugar al marco.
export const AREA_MAX = 16777216;
export function medidaRevelado(w, h, ladoMax = Infinity, factor = 1) {
  let k = Math.min(1, ladoMax / Math.max(w, h));
  const area = w * h * k * k * factor;
  if (area > AREA_MAX) k *= Math.sqrt(AREA_MAX / area);
  return { w: Math.max(1, Math.floor(w * k)), h: Math.max(1, Math.floor(h * k)) };
}

// ---------- Look Auto ----------
// Como la "varita" de Fotos: mira el histograma y los colores y propone
// ajustes suaves. Nunca va a fondo: corrige a medias y con topes chicos.

// Estadísticas de una imagen RGBA (Uint8ClampedArray). `paso` saltea pixeles.
export function estadisticas(d, paso = 1) {
  const hist = new Uint32Array(256);
  let n = 0, suma = 0, sat = 0, cal = 0;
  for (let i = 0; i < d.length; i += 4 * paso) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    hist[y]++; suma += y; n++;
    sat += Math.max(r, g, b) - Math.min(r, g, b);
    cal += r - b;
  }
  if (!n) return { media: 0.5, p02: 0, p98: 1, saturacion: 0, calidez: 0, n: 0 };
  const percentil = (q) => { let acum = 0; for (let k = 0; k < 256; k++) { acum += hist[k]; if (acum >= q * n) return k / 255; } return 1; };
  return { media: suma / n / 255, p02: percentil(0.02), p98: percentil(0.98), saturacion: sat / n / 255, calidez: cal / n / 255, n };
}

export function lookAuto(e) {
  const lim = (x, a, b) => Math.round(Math.min(b, Math.max(a, x))) || 0;
  // Brillo: lleva la media hacia la franja 0,41–0,51, con la mitad de la fuerza.
  const objetivo = Math.min(0.51, Math.max(0.41, e.media));
  const brillo = e.media > 0.02 ? lim((objetivo / e.media - 1) * 250 * 0.6, -20, 35) : 0;
  // Contraste: si el histograma no ocupa todo el rango, se estira un poco.
  // Solo con exposición media: en una foto oscura (o clara) estirar alrededor
  // del gris medio deshace lo que corrige el brillo.
  const rango = Math.max(0.05, e.p98 - e.p02);
  const contraste = rango < 0.85 && e.media > 0.3 && e.media < 0.65 ? lim((0.9 / rango - 1) * 250 * 0.35, 0, 30) : 0;
  // Color: más saturación si está apagada (pero una foto gris queda gris).
  let saturacion = 0;
  if (e.saturacion >= 0.03 && e.saturacion < 0.28) saturacion = lim((0.28 / e.saturacion - 1) * 40, 0, 25);
  else if (e.saturacion > 0.45) saturacion = lim(-(e.saturacion / 0.45 - 1) * 40, -15, 0);
  // Calidez: saca el tinte azul; un atardecer queda cálido, apenas se templa.
  let calidez = 0;
  if (e.saturacion >= 0.03) {
    if (e.calidez < -0.04) calidez = lim((-0.04 - e.calidez) * 300, 0, 20);
    else if (e.calidez > 0.2) calidez = lim(-(e.calidez - 0.2) * 150, -10, 0);
  }
  return { brillo, contraste, saturacion, calidez };
}

// El look Auto de una foto, armado con los mismos filtros que los ajustes.
export function presetAuto(auto = {}) {
  return { id: 'auto', nombre: 'Auto', filtros: componer({ filtros: [] }, auto, { grano: 0, vineta: 0, fecha: false }).filtros, vineta: 0, grano: 0 };
}
