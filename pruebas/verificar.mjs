import { fileURLToPath } from 'node:url';
// Verificación del proyecto: sintaxis + pruebas del motor contable
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-'));   // se borra al final
let fallos = 0, ok = 0;

function chequear(nombre, cond, detalle) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { fallos++; console.log('  ✗ ' + nombre + (detalle ? '  → ' + detalle : '')); }
}

/* ---------- 1. sintaxis de los archivos JS sueltos ---------- */
console.log('\n== Sintaxis de archivos .js / .mjs ==');
for (const f of ['contabilidad.js', 'firebase-config.js',
                 'netlify/functions/analizar-comprobante.mjs',
                 'netlify/functions/contabilidad.mjs']) {
  try {
    execFileSync(process.execPath, ['--check', path.join(RAIZ, f)], { stdio: 'pipe' });
    chequear(f, true);
  } catch (e) {
    chequear(f, false, String(e.stderr || e.message).split('\n').slice(0, 4).join(' | '));
  }
}

/* ---------- 2. sintaxis del JS embebido en los HTML ---------- */
console.log('\n== Sintaxis del JavaScript dentro de los HTML ==');
for (const f of ['index.html', 'admin.html']) {
  const html = fs.readFileSync(path.join(RAIZ, f), 'utf8');
  const bloques = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  chequear(f + ' → tiene bloque(s) de script', bloques.length > 0);
  bloques.forEach((codigo, i) => {
    const tmp = path.join(TMP, `bloque-${f}-${i}.js`);
    // Se envuelve en una función async para permitir await de nivel superior si lo hubiera
    fs.writeFileSync(tmp, codigo, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
      chequear(`${f} bloque ${i + 1}`, true);
    } catch (e) {
      chequear(`${f} bloque ${i + 1}`, false, String(e.stderr || e.message).split('\n').slice(0, 6).join(' | '));
    }
  });
}

/* ---------- 3. pruebas del motor contable ---------- */
console.log('\n== Motor contable (contabilidad.js) ==');
const g = {};
new Function('window', fs.readFileSync(path.join(RAIZ, 'contabilidad.js'), 'utf8') + '\n;return window;')(g);
const C = g.Contabilidad;
chequear('window.Contabilidad existe', !!C);

const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(40);

const datos = {
  donaciones: [
    { fecha: '2026-08-01', donante: 'Ana',   monto: 100000, moneda: 'COP', equivalenteCOP: null,   comprobante: IMG,  estado: 'verificada' },
    { fecha: '2026-08-02', donante: 'Bob',   monto: 50,     moneda: 'USD', equivalenteCOP: 200000, comprobante: null, estado: 'verificada' },
    { fecha: '2026-08-03', donante: 'Caro',  monto: 30,     moneda: 'USD', equivalenteCOP: null,   comprobante: null, estado: 'verificada' },
    { fecha: '2026-08-04', donante: 'Dani',  monto: 500000, moneda: 'COP', equivalenteCOP: null,   comprobante: null, estado: 'pendiente'  },
    { fecha: '2026-08-05', donante: 'Evil',  monto: 999999, moneda: 'COP', equivalenteCOP: null,   comprobante: null, estado: 'rechazada'  },
    { fecha: '2026-08-06', donante: 'Legacy',monto: 10000,  moneda: 'COP', equivalenteCOP: null,   comprobante: null } // sin estado
  ],
  gastos: [
    { fecha: '2026-08-05', descripcion: 'Mercado', categoria: 'Alimentos', monto: 120000, comprobante: IMG },
    { fecha: '2026-08-06', descripcion: 'Linternas', categoria: 'Otros',   monto: 30000,  comprobante: null }
  ],
  entregas: [{ fecha: '2026-08-07', lugar: 'X', descripcion: 'y', fotos: [IMG] }],
  reportes: [{ fecha: '2026-08-08', nombre: 'Zoe', monto: 70000, moneda: 'COP', estado: 'pendiente' }]
};

