import { fileURLToPath } from 'node:url';
// Crea un usuario REAL (no administrador), comprueba que no puede hacer nada,
// y lo borra. Es la prueba definitiva del hueco de seguridad que estaba abierto.
import fs from 'node:fs'; import os from 'node:os';
// La clave web se lee de firebase-config.js: es la misma que usa el navegador
// y es publica por diseno, pero no hace falta repetirla en mas archivos.
const CLAVE_WEB = /apiKey:\s*"([^"]+)"/.exec(
  fs.readFileSync(fileURLToPath(new URL('../firebase-config.js', import.meta.url)), 'utf8'))[1];
const PROY='ayudas-colombia';
const CLAVE=CLAVE_WEB;

const SITIO='https://puente-solidario.netlify.app';
const FS=`https://firestore.googleapis.com/v1/projects/${PROY}/databases/(default)/documents`;
let ok=0,fallos=0;
const chequear=(n,c,d)=>c?(ok++,console.log('  ✓ '+n)):(fallos++,console.log('  ✗ '+n+(d?'  -> '+d:'')));

const correo='prueba-seguridad-'+Date.now()+'@ejemplo.com';
const clave='Prueba'+Math.floor(Math.random()*1e9)+'!';

// 1. cualquiera puede registrarse con la clave web publica (esto es lo que hacia peligroso el permiso viejo)
const alta=await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${CLAVE}`,{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({email:correo,password:clave,returnSecureToken:true})})).json();

console.log('\n== Usuario cualquiera, registrado con la clave publica ==');
chequear('cualquiera PUEDE crearse una cuenta (por eso las reglas piden el correo exacto)', !!alta.idToken,
  JSON.stringify(alta).slice(0,150));
if(!alta.idToken) process.exit(1);
const tk=alta.idToken;

const escribir=(col,datos)=>fetch(`${FS}/${col}`,{method:'POST',
  headers:{Authorization:'Bearer '+tk,'Content-Type':'application/json'},body:JSON.stringify({fields:datos})});
const leer=col=>fetch(`${FS}/${col}?pageSize=1`,{headers:{Authorization:'Bearer '+tk}});

const don={fecha:{stringValue:'2026-08-13'},donante:{stringValue:'Intruso'},monto:{doubleValue:1},
  moneda:{stringValue:'COP'},estado:{stringValue:'verificada'}};

console.log('\n== Que puede hacer ese usuario con su sesion REAL ==');
chequear('NO puede escribir donaciones', (await escribir('donaciones',don)).status===403);
chequear('NO puede escribir gastos', (await escribir('gastos',{fecha:{stringValue:'2026-08-13'},descripcion:{stringValue:'x'},categoria:{stringValue:'Otros'},monto:{doubleValue:1}})).status===403);
chequear('NO puede escribir entregas', (await escribir('entregas',{fecha:{stringValue:'2026-08-13'},lugar:{stringValue:'x'},descripcion:{stringValue:'x'},fotos:{arrayValue:{values:[]}}})).status===403);
chequear('NO puede cambiar la configuracion publica', (await fetch(`${FS}/config/general`,{method:'PATCH',
  headers:{Authorization:'Bearer '+tk,'Content-Type':'application/json'},body:JSON.stringify({fields:{contacto:{stringValue:'hackeado'}}})})).status===403);
chequear('NO puede leer los reportes de los donantes', (await leer('reportes')).status===403);
chequear('NO puede leer el historial de auditoria', (await leer('auditoria')).status===403);
chequear('SI puede leer las donaciones publicas (es lo previsto)', (await leer('donaciones')).status===200);

console.log('\n== Las funciones de IA con un token VALIDO pero de un desconocido ==');
for(const [ruta,cuerpo] of [['/api/analizar-comprobante',{imagen:'data:image/jpeg;base64,'+'A'.repeat(40),contexto:'donacion'}],
                            ['/api/contabilidad',{resumen:{totales:{saldoCOP:1}}}]]){
  const r=await fetch(SITIO+ruta,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...cuerpo,idToken:tk})});
  const j=await r.json();
  chequear(`${ruta}: el token es valido pero NO es admin -> 401`, r.status===401 && /permiso/i.test(j.error||''),
    r.status+' '+JSON.stringify(j).slice(0,80));
}

// 2. limpieza
const borrado=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${CLAVE}`,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:tk})});
console.log('\n== Limpieza ==');
chequear('el usuario de prueba queda eliminado', borrado.status===200);

console.log('\n────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exit(fallos?1:0);
