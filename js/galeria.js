// Galería: las fotos quedan guardadas en el teléfono (IndexedDB) entre sesiones.
//
// Se guarda el original sin filtro y la "receta" (look, ajustes, efectos,
// marco), más una miniatura ya revelada para el botón de la galería y la tira.
// El revelado grande se rehace recién cuando se abre la foto.
//
// Dos almacenes: `originales` (id → Blob, se escribe una vez) y `fotos`
// (id → receta y datos, se reescribe en cada retoque, que pesa poco).
//
// Si IndexedDB no está o falla (modo privado, sin lugar, Safari viejo), todo
// sigue andando solo en memoria, como antes: ninguna función de acá tira error.

const BASE = 'encuadre-galeria', VERSION_BASE = 1;
const FOTOS = 'fotos', ORIGINALES = 'originales';
const ESPERA_APERTURA = 4000; // a veces Safari no contesta el open: no esperar para siempre

// ---------- Lógica pura (tests/galeria.test.mjs) ----------

export function nuevoId(ahora = Date.now()) {
  return `${ahora.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Lo que se guarda de una foto: solo datos que se pueden clonar (nada de
// canvas, URLs ni funciones) y la fecha como número.
export function aRegistro(foto) {
  const fecha = foto.info && foto.info.fecha instanceof Date ? foto.info.fecha.getTime() : Number(foto.info && foto.info.fecha) || Date.now();
  return {
    id: foto.id,
    presetId: foto.presetId,
    ajustes: { ...foto.ajustes },
    efectos: { ...foto.efectos },
    marco: foto.marco || 'ninguno',
    auto: foto.auto ? { ...foto.auto } : null,
    nombre: foto.nombre,
    guardada: !!foto.guardada,
    info: { ...foto.info, fecha },
    mini: foto.mini || null,
  };
}

// De lo guardado a una foto de la app (sin revelar todavía: blob y url en null).
export function deRegistro(reg, original) {
  return {
    ...reg,
    ajustes: reg.ajustes || {},
    efectos: reg.efectos || { grano: 0, vineta: 0, fecha: false },
    marco: reg.marco || 'ninguno',
    info: { ...reg.info, fecha: new Date(reg.info && reg.info.fecha) },
    original, version: 0, miniaturas: null, blob: null, url: null, miniUrl: null, historial: [],
  };
}

const momento = (f) => +f.info.fecha || 0;

// La más nueva primero, como el carrete.
export function ordenar(fotos) {
  return fotos.sort((a, b) => momento(b) - momento(a));
}

// Suma las fotos cargadas a las que ya hay en memoria (sin repetir) y ordena.
// Sirve si sacaste una foto antes de que termine de cargar la galería.
export function unir(fotos, cargadas) {
  const hay = new Set(fotos.map((f) => f.id));
  let n = 0;
  for (const f of cargadas) if (!hay.has(f.id)) { fotos.push(f); hay.add(f.id); n++; }
  ordenar(fotos);
  return n;
}

export function pendientes(fotos) {
  return fotos.filter((f) => !f.guardada);
}

// Al compartir varias juntas, dos fotos del mismo segundo tendrían el mismo nombre.
export function nombresUnicos(nombres) {
  const vistos = new Map();
  return nombres.map((n) => {
    const k = vistos.get(n) || 0;
    vistos.set(n, k + 1);
    if (!k) return n;
    const punto = n.lastIndexOf('.');
    return punto > 0 ? `${n.slice(0, punto)}-${k + 1}${n.slice(punto)}` : `${n}-${k + 1}`;
  });
}

// Safari viejo no guarda Blobs en IndexedDB: se pasan a ArrayBuffer y vuelta.
export async function aBuffer(blob) {
  return blob ? { tipo: blob.type, datos: await blob.arrayBuffer() } : null;
}
export function aBlob(x) {
  if (!x) return null;
  if (typeof Blob !== 'undefined' && x instanceof Blob) return x;
  if (x.datos) return new Blob([x.datos], { type: x.tipo || 'image/jpeg' });
  return null;
}

// Un JPEG de canvas no dice cuándo se sacó, y Fotos lo ordenaría por el día en
// que se guardó. Le agrega la fecha (EXIF) sin copiar ni recomprimir la imagen.
export function conFecha(blob, fecha) {
  const d = (n) => String(n).padStart(2, '0');
  const texto = `${fecha.getFullYear()}:${d(fecha.getMonth() + 1)}:${d(fecha.getDate())} ${d(fecha.getHours())}:${d(fecha.getMinutes())}:${d(fecha.getSeconds())}\0`;
  // TIFF big endian: IFD0 { DateTime, puntero a Exif } e IFD Exif { DateTimeOriginal, DateTimeDigitized }.
  const tiff = new Uint8Array(88), v = new DataView(tiff.buffer);
  const entrada = (p, etiqueta, tipo, n, valor) => { v.setUint16(p, etiqueta); v.setUint16(p + 2, tipo); v.setUint32(p + 4, n); v.setUint32(p + 8, valor); };
  v.setUint32(0, 0x4d4d002a); v.setUint32(4, 8);
  v.setUint16(8, 2); entrada(10, 0x0132, 2, 20, 68); entrada(22, 0x8769, 4, 1, 38); v.setUint32(34, 0);
  v.setUint16(38, 2); entrada(40, 0x9003, 2, 20, 68); entrada(52, 0x9004, 2, 20, 68); v.setUint32(64, 0);
  for (let i = 0; i < 20; i++) tiff[68 + i] = texto.charCodeAt(i);
  const largo = 2 + 6 + tiff.length;
  const cabeza = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, largo >> 8, largo & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  return new Blob([cabeza, tiff, blob.slice(2)], { type: 'image/jpeg' });
}

// ---------- IndexedDB ----------

const pedido = (r) => new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
const terminar = (tx) => new Promise((ok, mal) => {
  tx.oncomplete = () => ok();
  tx.onerror = () => mal(tx.error);
  tx.onabort = () => mal(tx.error || new Error('transacción cancelada'));
});

function abrirBase(idb) {
  return new Promise((ok, mal) => {
    const r = idb.open(BASE, VERSION_BASE);
    const tope = setTimeout(() => mal(new Error('IndexedDB no contesta')), ESPERA_APERTURA);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(FOTOS)) db.createObjectStore(FOTOS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(ORIGINALES)) db.createObjectStore(ORIGINALES);
    };
    r.onsuccess = () => {
      clearTimeout(tope);
      const db = r.result;
      // Si otra pestaña sube la versión, soltar la base en vez de trabarla.
      db.onversionchange = () => db.close();
      ok(db);
    };
    r.onerror = () => { clearTimeout(tope); mal(r.error); };
    r.onblocked = () => { clearTimeout(tope); mal(new Error('IndexedDB bloqueada')); };
  });
}

// Devuelve la galería. `idb` se puede cambiar en los tests (o pasar null).
export function abrirGaleria(idb = globalThis.indexedDB) {
  const lista = (async () => {
    if (!idb || typeof idb.open !== 'function') return null;
    return abrirBase(idb);
  })().catch((e) => { console.warn('Galería solo en memoria:', e && e.message); return null; });

  // Corre `fn` con la base; si no hay base o algo falla, devuelve `siFalla`.
  const usar = async (fn, siFalla) => {
    const db = await lista;
    if (!db) return siFalla;
    try { return await fn(db); } catch (e) { console.warn('Galería:', e && (e.name + ': ' + e.message)); return siFalla; }
  };

  const escribir = (db, foto, conOriginal, comoBuffer) => {
    const tx = db.transaction(conOriginal ? [FOTOS, ORIGINALES] : [FOTOS], 'readwrite');
    const reg = aRegistro(foto);
    if (comoBuffer) reg.mini = comoBuffer.mini;
    tx.objectStore(FOTOS).put(reg);
    if (conOriginal) tx.objectStore(ORIGINALES).put(comoBuffer ? comoBuffer.original : foto.original, foto.id);
    return terminar(tx);
  };

  const guardar = (foto, conOriginal) => usar(async (db) => {
    try { await escribir(db, foto, conOriginal, null); }
    catch (e) {
      if (e && e.name !== 'DataCloneError' && e.name !== 'UnknownError') throw e;
      // Respaldo para los Safari que no guardan Blobs.
      const comoBuffer = { mini: await aBuffer(foto.mini), original: conOriginal ? await aBuffer(foto.original) : null };
      await escribir(db, foto, conOriginal, comoBuffer);
    }
    return true;
  }, false);

  return {
    // true si las fotos se guardan en el teléfono.
    disponible: () => lista.then(Boolean),

    // Todas las fotos guardadas, la más nueva primero. Las que quedaron sin
    // original (se cortó a mitad de camino) se borran.
    cargar: () => usar(async (db) => {
      const tx = db.transaction([FOTOS, ORIGINALES], 'readonly');
      const [regs, claves, originales] = await Promise.all([
        pedido(tx.objectStore(FOTOS).getAll()),
        pedido(tx.objectStore(ORIGINALES).getAllKeys()),
        pedido(tx.objectStore(ORIGINALES).getAll()),
      ]);
      const porId = new Map(claves.map((k, i) => [k, originales[i]]));
      const fotos = [], huerfanas = [];
      for (const r of regs) {
        const original = aBlob(porId.get(r.id));
        if (!original || !r.info) { huerfanas.push(r.id); continue; }
        fotos.push(deRegistro({ ...r, mini: aBlob(r.mini) }, original));
      }
      if (huerfanas.length) {
        const tb = db.transaction([FOTOS, ORIGINALES], 'readwrite');
        for (const id of huerfanas) { tb.objectStore(FOTOS).delete(id); tb.objectStore(ORIGINALES).delete(id); }
      }
      return ordenar(fotos);
    }, []),

    // Una foto recién sacada: el original y la receta.
    agregar: (foto) => guardar(foto, true),
    // Después de un retoque o de guardarla en Fotos: solo la receta y la miniatura.
    actualizar: (foto) => guardar(foto, false),

    borrar: (id) => usar(async (db) => {
      const tx = db.transaction([FOTOS, ORIGINALES], 'readwrite');
      tx.objectStore(FOTOS).delete(id);
      tx.objectStore(ORIGINALES).delete(id);
      await terminar(tx);
      return true;
    }, false),
  };
}

// Pide que el navegador no borre la galería cuando falta lugar (iOS 15.2+).
export async function pedirPersistencia(storage = globalThis.navigator && navigator.storage) {
  try {
    if (!storage || !storage.persist) return false;
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch { return false; }
}
