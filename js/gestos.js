// Gestos sobre el visor, como en la cámara del iPhone: un toque, dos toques y
// pellizco. Uno solo decide qué fue cada cosa, así no se pisan:
//   - el toque se avisa al levantar el dedo, enseguida (sin esperar al segundo);
//   - si `toque` devuelve true lo usó (p. ej. acercarse ya) y no cuenta para el doble;
//   - con dos dedos ya no hay toques hasta que se levantan los dos.
// Las posiciones van de 0 a 1 sobre el elemento. Se prueba con Node (tests/gestos.test.mjs).

const QUIETO = 12;        // px que se puede correr un toque
const TOQUE_MS = 350;     // más largo no es un toque
const DOBLE_MS = 320;     // entre el primero y el segundo
const DOBLE_PX = 45;

export function escucharGestos(el, { toque, dobleToque, pellizco, activo = () => true }) {
  const dedos = new Map();
  let inicio = null, previo = null, pinza = null, multiple = false;
  const abertura = () => { const [a, b] = [...dedos.values()]; return Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)); };
  const lugar = (e) => { const b = el.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };

  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !activo()) return;
    // Que el dedo siga siendo de este elemento aunque se vaya arriba de un botón.
    try { el.setPointerCapture(e.pointerId); } catch { /* evento de prueba */ }
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.size === 1) { inicio = { x: e.clientX, y: e.clientY, t: e.timeStamp }; multiple = false; }
    if (dedos.size === 2) { multiple = true; previo = null; pinza = abertura(); pellizco('inicio', 1); }
  });
  el.addEventListener('pointermove', (e) => {
    if (!dedos.has(e.pointerId)) return;
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinza && dedos.size === 2) pellizco('mover', abertura() / pinza);
  });
  const soltar = (e, cancelado) => {
    if (!dedos.delete(e.pointerId)) return;
    if (pinza && dedos.size < 2) { pinza = null; pellizco('fin', 1); }
    if (dedos.size || multiple || cancelado || !inicio) return;
    if (e.timeStamp - inicio.t > TOQUE_MS || Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > QUIETO) { previo = null; return; }
    const doble = previo && e.timeStamp - previo.t < DOBLE_MS && Math.hypot(e.clientX - previo.x, e.clientY - previo.y) < DOBLE_PX;
    if (doble) { previo = null; dobleToque(...lugar(e)); return; }
    previo = toque(...lugar(e)) ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp };
  };
  el.addEventListener('pointerup', (e) => soltar(e, false));
  el.addEventListener('pointercancel', (e) => soltar(e, true));
}
