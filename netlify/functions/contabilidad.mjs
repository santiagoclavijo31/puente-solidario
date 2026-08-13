// ================================================================
// Función Netlify: contabilidad   →  POST /api/contabilidad
// ----------------------------------------------------------------
// Auditoría contable con IA. Recibe el libro contable YA CALCULADO
// por contabilidad.js (solo números y texto, nunca fotos) y le pide
// a Claude que lo revise como lo haría un contador: coherencia,
// riesgos, cosas por corregir y un resumen para publicar.
//
// IMPORTANTE: la IA NO calcula ni corrige totales. Los totales los
// calcula el navegador de forma determinista. La IA interpreta,
// audita y redacta. Así las cifras nunca dependen de un modelo.
//
// Variables de entorno en Netlify:
//   ANTHROPIC_API_KEY  (obligatoria)
//   ADMIN_EMAILS       (opcional)
//   MODELO_IA          (opcional)
// ================================================================

import { X509Certificate, createVerify } from "node:crypto";

const PROYECTO = "ayudas-colombia";

// Debe coincidir con la lista esAdmin() de firestore.rules.
const ADMINS_POR_DEFECTO = ["santiagoclavijo31@gmail.com", "lauresstrepo1717@gmail.com"];
const MODELO = process.env.MODELO_IA || "claude-sonnet-4-5";
const MAX_RESUMEN_CHARS = 250_000;
const TIMEOUT_MS = 60_000;

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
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
  if (!apiKey) return json({ error: "Falta configurar ANTHROPIC_API_KEY en Netlify." }, 500);

  let body;
  try { body = await req.json(); }
  catch { return json({ error: "Cuerpo de la petición inválido" }, 400); }

  const { idToken, resumen } = body || {};
  if (!idToken || !resumen) return json({ error: "Faltan datos (resumen o sesión)" }, 400);

  const correoAdmin = await verificarAdmin(idToken);
  if (!correoAdmin) return json({ error: "No tienes permiso. Vuelve a iniciar sesión." }, 401);

  let resumenTxt;
  try { resumenTxt = JSON.stringify(resumen); }
  catch { return json({ error: "El resumen contable no se pudo procesar." }, 400); }
  if (resumenTxt.length > MAX_RESUMEN_CHARS) {
    return json({ error: "Hay demasiados movimientos para auditar de una sola vez." }, 413);
  }
  // Cinturón de seguridad: aquí no debe llegar NUNCA una foto.
  if (/data:image\//.test(resumenTxt)) {
    return json({ error: "El resumen contable no debe incluir imágenes." }, 400);
  }

  const prompt = `Eres el contador auditor de "Puente Solidario", una iniciativa de particulares (no es una ONG) que recauda donaciones para damnificados del terremoto de Pereira, Colombia, y publica todo en una página de transparencia.

Abajo está el LIBRO CONTABLE ya calculado por el sistema, en JSON.

REGLAS ABSOLUTAS:
1. Los totales del JSON son la verdad contable: fueron calculados de forma determinista. NO los recalcules, NO los corrijas, NO inventes cifras nuevas. Si citas un número, cópialo tal cual del JSON.
2. Tu trabajo es INTERPRETAR y AUDITAR: detectar incoherencias, riesgos, cosas mal registradas, faltantes de comprobantes, y explicar qué debe hacer el administrador.
3. Habla en español de Colombia, claro y sencillo, como si le explicaras a una persona sin formación contable. Nada de jerga.
4. Sé honesto: si algo no cuadra, dilo directamente. Si todo está bien, dilo también sin adornos.
5. Ten en cuenta: las donaciones en dólares solo suman al saldo cuando el administrador registra cuántos pesos llegaron después del cambio. Un saldo negativo casi siempre significa que falta registrar ese cambio, o que el administrador puso plata de su bolsillo.
6. Las donaciones "por verificar" NO son plata confirmada: son avisos de donantes que el administrador todavía no ha comprobado.

Responde ÚNICAMENTE con un objeto JSON válido, sin markdown ni texto extra:
{
  "estado": "ok" | "atencion" | "critico",
  "resumen": "2 a 4 frases contando cómo va la contabilidad, con las cifras clave del JSON",
  "hallazgos": [
    { "nivel": "alta" | "media" | "baja", "titulo": "máx 60 caracteres", "detalle": "qué pasa y por qué importa", "accion": "qué hacer, en imperativo y concreto" }
  ],
  "recomendaciones": ["máximo 4 frases sueltas, prácticas"],
  "mensajePublico": "un párrafo corto (máx 400 caracteres) que el administrador podría publicar tal cual en la página para contarle a los donantes cómo va el uso del dinero"
}

Si no hay hallazgos, devuelve "hallazgos": [].
Máximo 6 hallazgos, los más importantes primero.

LIBRO CONTABLE:
${resumenTxt}`;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 2500,
        messages: [{ role: "user", content: [{ type: "text", text: prompt }] }]
      })
    });
  } catch (e) {
    const msg = e.name === "AbortError"
      ? "La IA tardó demasiado en responder. Intenta de nuevo."
      : "No se pudo contactar la API de Claude: " + e.message;
    return json({ error: msg }, 504);
  } finally { clearTimeout(t); }

  if (!resp.ok) {
    const detalle = await resp.text().catch(() => "");
    let amable = `La API de Claude respondió ${resp.status}.`;
    if (resp.status === 401) amable = "La clave ANTHROPIC_API_KEY no es válida. Revísala en Netlify.";
    else if (resp.status === 429) amable = "Se alcanzó el límite de peticiones a la IA. Espera un momento.";
    else if (resp.status === 400 && /credit|balance/i.test(detalle)) amable = "La cuenta de Anthropic no tiene saldo.";
    return json({ error: amable, detalle: detalle.slice(0, 200) }, 502);
  }

  const data = await resp.json().catch(() => null);
  const texto = ((data && data.content) || []).filter(b => b.type === "text").map(b => b.text).join("\n");

  let r;
  try {
    const limpio = texto.replace(/```json|```/g, "").trim();
    const ini = limpio.indexOf("{"), fin = limpio.lastIndexOf("}");
    if (ini < 0 || fin < ini) throw new Error("sin json");
    r = JSON.parse(limpio.slice(ini, fin + 1));
  } catch {
    return json({ error: "La IA respondió en un formato inesperado. Intenta de nuevo.", crudo: texto.slice(0, 300) }, 502);
  }

  const txt = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const informe = {
    estado: ["ok", "atencion", "critico"].includes(r.estado) ? r.estado : "atencion",
    resumen: txt(r.resumen, 1200),
    hallazgos: Array.isArray(r.hallazgos) ? r.hallazgos.slice(0, 6).map(h => ({
      nivel: ["alta", "media", "baja"].includes(h && h.nivel) ? h.nivel : "media",
      titulo: txt(h && h.titulo, 90),
      detalle: txt(h && h.detalle, 600),
      accion: txt(h && h.accion, 300)
    })).filter(h => h.titulo || h.detalle) : [],
    recomendaciones: Array.isArray(r.recomendaciones)
      ? r.recomendaciones.slice(0, 4).map(x => txt(x, 300)).filter(Boolean) : [],
    mensajePublico: txt(r.mensajePublico, 600)
  };

  return json({ ok: true, informe, modelo: MODELO });
};

export const config = { path: "/api/contabilidad" };