const L = C.calcular(datos);

chequear('solo cuenta las verificadas (3 + 1 heredada = 4)', L.ingresos.nVerificadas === 4, 'dio ' + L.ingresos.nVerificadas);
chequear('la pendiente NO suma al recaudo', !L.donaciones.verificadas.some(d => d.donante === 'Dani'));
chequear('la rechazada NO suma', !L.donaciones.verificadas.some(d => d.donante === 'Evil'));
chequear('registro antiguo sin estado se considera verificado', L.donaciones.verificadas.some(d => d.donante === 'Legacy'));
chequear('total COP = 100000 + 200000 + 10000 = 310000', L.ingresos.recibidoCOP === 310000, 'dio ' + L.ingresos.recibidoCOP);
chequear('total USD = 80', L.ingresos.porMoneda.USD.monto === 80, 'dio ' + JSON.stringify(L.ingresos.porMoneda.USD));
chequear('1 donación sin conversión (Caro)', L.ingresos.sinConvertir.length === 1);
chequear('gastado = 150000', L.egresos.totalCOP === 150000, 'dio ' + L.egresos.totalCOP);
chequear('saldo = 310000 - 150000 = 160000', L.saldo === 160000, 'dio ' + L.saldo);
chequear('1 gasto sin comprobante', L.egresos.nSinComprobante === 1);
chequear('categoría mayor es Alimentos', L.egresos.porCategoria[0].categoria === 'Alimentos');
chequear('cuenta 1 donación por verificar', L.enVerificacion.nDonaciones === 1);
chequear('cuenta 1 reporte por verificar', L.enVerificacion.nReportes === 1);
chequear('alerta de conversión pendiente', L.alertas.some(a => a.codigo === 'sin-conversion'));
chequear('alerta de gasto sin comprobante', L.alertas.some(a => a.codigo === 'gastos-sin-comprobante'));
chequear('alerta de pendientes por verificar', L.alertas.some(a => a.codigo === 'por-verificar'));
chequear('no hay alerta de saldo negativo', !L.alertas.some(a => a.codigo === 'saldo-negativo'));

/* saldo negativo */
const L2 = C.calcular({ donaciones: [{ fecha: '2026-08-01', donante: 'A', monto: 1000, moneda: 'COP', estado: 'verificada' }],
                        gastos: [{ fecha: '2026-08-02', descripcion: 'x', categoria: 'Otros', monto: 5000 }], entregas: [], reportes: [] });
chequear('saldo negativo se muestra real (-4000), no recortado a 0', L2.saldo === -4000, 'dio ' + L2.saldo);
chequear('alerta de saldo negativo', L2.alertas.some(a => a.codigo === 'saldo-negativo'));

/* duplicados */
const dup = { fecha: '2026-08-01', donante: 'Ana', monto: 100000, moneda: 'COP', estado: 'verificada' };
const L3 = C.calcular({ donaciones: [dup, { ...dup }], gastos: [], entregas: [], reportes: [] });
chequear('detecta donación duplicada', L3.alertas.some(a => a.codigo === 'duplicados'));

/* datos basura no rompen nada */
const L4 = C.calcular({ donaciones: [
  { fecha: 'basura', donante: null, monto: 'abc', moneda: 'XXX', estado: 'verificada' },
  { fecha: null, monto: undefined, moneda: null },
  {}
], gastos: [{ monto: NaN }], entregas: [null].filter(Boolean), reportes: [] });
chequear('datos corruptos no producen NaN en el saldo', Number.isFinite(L4.saldo), 'dio ' + L4.saldo);
chequear('detecta fechas inválidas', L4.alertas.some(a => a.codigo === 'fecha-invalida'));
chequear('calcular() sin argumentos no explota', (() => { try { return Number.isFinite(C.calcular().saldo); } catch { return false; } })());

