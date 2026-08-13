# 🤝🇨🇴 Puente Solidario — Guía rápida

Sitio de transparencia de donaciones para los damnificados del terremoto de **Pereira**.

| Archivo | Qué es |
|---|---|
| `index.html` | La página pública que ven los donantes (recaudo, gastos, entregas, comprobantes) |
| `admin.html` | Tu panel privado: verificar, registrar y llevar la contabilidad |
| `contabilidad.js` | El "cerebro" de las cuentas: calcula totales, saldo y alertas. **Lo usan las dos páginas** |
| `firebase-config.js` | Claves de conexión a Firebase (son públicas por diseño, no son secretas) |
| `firestore.rules` | Reglas de seguridad. **Hay que pegarlas a mano en la consola de Firebase** |
| `netlify/functions/` | Las dos funciones de IA: leer comprobantes y auditar la contabilidad |

---

## ✅ Todo está publicado y funcionando

El código está en GitHub y desplegado en Netlify, y las reglas de seguridad ya están
publicadas en Firebase. No te queda ningún paso pendiente.

### Quién puede administrar

Solo estos dos correos:

- `santiagoclavijo31@gmail.com`
- `lauresstrepo1717@gmail.com`

> ⚠️ Las reglas exigen el **correo exacto**, no basta con "estar registrado". Antes
> cualquiera podía crearse una cuenta con la clave pública de Firebase y escribir en la
> base de datos: **eso ya está cerrado.**
>
> Para añadir o quitar a alguien hay que cambiarlo en **tres sitios** y volver a publicar:
> la lista `esAdmin()` de `firestore.rules` y la constante `ADMINS_POR_DEFECTO` de los dos
> archivos de `netlify/functions/`. Si se cambia solo uno, esa persona podrá guardar datos
> pero no usar la IA (o al revés). Pídemelo y lo hago de una vez.

---

## ✅ Cómo funciona la verificación de donaciones

**Regla de oro: nada se publica hasta que tú lo verifiques.**

```
Alguien dona
     │
     ├─ te avisa desde la página  →  entra a "📨 Reportadas por donantes"
     └─ la registras tú           →  entra a "📥 Registradas por ti"
                                          │
                              pestaña ✅ POR VERIFICAR
                                          │
                        revisas el comprobante (con ayuda de la IA)
                        confirmas en el banco que el dinero llegó
                                          │
                              ✓ Verificar y publicar
                                          │
                    aparece en la página pública y suma al saldo
```

- Mientras está en verificación **no aparece en la página** y **no suma a las cuentas**.
- La página pública dice cuántos aportes hay en verificación, para que nadie piense
  que estás ocultando algo.
- Si algo no cuadra, puedes **Rechazar**: queda guardado pero nunca se publica.
- El número rojo en la pestaña te dice cuántas cosas están esperándote.

---

## 🧮 La contabilidad

La pestaña **🧮 Contabilidad** es tu libro de cuentas. Ahí ves:

- Recaudo por moneda, recibido en pesos, gastado, saldo y entregas.
- Qué donaciones en dólares **faltan por convertir** a pesos (no suman hasta que
  registres cuánto llegó).
- El gasto por categoría y el movimiento mes a mes.
- **Revisión automática**: el sistema revisa solo si hay saldo negativo, gastos sin
  factura, donaciones duplicadas, fechas imposibles, montos en cero…
- **🤖 Auditoría con IA**: Claude lee tu libro completo y te explica en español
  qué está bien, qué falta y qué corregir, y hasta te redacta un mensaje para
  publicar a los donantes.
- **Copia de seguridad**: descarga todo en CSV (se abre en Excel).
- **Historial**: cada cosa que haces en el panel queda registrada y **no se puede borrar**,
  ni siquiera por ti. Es tu respaldo si alguien alguna vez cuestiona las cuentas.

> **Importante:** los números NUNCA los calcula la IA. Los calcula el archivo
> `contabilidad.js` de forma exacta. La IA solo lee comprobantes e interpreta el
> resultado. Así las cuentas no pueden "inventarse".

---

## 🤖 La IA: qué hace y qué necesita

1. **Leer comprobantes**: al adjuntar una foto en Donaciones o Gastos —o al pulsar
   "🤖 Leer con IA" en un reporte de un donante— la IA extrae fecha, monto, moneda,
   donante y categoría, y rellena los campos. Tú revisas y guardas.
2. **Auditar la contabilidad**: botón "Auditar mis cuentas con IA".

Ambas cosas pasan por funciones en Netlify que **comprueban que quien llama seas tú**
(el correo de administrador) antes de gastar un solo crédito de la API.

**La clave `ANTHROPIC_API_KEY` ya está configurada en Netlify.** Si alguna vez hay
que cambiarla: Netlify → tu sitio → *Site configuration → Environment variables*.
Si falta o se queda sin saldo, la página te lo dice con claridad y todo lo demás
sigue funcionando (llenas los campos a mano).

---

## 🎨 Las imágenes de la marca

Las 20 ilustraciones que pusiste en `assets/` ya están recortadas sin fondo blanco y
puestas en la página: el logo en la cabecera, la franja de las manos bajo el título, los
iconos de cada necesidad y de cada categoría de gasto, los símbolos de Pereira (el
viaducto, el Bolívar, el paisaje cafetero) y el sello «Unidos por Pereira» en el pie.

También se generaron:

- El **icono de la pestaña del navegador** (el corazón con la bandera) y el icono para
  cuando alguien guarda la página en la pantalla de inicio del celular.
- La **vista previa al compartir el enlace**: cuando pegues
  `puente-solidario.netlify.app` en WhatsApp, sale una tarjeta con el logo y las manos
  en vez de un enlace pelado. Vale la pena para difundir la campaña.

> Los archivos originales de 4096 px pesan unos 190 MB entre todos. Se quedan en tu
> computador y **no se suben** al sitio: en la web van copias optimizadas que, todas
> juntas, pesan menos de 600 KB, para que la página cargue rápido con datos móviles.
> Si algún día borras la carpeta, avísame antes: son los archivos fuente.

---

## 📱 El día a día

1. **Entra a la página pública** un donante y sube su comprobante → te aparece en
   ✅ Por verificar con un número rojo.
2. **Compruebas en el banco** que el dinero llegó → "✓ Verificar y publicar".
3. **Compras ayudas** → 🧾 Gastos → descripción, monto en COP y foto de la factura.
4. **Entregas** → 📸 Entregas → lugar, descripción y hasta 4 fotos.
5. **Una vez por semana** → 🧮 Contabilidad → "Auditar mis cuentas con IA" y descarga
   el CSV como respaldo.

---

## Notas importantes

- Las fotos se comprimen solas en el navegador y se guardan dentro de la base de datos
  (plan gratuito Spark, sin costos). Máximo 4 fotos por entrega.
- Las donaciones en dólares **no suman al saldo** hasta que escribas cuánto llegó en
  pesos (botón **Editar** de la donación). Mientras tanto la página dice
  "en proceso de cambio", que es lo honesto.
- Si el saldo sale **negativo**, significa que se gastó más de lo que figura recibido:
  casi siempre falta registrar el cambio de una donación en dólares. El sistema te avisa.
- Puedes **editar** donaciones y gastos ya guardados (antes había que borrarlos y volver
  a crearlos).
- El aviso de que son **personas naturales** (no fundación, sin certificados tributarios)
  está visible en la página.
- Todo funciona bien en celular.
