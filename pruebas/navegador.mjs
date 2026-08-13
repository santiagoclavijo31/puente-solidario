import os from 'node:os';
// Prueba los flujos en un navegador de verdad (Chrome), contra la base de datos real.
// Lo que cree durante la prueba se borra al final.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8099';
let ok = 0, fallos = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  \u2713 ' + n)) : (fallos++, console.log('  \u2717 ' + n + (d ? '  -> ' + d : '')));
const esperar = ms => new Promise(r => setTimeout(r, ms));

/* ---------- acceso de administrador para comprobar y limpiar ---------- */
async function tokenAdmin() {
  const cfg = JSON.parse(fs.readFileSync(os.homedir() + '/.config/configstore/firebase-tools.json', 'utf8'));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com',
      client_secret: 'j9iVZfS8kkCEFUPaAeJV0sAi',
      refresh_token: cfg.tokens.refresh_token, grant_type: 'refresh_token'
    })
  });
  return (await r.json()).access_token;
}
const FS = 'https://firestore.googleapis.com/v1/projects/ayudas-colombia/databases/(default)/documents';
async function listar(col, tok) {
  const r = await fetch(`${FS}/${col}?pageSize=100`, { headers: { Authorization: 'Bearer ' + tok } });
  return ((await r.json()).documents) || [];
}
async function borrar(nombre, tok) {
  await fetch('https://firestore.googleapis.com/v1/' + nombre, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } });
}

/* ---------- control de Chrome por CDP ---------- */
let ws, id = 0, pendientes = new Map();
function enviar(method, params = {}) {
  return new Promise((res, rej) => {
    const i = ++id;
    pendientes.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pendientes.has(i)) { pendientes.delete(i); rej(new Error('sin respuesta: ' + method)); } }, 30000);
  });
}
async function evaluar(expr) {
  const r = await enviar('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'error en la pagina');
  return r.result.value;
}
async function ir(url) {
  await enviar('Page.navigate', { url });
  await esperar(2500);
}

const perfil = process.cwd() + '/perfil-cdp';
fs.rmSync(perfil, { recursive: true, force: true });
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--remote-debugging-port=9333',
  '--user-data-dir=' + perfil, '--window-size=1280,1000', 'about:blank'
], { stdio: 'ignore' });

await esperar(3500);
const targets = await (await fetch('http://localhost:9333/json')).json();
const page = targets.find(t => t.type === 'page');
ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pendientes.has(m.id)) {
    const p = pendientes.get(m.id); pendientes.delete(m.id);
    m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
  }
});
await enviar('Page.enable');
await enviar('Runtime.enable');

const tok = await tokenAdmin();
const creados = [];

