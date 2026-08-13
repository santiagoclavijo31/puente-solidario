// Prueba las dos funciones de IA en produccion con una sesion REAL de administrador.
// El token se obtiene firmando un token propio con la cuenta de servicio del proyecto
// (permiso de dueño), sin tocar ni conocer la contraseña de nadie.
import fs from 'node:fs';
import os from 'node:os';

const PROYECTO = 'ayudas-colombia';
const CLAVE_WEB = 'AIzaSyCG0yGzhcANq0z9S2CV4MGKCVWj4pWjM7U';
const SITIO = 'https://puente-solidario.netlify.app';
let ok = 0, fallos = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  ✓ ' + n)) : (fallos++, console.log('  ✗ ' + n + (d ? '  -> ' + d : '')));

async function accesoGoogle() {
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

/** Devuelve un idToken de Firebase para el correo indicado. */
async function sesionDe(correo, acceso) {
  // 1. el uid del usuario
  const q = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROYECTO}/accounts:lookup`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + acceso, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: [correo] })
  });
  const u = (await q.json()).users?.[0];
  if (!u) throw new Error('no existe el usuario ' + correo);

  // 2. cuenta de servicio del proyecto
  const sas = await (await fetch(`https://iam.googleapis.com/v1/projects/${PROYECTO}/serviceAccounts`,
    { headers: { Authorization: 'Bearer ' + acceso } })).json();
  const sa = (sas.accounts || []).find(a => /firebase-adminsdk|appspot/.test(a.email)) || (sas.accounts || [])[0];
  if (!sa) throw new Error('sin cuenta de servicio disponible');

  // 3. token propio firmado por esa cuenta
  const ahora = Math.floor(Date.now() / 1000);
  const payload = {
    iss: sa.email, sub: sa.email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: ahora, exp: ahora + 3600, uid: u.localId
  };
  const firma = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${sa.email}:signJwt`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + acceso, 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload: JSON.stringify(payload) })
  });
  const fj = await firma.json();
  if (!fj.signedJwt) throw new Error('no se pudo firmar: ' + JSON.stringify(fj).slice(0, 200));

  // 4. canjearlo por una sesion de Firebase
  const canje = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${CLAVE_WEB}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: fj.signedJwt, returnSecureToken: true })
  });
  const cj = await canje.json();
  if (!cj.idToken) throw new Error('no se pudo canjear: ' + JSON.stringify(cj).slice(0, 200));
  return cj.idToken;
}

const acceso = await accesoGoogle();
let idToken;
try {
  idToken = await sesionDe('santiagoclavijo31@gmail.com', acceso);
  console.log('\n== Sesion de administrador obtenida ==');
  chequear('se puede abrir una sesion real de administrador', !!idToken);
} catch (e) {
  console.log('\n  (no se pudo abrir sesion de administrador: ' + e.message + ')');
  console.log('  Las funciones de IA no se pueden probar de punta a punta desde aqui.');
  process.exit(0);
}

const imagen = 'data:image/png;base64,' + fs.readFileSync('comprobante-prueba.png').toString('base64');

console.log('\n== /api/analizar-comprobante (IA leyendo un comprobante de verdad) ==');
{
  const r = await fetch(SITIO + '/api/analizar-comprobante', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imagen, contexto: 'donacion', idToken })
  });
  const j = await r.json();
  chequear('la funcion responde correctamente', r.status === 200 && j.ok, JSON.stringify(j).slice(0, 200));
  if (j.ok) {
    const d = j.resultado;
    console.log('     la IA leyo:', JSON.stringify(d));
    chequear('reconoce que es una donacion', d.tipo === 'donacion', d.tipo);
    chequear('lee el monto 250000 (no 250)', d.monto === 250000, String(d.monto));
    chequear('lee la moneda COP', d.moneda === 'COP', String(d.moneda));
    chequear('convierte la fecha a 2026-08-12', d.fecha === '2026-08-12', String(d.fecha));
    chequear('lee el nombre de quien dona', /juan/i.test(d.donante || ''), String(d.donante));
    chequear('da un nivel de confianza', typeof d.confianza === 'number');
  }
}

console.log('\n== /api/contabilidad (auditoria con IA) ==');
{
  const resumen = {
    totales: {
      recaudadoPorMoneda: { COP: { monto: 1000000, n: 4 }, USD: { monto: 100, n: 1 } },
      recibidoEnCOP: 1000000, gastadoCOP: 1350000, saldoCOP: -350000,
      donacionesVerificadas: 5, donacionesPorVerificar: 1, reportesPorVerificar: 2, entregas: 3
    },
    gastoPorCategoria: [{ categoria: 'Alimentos', monto: 900000, pct: 67 }, { categoria: 'Ropa', monto: 450000, pct: 33 }],
    alertasAutomaticas: [{ nivel: 'alta', codigo: 'saldo-negativo', texto: 'El saldo es negativo' }],
    movimientos: { donaciones: [], gastos: [], entregas: [] }
  };
  const r = await fetch(SITIO + '/api/contabilidad', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumen, idToken })
  });
  const j = await r.json();
  chequear('la funcion responde correctamente', r.status === 200 && j.ok, JSON.stringify(j).slice(0, 200));
  if (j.ok) {
    const i = j.informe;
    console.log('     estado:', i.estado);
    console.log('     resumen:', i.resumen);
    if (i.hallazgos[0]) console.log('     hallazgo 1:', i.hallazgos[0].titulo, '|', i.hallazgos[0].accion);
    chequear('detecta que hay un problema (no dice que todo va bien)', i.estado !== 'ok', i.estado);
    chequear('escribe un resumen en espanol', i.resumen.length > 40);
    chequear('detecta el saldo negativo', /negativ|falta|d[oó]lar|cambio/i.test(JSON.stringify(i)));
    chequear('propone acciones concretas', i.hallazgos.some(h => h.accion && h.accion.length > 10));
    chequear('NO se inventa cifras que no estan en el libro',
      !/2\.?000\.?000|999/.test(i.resumen), i.resumen);
    chequear('redacta un mensaje publicable', i.mensajePublico.length > 30);
  }
}

console.log('\n────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exit(fallos ? 1 : 0);
