import { fileURLToPath } from 'node:url';
// Prueba de extremo a extremo con DOM simulado (jsdom) y Firebase falso.
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import vm from 'node:vm';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
let fallos = 0, ok = 0;
const chequear = (n, c, d) => c ? (ok++, console.log('  ✓ ' + n)) : (fallos++, console.log('  ✗ ' + n + (d ? '  → ' + d : '')));

const leer = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(40);
// Comprobante malicioso: intenta romper el atributo src e inyectar JS
const VENENO = '" onerror="window.HACKEADO=1" x="';

/* ---------------- Firebase falso ---------------- */
function fakeFirebase(datos, opciones = {}) {
  const escrituras = [];
  const stamp = { __stamp: true };
  const coleccion = nombre => {
    const api = {
      _orden: null,
      orderBy(campo) { api._orden = campo; return api; },
      limit() { return api; },
      where() { return api; },
      async get() {
        const arr = (datos[nombre] || []).slice();
        if (api._orden) arr.sort((a, b) => String(b[api._orden] || '').localeCompare(String(a[api._orden] || '')));
        return {
          empty: arr.length === 0,
          docs: arr.map((d, i) => ({ id: d.__id || (nombre + '-' + i), data: () => d }))
        };
      },
      async add(doc) { escrituras.push({ col: nombre, tipo: 'add', doc }); return { id: 'nuevo-1' }; },
      doc(id) {
        return {
          async get() {
            const d = (datos[nombre] || []).find(x => x.__id === id) || (nombre === 'config' ? datos.configDoc : null);
            return { exists: !!d, data: () => d || {} };
          },
          async set(doc) { escrituras.push({ col: nombre, tipo: 'set', id, doc }); },
          async update(doc) { escrituras.push({ col: nombre, tipo: 'update', id, doc }); },
          async delete() { escrituras.push({ col: nombre, tipo: 'delete', id }); }
        };
      }
    };
    return api;
  };
  return {
    escrituras,
    api: {
      initializeApp() {},
      firestore: Object.assign(() => ({ collection: coleccion }), {
        FieldValue: { serverTimestamp: () => stamp }
      }),
      auth: () => ({
        currentUser: opciones.usuario || null,
        onAuthStateChanged(cb) { setTimeout(() => cb(opciones.usuario || null), 0); },
        signInWithEmailAndPassword: async () => {},
        signOut: async () => {}
      })
    }
  };
}

/* ---------------- montar una página ---------------- */
async function montar(archivo, datos, opciones = {}) {
  const sinContabilidad = !!opciones.sinContabilidad;
  const html = leer(archivo);
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n');
  const sinScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '');

  const dom = new JSDOM(sinScripts, {
    url: 'https://puente-solidario.netlify.app/' + archivo,
    pretendToBeVisual: true,
    runScripts: 'outside-only'
  });
  const w = dom.window;

  // canvas no existe en jsdom: se simula lo justo para comprimirFoto
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage(){}, fillRect(){}, set fillStyle(v){} });
  w.HTMLCanvasElement.prototype.toDataURL = () => IMG;
  w.alert = msg => { (w.__alertas = w.__alertas || []).push(String(msg)); };
  w.fetch = async () => ({ ok: true, json: async () => ({ ok: true, resultado: {} }) });
  Object.defineProperty(w.navigator, 'onLine', { value: true, configurable: true });

  const ff = fakeFirebase(datos, opciones);
  w.firebase = ff.api;
  w.eval(leer('firebase-config.js'));
  if (!sinContabilidad) w.eval(leer('contabilidad.js'));

  const errores = [];
  w.addEventListener('error', e => errores.push(String(e.error || e.message)));
  const errConsola = [];
  w.console.error = (...a) => errConsola.push(a.map(String).join(' '));

  try { w.eval(inline); }
  catch (e) { errores.push('al ejecutar el script: ' + e.message); }

  await new Promise(r => setTimeout(r, 60));
  return { w, doc: w.document, errores, errConsola, escrituras: ff.escrituras };
}

