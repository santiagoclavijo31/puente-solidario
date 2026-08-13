# CONTEXTO DEL PROYECTO — Puente Solidario (Unidos por Pereira)

> Archivo de contexto para agentes de IA (VS Code, Copilot, Cursor, Claude, etc.).
> Última actualización: 2026-08-13 (revisión completa: verificación de donaciones + contabilidad + seguridad).

## Qué es

Sitio de **transparencia de donaciones** para damnificados del terremoto en **Pereira, Colombia**,
administrado por particulares (no es ONG). Página pública de rendición de cuentas + panel
privado de administración + lectura de comprobantes y auditoría contable con IA.

- **Sitio en producción:** https://puente-solidario.netlify.app
- **Panel admin:** https://puente-solidario.netlify.app/admin.html
- **Repositorio:** https://github.com/santiagoclavijo31/puente-solidario (público, rama `main`)
- **Deploy:** Netlify conectado al repo — **cada push a `main` publica automáticamente**.
- Esta carpeta local (`WEB DE AYUDAS COLOMBIA`) es la copia de trabajo.

## ⚠️ ESTADO PENDIENTE (leer primero)

1. **Código ya subido a `main` y desplegado por Netlify** (revisión del 2026-08-13).
2. **`firestore.rules` hay que republicarlas A MANO** en la consola de Firebase
   (Firestore → Reglas → pegar el archivo → Publicar). Mientras no se haga:
   el sitio funciona, pero sigue vigente el permiso viejo (`request.auth != null`,
   que deja escribir a CUALQUIER cuenta creada con la clave web pública) y la
   colección `auditoria` es rechazada, así que el historial no se guarda
   (falla en silencio, por diseño: `auditar()` va en try/catch).
3. **Administradores** (ambos existen ya en Firebase Auth):
   `santiagoclavijo31@gmail.com` y `lauresstrepo1717@gmail.com`.
   La lista está en TRES sitios y hay que mantenerlos sincronizados:
   `esAdmin()` de `firestore.rules` y `ADMINS_POR_DEFECTO` de las dos funciones
   de `netlify/functions/`. Hay una prueba que comprueba que coinciden
   (`pruebas/verificar.mjs`). En Netlify se puede sobrescribir con la variable
   de entorno `ADMIN_EMAILS` (correos separados por comas).

> Orden importante si alguna vez se repite el proceso: **primero el código, después las
> reglas.** Al revés se rompe el panel, porque las reglas nuevas exigen el campo `estado`
> en `/donaciones` y el código viejo no lo escribe.

## Arquitectura

```
index.html      Página pública (CSS+JS inline). Solo muestra donaciones VERIFICADAS.
admin.html      Panel privado (login Firebase Auth). Bandeja de verificación, CRUD, contabilidad.
contabilidad.js MOTOR DE CÁLCULO COMPARTIDO por las dos páginas. Única fuente de verdad
                de los números (totales, saldo, alertas, duplicados) + esc/imagenSegura.
firebase-config.js   Claves web del proyecto Firebase (públicas por diseño).
firestore.rules      Reglas de seguridad (hay que publicarlas a mano en la consola).
firebase.json        Config heredada de Firebase Hosting (no se usa; el hosting es Netlify).
netlify.toml         publish "." + functions "netlify/functions" (bundler esbuild).
netlify/functions/analizar-comprobante.mjs   POST /api/analizar-comprobante  (visión)
netlify/functions/contabilidad.mjs           POST /api/contabilidad          (auditoría)
GUIA - LEEME PRIMERO.md   Guía para el dueño (actualizada).
```

- **Firebase** (proyecto `ayudas-colombia`, plan gratuito Spark):
  Firestore `(default)` nam5, Auth email/contraseña. **No se usa Storage**: las fotos se
  comprimen en el navegador (canvas → JPEG dataURL) y se guardan como string base64 dentro
  del documento (límite 1 MB/doc; el cliente corta en 950 000 caracteres).
- **Netlify** (proyecto `puente-solidario`): var de entorno `ANTHROPIC_API_KEY` ya configurada.
  Opcionales: `ADMIN_EMAILS` (lista separada por comas) y `MODELO_IA`.

## REGLA CENTRAL: toda donación pasa por verificación

**Nada llega al público sin que el administrador lo verifique.**

```
público → /reportes (estado 'pendiente')  ─┐
                                           ├─→ bandeja "✅ Por verificar" del admin
admin  → /donaciones (estado 'pendiente') ─┘         │
                                                     ├─ Verificar → estado 'verificada'
                                                     └─ Rechazar  → 'rechazado'/'rechazada'
```

- `index.html` solo pinta las donaciones con `estado === 'verificada'` y publica cuántas
  hay en verificación (transparencia).
- **Compatibilidad**: un documento SIN campo `estado` se considera `'verificada'`
  (`Contabilidad.estadoDonacion`), para no despublicar lo que ya existía.
