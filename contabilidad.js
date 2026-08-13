/* ================================================================
   CONTABILIDAD — motor de cálculo compartido
   ----------------------------------------------------------------
   ÚNICA fuente de verdad de los números del proyecto.
   Lo usan index.html (página pública) y admin.html (panel).

   REGLA DE ORO: todos los totales se calculan AQUÍ, en JavaScript,
   de forma determinista. La IA NUNCA calcula dinero: la IA lee
   comprobantes y redacta la auditoría, pero las cifras salen de
   este archivo. Así la contabilidad no puede "alucinar".
   ================================================================ */
(function (global) {
  'use strict';

  var LOCALES = { CRC: 'es-CR', USD: 'en-US', COP: 'es-CO', EUR: 'es-ES' };
  var MONEDAS_VALIDAS = ['COP', 'USD', 'CRC', 'EUR'];
  var ESTADOS = ['pendiente', 'verificada', 'rechazada'];

  /* ---------------- utilidades numéricas ---------------- */

  /**
   * Interpreta un monto escrito de cualquier forma y devuelve el número REAL.
   *
   * Esto es crítico: en Colombia "250.000" son doscientos cincuenta mil,
   * pero en inglés "250.00" son doscientos cincuenta. Confundirlos sería
   * equivocarse por mil en la contabilidad. La regla:
   *   - si hay coma Y punto, el ÚLTIMO es el separador decimal;
   *   - si solo hay uno y le siguen exactamente 3 cifras, es de miles;
   *   - si aparece varias veces, siempre es de miles.
   * Devuelve null si no hay ningún número reconocible.
   */
  function parsearNumero(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    var s = v.replace(/[^0-9.,\-]/g, '');
    if (!/[0-9]/.test(s)) return null;
    var negativo = s.charAt(0) === '-';
    s = s.replace(/-/g, '');

    var comas = (s.match(/,/g) || []).length;
    var puntos = (s.match(/\./g) || []).length;
    var ultComa = s.lastIndexOf(','), ultPunto = s.lastIndexOf('.');
    var dec = -1;                                     // posición del separador decimal
    if (comas && puntos) dec = Math.max(ultComa, ultPunto);
    else if (comas === 1) dec = (s.length - ultComa - 1) === 3 ? -1 : ultComa;
    else if (puntos === 1) dec = (s.length - ultPunto - 1) === 3 ? -1 : ultPunto;

    var entero = (dec >= 0 ? s.slice(0, dec) : s).replace(/[.,]/g, '');
    var frac = (dec >= 0 ? s.slice(dec + 1) : '').replace(/[.,]/g, '');
    var n = parseFloat((entero || '0') + (frac ? '.' + frac : ''));
    if (!isFinite(n)) return null;
    return negativo ? -n : n;
  }

  // Número seguro: cualquier basura (null, "", "abc", NaN, Infinity) → 0
  function num(v) {
    var n = parsearNumero(v);
    return n === null ? 0 : n;
  }

  // Número o null (para campos opcionales como equivalenteCOP)
  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    return parsearNumero(v);
  }

  function redondear(n) {
    return Math.round(num(n));
  }

  /* ---------------- formato ---------------- */

  function fmt(n, cur) {
    var v = num(n);
    if (!cur || MONEDAS_VALIDAS.indexOf(cur) === -1) {
      return v.toLocaleString('es-CO', { maximumFractionDigits: 0 }) + (cur ? ' ' + cur : '');
    }
    try {
      return new Intl.NumberFormat(LOCALES[cur] || 'es-CO', {
        style: 'currency', currency: cur, maximumFractionDigits: 0
      }).format(v);
    } catch (e) {
      return cur + ' ' + v.toLocaleString('es-CO', { maximumFractionDigits: 0 });
    }
  }

  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function fechaBonita(iso) {
    if (!esFechaISO(iso)) return iso ? String(iso) : '';
    var p = iso.split('-');
    return Number(p[2]) + ' ' + MESES[Number(p[1]) - 1] + ' ' + p[0];
  }

  function esFechaISO(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  function hoyISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------------- seguridad ---------------- */

  // Escapa texto para insertarlo como CONTENIDO de HTML.
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Solo deja pasar dataURLs de imagen reales. Cualquier otra cosa → null.
  // Esto bloquea inyección de HTML/JS a través del campo "comprobante",
  // que lo puede enviar cualquiera desde el formulario público.
  var RE_IMG = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]{16,}$/;
  function imagenSegura(src) {
    return (typeof src === 'string' && RE_IMG.test(src)) ? src : null;
  }

  /* ---------------- normalización de registros ---------------- */

  // Estado de una donación. Los registros antiguos (sin campo `estado`,
  // creados antes de que existiera la verificación) se consideran
  // verificados para no borrar del sitio lo que ya estaba publicado.
  function estadoDonacion(d) {
    var e = d && d.estado;
    return ESTADOS.indexOf(e) !== -1 ? e : 'verificada';
  }

  // Cuánto representa esta donación en pesos colombianos.
  // null = todavía no se sabe (falta registrar el cambio).
  function copDe(d) {
    if (!d) return null;
    if (d.moneda === 'COP') return num(d.monto);
    var eq = numOrNull(d.equivalenteCOP);
    return eq === null ? null : eq;
  }

  function claveDuplicado(d) {
    return [d.fecha || '', redondear(d.monto), d.moneda || '', String(d.donante || '').trim().toLowerCase()].join('|');
  }

  /* ---------------- motor contable ---------------- */

  /**
   * Calcula TODA la contabilidad a partir de los datos crudos de Firestore.
   * @param {{donaciones:Array, gastos:Array, entregas:Array, reportes:Array}} datos
   * @returns {object} libro contable completo
   */
  function calcular(datos) {
    var donaciones = Array.isArray(datos && datos.donaciones) ? datos.donaciones : [];
    var gastos = Array.isArray(datos && datos.gastos) ? datos.gastos : [];
    var entregas = Array.isArray(datos && datos.entregas) ? datos.entregas : [];
    var reportes = Array.isArray(datos && datos.reportes) ? datos.reportes : [];

    /* --- 1. clasificar donaciones por estado --- */
    var verificadas = [], pendientes = [], rechazadas = [];
    donaciones.forEach(function (d) {
      var e = estadoDonacion(d);
      if (e === 'verificada') verificadas.push(d);
      else if (e === 'pendiente') pendientes.push(d);
      else rechazadas.push(d);
    });

    /* --- 2. ingresos (SOLO donaciones verificadas cuentan como plata real) --- */
    var porMoneda = {};          // {COP:{monto,n}, USD:{monto,n}, ...}
    var recibidoCOP = 0;         // plata que YA está en pesos en Colombia
    var sinConvertir = [];       // divisas todavía en proceso de cambio
    var conComprobante = 0;

    verificadas.forEach(function (d) {
      var m = MONEDAS_VALIDAS.indexOf(d.moneda) !== -1 ? d.moneda : 'COP';
      if (!porMoneda[m]) porMoneda[m] = { monto: 0, n: 0 };
      porMoneda[m].monto += num(d.monto);
      porMoneda[m].n++;
      var c = copDe(d);
      if (c !== null) recibidoCOP += c;
      else sinConvertir.push(d);
      if (imagenSegura(d.comprobante)) conComprobante++;
    });

    /* --- 3. egresos --- */
    var gastadoCOP = 0, gastosSinComprobante = 0;
    var porCategoria = {};
    gastos.forEach(function (g) {
      var v = num(g.monto);
      gastadoCOP += v;
      var cat = (g.categoria && String(g.categoria).trim()) || 'Otros';
      porCategoria[cat] = (porCategoria[cat] || 0) + v;
      if (!imagenSegura(g.comprobante)) gastosSinComprobante++;
    });
    var catsOrdenadas = Object.keys(porCategoria)
      .map(function (c) { return { categoria: c, monto: porCategoria[c] }; })
      .sort(function (a, b) { return b.monto - a.monto; });
    catsOrdenadas.forEach(function (c) {
      c.pct = gastadoCOP > 0 ? Math.round(c.monto / gastadoCOP * 100) : 0;
    });

    /* --- 4. saldo (puede ser negativo: significa que se puso plata propia) --- */
    var saldo = recibidoCOP - gastadoCOP;

    /* --- 5. pendientes de verificación (dinero anunciado, todavía no contado) --- */
    var reportesPendientes = reportes.filter(function (r) { return !r.estado || r.estado === 'pendiente'; });
    var enVerificacionCOP = 0;
    pendientes.forEach(function (d) { var c = copDe(d); if (c !== null) enVerificacionCOP += c; });
    reportesPendientes.forEach(function (r) { if (r.moneda === 'COP') enVerificacionCOP += num(r.monto); });

    /* --- 6. alertas: revisiones automáticas de coherencia --- */
    var alertas = [];
    var hoy = hoyISO();

    if (saldo < 0) {
      alertas.push({
        nivel: 'alta', codigo: 'saldo-negativo',
        texto: 'El saldo es negativo (' + fmt(saldo, 'COP') + '): se ha gastado más de lo que figura recibido en pesos. ' +
               'Suele significar que falta registrar el cambio a COP de alguna donación en divisas, o que hay un gasto mal digitado.'
      });
    }
    if (sinConvertir.length) {
      alertas.push({
        nivel: 'media', codigo: 'sin-conversion',
        texto: sinConvertir.length + ' donación(es) en moneda extranjera no tienen registrado cuánto llegó en pesos. ' +
               'No suman al saldo hasta que completes el campo “Recibido en COP”.'
      });
    }
    if (gastosSinComprobante) {
      alertas.push({
        nivel: gastosSinComprobante > 2 ? 'alta' : 'media', codigo: 'gastos-sin-comprobante',
        texto: gastosSinComprobante + ' gasto(s) no tienen factura o comprobante adjunto. La transparencia del proyecto depende de eso.'
      });
    }
    if (pendientes.length || reportesPendientes.length) {
      alertas.push({
        nivel: 'media', codigo: 'por-verificar',
        texto: (pendientes.length + reportesPendientes.length) + ' movimiento(s) esperan tu verificación. ' +
               'Hasta que los verifiques NO aparecen en la página pública ni suman al recaudo.'
      });
    }

    // Duplicados exactos (mismo día, mismo monto, misma moneda, mismo donante)
    var vistos = {}, duplicados = [];
    verificadas.concat(pendientes).forEach(function (d) {
      var k = claveDuplicado(d);
      if (vistos[k]) { if (duplicados.indexOf(k) === -1) duplicados.push(k); }
      else vistos[k] = true;
    });
    if (duplicados.length) {
      alertas.push({
        nivel: 'alta', codigo: 'duplicados',
        texto: 'Hay ' + duplicados.length + ' posible(s) donación(es) registrada(s) dos veces (misma fecha, monto y donante). Revísalas antes de verificar.'
      });
    }

    // Fechas imposibles
    var futuras = donaciones.concat(gastos).concat(entregas).filter(function (x) {
      return esFechaISO(x.fecha) && x.fecha > hoy;
    }).length;
    if (futuras) {
      alertas.push({ nivel: 'media', codigo: 'fecha-futura', texto: futuras + ' registro(s) tienen fecha en el futuro. Probablemente sea un error de digitación.' });
    }
    var fechasMalas = donaciones.concat(gastos).concat(entregas).filter(function (x) { return !esFechaISO(x.fecha); }).length;
    if (fechasMalas) {
      alertas.push({ nivel: 'alta', codigo: 'fecha-invalida', texto: fechasMalas + ' registro(s) tienen la fecha vacía o dañada; no se ordenan bien en la página.' });
    }

    // Montos imposibles
    var montosMalos = verificadas.filter(function (d) { return num(d.monto) <= 0; }).length +
                      gastos.filter(function (g) { return num(g.monto) <= 0; }).length;
    if (montosMalos) {
      alertas.push({ nivel: 'alta', codigo: 'monto-invalido', texto: montosMalos + ' registro(s) tienen monto cero o negativo.' });
    }

    var entregasSinFoto = entregas.filter(function (e) {
      return !Array.isArray(e.fotos) || !e.fotos.filter(imagenSegura).length;
    }).length;
    if (entregasSinFoto) {
      alertas.push({ nivel: 'baja', codigo: 'entregas-sin-foto', texto: entregasSinFoto + ' entrega(s) no tienen fotos de evidencia.' });
    }

    if (gastadoCOP > 0 && recibidoCOP > 0 && saldo >= 0 && !alertas.some(function (a) { return a.nivel === 'alta'; })) {
      // nada que reportar: la contabilidad cuadra
    }

    var orden = { alta: 0, media: 1, baja: 2 };
    alertas.sort(function (a, b) { return orden[a.nivel] - orden[b.nivel]; });

    /* --- 7. movimientos por mes (para el informe) --- */
    var meses = {};
    function mesDe(iso) { return esFechaISO(iso) ? iso.slice(0, 7) : 'sin-fecha'; }
    verificadas.forEach(function (d) {
      var m = mesDe(d.fecha); meses[m] = meses[m] || { mes: m, ingresosCOP: 0, egresosCOP: 0, nDonaciones: 0, nGastos: 0 };
      var c = copDe(d); if (c !== null) meses[m].ingresosCOP += c;
      meses[m].nDonaciones++;
    });
    gastos.forEach(function (g) {
      var m = mesDe(g.fecha); meses[m] = meses[m] || { mes: m, ingresosCOP: 0, egresosCOP: 0, nDonaciones: 0, nGastos: 0 };
      meses[m].egresosCOP += num(g.monto);
      meses[m].nGastos++;
    });
    var porMes = Object.keys(meses).sort().map(function (k) { return meses[k]; });

    return {
      generado: new Date().toISOString(),
      donaciones: { verificadas: verificadas, pendientes: pendientes, rechazadas: rechazadas, total: donaciones.length },
      ingresos: {
        porMoneda: porMoneda,
        recibidoCOP: recibidoCOP,
        sinConvertir: sinConvertir,
        nVerificadas: verificadas.length,
        nConComprobante: conComprobante
      },
      egresos: {
        totalCOP: gastadoCOP,
        porCategoria: catsOrdenadas,
        n: gastos.length,
        nSinComprobante: gastosSinComprobante
      },
      saldo: saldo,
      enVerificacion: {
        nDonaciones: pendientes.length,
        nReportes: reportesPendientes.length,
        totalCOPAproximado: enVerificacionCOP,
        reportes: reportesPendientes
      },
      entregas: { n: entregas.length, nSinFoto: entregasSinFoto },
      porMes: porMes,
      alertas: alertas,
      cuadra: alertas.filter(function (a) { return a.nivel === 'alta'; }).length === 0
    };
  }

  /**
   * Resumen compacto (sin imágenes) para enviarle a la IA auditora.
   * Nunca incluye fotos ni datos bancarios.
   */
  function resumenParaIA(libro, datos) {
    var MAX = 250;
    var don = (datos.donaciones || []).slice(0, MAX).map(function (d) {
      return {
        fecha: d.fecha, donante: d.donante || 'Anónimo', monto: num(d.monto),
        moneda: d.moneda, cop: copDe(d), estado: estadoDonacion(d),
        comprobante: !!imagenSegura(d.comprobante)
      };
    });
    var gas = (datos.gastos || []).slice(0, MAX).map(function (g) {
      return {
        fecha: g.fecha, descripcion: String(g.descripcion || '').slice(0, 120),
        categoria: g.categoria || 'Otros', montoCOP: num(g.monto),
        comprobante: !!imagenSegura(g.comprobante)
      };
    });
    var ent = (datos.entregas || []).slice(0, MAX).map(function (e) {
      return {
        fecha: e.fecha, lugar: String(e.lugar || '').slice(0, 80),
        descripcion: String(e.descripcion || '').slice(0, 160),
        fotos: Array.isArray(e.fotos) ? e.fotos.filter(imagenSegura).length : 0
      };
    });
    return {
      totales: {
        recaudadoPorMoneda: libro.ingresos.porMoneda,
        recibidoEnCOP: libro.ingresos.recibidoCOP,
        gastadoCOP: libro.egresos.totalCOP,
        saldoCOP: libro.saldo,
        donacionesVerificadas: libro.ingresos.nVerificadas,
        donacionesPorVerificar: libro.enVerificacion.nDonaciones,
        reportesPorVerificar: libro.enVerificacion.nReportes,
        entregas: libro.entregas.n
      },
      gastoPorCategoria: libro.egresos.porCategoria,
      porMes: libro.porMes,
      alertasAutomaticas: libro.alertas,
      movimientos: { donaciones: don, gastos: gas, entregas: ent },
      truncado: (datos.donaciones || []).length > MAX || (datos.gastos || []).length > MAX
    };
  }

  /* ---------------- exportación a CSV ---------------- */

  function csvCampo(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // evita fórmulas en Excel
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function aCSV(filas) {
    return '﻿' + filas.map(function (f) { return f.map(csvCampo).join(';'); }).join('\r\n');
  }

  global.Contabilidad = {
    MONEDAS_VALIDAS: MONEDAS_VALIDAS,
    ESTADOS: ESTADOS,
    num: num, numOrNull: numOrNull, redondear: redondear, parsearNumero: parsearNumero,
    fmt: fmt, fechaBonita: fechaBonita, esFechaISO: esFechaISO, hoyISO: hoyISO,
    esc: esc, imagenSegura: imagenSegura,
    estadoDonacion: estadoDonacion, copDe: copDe,
    calcular: calcular, resumenParaIA: resumenParaIA,
    aCSV: aCSV
  };

})(typeof window !== 'undefined' ? window : globalThis);