/* ================= PÁGINA PÚBLICA ================= */
console.log('\n== index.html (página pública) ==');
{
  const datos = {
    donaciones: [
      { fecha: '2026-08-10', donante: 'Ana', monto: 100000, moneda: 'COP', equivalenteCOP: null, comprobante: IMG, estado: 'verificada' },
      { fecha: '2026-08-09', donante: 'Bob', monto: 50, moneda: 'USD', equivalenteCOP: 200000, comprobante: null, estado: 'verificada' },
      { fecha: '2026-08-08', donante: 'SECRETO-PENDIENTE', monto: 999000, moneda: 'COP', comprobante: null, estado: 'pendiente' },
      { fecha: '2026-08-07', donante: 'SECRETO-RECHAZADA', monto: 777000, moneda: 'COP', comprobante: null, estado: 'rechazada' },
      { fecha: '2026-08-06', donante: '<img src=x onerror=alert(1)>', monto: 1000, moneda: 'COP', comprobante: VENENO, estado: 'verificada' }
    ],
    gastos: [{ fecha: '2026-08-11', descripcion: 'Mercado', categoria: 'Alimentos', monto: 120000, comprobante: IMG }],
    entregas: [{ fecha: '2026-08-11', lugar: 'Vereda', descripcion: 'Entrega', fotos: [IMG, VENENO] }],
    configDoc: null
  };
  const { doc, errores, errConsola, w } = await montar('index.html', datos);

  chequear('carga sin errores de JavaScript', errores.length === 0, errores.join(' | '));
  chequear('sin errores en consola', errConsola.length === 0, errConsola.join(' | '));

  const tabla = doc.querySelector('#tablaDonaciones tbody').innerHTML;
  chequear('publica las donaciones verificadas', tabla.includes('Ana') && tabla.includes('Bob'));
  chequear('NO publica la donación pendiente', !doc.body.innerHTML.includes('SECRETO-PENDIENTE'));
  chequear('NO publica la donación rechazada', !doc.body.innerHTML.includes('SECRETO-RECHAZADA'));
  chequear('marca cada donación como verificada', (tabla.match(/✔ Verificada/g) || []).length === 3);

  chequear('saldo = 301000 - 120000 = 181.000', doc.getElementById('statSaldo').textContent.replace(/\D/g, '') === '181000',
    doc.getElementById('statSaldo').textContent);
  chequear('total recaudado en COP = 301.000', doc.getElementById('statRecaudado').textContent.replace(/\D/g, '') === '301000',
    doc.getElementById('statRecaudado').textContent);
  chequear('avisa de lo que está en verificación', /1 aporte/.test(doc.getElementById('avisoPendientes').textContent));

  chequear('el nombre con HTML no inyecta etiquetas', doc.querySelectorAll('#tablaDonaciones tbody img').length === 0);
  // El comprobante envenenado no debe generar botón ni atributos ejecutables.
  chequear('el comprobante envenenado no genera botón de ver comprobante',
    (tabla.match(/btn-comp/g) || []).length === 1);
  chequear('ningún elemento acaba con un atributo onerror/onload real',
    doc.querySelectorAll('[onerror],[onload],[onclick]').length === 0);
  chequear('el nombre malicioso queda como texto escapado',
    doc.querySelector('#tablaDonaciones tbody').textContent.includes('<img src=x onerror=alert(1)>'));
  chequear('no se ejecutó código inyectado', w.HACKEADO === undefined);
  chequear('la foto de entrega envenenada se descarta', doc.querySelectorAll('.entrega .fotos img').length === 1);
  chequear('muestra el desglose de gastos', doc.getElementById('desgloseCard').style.display === 'block');
  chequear('muestra las cuentas por defecto', doc.getElementById('cuentas').innerHTML.includes('Bre-B'));

  // envío del formulario de reporte
  doc.getElementById('repMonto').value = '50000';
  doc.getElementById('repNombre').value = 'Zoe';
  doc.getElementById('repMensaje').value = 'hola';
  doc.getElementById('formReporte').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  chequear('el formulario confirma el envío', /verificación/i.test(doc.getElementById('repMsg').textContent),
    doc.getElementById('repMsg').textContent);

  // monto inválido
  doc.getElementById('repMonto').value = '0';
  doc.getElementById('formReporte').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise(r => setTimeout(r, 20));
  chequear('rechaza un monto de 0', /mayor que cero/.test(doc.getElementById('repMsg').textContent));
}

