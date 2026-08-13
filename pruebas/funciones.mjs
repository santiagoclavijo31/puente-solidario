// Pruebas de las funciones de Netlify que NO necesitan una sesión válida:
// método, datos que faltan, tamaños, configuración y rechazo de tokens falsos.
//
// Todo lo que requiere una sesión de administrador está en sesion.mjs, que
// usa un token de Firebase de verdad.
import { pathToFileURL, fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
let fallos = 0, ok = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  ✓ ' + n)) : (fallos++, console.log('  ✗ ' + n + (d ? '  → ' + d : '')));

const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(40);
process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';

const analizar = (await import(pathToFileURL(RAIZ + 'netlify/functions/analizar-comprobante.mjs'))).default;
const contable = (await import(pathToFileURL(RAIZ + 'netlify/functions/contabilidad.mjs'))).default;

const pedir = (cuerpo, metodo = 'POST') =>
  metodo === 'POST'
    ? new Request('https://x/api/y', { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'application/json' } })
    : new Request('https://x/api/y', { method: metodo });
const leer = async r => ({ status: r.status, body: await r.json() });

// Ninguna de estas peticiones debe llegar nunca a la API de Claude.
let llamoAClaude = false;
const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, op) => {
  if (String(url).includes('anthropic')) { llamoAClaude = true; throw new Error('no deberia llamar a Claude'); }
  return fetchReal(url, op);
};

console.log('\n== Peticiones mal formadas ==');
{
  let r = await leer(await analizar(pedir({}, 'GET')));
  chequear('analizar-comprobante rechaza GET', r.status === 405);
  r = await leer(await contable(pedir({}, 'GET')));
  chequear('contabilidad rechaza GET', r.status === 405);

  r = await leer(await analizar(pedir({ imagen: IMG })));
  chequear('analizar-comprobante exige sesión', r.status === 400 && /sesión|datos/i.test(r.body.error));
  r = await leer(await contable(pedir({ resumen: { a: 1 } })));
  chequear('contabilidad exige sesión', r.status === 400 && /sesión|datos/i.test(r.body.error));

  r = await leer(await analizar(pedir({ idToken: 'x'.repeat(40) })));
  chequear('analizar-comprobante exige la imagen', r.status === 400);

  r = await leer(await analizar(pedir({ imagen: 'data:image/jpeg;base64,' + 'A'.repeat(2_000_000), idToken: 'x'.repeat(40) })));
  chequear('rechaza imágenes gigantes antes de mirar nada más', r.status === 413);
}

console.log('\n== Tokens que no valen ==');
{
  const basura = ['x'.repeat(40), 'a.b.c', 'no-es-un-token', '...', 'x'];
  let todosRechazados = true;
  for (const t of basura) {
    const r = await leer(await analizar(pedir({ imagen: IMG, idToken: t })));
    if (r.status !== 401) todosRechazados = false;
    const r2 = await leer(await contable(pedir({ resumen: { a: 1 }, idToken: t })));
    if (r2.status !== 401) todosRechazados = false;
  }
  chequear('ambas funciones rechazan cualquier token inventado', todosRechazados);
  chequear('nunca se llamó a la API de Claude sin sesión válida', !llamoAClaude);
}

console.log('\n== Configuración ==');
{
  const guardada = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  let r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40) })));
  chequear('avisa si falta ANTHROPIC_API_KEY en Netlify', r.status === 500 && /ANTHROPIC_API_KEY/.test(r.body.error));
  r = await leer(await contable(pedir({ resumen: { a: 1 }, idToken: 'x'.repeat(40) })));
  chequear('la auditoría también avisa si falta la clave', r.status === 500 && /ANTHROPIC_API_KEY/.test(r.body.error));
  process.env.ANTHROPIC_API_KEY = guardada;
}

globalThis.fetch = fetchReal;
console.log('\n────────────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exitCode = fallos ? 1 : 0;   // salida limpia: forzar exit puede abortar Node en Windows
