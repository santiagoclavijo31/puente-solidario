# Pruebas automáticas

Comprueban que el sitio funcione antes de subir cualquier cambio.
No hacen falta para que la página funcione: son solo para revisar.

## Cómo ejecutarlas

Desde una terminal, en la carpeta del proyecto:

```bash
node pruebas/verificar.mjs     # sintaxis, motor contable, seguridad, coherencia con las reglas
node pruebas/funciones.mjs     # las dos funciones de Netlify (control de acceso y saneado)
npm install jsdom              # solo la primera vez, para la prueba siguiente
node pruebas/e2e.mjs           # carga las dos páginas en un navegador simulado
```

Todas deben terminar en **0 fallidas**. Si alguna falla, el cambio rompió algo.

## Qué revisa cada una

| Archivo | Revisa |
|---|---|
| `verificar.mjs` | Que el JavaScript no tenga errores de sintaxis; que la contabilidad dé los números exactos (incluido saldo negativo, duplicados y datos corruptos); que `"$250.000"` se lea como 250 000 y no como 250; que los comprobantes falsos o maliciosos se rechacen; que los campos que escribe la web coincidan con lo que permiten las reglas de Firestore |
| `funciones.mjs` | Que un usuario autenticado que **no** sea el administrador reciba 401 y no gaste créditos de la API; que la respuesta de la IA se sanee (fechas, monedas y categorías inventadas se descartan); que nunca se envíen imágenes al auditor contable |
| `e2e.mjs` | Que las dos páginas carguen sin errores; que las donaciones pendientes y rechazadas **no** aparezcan en la página pública; que toda donación nueva nazca en estado `pendiente`; que verificar publique y quede en el historial; que eliminar pida confirmación |

Se usa Firebase simulado: **las pruebas nunca tocan la base de datos real.**