try {
  /* ================= PÁGINA PÚBLICA ================= */
  console.log('\n== Pagina publica (navegador real + Firebase real) ==');
  await ir(BASE + '/index.html');

  chequear('carga sin errores de JavaScript',
    await evaluar('!!window.__data'), 'la pagina no termino de renderizar');
  chequear('conecta con Firestore de verdad (no modo demostracion)',
    await evaluar("getComputedStyle(document.getElementById('demoBanner')).display === 'none'"));
  chequear('el logo de la cabecera carga',
    await evaluar("(()=>{const i=document.querySelector('.brand img');return i.complete && i.naturalWidth>0})()"));
  chequear('la franja ilustrada carga',
    await evaluar("(()=>{const i=document.querySelector('.franja-banner img');return i.complete && i.naturalWidth>0})()"));
  // Las imagenes de mas abajo tienen carga diferida: hay que recorrer la pagina
  // para que el navegador las pida. De paso se comprueba que la carga diferida funciona.
  const antesDeBajar = await evaluar("[...document.images].filter(i=>i.complete&&i.naturalWidth>0).length");
  for (let y = 0; y < 8; y++) { await evaluar(`scrollTo(0, ${y} * innerHeight)`); await esperar(500); }
  await evaluar('scrollTo(0, document.body.scrollHeight)');
  await esperar(2500);
  const despuesDeBajar = await evaluar("[...document.images].filter(i=>i.complete&&i.naturalWidth>0).length");
  chequear('la carga diferida funciona (no se baja todo de golpe)', despuesDeBajar > antesDeBajar,
    `antes ${antesDeBajar}, despues ${despuesDeBajar}`);

  // (se ignora el visor de comprobantes, que esta vacio hasta que se abre uno)
  const rotas = "[...document.images].filter(i=>i.getAttribute('src') && (!i.complete||i.naturalWidth===0))";
  chequear('no hay ninguna imagen rota',
    await evaluar(rotas + '.length === 0'),
    await evaluar(rotas + ".map(i=>i.getAttribute('src')).join(', ')"));
  chequear('el visor de comprobantes arranca vacio (no pide nada de mas)',
    await evaluar("!document.getElementById('lightboxImg').getAttribute('src')"));
  chequear('el pie muestra el sello Unidos por Pereira',
    await evaluar("(()=>{const i=document.querySelector('footer .lockup');return i.complete && i.naturalWidth>0})()"));

  /* --- validacion del formulario --- */
  await evaluar("document.getElementById('repMonto').value='0';document.getElementById('formReporte').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}))");
  await esperar(400);
  chequear('rechaza enviar un monto de cero',
    /mayor que cero/.test(await evaluar("document.getElementById('repMsg').textContent")));

  /* --- envio real de un reporte de donante --- */
  const marca = 'PRUEBA AUTOMATICA ' + Date.now();
  await evaluar(`
    document.getElementById('repNombre').value = ${JSON.stringify(marca)};
    document.getElementById('repMonto').value = '12345';
    document.getElementById('repMoneda').value = 'COP';
    document.getElementById('repMensaje').value = 'Prueba del flujo completo. Borrar.';
    document.getElementById('formReporte').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await esperar(4000);
  const msg = await evaluar("document.getElementById('repMsg').textContent");
  chequear('un donante puede enviar su reporte', /Mil gracias/.test(msg), msg);
  chequear('se le explica que queda en verificacion', /verificaci[oó]n/i.test(msg));
  chequear('el formulario se limpia despues de enviar',
    await evaluar("document.getElementById('repMonto').value === ''"));

  const reportes = await listar('reportes', tok);
  const mio = reportes.find(d => d.fields?.nombre?.stringValue === marca);
  chequear('el reporte llego de verdad a la base de datos', !!mio);
  if (mio) {
    creados.push(mio.name);
    chequear('llego con estado pendiente', mio.fields.estado.stringValue === 'pendiente');
    chequear('llego con el monto correcto', Number(mio.fields.monto.doubleValue || mio.fields.monto.integerValue) === 12345);
    chequear('llego con el mensaje del donante', /Borrar/.test(mio.fields.mensaje.stringValue));
  }

  /* --- lo pendiente NO se publica --- */
  await ir(BASE + '/index.html');
  chequear('el reporte pendiente NO aparece en la pagina publica',
    !(await evaluar('document.body.innerText')).includes(marca));
  chequear('el reporte pendiente NO suma al recaudo',
    (await evaluar("document.getElementById('statRecaudado').textContent")).replace(/\D/g, '') === '0');

  /* ================= PANEL DE ADMINISTRACION ================= */
  console.log('\n== Panel de administracion ==');
  await ir(BASE + '/admin.html');
  await esperar(3000);
  chequear('pide iniciar sesion',
    await evaluar("!document.getElementById('vistaLogin').classList.contains('oculto')"));
  chequear('el panel esta oculto sin sesion',
    await evaluar("document.getElementById('vistaApp').classList.contains('oculto')"));
  chequear('ya no se queda en blanco cargando',
    await evaluar("document.getElementById('vistaCargando').classList.contains('oculto')"));
  chequear('no filtra ningun dato sin sesion',
    await evaluar("document.getElementById('listaDon').innerHTML.trim() === ''"));
  chequear('el logo del acceso carga',
    await evaluar("(()=>{const i=document.querySelector('#vistaLogin img');return i.complete && i.naturalWidth>0})()"));

  /* --- contraseña incorrecta --- */
  await evaluar(`
    document.getElementById('loginEmail').value='santiagoclavijo31@gmail.com';
    document.getElementById('loginPass').value='contrasena-que-no-es-1234';
    document.getElementById('formLogin').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await esperar(4000);
  const err = await evaluar("document.getElementById('loginError').textContent");
  chequear('rechaza una contrasena incorrecta', !!err, 'no mostro ningun error');
  chequear('el error se explica en espanol claro', /incorrect|no existe|intentos/i.test(err), err);
  chequear('no entra al panel con contrasena mala',
    await evaluar("document.getElementById('vistaApp').classList.contains('oculto')"));

  /* --- un usuario autenticado que NO es admin no puede usar la IA --- */
  console.log('\n== Funciones de IA en produccion ==');
  for (const ruta of ['/api/analizar-comprobante', '/api/contabilidad']) {
    const r = await fetch('https://puente-solidario.netlify.app' + ruta, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'x'.repeat(60), imagen: 'data:image/jpeg;base64,' + 'A'.repeat(40), resumen: { a: 1 } })
    });
    const j = await r.json();
    chequear(`${ruta} rechaza a quien no es administrador`, r.status === 401 && /permiso/i.test(j.error), JSON.stringify(j).slice(0, 90));
  }

} finally {
  /* ---------- limpieza: no dejar rastro en la base real ---------- */
  console.log('\n== Limpieza ==');
  for (const n of creados) await borrar(n, tok);
  const quedan = await listar('reportes', tok);
  chequear('la base queda como estaba (sin datos de prueba)',
    !quedan.some(d => /PRUEBA AUTOMATICA/.test(d.fields?.nombre?.stringValue || '')),
    quedan.length + ' reportes restantes');
  for (const c of ['donaciones', 'gastos', 'entregas', 'reportes']) {
    const n = (await listar(c, tok)).length;
    console.log(`     ${c}: ${n} documento(s)`);
  }
  try { ws.close(); } catch {}
  chrome.kill();
}

console.log('\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exit(fallos ? 1 : 0);
