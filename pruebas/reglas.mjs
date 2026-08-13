import os from 'node:os';
import { fileURLToPath } from 'node:url';
// Prueba las reglas de Firestore con la API de simulacion de Firebase.
// No escribe ni un solo dato: solo evalua las reglas ante peticiones simuladas.
import fs from 'node:fs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const PROYECTO = 'ayudas-colombia';
const ADMIN = 'santiagoclavijo31@gmail.com';
const ADMIN2 = 'lauresstrepo1717@gmail.com';
const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(40);

let ok = 0, fallos = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  \u2713 ' + n)) : (fallos++, console.log('  \u2717 ' + n + (d ? '  -> ' + d : '')));

async function token() {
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



const CASOS = [];
function caso(nombre, espera, { correo, metodo, ruta, datos }) {
  CASOS.push({
    nombre, espera,
    test: {
      expectation: espera,
      request: {
        auth: correo ? { uid: 'uid-' + correo, token: { email: correo, email_verified: false } } : null,
        method: metodo,
        path: '/databases/(default)/documents' + ruta,
        time: '2026-08-13T12:00:00Z',
        ...(datos ? { resource: { data: datos } } : {})
      },
      pathEncoding: 'PLAIN'
    }
  });
}

const DON_OK = {
  fecha: '2026-08-13', donante: 'Ana', monto: 250000, moneda: 'COP',
  equivalenteCOP: null, comprobante: IMG, estado: 'pendiente',
  origen: 'admin', reporteId: null, creado: new Date('2026-08-13'),
  verificadoEn: null, actualizado: new Date('2026-08-13')
};
const REP_OK = {
  fecha: '2026-08-13', nombre: 'Zoe', monto: 70000, moneda: 'COP',
  comprobante: IMG, mensaje: 'desde Bancolombia', estado: 'pendiente',
  creado: new Date('2026-08-13')
};

/* ---- quien administra ---- */
caso('el administrador puede crear una donacion', 'ALLOW',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: DON_OK });
caso('la segunda administradora (Laura) tambien', 'ALLOW',
  { correo: ADMIN2, metodo: 'create', ruta: '/donaciones/d1', datos: DON_OK });
caso('el administrador con el correo en MAYUSCULAS entra', 'ALLOW',
  { correo: ADMIN.toUpperCase(), metodo: 'create', ruta: '/donaciones/d1', datos: DON_OK });
caso('OTRO usuario autenticado NO puede escribir donaciones', 'DENY',
  { correo: 'intruso@gmail.com', metodo: 'create', ruta: '/donaciones/d1', datos: DON_OK });
caso('sin sesion NO se puede escribir donaciones', 'DENY',
  { correo: null, metodo: 'create', ruta: '/donaciones/d1', datos: DON_OK });
caso('el administrador puede verificar (update)', 'ALLOW',
  { correo: ADMIN, metodo: 'update', ruta: '/donaciones/d1', datos: { ...DON_OK, estado: 'verificada' } });
caso('el administrador puede borrar', 'ALLOW',
  { correo: ADMIN, metodo: 'delete', ruta: '/donaciones/d1' });
caso('otro usuario NO puede borrar', 'DENY',
  { correo: 'intruso@gmail.com', metodo: 'delete', ruta: '/donaciones/d1' });

/* ---- validacion de datos ---- */
caso('rechaza donacion sin el campo estado', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: (({ estado, ...r }) => r)(DON_OK) });
caso('rechaza un estado inventado', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, estado: 'publicada' } });
caso('rechaza monto cero', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, monto: 0 } });
caso('rechaza monto negativo', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, monto: -5 } });
caso('rechaza monto como texto', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, monto: '250000' } });
caso('rechaza fecha con formato invalido', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, fecha: '13/08/2026' } });
caso('rechaza moneda no permitida', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, moneda: 'BTC' } });
caso('rechaza un campo colado de contrabando', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, notaSecreta: 'x' } });
caso('rechaza comprobante que no es una imagen', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, comprobante: '" onerror="alert(1)' } });
caso('acepta donacion sin comprobante', 'ALLOW',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, comprobante: null } });
caso('acepta donacion en dolares con su equivalente', 'ALLOW',
  { correo: ADMIN, metodo: 'create', ruta: '/donaciones/d1', datos: { ...DON_OK, moneda: 'USD', monto: 50, equivalenteCOP: 200000 } });

