import { fileURLToPath } from 'node:url';
// Pruebas de las funciones Netlify (con fetch simulado)
import { pathToFileURL } from 'node:url';
let fallos = 0, ok = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  ✓ ' + n)) : (fallos++, console.log('  ✗ ' + n + (d ? '  → ' + d : '')));

const RAIZ = fileURLToPath(new URL('../netlify/functions/', import.meta.url));
const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(40);

process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
const analizar = (await import(pathToFileURL(RAIZ + 'analizar-comprobante.mjs'))).default;
const contable = (await import(pathToFileURL(RAIZ + 'contabilidad.mjs'))).default;

let llamadas = [];
function simularFetch({ correo = null, respuestaIA = null, errorIA = null }) {
  llamadas = [];
  globalThis.fetch = async (url, opciones) => {
    llamadas.push({ url: String(url), opciones });
    if (String(url).includes('identitytoolkit')) {
      return { ok: !!correo, json: async () => (correo ? { users: [{ email: correo }] } : {}) };
    }
    if (errorIA) return { ok: false, status: errorIA, text: async () => 'detalle' };
    return {
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: JSON.stringify(respuestaIA) }] })
    };
  };
}
const pedir = (cuerpo, metodo = 'POST') =>
  metodo === 'POST'
    ? new Request('https://x/api/y', { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'application/json' } })
    : new Request('https://x/api/y', { method: metodo });
const leer = async r => ({ status: r.status, body: await r.json() });

console.log('\n== /api/analizar-comprobante ==');
{
  simularFetch({ correo: 'santiagoclavijo31@gmail.com', respuestaIA: {} });
  let r = await leer(await analizar(pedir({}, 'GET')));
  chequear('rechaza método GET', r.status === 405);

  r = await leer(await analizar(pedir({ imagen: IMG })));
  chequear('exige sesión', r.status === 400 && /sesión|datos/i.test(r.body.error));

  // ---- el control de acceso crítico ----
  simularFetch({ correo: 'cualquiera@gmail.com' });
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40), contexto: 'donacion' })));
  chequear('BLOQUEA a un usuario autenticado que NO es el administrador', r.status === 401, JSON.stringify(r.body));
  chequear('no llegó a llamar a la API de Claude', !llamadas.some(l => l.url.includes('anthropic')));

  simularFetch({ correo: null });
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40) })));
  chequear('bloquea un token inválido', r.status === 401);

  simularFetch({ correo: 'SANTIAGOCLAVIJO31@GMAIL.COM' });
  r = await leer(await analizar(pedir({ imagen: 'no-soy-una-imagen', idToken: 'x'.repeat(40) })));
  chequear('acepta el correo admin en mayúsculas y rechaza la imagen falsa', r.status === 400 && /Formato de imagen/.test(r.body.error));

  simularFetch({ correo: 'lauresstrepo1717@gmail.com' });
  r = await leer(await analizar(pedir({ imagen: 'no-soy-una-imagen', idToken: 'x'.repeat(40) })));
  chequear('el segundo administrador (Laura) también entra', r.status === 400 && /Formato de imagen/.test(r.body.error));

  simularFetch({ correo: 'santiagoclavijo31@gmail.com' });
  r = await leer(await analizar(pedir({ imagen: 'data:image/jpeg;base64,' + 'A'.repeat(2_000_000), idToken: 'x'.repeat(40) })));
  chequear('rechaza imágenes gigantes', r.status === 413);

  // ---- saneado de la respuesta de la IA ----
  simularFetch({
    correo: 'santiagoclavijo31@gmail.com',
    respuestaIA: {
      tipo: 'donacion', fecha: '13/08/2026', monto: '$250.000', moneda: 'BITCOIN',
      donante: 'Ana', descripcion: 'x'.repeat(500), categoria: 'InventadaXYZ',
      confianza: 5, notas: null
    }
  });
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40), contexto: 'donacion' })));
  chequear('deja pasar al administrador', r.status === 200 && r.body.ok);
  chequear('descarta una fecha con formato inválido', r.body.resultado.fecha === null, String(r.body.resultado.fecha));
  chequear('convierte "$250.000" en número', r.body.resultado.monto === 250000, String(r.body.resultado.monto));
  chequear('descarta una moneda inventada', r.body.resultado.moneda === null);
  chequear('descarta una categoría inventada', r.body.resultado.categoria === null);
  chequear('descarta una confianza fuera de rango', r.body.resultado.confianza === null);
  chequear('recorta la descripción', r.body.resultado.descripcion.length <= 120);

  simularFetch({ correo: 'santiagoclavijo31@gmail.com', respuestaIA: null, errorIA: 429 });
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40) })));
  chequear('explica en español el límite de peticiones', r.status === 502 && /límite/.test(r.body.error));

  simularFetch({ correo: 'santiagoclavijo31@gmail.com', respuestaIA: null, errorIA: 401 });
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40) })));
  chequear('explica que la clave de Anthropic no sirve', /ANTHROPIC_API_KEY/.test(r.body.error));

  // sin clave configurada
  const guardada = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  r = await leer(await analizar(pedir({ imagen: IMG, idToken: 'x'.repeat(40) })));
  chequear('avisa si falta ANTHROPIC_API_KEY en Netlify', r.status === 500 && /ANTHROPIC_API_KEY/.test(r.body.error));
  process.env.ANTHROPIC_API_KEY = guardada;
}