/* ================= PÁGINA PÚBLICA SIN DATOS ================= */
console.log('\n== index.html sin ningún dato ==');
{
  const { doc, errores } = await montar('index.html', { donaciones: [], gastos: [], entregas: [], configDoc: null });
  chequear('carga sin errores con la base vacía', errores.length === 0, errores.join(' | '));
  chequear('muestra el mensaje de “aún no hay donaciones”', doc.getElementById('donacionesVacio').style.display === 'block');
  chequear('saldo en cero', doc.getElementById('statSaldo').textContent.replace(/\D/g, '') === '0');
  chequear('entregas en cero', doc.getElementById('statEntregas').textContent === '0');
}

/* ================= PANEL ADMIN ================= */
console.log('\n== admin.html (sesión iniciada) ==');
{
  const datos = {
    donaciones: [
      { __id: 'd1', fecha: '2026-08-10', donante: 'Ana', monto: 100000, moneda: 'COP', comprobante: IMG, estado: 'verificada' },
      { __id: 'd2', fecha: '2026-08-09', donante: 'Pendiente1', monto: 50000, moneda: 'COP', comprobante: null, estado: 'pendiente' }
    ],
    gastos: [{ __id: 'g1', fecha: '2026-08-11', descripcion: 'Mercado', categoria: 'Alimentos', monto: 120000, comprobante: IMG }],
    entregas: [{ __id: 'e1', fecha: '2026-08-11', lugar: 'Vereda', descripcion: 'Entrega', fotos: [IMG] }],
    reportes: [
      { __id: 'r1', fecha: '2026-08-12', nombre: 'Zoe', monto: 70000, moneda: 'COP', comprobante: IMG, mensaje: 'desde Bancolombia', estado: 'pendiente' },
      { __id: 'r2', fecha: '2026-08-11', nombre: 'YaAprobado', monto: 1, moneda: 'COP', estado: 'aprobado' }
    ],
    auditoria: [],
    configDoc: null
  };
  const usuario = { email: 'santiagoclavijo31@gmail.com', getIdToken: async () => 'token-falso' };
  const { doc, w, errores, errConsola, escrituras } = await montar('admin.html', datos, { usuario });

  chequear('carga sin errores de JavaScript', errores.length === 0, errores.join(' | '));
  chequear('sin errores en consola', errConsola.length === 0, errConsola.join(' | '));
  chequear('entra directo al panel (sesión activa)', !doc.getElementById('vistaApp').classList.contains('oculto'));
  chequear('muestra el correo del administrador', doc.getElementById('quien').textContent.includes('santiago'));

  const verif = doc.getElementById('listaVerif').innerHTML;
  chequear('la bandeja muestra el reporte del donante', verif.includes('Zoe'));
  chequear('la bandeja NO muestra reportes ya aprobados', !verif.includes('YaAprobado'));
  chequear('la bandeja muestra la donación pendiente', verif.includes('Pendiente1'));
  chequear('muestra el mensaje del donante', verif.includes('desde Bancolombia'));
  chequear('el contador de pendientes marca 2', doc.getElementById('badgeVerif').textContent === '2');

  chequear('saldo = 100000 - 120000 = -20.000', doc.getElementById('miniStats').innerHTML.includes('-') , doc.getElementById('miniStats').textContent);
  chequear('la contabilidad alerta de saldo negativo', doc.getElementById('alertas').innerHTML.includes('saldo es negativo'));
  chequear('lista todas las donaciones con su estado', doc.getElementById('listaDon').innerHTML.includes('por verificar'));
  chequear('lista los gastos', doc.getElementById('listaGas').innerHTML.includes('Mercado'));
  chequear('lista las entregas', doc.getElementById('listaEnt').innerHTML.includes('Vereda'));
  chequear('el libro muestra el gasto por categoría', doc.getElementById('libro').innerHTML.includes('Alimentos'));

  // Guardar una donación desde el formulario → debe nacer 'pendiente'
  doc.getElementById('donFecha').value = '2026-08-13';
  doc.getElementById('donMonto').value = '250000';
  doc.getElementById('donDonante').value = 'Nueva';
  doc.getElementById('formDon').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
  const creada = escrituras.find(e => e.col === 'donaciones' && e.tipo === 'add');
  chequear('guardar una donación la escribe en Firestore', !!creada);
  chequear('TODA donación nueva nace en estado "pendiente"', creada && creada.doc.estado === 'pendiente', creada && creada.doc.estado);
  chequear('la donación nueva registra su origen', creada && creada.doc.origen === 'admin');
  chequear('queda registrada en la auditoría', escrituras.some(e => e.col === 'auditoria' && e.doc.accion === 'crear-donacion'));
  chequear('el documento no lleva campos prohibidos por las reglas',
    creada && Object.keys(creada.doc).every(k => ['fecha','donante','monto','moneda','equivalenteCOP','comprobante','estado','origen','reporteId','creado','verificadoEn','actualizado'].includes(k)),
    creada && Object.keys(creada.doc).join(','));

  // Verificar la donación pendiente (confirmando el modal)
  const btnVer = [...doc.querySelectorAll('[data-accion="verificar-donacion"]')][0];
  chequear('hay un botón para verificar la donación pendiente', !!btnVer);
  if (btnVer) {
    btnVer.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise(r => setTimeout(r, 20));
    chequear('se abre la confirmación antes de publicar', doc.getElementById('modal').classList.contains('abierto'));
    doc.getElementById('modalSi').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    const verificada = escrituras.find(e => e.col === 'donaciones' && e.tipo === 'set' && e.id === 'd2');
    chequear('al confirmar, la donación pasa a "verificada"', verificada && verificada.doc.estado === 'verificada', verificada && verificada.doc.estado);
    chequear('la verificación queda en la auditoría', escrituras.some(e => e.col === 'auditoria' && e.doc.accion === 'verificar-donacion'));
  }

  // Verificar el reporte del donante
  const btnRep = [...doc.querySelectorAll('[data-accion="verificar-reporte"]')][0];
  if (btnRep) {
    btnRep.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise(r => setTimeout(r, 20));
    doc.getElementById('modalSi').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    const pub = escrituras.filter(e => e.col === 'donaciones' && e.tipo === 'add').pop();
    chequear('verificar un reporte crea la donación publicada', pub && pub.doc.estado === 'verificada' && pub.doc.origen === 'reporte');
    chequear('el reporte queda marcado como aprobado', escrituras.some(e => e.col === 'reportes' && e.doc && e.doc.estado === 'aprobado'));
  }

  // Eliminar pide confirmación
  const btnBorrar = [...doc.querySelectorAll('[data-accion="borrar-gasto"]')][0];
  btnBorrar.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 20));
  chequear('eliminar pide confirmación', doc.getElementById('modal').classList.contains('abierto'));
  doc.getElementById('modalNo').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  chequear('cancelar NO elimina nada', !escrituras.some(e => e.tipo === 'delete'));

  // Editor de donaciones
  const btnEditar = [...doc.querySelectorAll('[data-accion="editar-donacion"]')].pop();
  btnEditar.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 20));
  chequear('se abre el editor de donaciones', doc.getElementById('editor').classList.contains('abierto'));
  chequear('el editor trae el selector de moneda', !!doc.getElementById('edMoneda'));
  doc.getElementById('edEquiv').value = '400000';
  doc.getElementById('editorSi').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
  const editada = escrituras.filter(e => e.col === 'donaciones' && e.tipo === 'set').pop();
  chequear('el editor guarda el equivalente en COP', editada && editada.doc.equivalenteCOP === 400000, editada && String(editada.doc.equivalenteCOP));

  // ---- pestaña Contabilidad: auditoría con IA, historial y CSV ----
  let enviadoALaIA = null;
  w.fetch = async (url, op) => {
    enviadoALaIA = JSON.parse(op.body);
    return {
      ok: true,
      json: async () => ({
        ok: true,
        informe: {
          estado: 'atencion',
          resumen: 'Faltan comprobantes.',
          hallazgos: [{ nivel: 'alta', titulo: 'Saldo negativo', detalle: 'Se gastó de más', accion: 'Registra el cambio' }],
          recomendaciones: ['Guarda las facturas'],
          mensajePublico: 'Vamos así de bien.'
        }
      })
    };
  };
  [...doc.querySelectorAll('.tab')].find(t => t.dataset.tab === 'contabilidad')
    .dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 40));
  chequear('la pestaña Contabilidad se abre', !doc.getElementById('tab-contabilidad').classList.contains('oculto'));
  chequear('el historial se carga sin romperse', !/No se pudo cargar/.test(doc.getElementById('historial').innerHTML));

  doc.getElementById('btnAuditar').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
  chequear('la auditoría con IA se pinta', doc.getElementById('informeIA').innerHTML.includes('Saldo negativo'));
  chequear('muestra la acción recomendada', doc.getElementById('informeIA').innerHTML.includes('Registra el cambio'));
  chequear('muestra el mensaje publicable', doc.getElementById('informeIA').innerHTML.includes('Vamos así de bien'));
  chequear('a la IA se le envía el resumen, NUNCA las fotos',
    enviadoALaIA && !JSON.stringify(enviadoALaIA.resumen).includes('data:image'));
  chequear('a la IA se le envían los totales ya calculados',
    enviadoALaIA && enviadoALaIA.resumen.totales && typeof enviadoALaIA.resumen.totales.saldoCOP === 'number');
  chequear('la auditoría queda registrada en el historial',
    escrituras.some(e => e.col === 'auditoria' && e.doc.accion === 'auditoria-ia'));

  // exportación CSV
  let csv = null;
  w.URL.createObjectURL = () => 'blob:x';
  w.URL.revokeObjectURL = () => {};
  const BlobOriginal = w.Blob;
  w.Blob = function (partes) { csv = String(partes[0]); return new BlobOriginal(partes); };
  doc.getElementById('btnCsvDon').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 20));
  chequear('exporta el CSV de donaciones con encabezados', csv && csv.includes('Donante') && csv.includes('Estado'));
  chequear('el CSV incluye el estado de verificación', csv && csv.includes('verificada'));
}

