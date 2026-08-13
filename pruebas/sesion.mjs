// Comprueba la verificación de sesión de las funciones de Netlify.
//
// Usa un token de Firebase DE VERDAD: crea una cuenta temporal, obtiene su
// sesión, comprueba que la firma se valida bien, y la borra al terminar.
// Es la prueba de que quitar la clave web del servidor no rompió nada.
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const CLAVE_WEB = JSON.parse(
  '"' + /apiKey:\s*"([^"]+)"/.exec(fs.readFileSync(RAIZ + 'firebase-config.js', 'utf8'))[1] + '"'
);
let ok = 0, fallos = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  ✓ ' + n)) : (fallos++, console.log('  ✗ ' + n + (d ? '  -> ' + d : '')));

const fetchReal = globalThis.fetch;
process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';

const analizar = (await import(pathToFileURL(RAIZ + 'netlify/functions/analizar-comprobante.mjs'))).default;
const contable = (await import(pathToFileURL(RAIZ + 'netlify/functions/contabilidad.mjs'))).default;

const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(40);
const pedir = c => new Request('https://x/api/y', {
  method: 'POST', body: JSON.stringify(c), headers: { 'Content-Type': 'application/json' }
});
const leer = async r => ({ status: r.status, body: await r.json() });

// Deja pasar la descarga de claves públicas de Google; simula solo a Anthropic.
function simularAnthropic(respuesta) {
  globalThis.fetch = async (url, op) => {
    if (String(url).includes('anthropic')) {
      return { ok: true, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(respuesta) }] }) };
    }
    return fetchReal(url, op);
  };
}

/* ---------- cuenta temporal para tener un token real ---------- */
const correo = 'prueba-sesion-' + Date.now() + '@ejemplo.com';
const alta = await (await fetchReal(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${CLAVE_WEB}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: correo, password: 'Prueba' + Math.floor(Math.random() * 1e9) + '!', returnSecureToken: true })
})).json();

if (!alta.idToken) {
  console.log('\n  (no se pudo crear la cuenta temporal: ' + JSON.stringify(alta).slice(0, 160) + ')');
  console.log('  Si el registro público está desactivado, esto es lo esperado y esta prueba se salta.');
  process.exit(0);
}
const TOKEN = alta.idToken;
const borrarCuenta = () => fetchReal(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${CLAVE_WEB}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: TOKEN })
});

