# 🇨🇷🤝🇨🇴 Puente Solidario — Guía rápida

Tu sitio de transparencia de donaciones ya está construido **y conectado a Firebase**.

| Archivo | Qué es |
|---|---|
| `index.html` | La página pública que ven los donantes (recaudo, gastos, entregas, comprobantes) |
| `admin.html` | El panel privado donde ustedes dos registran todo |
| `firebase-config.js` | Las claves de conexión (ya tiene las claves reales del proyecto "Ayudas Colombia") |
| `firestore.rules` | Reglas de seguridad (ya publicadas en Firebase: todos leen, solo ustedes escriben) |
| `firebase.json` | Configuración para publicar el sitio en internet con Firebase Hosting |

## ✅ Lo que ya quedó hecho (Claude lo configuró por ti)

- App web **puente-solidario** registrada en el proyecto **Ayudas Colombia**
- Claves reales pegadas en `firebase-config.js`
- Base de datos **Firestore** creada (modo producción)
- **Reglas de seguridad publicadas**: cualquiera puede ver la página, solo usuarios autenticados pueden registrar/borrar datos
- Inicio de sesión por **correo y contraseña habilitado**

## 🔑 El ÚNICO paso que te falta: crear los 2 usuarios

Por seguridad, las contraseñas debes escribirlas tú (Claude no maneja contraseñas).

1. Entra a https://console.firebase.google.com/project/ayudas-colombia/authentication/users
2. Clic en **Agregar usuario**
3. Escribe tu correo y una contraseña segura → **Agregar usuario**
4. Repite con el correo de tu compañero/a

Con eso, abre `admin.html`, inicia sesión y en la pestaña **⚙️ Cómo donar**
escribe los datos reales de las cuentas (SINPE, banco, etc.). ¡Ya puedes registrar
donaciones, gastos y entregas!

## 🌐 Publicación: GitHub + Netlify (con IA integrada)

El sitio se publica con **Netlify** conectado al repositorio de **GitHub**
(`puente-solidario`). Cada vez que cambie el código en GitHub, Netlify
actualiza el sitio solo. **Los datos (donaciones, gastos, fotos) NO necesitan
nada de esto**: se guardan en Firebase y aparecen solos en la página.

## 🤖 El análisis de comprobantes con IA

En `admin.html`, al adjuntar la foto de un comprobante o factura, la IA
(Claude) la lee y rellena automáticamente fecha, monto, moneda, donante,
descripción y categoría. Tú solo revisas y pulsas Guardar.

Cómo funciona por dentro: la foto viaja a una función en Netlify
(`netlify/functions/analizar-comprobante.mjs`) que primero verifica que quien
llama haya iniciado sesión como administrador, y luego consulta la API de
Claude. Tu clave de la API vive **solo en Netlify**, nunca en la página.

**Paso que solo puedes hacer tú** (Claude no maneja claves):
en Netlify → tu sitio → **Site configuration → Environment variables →
Add a variable** → clave `ANTHROPIC_API_KEY`, valor = tu API key de
https://console.anthropic.com → guarda y haz **Deploy → Trigger deploy**
para que la tome. Sin esta variable, la IA muestra un aviso y todo lo demás
sigue funcionando normal (llenas los campos a mano).

## 📱 Cómo se usa en el día a día

1. Llega una donación → `admin.html` → **📥 Donaciones** → registrarla con foto
   del comprobante. Si aún no cambiaste el dinero a pesos, deja vacío el campo
   "recibido en COP" y complétalo después.
2. Compran algo → **🧾 Gastos** → descripción, monto en COP y foto de la factura.
3. Entregan las ayudas → **📸 Entregas** → lugar, descripción y hasta 4 fotos.
4. La página pública se actualiza sola: totales, saldo, comprobantes y galería.

## Notas importantes

- Las fotos se comprimen automáticamente en el navegador y se guardan dentro de
  la base de datos (plan gratuito Spark, sin costos).
- El aviso de que son **personas naturales** (no fundación) ya está visible en la
  página, junto con la nota de que no se emiten certificados tributarios.
- La página funciona perfecto en celulares.
- Mientras no crees los usuarios, la página pública ya funciona (mostrará ceros
  hasta que registren la primera donación).