/* interpretación de montos escritos de cualquier forma */
console.log('\n== Lectura de montos (lo más delicado: confundirse por mil) ==');
const casos = [
  ['250000', 250000], [250000, 250000],
  ['$250.000', 250000], ['250.000', 250000], ['1.234.567', 1234567],
  ['$ 1.234.567,89', 1234567.89], ['1,234,567.89', 1234567.89],
  ['250.00', 250], ['50.75', 50.75], ['0,5', 0.5], ['1,500', 1500],
  ['COP 80.000', 80000], ['US$ 1,200.50', 1200.5],
  ['abc', 0], ['', 0], [null, 0], [undefined, 0], [NaN, 0], [Infinity, 0]
];
casos.forEach(([entrada, esperado]) => {
  const dio = C.num(entrada);
  chequear(`num(${JSON.stringify(entrada)}) = ${esperado}`, Math.abs(dio - esperado) < 0.0001, 'dio ' + dio);
});
chequear('numOrNull("") es null', C.numOrNull('') === null);
chequear('numOrNull("abc") es null', C.numOrNull('abc') === null);
chequear('numOrNull("200.000") = 200000', C.numOrNull('200.000') === 200000);

/* seguridad: imagenSegura */
console.log('\n== Seguridad (imagenSegura) ==');
chequear('acepta un JPEG base64 real', C.imagenSegura(IMG) === IMG);
chequear('rechaza inyección con comillas', C.imagenSegura('x" onerror="alert(1)') === null);
chequear('rechaza javascript:', C.imagenSegura('javascript:alert(1)') === null);
chequear('rechaza SVG con script', C.imagenSegura('data:image/svg+xml;utf8,<svg onload=alert(1)>') === null);
chequear('rechaza null / número', C.imagenSegura(null) === null && C.imagenSegura(123) === null);
chequear('esc() neutraliza HTML', C.esc('<img src=x onerror=alert(1)>').indexOf('<') === -1);

/* formato y fechas */
console.log('\n== Formato ==');
chequear('fmt COP', /\$/.test(C.fmt(1000, 'COP')));
chequear('fmt con moneda inválida no explota', typeof C.fmt(1000, 'OTRA') === 'string');
chequear('esFechaISO válida', C.esFechaISO('2026-08-13') === true);
chequear('esFechaISO rechaza 2026-13-45', C.esFechaISO('2026-13-45') === false);
chequear('esFechaISO rechaza texto', C.esFechaISO('ayer') === false);
chequear('fechaBonita', C.fechaBonita('2026-08-13') === '13 ago 2026', 'dio ' + C.fechaBonita('2026-08-13'));
chequear('hoyISO tiene formato correcto', C.esFechaISO(C.hoyISO()));
chequear('CSV escapa comillas y fórmulas', C.aCSV([['=CMD()', 'a"b']]).includes("'=CMD()") && C.aCSV([['x', 'a"b']]).includes('a""b'));

/* resumen para la IA: nunca debe llevar fotos */
const resumen = JSON.stringify(C.resumenParaIA(L, datos));
chequear('el resumen enviado a la IA NO contiene imágenes', !resumen.includes('data:image'));
chequear('el resumen sí lleva los totales', resumen.includes('recibidoEnCOP'));

/* ---------- 4. coherencia entre archivos ---------- */
console.log('\n== Coherencia del proyecto ==');
const idx = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
const adm = fs.readFileSync(path.join(RAIZ, 'admin.html'), 'utf8');
const reglas = fs.readFileSync(path.join(RAIZ, 'firestore.rules'), 'utf8');

