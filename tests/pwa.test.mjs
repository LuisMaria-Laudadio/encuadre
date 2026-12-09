// La PWA: manifiesto, íconos y la lista de archivos que guarda el service worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const sw = readFileSync(raiz + 'sw.js', 'utf8');
const lista = (nombre) => [...sw.match(new RegExp(`const ${nombre} = \\[([\\s\\S]*?)\\];`))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('el service worker guarda todos los archivos de la app, y existen', () => {
  const app = lista('ARCHIVOS_APP');
  for (const f of app) if (f !== './') assert.ok(existsSync(raiz + f), `falta ${f}`);
  for (const js of readdirSync(raiz + 'js')) assert.ok(app.includes('js/' + js), `sw.js no guarda js/${js}: sin internet fallaría`);
});

test('el manifiesto es válido y sus íconos existen', () => {
  const m = JSON.parse(readFileSync(raiz + 'manifest.webmanifest', 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.ok(m.start_url && m.name && m.short_name);
  assert.ok(m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(existsSync(raiz + i.src), `falta ${i.src}`);
});

test('los modelos que guarda el service worker son los que arma preparar_vendor.sh', () => {
  const script = readFileSync(raiz + 'preparar_vendor.sh', 'utf8');
  for (const f of lista('ARCHIVOS_MODELOS')) assert.ok(script.includes(f.split('/').pop()), `preparar_vendor.sh no arma ${f}`);
});
