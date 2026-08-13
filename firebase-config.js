// ============================================================
// CONFIGURACIÓN DE FIREBASE — Puente Solidario
// ============================================================
// Identifican el proyecto de Firebase "ayudas-colombia".
// Consola de Firebase ➜ Configuración del proyecto ➜ Tus apps ➜ App web.
//
// ⚠️ SI GITHUB AVISA DE UNA "GOOGLE API KEY EXPUESTA", ES ESTA.
//
// No es un secreto y no hay que rotarla: `apiKey` es la clave web de
// Firebase y va DENTRO de la página, a la vista de cualquiera. Es así por
// diseño: solo sirve para decirle a Google a qué proyecto se dirige el
// navegador. Google lo documenta explícitamente.
//
// Lo que impide que alguien haga daño con ella NO es ocultarla, sino:
//   1. firestore.rules → solo los correos de administrador pueden escribir;
//      cualquier otro, aunque tenga cuenta, no puede tocar nada.
//   2. La clave está limitada a APIs de Firebase (no sirve para servicios
//      facturables como Maps).
//   3. Las funciones de Netlify ya NO usan esta clave: verifican la sesión
//      comprobando la firma del token con las claves públicas de Google.
//
// Lo que SÍ es secreto de verdad (ANTHROPIC_API_KEY) vive solo en las
// variables de entorno de Netlify y nunca ha estado en este repositorio.
// ============================================================

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyCG0yGzhcANq0z9S2CV4MGKCVWj4pWjM7U",
  authDomain: "ayudas-colombia.firebaseapp.com",
  projectId: "ayudas-colombia",
  storageBucket: "ayudas-colombia.firebasestorage.app",
  messagingSenderId: "532609184838",
  appId: "1:532609184838:web:1ea86dfca2b204e5e38647"
};
