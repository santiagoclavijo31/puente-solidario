// ================================================================
// Función Netlify: analizar-comprobante   →  POST /api/analizar-comprobante
// ----------------------------------------------------------------
// Recibe la foto de un comprobante (base64), comprueba que quien
// llama sea EL administrador (no basta con estar autenticado), y usa
// Claude con visión para extraer los datos del comprobante.
//
// Variables de entorno en Netlify:
//   ANTHROPIC_API_KEY  (obligatoria) → clave de console.anthropic.com
//   ADMIN_EMAILS       (opcional)    → correos admin separados por coma
//   MODELO_IA          (opcional)    → modelo de Claude a usar
// ================================================================

import { X509Certificate, createVerify } from "node:crypto";

const PROYECTO = "ayudas-colombia";

// Debe coincidir con la lista esAdmin() de firestore.rules.
const ADMINS_POR_DEFECTO = ["santiagoclavijo31@gmail.com", "lauresstrepo1717@gmail.com"];
const MODELO = process.env.MODELO_IA || "claude-sonnet-4-5";

// Límite de la imagen que aceptamos (el navegador las comprime a ~0,5 MB).
const MAX_IMG_CHARS = 1_500_000;
const TIMEOUT_MS = 45_000;

const CATEGORIAS = [
  "Alimentos", "Ropa", "Linternas y carpas", "Elementos de aseo",
  "Toallas y cobijas", "Transporte", "Entrega en efectivo", "Otros"
];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });

function admins() {
  const env = (process.env.ADMIN_EMAILS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : ADMINS_POR_DEFECTO;
}

// ---- Verificación de la sesión de Firebase ----
// Se comprueba la FIRMA del token con las claves públicas de Google, aquí mismo.
// Antes se le preguntaba a Google por cada llamada usando la clave web del
// proyecto; hacerlo así evita tener esa clave en el servidor, quita una llamada
// de red por petición y no depende de la cuota de identitytoolkit.

const CERTS = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let cacheCerts = { datos: null, expira: 0 };

async function clavesDeGoogle() {
  if (cacheCerts.datos && Date.now() < cacheCerts.expira) return cacheCerts.datos;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const r = await fetch(CERTS, { signal: ctrl.signal });
    if (!r.ok) return null;
    const datos = await r.json();
    const m = /max-age=(\d+)/.exec(r.headers.get("cache-control") || "");
    cacheCerts = { datos, expira: Date.now() + (m ? Number(m[1]) : 3600) * 1000 };
    return datos;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const desdeBase64Url = s => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/** Devuelve el correo si el token es de un administrador; si no, null. */
async function verificarAdmin(idToken) {
  if (typeof idToken !== "string" || idToken.length < 20 || idToken.length > 8000) return null;
  const partes = idToken.split(".");
  if (partes.length !== 3) return null;

  let cabecera, cuerpo;
  try {
    cabecera = JSON.parse(desdeBase64Url(partes[0]).toString("utf8"));
    cuerpo = JSON.parse(desdeBase64Url(partes[1]).toString("utf8"));
  } catch { return null; }

  // 1. el token tiene que ser de ESTE proyecto y estar vigente
  const ahora = Math.floor(Date.now() / 1000);
  if (cabecera.alg !== "RS256" || !cabecera.kid) return null;
  if (cuerpo.aud !== PROYECTO) return null;
  if (cuerpo.iss !== `https://securetoken.google.com/${PROYECTO}`) return null;
  if (!cuerpo.sub || typeof cuerpo.sub !== "string") return null;
  if (!(Number(cuerpo.exp) > ahora)) return null;
  if (!(Number(cuerpo.iat) <= ahora + 300)) return null;   // margen por relojes desfasados

  // 2. la firma tiene que ser de Google
  const certs = await clavesDeGoogle();
  if (!certs || !certs[cabecera.kid]) return null;
  try {
    const v = createVerify("RSA-SHA256");
    v.update(partes[0] + "." + partes[1]);
    if (!v.verify(new X509Certificate(certs[cabecera.kid]).publicKey, desdeBase64Url(partes[2]))) return null;
  } catch { return null; }

  // 3. y el correo tiene que ser de un administrador
  const correo = String(cuerpo.email || "").toLowerCase();
  return correo && admins().includes(correo) ? correo : null;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return json({ error: "Falta configurar ANTHROPIC_API_KEY en Netlify (Site configuration → Environment variables)." }, 500);
  }

  let body;
  try { body = await req.json(); }
  catch { return json({ error: "Cuerpo de la petición inválido" }, 400); }

  const { imagen, contexto, idToken } = body || {};
  if (!imagen || !idToken) return json({ error: "Faltan datos (imagen o sesión)" }, 400);
  if (typeof imagen !== "string" || imagen.length > MAX_IMG_CHARS) {
    return json({ error: "La imagen es demasiado grande. Tómala de nuevo con menos resolución." }, 413);
  }

  // ---- 1. ¿Es EL administrador quien llama? ----
  const correoAdmin = await verificarAdmin(idToken);
  if (!correoAdmin) {
    return json({ error: "No tienes permiso para usar el análisis con IA. Vuelve a iniciar sesión." }, 401);
  }

  // ---- 2. Preparar la imagen ----
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(imagen);
  if (!match) return json({ error: "Formato de imagen no reconocido" }, 400);
  const [, mediaType, base64Data] = match;

  // ---- 3. Pedirle a Claude que lea el comprobante ----
  const esGasto = contexto === "gasto";
  const prompt = `Analiza esta imagen de un comprobante (puede ser una transferencia bancaria en EE. UU. tipo ACH/Wire, un pago por Bre-B/Nequi/Daviplata/Bancolombia de Colombia, una transferencia internacional, una factura de compra o un recibo).

Contexto: el usuario lo está registrando como ${esGasto ? "un GASTO (compra de ayudas humanitarias en Colombia, en pesos colombianos)" : "una DONACIÓN recibida (normalmente en USD a una cuenta de EE. UU. — Lead Bank — o en pesos colombianos vía Bre-B; puede venir de cualquier país)"}.

Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional ni markdown, con esta estructura exacta:
{
  "tipo": "donacion" | "gasto" | "otro",
  "fecha": "YYYY-MM-DD" o null si no es visible,
  "monto": número (el monto principal de la transacción) o null,
  "moneda": "COP" | "USD" | "CRC" | "EUR" | null,
  "donante": nombre de quien envía/paga si es visible, o null,
  "descripcion": descripción corta y clara de qué es (máx 90 caracteres),
  "categoria": ${JSON.stringify(CATEGORIAS)} → la más adecuada si es un gasto, o null,
  "confianza": número entre 0 y 1,
  "legible": true si la imagen se lee bien, false si está borrosa/cortada,
  "notas": aclaraciones breves si algo no se ve bien, o null
}

Reglas:
- "monto" debe ser un número puro, sin símbolos ni separadores de miles (ej: 250000, no "$250.000").
- Los montos usan a veces punto y a veces coma como separador de miles: interpreta el valor real.
- Pistas de moneda: "COP", "pesos", Bre-B o bancos colombianos (Bancolombia, Nequi, Daviplata, PEXTO, BBVA Colombia) → COP; bancos de EE. UU. (Lead Bank, ACH, Wire) o "USD" → USD; ₡ o "colones" → CRC; € → EUR.
- Si no estás seguro de un dato, pon null y explícalo en "notas". Es preferible dejarlo vacío a inventarlo: esto es contabilidad de dinero donado.`;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json"
      },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 800,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: base64Data } },
            { type: "text", text: prompt }
          ]
        }]
      })
    });
  } catch (e) {
    const msg = e.name === "AbortError"
      ? "La IA tardó demasiado en responder. Intenta de nuevo o llena los campos a mano."
      : "No se pudo contactar la API de Claude: " + e.message;
    return json({ error: msg }, 504);
  } finally {
    clearTimeout(t);
  }

  if (!resp.ok) {
    const detalle = await resp.text().catch(() => "");
    let amable = `La API de Claude respondió ${resp.status}.`;
    if (resp.status === 401) amable = "La clave ANTHROPIC_API_KEY no es válida. Revísala en Netlify.";
    else if (resp.status === 429) amable = "Se alcanzó el límite de peticiones a la IA. Espera un momento e intenta de nuevo.";
    else if (resp.status === 400 && /credit|balance/i.test(detalle)) amable = "La cuenta de Anthropic no tiene saldo. Recárgala en console.anthropic.com.";
    return json({ error: amable, detalle: detalle.slice(0, 200) }, 502);
  }

  const data = await resp.json().catch(() => null);
  const texto = ((data && data.content) || [])
    .filter(b => b.type === "text").map(b => b.text).join("\n");

  // ---- 4. Extraer y sanear el JSON ----
  let r;
  try {
    const limpio = texto.replace(/```json|```/g, "").trim();
    const ini = limpio.indexOf("{"), fin = limpio.lastIndexOf("}");
    if (ini < 0 || fin < ini) throw new Error("sin json");
    r = JSON.parse(limpio.slice(ini, fin + 1));
  } catch {
    return json({ error: "La IA respondió en un formato inesperado. Intenta de nuevo.", crudo: texto.slice(0, 300) }, 502);
  }

  // Interpreta montos escritos de cualquier forma. En Colombia "250.000" son
  // doscientos cincuenta mil, pero "250.00" en inglés son doscientos cincuenta:
  // confundirlos sería equivocarse por mil. Misma regla que en contabilidad.js.
  const numeroOnull = v => {
    if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
    if (typeof v !== "string") return null;
    const s = v.replace(/[^0-9.,]/g, "");
    if (!/[0-9]/.test(s)) return null;
    const comas = (s.match(/,/g) || []).length;
    const puntos = (s.match(/\./g) || []).length;
    const ultComa = s.lastIndexOf(","), ultPunto = s.lastIndexOf(".");
    let dec = -1;
    if (comas && puntos) dec = Math.max(ultComa, ultPunto);
    else if (comas === 1) dec = (s.length - ultComa - 1) === 3 ? -1 : ultComa;
    else if (puntos === 1) dec = (s.length - ultPunto - 1) === 3 ? -1 : ultPunto;
    const entero = (dec >= 0 ? s.slice(0, dec) : s).replace(/[.,]/g, "");
    const frac = (dec >= 0 ? s.slice(dec + 1) : "").replace(/[.,]/g, "");
    const n = parseFloat((entero || "0") + (frac ? "." + frac : ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const textoOnull = (v, max) => (typeof v === "string" && v.trim()) ? v.trim().slice(0, max) : null;

  const resultado = {
    tipo: ["donacion", "gasto", "otro"].includes(r.tipo) ? r.tipo : "otro",
    fecha: (typeof r.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha)) ? r.fecha : null,
    monto: numeroOnull(r.monto),
    moneda: ["COP", "USD", "CRC", "EUR"].includes(r.moneda) ? r.moneda : null,
    donante: textoOnull(r.donante, 80),
    descripcion: textoOnull(r.descripcion, 120),
    categoria: CATEGORIAS.includes(r.categoria) ? r.categoria : null,
    confianza: (typeof r.confianza === "number" && r.confianza >= 0 && r.confianza <= 1) ? r.confianza : null,
    legible: r.legible === false ? false : true,
    notas: textoOnull(r.notas, 300)
  };

  return json({ ok: true, resultado });
};

export const config = { path: "/api/analizar-comprobante" };