console.log('\n== /api/contabilidad ==');
{
  const resumen = { totales: { recibidoEnCOP: 300000, gastadoCOP: 100000, saldoCOP: 200000 } };

  simularFetch({ correo: 'otro@gmail.com' });
  let r = await leer(await contable(pedir({ idToken: 'x'.repeat(40), resumen })));
  chequear('BLOQUEA a quien no es el administrador', r.status === 401);

  simularFetch({ correo: 'lauresstrepo1717@gmail.com', respuestaIA: { estado: 'ok', resumen: 'Bien', hallazgos: [] } });
  r = await leer(await contable(pedir({ idToken: 'x'.repeat(40), resumen })));
  chequear('el segundo administrador (Laura) SÍ puede auditar', r.status === 200 && r.body.ok);

  simularFetch({ correo: 'santiagoclavijo31@gmail.com' });
  r = await leer(await contable(pedir({ idToken: 'x'.repeat(40), resumen: { foto: IMG } })));
  chequear('se niega a enviar imágenes a la IA', r.status === 400 && /imágenes/.test(r.body.error));

  simularFetch({
    correo: 'santiagoclavijo31@gmail.com',
    respuestaIA: {
      estado: 'inventado',
      resumen: 'Todo bien',
      hallazgos: [{ nivel: 'altísima', titulo: 'T', detalle: 'D', accion: 'A' }, ...Array(20).fill({ nivel: 'baja', titulo: 't', detalle: 'd', accion: 'a' })],
      recomendaciones: ['a', 'b', 'c', 'd', 'e', 'f'],
      mensajePublico: 'hola'
    }
  });
  r = await leer(await contable(pedir({ idToken: 'x'.repeat(40), resumen })));
  chequear('el administrador sí puede auditar', r.status === 200 && r.body.ok);
  chequear('normaliza un estado inventado', r.body.informe.estado === 'atencion');
  chequear('normaliza un nivel inventado', r.body.informe.hallazgos[0].nivel === 'media');
  chequear('limita a 6 hallazgos', r.body.informe.hallazgos.length === 6);
  chequear('limita a 4 recomendaciones', r.body.informe.recomendaciones.length === 4);
  chequear('el prompt le prohíbe recalcular los totales',
    llamadas.some(l => l.url.includes('anthropic') && /NO los recalcules/.test(l.opciones.body)));
}

console.log('\n────────────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exit(fallos ? 1 : 0);
