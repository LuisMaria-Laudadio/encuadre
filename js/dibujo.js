// Todo lo que se dibuja encima de la cámara: grilla, caja objetivo,
// maniquí guía, esqueleto detectado y nivel.

export const COLOR = { guia: '#ffd60a', listo: '#30d158', mal: '#ff453a', blanco: '#ffffff' };

const CONEXIONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
];

export function dibujarGrilla(ctx, W, H) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const f of [1 / 3, 2 / 3]) {
    ctx.moveTo(Math.round(W * f) + 0.5, 0); ctx.lineTo(Math.round(W * f) + 0.5, H);
    ctx.moveTo(0, Math.round(H * f) + 0.5); ctx.lineTo(W, Math.round(H * f) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

// Dónde va la persona (modo Personas): como el foco de Escena, más suave y sin líneas.
export function dibujarCaja(ctx, W, H, caja, color, progreso = 0) {
  const x = caja.x * W, y = caja.y * H, w = caja.w * W, h = caja.h * H, dpr = ctx.dpr || 1;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.roundRect(x, y, w, h, Math.min(18 * dpr, w / 4));
  ctx.fill('evenodd');
  if (progreso > 0) { // barra que se llena antes del disparo automático
    ctx.fillStyle = color;
    ctx.fillRect(x, y + h + 6 * dpr, w * Math.min(1, progreso), 3 * dpr);
  }
  ctx.restore();
}

const TORSO = ['hombroI', 'hombroD', 'cinturaD', 'caderaD', 'caderaI', 'cinturaI'];
let lienzoFantasma = null;

// Dibuja el maniquí de la pose dentro de la caja objetivo.
export function dibujarFantasma(ctx, W, H, plantilla, fantasma, opacidad = 0.5) {
  if (!lienzoFantasma) lienzoFantasma = document.createElement('canvas');
  const c = lienzoFantasma;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const u = fantasma.escala * H; // píxeles por unidad de la plantilla
  const P = (q) => [fantasma.cx * W + q[0] * u, fantasma.top * H + (q[1] - fantasma.topeT) * u];
  const p = plantilla.p;
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  const linea = (a, b, grosor) => {
    const A = P(a), B = P(b);
    g.lineWidth = grosor * u;
    g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke();
  };
  // Torso como polígono redondeado.
  g.lineWidth = 0.04 * u;
  g.beginPath();
  for (const n of TORSO) { const q = P(p[n]); g.lineTo(q[0], q[1]); }
  g.closePath(); g.fill(); g.stroke();
  linea(p.cuello, p.centroCabeza, 0.06);
  for (const s of ['I', 'D']) {
    linea(p['hombro' + s], p['codo' + s], 0.07);
    linea(p['codo' + s], p['muneca' + s], 0.055);
    linea(p['cadera' + s], p['rodilla' + s], 0.1);
    linea(p['rodilla' + s], p['tobillo' + s], 0.075);
  }
  const C = P(p.centroCabeza);
  g.beginPath();
  g.ellipse(C[0], C[1], plantilla.radioCabeza * u * 0.85, plantilla.radioCabeza * u * 1.12, 0, 0, Math.PI * 2);
  g.fill();
  ctx.save();
  ctx.globalAlpha = opacidad;
  ctx.drawImage(c, 0, 0);
  ctx.restore();
}

// Esqueleto detectado; los segmentos de la pose se pintan según cuánto coinciden.
export function dibujarEsqueleto(ctx, W, H, puntos, segmentosPose = []) {
  const color = new Map(segmentosPose.map((s) => [`${s.desde}-${s.hasta}`, s.ok]));
  ctx.save();
  ctx.lineCap = 'round';
  const dpr = ctx.dpr || 1;
  for (const [a, b] of CONEXIONES) {
    const A = puntos[a], B = puntos[b];
    if (A.v < 0.5 || B.v < 0.5) continue;
    const ok = color.get(`${a}-${b}`);
    ctx.strokeStyle = ok === undefined ? 'rgba(255,255,255,0.55)' : ok > 0.7 ? COLOR.listo : ok > 0.4 ? COLOR.guia : COLOR.mal;
    ctx.lineWidth = (ok === undefined ? 2 : 4) * dpr;
    ctx.beginPath(); ctx.moveTo(A.x * W, A.y * H); ctx.lineTo(B.x * W, B.y * H); ctx.stroke();
  }
  ctx.restore();
}

export function dibujarNivel(ctx, W, H, grados) {
  if (grados === null) return;
  const ok = Math.abs(grados) <= 3;
  const dpr = ctx.dpr || 1;
  const largo = Math.min(W, H) * 0.22;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.strokeStyle = ok ? COLOR.listo : 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 1.5 * dpr;
  ctx.beginPath(); ctx.moveTo(-largo * 0.62, 0); ctx.lineTo(-largo * 0.42, 0); ctx.moveTo(largo * 0.42, 0); ctx.lineTo(largo * 0.62, 0); ctx.stroke();
  if (!ok) {
    ctx.rotate((-grados * Math.PI) / 180);
    ctx.strokeStyle = COLOR.guia;
    ctx.beginPath(); ctx.moveTo(-largo * 0.4, 0); ctx.lineTo(largo * 0.4, 0); ctx.stroke();
  }
  ctx.restore();
}

// Miniatura SVG de una pose para el carrusel.
export function svgPose(plantilla, cuadrado = true) {
  const p = plantilla.p;
  const alto = plantilla.pies - plantilla.tope;
  const x0 = plantilla.izq - 0.04, ancho = plantilla.der - plantilla.izq + 0.08;
  const lado = Math.max(ancho, alto + 0.08);
  const vb = cuadrado
    ? `${(x0 + ancho / 2 - lado / 2).toFixed(3)} ${(plantilla.tope - 0.04).toFixed(3)} ${lado.toFixed(3)} ${lado.toFixed(3)}`
    : `${x0.toFixed(3)} ${(plantilla.tope - 0.04).toFixed(3)} ${ancho.toFixed(3)} ${(alto + 0.08).toFixed(3)}`;
  const l = (a, b, w) => `<line x1="${a[0].toFixed(3)}" y1="${a[1].toFixed(3)}" x2="${b[0].toFixed(3)}" y2="${b[1].toFixed(3)}" stroke-width="${w}"/>`;
  const torso = TORSO.map((n) => p[n].map((v) => v.toFixed(3)).join(',')).join(' ');
  let s = `<svg viewBox="${vb}" aria-hidden="true"><g stroke="currentColor" fill="currentColor" stroke-linecap="round" stroke-linejoin="round">`;
  s += `<polygon points="${torso}" stroke-width="0.04"/>` + l(p.cuello, p.centroCabeza, 0.06);
  for (const k of ['I', 'D']) {
    s += l(p['hombro' + k], p['codo' + k], 0.07) + l(p['codo' + k], p['muneca' + k], 0.055);
    s += l(p['cadera' + k], p['rodilla' + k], 0.1) + l(p['rodilla' + k], p['tobillo' + k], 0.075);
  }
  s += `<ellipse cx="${p.centroCabeza[0].toFixed(3)}" cy="${p.centroCabeza[1].toFixed(3)}" rx="${(plantilla.radioCabeza * 0.85).toFixed(3)}" ry="${(plantilla.radioCabeza * 1.12).toFixed(3)}" stroke="none"/>`;
  return s + '</g></svg>';
}

// ---------- Modo Escena ----------

// Qué clase de foto es, para la píldora: persona, montañas, caja o huella.
const ICONOS = {
  retrato: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.6-4.2 3.6-6.5 7.5-6.5s6.9 2.3 7.5 6.5"/>',
  paisaje: '<path d="M2.5 19 9 8l4.2 7L16 11l5.5 8Z"/><circle cx="17.5" cy="6" r="1.8"/>',
  objeto: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9ZM4.3 7.7 12 12l7.7-4.3M12 12v8.8"/>',
  animal: '<g fill="currentColor" stroke="none"><ellipse cx="6" cy="11" rx="1.9" ry="2.5"/><ellipse cx="10" cy="6.5" rx="1.9" ry="2.7"/><ellipse cx="14.5" cy="6.5" rx="1.9" ry="2.7"/><ellipse cx="18.5" cy="11" rx="1.9" ry="2.5"/><path d="M12.2 11.5c-2.8 0-5.2 3-5.2 5.3 0 1.7 1.3 2.5 2.7 2.5 1 0 1.6-.4 2.5-.4s1.5.4 2.5.4c1.4 0 2.7-.8 2.7-2.5 0-2.3-2.4-5.3-5.2-5.3Z"/></g>',
};
export const svgIcono = (id) => (ICONOS[id] ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS[id]}</svg>` : '');

// Objetos reconocidos: esquinas finas y el nombre del principal.
export function dibujarObjetos(ctx, W, H, objetos, principal) {
  const dpr = ctx.dpr || 1;
  ctx.save();
  ctx.lineWidth = 1.5 * dpr;
  ctx.font = `600 ${12 * dpr}px system-ui, -apple-system, sans-serif`;
  for (const o of objetos) {
    const x = o.x * W, y = o.y * H, w = o.w * W, h = o.h * H, k = Math.min(w, h) * 0.18;
    ctx.strokeStyle = o === principal ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      ctx.moveTo(cx + sx * k, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * k);
    }
    ctx.stroke();
    if (o === principal && o.nombre) {
      const t = o.nombre, tw = ctx.measureText(t).width + 12 * dpr;
      const ty = Math.max(0, y - 22 * dpr);
      ctx.fillStyle = 'rgba(14,14,13,0.7)';
      ctx.fillRect(x, ty, tw, 20 * dpr);
      ctx.fillStyle = '#fff';
      ctx.fillText(t, x + 6 * dpr, ty + 14.5 * dpr);
    }
  }
  ctx.restore();
}

// Línea de horizonte: verde si está derecha, amarilla y punteada si no.
export function dibujarHorizonte(ctx, W, H, y0, y1, derecho) {
  const dpr = ctx.dpr || 1;
  ctx.save();
  ctx.strokeStyle = derecho ? 'rgba(98,227,154,0.75)' : COLOR.guia;
  ctx.lineWidth = 1.5 * dpr;
  if (!derecho) ctx.setLineDash([8 * dpr, 6 * dpr]);
  ctx.beginPath(); ctx.moveTo(0, y0 * H); ctx.lineTo(W, y1 * H); ctx.stroke();
  ctx.restore();
}

// La toma elegida, como un foco: lo de afuera se apaga y la toma queda viva,
// con esquinas bien redondeadas, un resplandor suave alrededor (sin él, de noche casi
// no se nota dónde termina) y el nombre debajo. Sin contorno. `fuerza` (0 a 1) es cuánto se apaga lo de afuera.
export function dibujarFoco(ctx, W, H, c, etiqueta, fuerza = 1, arriba = false) {
  const dpr = ctx.dpr || 1;
  const x = c.x * W, y = c.y * H, w = c.w * W, h = c.h * H;
  ctx.save();
  const r = Math.min(46 * dpr, w / 3.5);
  ctx.fillStyle = `rgba(0,0,0,${(0.76 * fuerza).toFixed(3)})`;
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.roundRect(x, y, w, h, r);
  ctx.fill('evenodd');
  // Resplandor: aros cada vez más anchos y tenues, solo hacia afuera.
  ctx.fillStyle = `rgba(255,255,255,${(0.03 * fuerza).toFixed(3)})`;
  for (const a of [0.5, 1, 1.75, 2.5, 3.25, 4, 5, 6, 7, 8, 9]) {
    const m = a * dpr;
    ctx.beginPath();
    ctx.roundRect(x - m, y - m, w + 2 * m, h + 2 * m, r + m);
    ctx.roundRect(x, y, w, h, r);
    ctx.fill('evenodd');
  }
  if (etiqueta) {
    const texto = etiqueta[0].toUpperCase() + etiqueta.slice(1);
    ctx.font = `500 ${13 * dpr}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(texto).width, m = 12 * dpr, alto = 20 * dpr;
    const tx = Math.min(Math.max(x + w / 2, tw / 2 + m), W - tw / 2 - m);
    // Debajo de la toma; si no entra (ahí están los botones), arriba; si tampoco, adentro.
    const piso = H - 62 * dpr;
    let ty = y + h + m + alto / 2;
    if (arriba && y - m - alto > m) ty = y - m - alto / 2;
    else if (ty + alto / 2 > piso) ty = y - m - alto / 2;
    if (ty - alto / 2 < m) ty = Math.min(y + h, piso) - m - alto / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.roundRect(tx - tw / 2 - 11 * dpr, ty - 13 * dpr, tw + 22 * dpr, 26 * dpr, 13 * dpr); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(texto, tx, ty);
  }
  ctx.restore();
}

