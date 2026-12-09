// Seguimiento del movimiento de la cámara entre cuadros, para que un encuadre
// "fijado" quede pegado a la escena aunque se mueva un poco la mano.
// Compara el brillo de dos imágenes chicas (p. ej. 96×128) buscando el
// desplazamiento que mejor las alinea: primero a media resolución en un rango
// amplio y después afina, con precisión de fracción de píxel.

export function luma(rgba, w, h) {
  const L = new Float32Array(w * h);
  for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  // Sin el brillo medio: un cambio de exposición no se confunde con movimiento.
  let m = 0;
  for (const v of L) m += v;
  m /= L.length;
  for (let i = 0; i < L.length; i++) L[i] -= m;
  return L;
}

function reducir(L, w, h) {
  const w2 = w >> 1, h2 = h >> 1, R = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const i = 2 * y * w + 2 * x;
    R[y * w2 + x] = (L[i] + L[i + 1] + L[i + w] + L[i + w + 1]) / 4;
  }
  return { L: R, w: w2, h: h2 };
}

// Diferencia media entre a(x, y) y b(x + sx, y + sy), en la zona compartida.
function diferencia(a, b, w, h, sx, sy, paso) {
  const x0 = Math.max(0, -sx), x1 = Math.min(w, w - sx), y0 = Math.max(0, -sy), y1 = Math.min(h, h - sy);
  let s = 0, n = 0;
  for (let y = y0; y < y1; y += paso) {
    const fa = y * w, fb = (y + sy) * w + sx;
    for (let x = x0; x < x1; x += paso) { s += Math.abs(a[fa + x] - b[fb + x]); n++; }
  }
  return n > 20 ? s / n : Infinity;
}

function mejor(a, b, w, h, cx, cy, rango, paso) {
  let m = { sx: cx, sy: cy, d: Infinity };
  const tabla = new Map();
  for (let sy = cy - rango; sy <= cy + rango; sy++) for (let sx = cx - rango; sx <= cx + rango; sx++) {
    const d = diferencia(a, b, w, h, sx, sy, paso);
    tabla.set(sx + ',' + sy, d);
    if (d < m.d) m = { sx, sy, d };
  }
  return { ...m, tabla };
}

// Desplazamiento del contenido de `ant` a `act` (en píxeles): si la cámara gira
// a la derecha, el paisaje se corre a la izquierda y dx sale negativo.
// `confianza` (0..1) baja cuando la imagen es lisa o cambió demasiado.
export function desplazamiento(ant, act, w, h, rango = 12) {
  const a2 = reducir(ant, w, h), b2 = reducir(act, w, h);
  const g = mejor(a2.L, b2.L, a2.w, a2.h, 0, 0, Math.ceil(rango / 2), 1);
  const f = mejor(ant, act, w, h, 2 * g.sx, 2 * g.sy, 2, 1);
  // Parábola por los vecinos para la fracción de píxel.
  const fr = (dm, d0, dp) => (Number.isFinite(dm) && Number.isFinite(dp) && dm + dp - 2 * d0 > 1e-9 ? Math.max(-0.5, Math.min(0.5, (dm - dp) / (2 * (dm + dp - 2 * d0)))) : 0);
  const t = (x, y) => f.tabla.get(x + ',' + y) ?? Infinity;
  const dx = f.sx + fr(t(f.sx - 1, f.sy), f.d, t(f.sx + 1, f.sy));
  const dy = f.sy + fr(t(f.sx, f.sy - 1), f.d, t(f.sx, f.sy + 1));
  // Qué tan marcado es el mínimo frente a no moverse y a la textura de la imagen.
  let energia = 0;
  for (const v of ant) energia += Math.abs(v);
  energia /= ant.length;
  const confianza = energia < 2 ? 0 : Math.max(0, Math.min(1, 1 - f.d / (energia + 1e-6)));
  return { dx, dy, confianza };
}

// Acumula el movimiento cuadro a cuadro, en fracciones del campo (0..1).
export function crearRastreador() {
  let prev = null, x = 0, y = 0;
  return {
    reiniciar() { prev = null; x = 0; y = 0; },
    get total() { return { x, y }; },
    actualizar(rgba, w, h) {
      const L = luma(rgba, w, h);
      if (prev && prev.length === L.length) {
        const d = desplazamiento(prev, L, w, h);
        if (d.confianza > 0.15) { x += d.dx / w; y += d.dy / h; }
      }
      prev = L;
      return { x, y };
    },
  };
}