try {
  console.log('\n== Sesión válida de un administrador (token real de Firebase) ==');
  process.env.ADMIN_EMAILS = correo;          // se hace pasar por admin a la cuenta temporal
  simularAnthropic({ tipo: 'donacion', monto: 250000, moneda: 'COP', fecha: '2026-08-12', confianza: 0.9 });

  let r = await leer(await analizar(pedir({ imagen: IMG, contexto: 'donacion', idToken: TOKEN })));
  chequear('acepta una sesión real y firmada de Google', r.status === 200 && r.body.ok, JSON.stringify(r.body).slice(0, 160));
  chequear('devuelve los datos leídos por la IA', r.body.resultado && r.body.resultado.monto === 250000);

  simularAnthropic({ estado: 'ok', resumen: 'Todo en orden por ahora.', hallazgos: [] });
  r = await leer(await contable(pedir({ resumen: { totales: { saldoCOP: 1 } }, idToken: TOKEN })));
  chequear('la auditoría contable también acepta la sesión', r.status === 200 && r.body.ok, JSON.stringify(r.body).slice(0, 160));

  console.log('\n== La respuesta de la IA se sanea antes de usarla ==');
  simularAnthropic({
    tipo: 'donacion', fecha: '13/08/2026', monto: '$250.000', moneda: 'BITCOIN',
    donante: 'Ana', descripcion: 'x'.repeat(500), categoria: 'InventadaXYZ',
    confianza: 5, notas: null
  });
  r = await leer(await analizar(pedir({ imagen: IMG, contexto: 'donacion', idToken: TOKEN })));
  chequear('descarta una fecha con formato inválido', r.body.resultado.fecha === null, String(r.body.resultado.fecha));
  chequear('lee "$250.000" como 250000, no como 250', r.body.resultado.monto === 250000, String(r.body.resultado.monto));
  chequear('descarta una moneda inventada', r.body.resultado.moneda === null);
  chequear('descarta una categoría inventada', r.body.resultado.categoria === null);
  chequear('descarta una confianza fuera de rango', r.body.resultado.confianza === null);
  chequear('recorta descripciones larguísimas', r.body.resultado.descripcion.length <= 120);

  console.log('\n== Errores de la API de Claude, explicados en español ==');
  const fallar = estado => {
    globalThis.fetch = async (url, op) => String(url).includes('anthropic')
      ? { ok: false, status: estado, text: async () => (estado === 400 ? 'credit balance too low' : 'detalle') }
      : fetchReal(url, op);
  };
  fallar(429);
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: TOKEN })));
  chequear('explica el límite de peticiones', r.status === 502 && /límite/.test(r.body.error), r.body.error);
  fallar(401);
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: TOKEN })));
  chequear('explica que la clave de Anthropic no sirve', /ANTHROPIC_API_KEY/.test(r.body.error));
  fallar(400);
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: TOKEN })));
  chequear('explica que la cuenta se quedó sin saldo', /saldo/i.test(r.body.error), r.body.error);

  console.log('\n== La auditoría contable ==');
  simularAnthropic({
    estado: 'inventado', resumen: 'Faltan comprobantes.',
    hallazgos: [{ nivel: 'altísima', titulo: 'T', detalle: 'D', accion: 'A' },
                ...Array(20).fill({ nivel: 'baja', titulo: 't', detalle: 'd', accion: 'a' })],
    recomendaciones: ['a', 'b', 'c', 'd', 'e', 'f'], mensajePublico: 'hola'
  });
  let llamada = null;
  const conEspia = globalThis.fetch;
  globalThis.fetch = async (url, op) => { if (String(url).includes('anthropic')) llamada = op.body; return conEspia(url, op); };
  r = await leer(await contable(pedir({ resumen: { totales: { saldoCOP: -1 } }, idToken: TOKEN })));
  chequear('normaliza un estado inventado', r.body.informe.estado === 'atencion');
  chequear('normaliza un nivel inventado', r.body.informe.hallazgos[0].nivel === 'media');
  chequear('limita a 6 hallazgos', r.body.informe.hallazgos.length === 6);
  chequear('limita a 4 recomendaciones', r.body.informe.recomendaciones.length === 4);
  chequear('el prompt le prohíbe recalcular los totales', /NO los recalcules/.test(llamada));

  r = await leer(await contable(pedir({ resumen: { foto: IMG }, idToken: TOKEN })));
  chequear('se niega a enviar imágenes al auditor', r.status === 400 && /imágenes/.test(r.body.error));
  r = await leer(await contable(pedir({ resumen: { x: 'y'.repeat(300000) }, idToken: TOKEN })));
  chequear('rechaza un libro demasiado grande', r.status === 413);

  console.log('\n== Sesión válida pero de alguien que NO es administrador ==');
  process.env.ADMIN_EMAILS = 'otra-persona@ejemplo.com';
  r = await leer(await analizar(pedir({ imagen: IMG, contexto: 'donacion', idToken: TOKEN })));
  chequear('rechaza a quien no está en la lista', r.status === 401);

  console.log('\n== Tokens manipulados o inválidos ==');
  process.env.ADMIN_EMAILS = correo;
  const partes = TOKEN.split('.');

  const firmaCambiada = partes[0] + '.' + partes[1] + '.' + (partes[2].slice(0, -4) + (partes[2].endsWith('AAAA') ? 'BBBB' : 'AAAA'));
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: firmaCambiada })));
  chequear('rechaza un token con la firma alterada', r.status === 401);

  // mismo contenido pero declarándose de otro proyecto: la firma deja de valer
  const cuerpo = JSON.parse(Buffer.from(partes[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
  const otroProyecto = partes[0] + '.' +
    Buffer.from(JSON.stringify({ ...cuerpo, aud: 'otro-proyecto' })).toString('base64url') + '.' + partes[2];
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: otroProyecto })));
  chequear('rechaza un token de otro proyecto', r.status === 401);

  const caducado = partes[0] + '.' +
    Buffer.from(JSON.stringify({ ...cuerpo, exp: Math.floor(Date.now() / 1000) - 60 })).toString('base64url') + '.' + partes[2];
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: caducado })));
  chequear('rechaza un token caducado', r.status === 401);

  const correoInyectado = partes[0] + '.' +
    Buffer.from(JSON.stringify({ ...cuerpo, email: correo })).toString('base64url') + '.' +
    'firma-inventada';
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: correoInyectado })));
  chequear('rechaza un token fabricado a mano con el correo del admin', r.status === 401);

  for (const basura of ['', 'abc', 'a.b.c', 'x'.repeat(9000), TOKEN.replace(/\./g, '')]) {
    r = await leer(await analizar(pedir({ imagen: IMG, idToken: basura || 'x' })));
    if (r.status === 200) { chequear('rechaza basura como token', false, JSON.stringify(basura).slice(0, 30)); break; }
  }
  chequear('rechaza cualquier cosa que no sea un token', true);

  console.log('\n== Ya no hace falta la clave web en el servidor ==');
  for (const f of ['analizar-comprobante.mjs', 'contabilidad.mjs']) {
    const src = fs.readFileSync(RAIZ + 'netlify/functions/' + f, 'utf8');
    chequear(`${f} no contiene ninguna clave AIza...`, !/AIza[A-Za-z0-9_-]{30,}/.test(src));
    chequear(`${f} verifica la firma con las claves públicas de Google`, src.includes('X509Certificate') && src.includes('securetoken@system'));
  }
} finally {
  globalThis.fetch = fetchReal;
  await borrarCuenta();
  console.log('\n  (cuenta temporal eliminada)');
}

console.log('\n────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exitCode = fallos ? 1 : 0;   // salida limpia: forzar exit puede abortar Node en Windows