/* ---- lectura publica ---- */
caso('cualquiera puede LEER las donaciones', 'ALLOW', { correo: null, metodo: 'get', ruta: '/donaciones/d1' });
caso('cualquiera puede LEER los gastos', 'ALLOW', { correo: null, metodo: 'get', ruta: '/gastos/g1' });
caso('cualquiera puede LEER las entregas', 'ALLOW', { correo: null, metodo: 'get', ruta: '/entregas/e1' });
caso('cualquiera puede LEER la configuracion', 'ALLOW', { correo: null, metodo: 'get', ruta: '/config/general' });

/* ---- reportes de donantes ---- */
caso('un donante anonimo puede reportar su donacion', 'ALLOW',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: REP_OK });
caso('un donante puede reportar sin comprobante ni mensaje', 'ALLOW',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: { ...REP_OK, comprobante: null, mensaje: null } });
caso('un donante puede reportar en otra moneda', 'ALLOW',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: { ...REP_OK, moneda: 'OTRA' } });
caso('NADIE puede autoaprobarse un reporte', 'DENY',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: { ...REP_OK, estado: 'aprobado' } });
caso('rechaza reporte con comprobante malicioso', 'DENY',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: { ...REP_OK, comprobante: '<script>alert(1)</script>' } });
caso('rechaza reporte con nombre larguisimo', 'DENY',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: { ...REP_OK, nombre: 'x'.repeat(200) } });
caso('rechaza reporte con mensaje larguisimo', 'DENY',
  { correo: null, metodo: 'create', ruta: '/reportes/r1', datos: { ...REP_OK, mensaje: 'x'.repeat(500) } });
caso('el publico NO puede LEER los reportes', 'DENY', { correo: null, metodo: 'get', ruta: '/reportes/r1' });
caso('otro usuario autenticado NO puede leer los reportes', 'DENY',
  { correo: 'intruso@gmail.com', metodo: 'get', ruta: '/reportes/r1' });
caso('el administrador SI puede leer los reportes', 'ALLOW', { correo: ADMIN, metodo: 'get', ruta: '/reportes/r1' });
caso('el publico NO puede modificar un reporte', 'DENY',
  { correo: null, metodo: 'update', ruta: '/reportes/r1', datos: { ...REP_OK, estado: 'aprobado' } });

/* ---- auditoria: solo agregar ---- */
const AUD = { accion: 'crear-donacion', coleccion: 'donaciones', docId: 'd1', detalle: 'x', usuario: ADMIN, creado: new Date('2026-08-13') };
caso('el administrador puede registrar en el historial', 'ALLOW',
  { correo: ADMIN, metodo: 'create', ruta: '/auditoria/a1', datos: AUD });
caso('NI SIQUIERA el administrador puede editar el historial', 'DENY',
  { correo: ADMIN, metodo: 'update', ruta: '/auditoria/a1', datos: AUD });
caso('NI SIQUIERA el administrador puede borrar el historial', 'DENY',
  { correo: ADMIN, metodo: 'delete', ruta: '/auditoria/a1' });
caso('el publico NO puede leer el historial', 'DENY', { correo: null, metodo: 'get', ruta: '/auditoria/a1' });

/* ---- coleccion inventada ---- */
caso('una coleccion no prevista queda bloqueada', 'DENY',
  { correo: ADMIN, metodo: 'create', ruta: '/loquesea/x', datos: { a: 1 } });
caso('nadie puede leer una coleccion no prevista', 'DENY',
  { correo: null, metodo: 'get', ruta: '/loquesea/x' });

/* ---------------- ejecutar ---------------- */
const acceso = await token();
const contenido = fs.readFileSync(RAIZ + '/firestore.rules', 'utf8');

const r = await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROYECTO}:test`, {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + acceso, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    source: { files: [{ name: 'firestore.rules', content: contenido }] },
    testSuite: { testCases: CASOS.map(c => c.test) }
  })
});
const data = await r.json();
if (!r.ok || data.error) {
  console.log('ERROR de la API:', JSON.stringify(data).slice(0, 1200));
  process.exit(1);
}
if (data.issues && data.issues.length) {
  console.log('PROBLEMAS EN LAS REGLAS:', JSON.stringify(data.issues).slice(0, 1000));
}

console.log('\n== Reglas de Firestore (simulacion oficial de Firebase) ==');
(data.testResults || []).forEach((res, i) => {
  const c = CASOS[i];
  chequear(`${c.nombre}  [espera ${c.espera}]`, res.state === 'SUCCESS',
    'la regla dijo lo contrario' + (res.errorPosition ? ' / error en la regla' : ''));
});

console.log('\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exit(fallos ? 1 : 0);