chequear('index.html carga contabilidad.js', idx.includes('src="contabilidad.js"'));
chequear('admin.html carga contabilidad.js', adm.includes('src="contabilidad.js"'));
chequear('index.html NO usa onclick inline', !/\son\w+="/.test(idx.replace(/<!--[\s\S]*?-->/g, '')));
chequear('admin.html NO usa onclick inline', !/\son\w+="/.test(adm.replace(/<!--[\s\S]*?-->/g, '')));

// los campos que escribe el formulario público deben estar permitidos por las reglas
const camposReporte = ['fecha', 'nombre', 'monto', 'moneda', 'comprobante', 'mensaje', 'estado', 'creado'];
const listaReglas = (reglas.match(/hasOnly\(\['fecha','nombre'[^\]]*\]/) || [''])[0];
chequear('reglas: hasOnly de /reportes encontrado', !!listaReglas);
camposReporte.forEach(c => chequear(`reglas permiten el campo "${c}" en /reportes`, listaReglas.includes(`'${c}'`)));

const camposDon = ['fecha','donante','monto','moneda','equivalenteCOP','comprobante','estado','origen','reporteId','creado','verificadoEn','actualizado'];
const listaDon = (reglas.match(/'fecha','donante','monto','moneda','equivalenteCOP','comprobante',[\s\S]*?\]/) || [''])[0];
camposDon.forEach(c => chequear(`reglas permiten "${c}" en /donaciones`, listaDon.includes(`'${c}'`)));

chequear('reglas exigen correo de administrador', /token\.email\.lower\(\) in \[/.test(reglas));

// La lista de administradores tiene que ser la MISMA en las reglas y en las dos funciones,
// o alguien podría guardar datos pero no usar la IA (o al revés).
{
  const enReglas = [...(reglas.match(/token\.email\.lower\(\) in \[([\s\S]*?)\]/) || ['', ''])[1]
    .matchAll(/'([^']+)'/g)].map(m => m[1]).sort();
  chequear('las reglas listan al menos un administrador', enReglas.length > 0);
  for (const f of ['analizar-comprobante.mjs', 'contabilidad.mjs']) {
    const src = fs.readFileSync(path.join(RAIZ, 'netlify/functions', f), 'utf8');
    const enFuncion = [...(src.match(/ADMINS_POR_DEFECTO = \[([\s\S]*?)\]/) || ['', ''])[1]
      .matchAll(/"([^"]+)"/g)].map(m => m[1]).sort();
    chequear(`${f}: su lista de admins coincide con las reglas`,
      JSON.stringify(enFuncion) === JSON.stringify(enReglas),
      'reglas=' + enReglas.join(',') + ' | función=' + enFuncion.join(','));
  }
}
chequear('reglas ya no permiten escribir a cualquier autenticado', !/allow write: if request\.auth != null/.test(reglas));
chequear('reglas bloquean comprobantes que no sean imagen', reglas.includes('data:image/'));
chequear('auditoría es de solo-agregar', /match \/auditoria[\s\S]*?allow update, delete: if false;/.test(reglas));

// las funciones serverless deben validar que sea el admin
for (const f of ['analizar-comprobante.mjs', 'contabilidad.mjs']) {
  const src = fs.readFileSync(path.join(RAIZ, 'netlify/functions', f), 'utf8');
  chequear(f + ' verifica que sea administrador', src.includes('verificarAdmin') && src.includes('admins()'));
  chequear(f + ' no trae la API key escrita en el código', !/sk-ant-/.test(src));
  chequear(f + ' usa timeout', src.includes('AbortController'));
}

/* ---------- 5. cada $('id') del JS debe existir en el HTML ---------- */
console.log('\n== Referencias a elementos del DOM ==');
for (const f of ['index.html', 'admin.html']) {
  const html = fs.readFileSync(path.join(RAIZ, f), 'utf8');
  // ids del HTML y también los que el JS genera dentro de cadenas ('id="edMoneda"'),
  // pero sin confundir data-id="…" con un id real
  const idsHtml = new Set([...html.matchAll(/(?<![-\w])id="([^"]+)"/g)].map(m => m[1]));
  const usados = new Set([...html.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)].map(m => m[1]));
  const faltan = [...usados].filter(id => !idsHtml.has(id));
  chequear(`${f}: los ${usados.size} elementos usados por el JS existen`, faltan.length === 0, 'faltan: ' + faltan.join(', '));

  // ids generados dinámicamente que el JS busca por prefijo
  const dinamicos = [...html.matchAll(/\$\('([A-Za-z0-9_-]+-)'\s*\+/g)].map(m => m[1]);
  dinamicos.forEach(pref => {
    chequear(`${f}: el prefijo dinámico "${pref}" se genera en el HTML`, html.includes('id="' + pref) || html.includes("id=\"" + pref));
  });
}

// cada data-accion del HTML debe tener su caso en el switch
{
  const html = fs.readFileSync(path.join(RAIZ, 'admin.html'), 'utf8');
  const acciones = new Set([...html.matchAll(/data-accion="([a-z-]+)"/g)].map(m => m[1]));
  const casos = new Set([...html.matchAll(/case '([a-z-]+)':/g)].map(m => m[1]));
  const sinCaso = [...acciones].filter(a => !casos.has(a));
  chequear('admin.html: cada botón data-accion tiene su manejador', sinCaso.length === 0, 'sin manejador: ' + sinCaso.join(', '));
}

/* ---------- 6. imágenes: que existan y que midan lo que dicen ---------- */
console.log('\n== Imágenes de la marca ==');

// Lee el tamaño real de un PNG directamente de su cabecera IHDR (sin librerías).
function tamanoPNG(ruta) {
  const b = fs.readFileSync(ruta);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

for (const f of ['index.html', 'admin.html']) {
  const html = fs.readFileSync(path.join(RAIZ, f), 'utf8');
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="((?:assets\/|favicon|apple-touch)[^"]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/url\("([^"]+)"\)/g)) refs.add(m[1]);
  // las que arma el JavaScript: 'assets/' + nombre
  for (const m of html.matchAll(/'(icono-[a-z]+\.png)'/g)) refs.add('assets/' + m[1]);

  // se ignoran las rutas que el JavaScript arma al vuelo ('assets/' + nombre)
  const rotas = [...refs].filter(r => !/['+]/.test(r) && !fs.existsSync(path.join(RAIZ, r)));
  chequear(`${f}: las ${refs.size} imágenes referenciadas existen`, rotas.length === 0, 'faltan: ' + rotas.join(', '));

  // width/height declarados vs. tamaño real (evita saltos de maquetación y deformación)
  const malas = [];
  for (const m of html.matchAll(/<img[^>]*src="(assets\/[^"]+\.png)"[^>]*>/g)) {
    const w = /width="(\d+)"/.exec(m[0]), h = /height="(\d+)"/.exec(m[0]);
    if (!w || !h) continue;
    const real = tamanoPNG(path.join(RAIZ, m[1]));
    if (!real) continue;
    const propuesto = Number(w[1]) / Number(h[1]), verdadero = real.w / real.h;
    if (Math.abs(propuesto - verdadero) > 0.02) {
      malas.push(`${m[1]} dice ${w[1]}x${h[1]} pero mide ${real.w}x${real.h}`);
    }
  }
  chequear(`${f}: las proporciones declaradas son correctas`, malas.length === 0, malas.join(' | '));
}

// los favicons tienen que existir en la raíz
['favicon.ico', 'favicon.png', 'apple-touch-icon.png', 'assets/compartir.jpg'].forEach(n =>
  chequear(`existe ${n}`, fs.existsSync(path.join(RAIZ, n))));

// los originales de 4096 px NO deben acabar en el repositorio
{
  const gi = fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8');
  chequear('.gitignore excluye los originales pesados', /assets\/hf_\*\.png/.test(gi));
}

/* ---------- resultado ---------- */
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log('\n────────────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exitCode = fallos ? 1 : 0;   // salida limpia: forzar exit puede abortar Node en Windows
