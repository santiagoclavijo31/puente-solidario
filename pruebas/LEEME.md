# Pruebas automáticas

Comprueban que el sitio funcione antes de subir cualquier cambio.
No hacen falta para que la página funcione: son solo para revisar.

## Las que no tocan nada (ejecútalas siempre)

```bash
node pruebas/verificar.mjs     # sintaxis, contabilidad, seguridad, imágenes, coherencia
node pruebas/funciones.mjs     # las funciones de Netlify: peticiones mal formadas y tokens falsos
node pruebas/reglas.mjs        # las reglas de Firestore, con el simulador oficial de Firebase
node pruebas/sesion.mjs        # la verificacion de sesion, con un token de Firebase de verdad
npm install jsdom              # solo la primera vez, para la siguiente
node pruebas/e2e.mjs           # carga las dos páginas en un navegador simulado
```

Todas deben terminar en **0 fallidas**.

## Las que sí tocan cosas de verdad (para revisiones a fondo)

```bash
# 1) levanta el sitio en tu computador
python -m http.server 8099

# 2) en otra terminal
node pruebas/navegador.mjs     # abre Chrome de verdad y hace el recorrido completo
node pruebas/intruso.mjs       # crea un usuario cualquiera y comprueba que no puede nada
```

`navegador.mjs` **escribe un reporte de prueba en la base de datos real y lo borra al
terminar**; `intruso.mjs` y `sesion.mjs` crean cuentas temporales y las eliminan. Todas
dejan las cosas como estaban, pero conviene saberlo antes de ejecutarlas.

Las pruebas que consultan el proyecto reutilizan la sesión de la herramienta oficial de
Firebase que ya tienes en el computador (`pruebas/acceso-google.mjs`). **En este
repositorio no hay guardada ninguna credencial.** Si nunca has entrado, ejecuta primero
`npx firebase-tools login`.

## Qué revisa cada una

| Archivo | Revisa |
|---|---|
| `verificar.mjs` | Que el JavaScript no tenga errores; que la contabilidad dé cifras exactas (saldo negativo, duplicados, datos corruptos); que `"$250.000"` se lea como 250 000 y no como 250; que los comprobantes maliciosos se rechacen; que las imágenes existan y sus proporciones sean correctas; que la lista de administradores coincida en los tres sitios donde vive |
| `funciones.mjs` | Que las funciones rechacen peticiones mal formadas, imágenes gigantes y cualquier token inventado, sin llegar nunca a gastar créditos de la API |
| `sesion.mjs` | Que la verificación de sesión acepte un token real de Firebase y rechace los falsificados (firma alterada, otro proyecto, caducado, fabricado a mano); que la respuesta de la IA se sanee (fechas, monedas y categorías inventadas se descartan); que nunca se envíen imágenes al auditor contable. **Crea una cuenta temporal y la borra** |
| `reglas.mjs` | 40 casos contra el simulador de Firebase: quién puede escribir, qué datos se aceptan, qué queda bloqueado. **No escribe nada**, solo evalúa las reglas |
| `e2e.mjs` | Que las dos páginas carguen; que lo pendiente y lo rechazado **no** aparezca en público; que toda donación nazca `pendiente`; que verificar publique y quede en el historial; que eliminar pida confirmación |
| `navegador.mjs` | El recorrido real en Chrome: un donante envía su reporte, llega a la base de datos, **no** se publica ni suma al recaudo; el panel pide contraseña y no filtra datos; las imágenes cargan y la carga diferida funciona |
| `intruso.mjs` | Que alguien que se registre por su cuenta con la clave pública de Firebase **no pueda escribir nada, ni leer los reportes, ni usar la IA** |

## Lo único que no se puede probar aquí

Que la IA **acierte** leyendo un comprobante y auditando las cuentas (el camino
"positivo"). Hace falta una sesión de administrador de verdad, y eso pide la contraseña.

`pruebas/ia.mjs` intenta obtenerla firmando un token con la cuenta de servicio del
proyecto, pero por defecto Google no lo permite. Para habilitarlo habría que darle a tu
usuario el rol *Creador de tokens de cuenta de servicio* en la consola de Google Cloud.

Mientras tanto, se comprueba a mano en 30 segundos: entra al panel, adjunta la foto de
un comprobante en Donaciones y mira si la IA rellena fecha, monto y donante.