- Verificar un reporte crea la donación ya `'verificada'` con `origen:'reporte'` y `reporteId`.

## Colecciones de Firestore

| Colección | Campos | Acceso |
|---|---|---|
| `donaciones` | fecha (YYYY-MM-DD), donante (≤80), monto (num>0), moneda (COP/USD/CRC/EUR), equivalenteCOP (num/null), comprobante (dataURL/null), **estado** ('pendiente'/'verificada'/'rechazada'), origen ('admin'/'reporte'), reporteId, creado, verificadoEn, actualizado | lectura pública, escritura **solo correo admin** |
| `gastos` | fecha, descripcion (≤200), categoria, monto (COP>0), comprobante, creado, actualizado | lectura pública, escritura admin |
| `entregas` | fecha, lugar, descripcion, fotos (≤4 dataURL), creado, actualizado | lectura pública, escritura admin |
| `config/general` | contacto, necesidades[], cuentas[{pais,titulo,datos[[k,v]],nota}], actualizado | lectura pública, escritura admin |
| `reportes` | fecha, nombre (≤80), monto (num>0), moneda (+'OTRA'), comprobante, mensaje (≤300), estado ('pendiente'/'aprobado'/'rechazado'), creado | **create público** (muy validado), read/update/delete solo admin |
| `auditoria` | accion, coleccion, docId, detalle, usuario, creado | **solo admin**, y es de **solo agregar**: update/delete siempre denegados |

Si `config/general` no existe, `index.html` usa `CONFIG_BASE` con las cuentas reales:
- 🇨🇴 Llave Bre-B: Laura Sofia Restrepo Grisales · PEXTO COLOMBIA SAS · `@ARQLAURARESTREPO17`
- 🇺🇸 ACH/Wire: Laura Sofia Restrepo Grisales · Lead Bank · Cta 211103744974 · ABA 101019644

## La alerta de GitHub por la "Google API key"

Es `apiKey` de `firebase-config.js`, la **clave web de Firebase**. Va dentro de la página
por diseño y no hay que rotarla: solo identifica el proyecto ante Google. GitHub la marca
porque su escáner no distingue una clave web de Firebase de una clave de servicio.

Lo que sí se hizo al respecto:

- Las **funciones de Netlify ya no la usan**. Antes preguntaban a
  `identitytoolkit/accounts:lookup` con la clave en cada petición; ahora verifican el
  token localmente: comprueban la firma RS256 contra las claves públicas de Google
  (`securetoken@system.gserviceaccount.com`, cacheadas según su `Cache-Control`), más
  `aud`, `iss`, `exp` e `iat`. Menos latencia, sin clave en el servidor y sin depender de
  la cuota de identitytoolkit. Probado con tokens reales en `pruebas/sesion.mjs`.
- Las **pruebas no guardan ninguna credencial**: `pruebas/acceso-google.mjs` reutiliza la
  sesión de la herramienta oficial de Firebase que ya está en el computador, y si caducó,
  la renueva ejecutando un comando de `firebase-tools`.

Pendiente (decisión del dueño, en la consola de Google):

- **Desactivar el registro público** (Authentication → Settings → User actions). Hoy
  `client.permissions` está vacío, así que cualquiera puede crearse una cuenta con la
  clave web. No sirve de nada para atacar (las reglas lo bloquean todo), pero permite
  ensuciar la lista de usuarios. Los dos administradores se crean a mano, así que
  desactivarlo no afecta a nada. Ojo: `pruebas/sesion.mjs` e `intruso.mjs` crean cuentas
  temporales; si se desactiva, esas pruebas se saltan solas.
- **Restringir la clave por dominio** (`puente-solidario.netlify.app`, `localhost`). Ahora
  ya se puede: ninguna función de servidor la usa.

## Seguridad (no relajar sin pensarlo)

- **`esAdmin()` exige el correo exacto**, no solo `request.auth != null`. Motivo: con la clave
  web pública cualquiera puede crearse una cuenta vía REST y antes eso daba permiso de escritura.
- Las funciones de Netlify **también** comprueban el correo (no basta con un token válido),
  para no quemar créditos de la API.
- **`comprobante` debe ser un dataURL de imagen**, validado en las reglas (regex) y otra vez al
  pintar (`Contabilidad.imagenSegura`). Ese campo lo puede escribir cualquiera desde el
  formulario público: sin esto era un vector de XSS en el panel de administración.
- Nada de `onclick` en el HTML generado: se usan `data-accion`/`data-ver` + un listener delegado.
- `Contabilidad.esc()` escapa también comillas, porque se interpola dentro de atributos.

## La IA y la contabilidad

**La IA nunca calcula dinero.** Los totales salen de `contabilidad.js` (determinista).
La IA hace dos cosas:

1. **Leer comprobantes** (`/api/analizar-comprobante`, Claude con visión): devuelve JSON
   estricto que la función **sanea** (fecha con formato válido, moneda de la lista,
   categoría de la lista, confianza 0–1…). Interpreta montos con separadores de miles
   colombianos: `"250.000"` → 250000, `"250.00"` → 250. Esa lógica está duplicada a
   propósito en `contabilidad.js` (`parsearNumero`) y en la función; si tocas una, toca la otra.
2. **Auditar el libro** (`/api/contabilidad`): recibe el resumen YA CALCULADO
   (`Contabilidad.resumenParaIA`, **sin imágenes**, con un cinturón que rechaza cualquier
   `data:image/`) y devuelve `{estado, resumen, hallazgos[], recomendaciones[], mensajePublico}`.
   El prompt le prohíbe explícitamente recalcular cifras.

Además hay revisiones automáticas **sin IA** en `Contabilidad.calcular().alertas`:
saldo negativo, divisas sin convertir, gastos sin comprobante, duplicados, fechas futuras
o inválidas, montos ≤ 0, entregas sin foto, cosas por verificar.

## Identidad visual (`assets/`)

Kit de ilustraciones generado con IA, en la paleta del proyecto. Conviven dos cosas:

- **Originales**: `assets/hf_*.png`, 20 archivos de 4096 px (~190 MB). Son los archivos
  fuente, viven SOLO en el computador del dueño: están en `.gitignore` a propósito
  (Netlify publica la carpeta entera, subirlos dispararía el peso del sitio).
- **Versiones web**: `assets/<nombre>.png`, 19 piezas con el fondo recortado, en total
  ~600 KB. Son las que usan las páginas.

Cómo se recortó el fondo (por si hay que rehacerlo o añadir piezas):

1. **No vale con borrar todo lo blanco**: perforaría los blancos interiores del dibujo
   (el papel del icono de verificación, la pantalla del móvil, el documento del robot).
   Se hace un **relleno por difusión desde los bordes**, así solo desaparece el blanco
   conectado con el exterior.
2. Los píxeles del contorno (mezcla de color y blanco por el suavizado) reciben
   transparencia parcial y se les **descuenta el blanco mezclado**
   (`real = (observado - 255*(1-a)) / a`), o queda un halo claro alrededor.
3. Después se **rellenan de blanco los huecos encerrados**, cerrando antes los contornos
   con una dilatación. Ojo: hay que devolver el exterior a su sitio dilatándolo de vuelta,
   o esa banda se rellena y aparece un borde blanco (pasó, y se ve al instante poniendo
   el icono sobre fondo azul).
4. Cada pieza se recorta a su contenido y se exporta a ~3x el tamaño al que se ve en
   pantalla, con paleta de color si sale más ligero.
5. El patrón del pie es un mosaico repetible: se midió el periodo del dibujo por
   autocorrelación (FFT) y se recortó exactamente un periodo de una zona limpia.

Los scripts que hicieron esto no están en el repo (fueron de un solo uso, en Python con
Pillow + numpy); el procedimiento de arriba basta para reproducirlos.

**Al usarlas:** `logo-horizontal.png` y `unidos-por-pereira.png` llevan texto azul oscuro,
así que **solo funcionan sobre fondo claro**. Sobre el azul del header va `sello.png`.
Hay una prueba que comprueba que las imágenes referenciadas existen y que el `width`/`height`
declarado coincide con el archivo real.

## Convenciones

- Todo en **español**, monedas con `Intl.NumberFormat`, fechas `YYYY-MM-DD`.
- Sin frameworks ni build step. `contabilidad.js` es un IIFE que expone `window.Contabilidad`.
- Paleta: azul #27427c, amarillo #f5b80c, rojo #c0392b, verde #2e7d4f, fondo #faf8f4.
- El texto público NO menciona Costa Rica ni colones (CRC sigue soportado en el código
  solo por compatibilidad con datos antiguos).
- Aviso legal visible: no es ONG, no genera certificados tributarios.
- El saldo se muestra **tal cual, incluso negativo** (antes se recortaba a 0, lo que ocultaba
  un descuadre).

## Cómo verificar cambios sin desplegar

No hay framework de pruebas en el repo, pero el código es comprobable con Node + jsdom:
`contabilidad.js` se puede cargar con `new Function('window', src)` y las funciones `.mjs`
se importan y se llaman con un `Request` y un `globalThis.fetch` simulado (así se prueba
que bloquean a quien no es administrador). Merece la pena rehacer esas pruebas antes de tocar
la contabilidad o las reglas.

## Tareas sugeridas para el siguiente agente

- [ ] Commit + push de todo lo local y republicar `firestore.rules` en la consola.
- [ ] Probar el flujo real completo: reporte de un donante → leer con IA → verificar → aparece publicado.
- [ ] Opcional: cambiar comprobante al editar (hoy hay que borrar y recrear el registro).
- [ ] Opcional: paginación si las colecciones crecen mucho (hoy se leen completas).
- [ ] Opcional: aviso por correo/WhatsApp cuando entre un reporte nuevo.