/* ================= ADMIN SIN SESIÓN ================= */
console.log('\n== admin.html (sin sesión) ==');
{
  const { doc, errores } = await montar('admin.html', { donaciones: [], gastos: [], entregas: [], reportes: [] }, { usuario: null });
  chequear('carga sin errores', errores.length === 0, errores.join(' | '));
  chequear('muestra la pantalla de login', !doc.getElementById('vistaLogin').classList.contains('oculto'));
  chequear('oculta el panel', doc.getElementById('vistaApp').classList.contains('oculto'));
  chequear('no filtra datos sin sesión', !doc.getElementById('listaDon').innerHTML.trim());
}

/* ================= SI FALTA contabilidad.js AL PUBLICAR ================= */
console.log('\n== Falta contabilidad.js (error típico al subir el sitio) ==');
{
  const a = await montar('index.html', { donaciones: [], gastos: [], entregas: [] }, { sinContabilidad: true });
  chequear('index.html avisa con un mensaje claro', /contabilidad\.js/.test(a.doc.getElementById('demoBanner').textContent));
  chequear('index.html no queda en blanco', a.doc.querySelector('header') !== null);

  const b = await montar('admin.html', { donaciones: [], gastos: [], entregas: [], reportes: [] }, { sinContabilidad: true, usuario: null });
  chequear('admin.html avisa con un mensaje claro', /contabilidad\.js/.test(b.doc.getElementById('setupTexto').textContent));
  chequear('admin.html no muestra el panel sin poder calcular', b.doc.getElementById('vistaApp').classList.contains('oculto'));
}

console.log('\n────────────────────────────');
console.log(`${ok} comprobaciones OK, ${fallos} fallidas`);
process.exit(fallos ? 1 : 0);