// La guía para apuntar: un aro fino en el centro del visor (lo que mueve la
// persona) y una flecha delgada, que nace tenue y se afirma en la punta, hasta
// el centro de la toma. Cuando el aro llega, se llena de verde con una tilde.
export function dibujarFlecha(ctx, W, H, d, lista = false) {
  const px = ctx.dpr || 1, r = 11 * px, x0 = W / 2, y0 = H / 2;
  // Si el centro de la toma se va de la pantalla, la flecha llega hasta el borde.
  const m = 30 * px;
  const x1 = Math.min(W - m, Math.max(m, (d.x + d.w / 2) * W)), y1 = Math.min(H - m, Math.max(m, (d.y + d.h / 2) * H));
  const largo = Math.hypot(x1 - x0, y1 - y0), ux = largo ? (x1 - x0) / largo : 0, uy = largo ? (y1 - y0) / largo : 0;
  const linea = (...p) => { ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); };
  const color = lista ? COLOR.listo : '#fff';
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // Sombra suave en vez de borde: se ve también sobre un cielo blanco.
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 5 * px;
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.5 * px;
  ctx.beginPath(); ctx.arc(x0, y0, r, 0, 2 * Math.PI);
  if (lista) {
    ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.75 * px;
    linea(x0 - 4.2 * px, y0 + 0.3 * px, x0 - 1.2 * px, y0 + 3.3 * px, x0 + 4.5 * px, y0 - 3.2 * px);
    ctx.restore();
    return;
  }
  ctx.stroke();
  if (largo > r + 14 * px) {
    const a = r + 5 * px, X = x0 + ux * largo, Y = y0 + uy * largo, p = 6.5 * px;
    const g = ctx.createLinearGradient(x0 + ux * a, y0 + uy * a, X, Y);
    g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(0.7, '#fff');
    ctx.strokeStyle = g;
    linea(x0 + ux * a, y0 + uy * a, X, Y);
    ctx.strokeStyle = '#fff';
    linea(X - (ux - uy * 0.75) * p, Y - (uy + ux * 0.75) * p, X, Y, X - (ux + uy * 0.75) * p, Y - (uy - ux * 0.75) * p);
  } else if (largo > 2 * px) {
    // Ya casi: queda solo el punto al que hay que llegar.
    ctx.beginPath(); ctx.arc(x1, y1, 2.75 * px, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.restore();
}
