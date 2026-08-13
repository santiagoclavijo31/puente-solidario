# Puente Solidario · Unidos por Pereira

Sitio de **transparencia de donaciones** para las personas damnificadas por el terremoto
en **Pereira, Colombia**. Iniciativa de particulares (no es una ONG): aquí se publica
cuánto entra, en qué se gasta y a quién llega, con los comprobantes a la vista.

🌐 https://puente-solidario.netlify.app

## Cómo funciona

- **Toda donación pasa por verificación.** La reporte un donante o la registre el
  administrador, entra en estado `pendiente` y no aparece publicada ni suma a las cuentas
  hasta que el administrador confirma en el banco que el dinero llegó. La página pública
  dice cuántos aportes están en verificación.
- **Las cuentas las calcula el código, no la IA.** Todos los totales salen de
  `contabilidad.js` de forma determinista. La IA (Claude) solo lee los comprobantes y
  audita el libro ya calculado.
- **Todo queda registrado.** Cada acción del panel se guarda en un historial que no se
  puede editar ni borrar.

## Estructura

| Archivo | Qué es |
|---|---|
| `index.html` | Página pública: recaudo, gastos, entregas y comprobantes |
| `admin.html` | Panel privado: bandeja de verificación, registros y contabilidad |
| `contabilidad.js` | Motor de cálculo compartido por ambas páginas (totales, saldo, alertas) |
| `firestore.rules` | Reglas de seguridad de la base de datos |
| `netlify/functions/` | Lectura de comprobantes y auditoría contable con la API de Claude |
| `pruebas/` | Pruebas automáticas (`node pruebas/verificar.mjs`) |

Stack: HTML/CSS/JS sin frameworks · Firebase (Firestore + Auth) · Netlify Functions · API de Claude.

Ver `AGENTS.md` para el contexto técnico completo y `GUIA - LEEME PRIMERO.md` para el uso diario.
