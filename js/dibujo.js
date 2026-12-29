// Todo lo que se dibuja encima de la cámara: grilla, caja objetivo,
// maniquí guía, esqueleto detectado y nivel.

export const COLOR = { guia: '#ffd60a', listo: '#30d158', mal: '#ff453a', blanco: '#ffffff' };

const CONEXIONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
];

export function dibujarGrilla(ctx, W, H) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const f of [1 / 3, 2 / 3]) {
    ctx.moveTo(Math.round(W * f) + 0.5, 0); ctx.lineTo(Math.round(W * f) + 0.5, H);
    ctx.moveTo(0, Math.round(H * f) + 0.5); ctx.lineTo(W, Math.round(H * f) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

export function dibujarCaja(ctx, W, H, caja, color, progreso = 0) {
  const x = caja.x * W, y = caja.y * H, w = caja.w * W, h = caja.h * H;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5 * (ctx.dpr || 1);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.strokeRect(x, y, w, h);
  if (progreso > 0) { // barra que se llena antes del disparo automático
    ctx.fillStyle = color;
    ctx.fillRect(x, y + h + 6 * (ctx.dpr || 1), w * Math.min(1, progreso), 3 * (ctx.dpr || 1));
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
  ctx.lineWidth = 2 * dpr;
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
// con esquinas redondeadas y el nombre debajo. Sin líneas ni sombras difusas
// (se dibuja en cada cuadro). `fuerza` (0 a 1) es cuánto se apaga lo de afuera.
export function dibujarFoco(ctx, W, H, c, etiqueta, fuerza = 1) {
  const dpr = ctx.dpr || 1;
  const x = c.x * W, y = c.y * H, w = c.w * W, h = c.h * H;
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${(0.62 * fuerza).toFixed(3)})`;
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.roundRect(x, y, w, h, Math.min(22 * dpr, w / 4));
  ctx.fill('evenodd');
  if (etiqueta) {
    const texto = etiqueta[0].toUpperCase() + etiqueta.slice(1);
    ctx.font = `600 ${15 * dpr}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(texto).width, m = 12 * dpr, alto = 20 * dpr;
    const tx = Math.min(Math.max(x + w / 2, tw / 2 + m), W - tw / 2 - m);
    // Debajo de la toma; si no entra (ahí están los botones), arriba; si tampoco, adentro.
    const piso = H - 62 * dpr;
    let ty = y + h + m + alto / 2;
    if (ty + alto / 2 > piso) ty = y - m - alto / 2;
    if (ty - alto / 2 < m) ty = Math.min(y + h, piso) - m - alto / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.roundRect(tx - tw / 2 - 10 * dpr, ty - 14 * dpr, tw + 20 * dpr, 28 * dpr, 14 * dpr); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(texto, tx, ty);
  }
  ctx.restore();
}
