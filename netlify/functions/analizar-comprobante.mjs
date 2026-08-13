// ================================================================
// Función Netlify: analizar-comprobante
// ----------------------------------------------------------------
// Recibe la foto de un comprobante (base64) desde el panel admin,
// verifica que quien llama sea un administrador autenticado en
// Firebase, y usa la API de Claude (Anthropic) con visión para
// extraer los datos: tipo, fecha, monto, moneda, descripción, etc.
//
// Variables de entorno requeridas en Netlify:
//   ANTHROPIC_API_KEY  → tu clave de https://console.anthropic.com
// ================================================================

// Clave web pública del proyecto Firebase (no es secreta; solo
// se usa para VERIFICAR el token del usuario que llama).
const FIREBASE_API_KEY = "AIzaSyCG0yGzhcANq0z9S2CV4MGKCVWj4pWjM7U";

const MODELO = "claude-sonnet-4-5";

const CATEGORIAS = [
  "Alimentos", "Ropa", "Linternas y carpas", "Elementos de aseo",
  "Toallas y cobijas", "Transporte", "Entrega en efectivo", "Otros"
];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });

export default async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Método no permitido" }, 405);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return json({ error: "Falta configurar ANTHROPIC_API_KEY en Netlify (Site configuration → Environment variables)." }, 500);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Cuerpo de la petición inválido" }, 400);
  }

  const { imagen, contexto, idToken } = body || {};
  if (!imagen || !idToken) {
    return json({ error: "Faltan datos (imagen o sesión)" }, 400);
  }

  // ---- 1. Verificar que quien llama es un admin autenticado ----
  try {
    const ver = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken })
      }
    );
    if (!ver.ok) return json({ error: "Sesión no válida. Vuelve a iniciar sesión." }, 401);
    const verData = await ver.json();
    if (!verData.users || !verData.users.length) {
      return json({ error: "Sesión no válida. Vuelve a iniciar sesión." }, 401);
    }
  } catch {
    return json({ error: "No se pudo verificar la sesión" }, 401);
  }

  // ---- 2. Preparar la imagen ----
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(imagen);
  if (!match) {
    return json({ error: "Formato de imagen no reconocido" }, 400);
  }
  const [, mediaType, base64Data] = match;

  // ---- 3. Pedirle a Claude que analice el comprobante ----
  const esGasto = contexto === "gasto";
  const prompt = `Analiza esta imagen de un comprobante (puede ser una transferencia bancaria en EE. UU. tipo ACH/Wire, un pago por Bre-B/Nequi/Daviplata/Bancolombia de Colombia, una transferencia internacional, una factura de compra o un recibo).

Contexto: el usuario lo está registrando como ${esGasto ? "un GASTO (compra de ayudas humanitarias en Colombia, en pesos colombianos)" : "una DONACIÓN recibida (normalmente en USD a una cuenta de EE. UU. — Lead Bank — o en pesos colombianos vía Bre-B; puede venir de cualquier país)"}.

Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional ni markdown, con esta estructura exacta:
{
  "tipo": "donacion" | "gasto" | "otro",
  "fecha": "YYYY-MM-DD" o null si no es visible,
  "monto": número (el monto principal de la transacción) o null,
  "moneda": "CRC" | "USD" | "COP" | null,
  "donante": nombre de quien envía/paga si es visible, o null,
  "descripcion": descripción corta y clara de qué es (máx 90 caracteres),
  "categoria": ${JSON.stringify(CATEGORIAS)} → la más adecuada si es un gasto, o null,
  "confianza": número entre 0 y 1,
  "notas": aclaraciones breves si algo no se ve bien, o null
}

Pistas para la moneda: "COP", "pesos", Bre-B o bancos colombianos (Bancolombia, Nequi, Daviplata, PEXTO, BBVA Colombia) → COP; bancos de EE. UU. (Lead Bank, ACH, Wire) o "USD" → USD; ₡ o "colones" → CRC. Los montos usan a veces punto o coma como separador de miles: interpreta el valor real.`;

  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json"
      },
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
    return json({ error: "No se pudo contactar la API de Claude: " + e.message }, 502);
  }

  if (!resp.ok) {
    const detalle = await resp.text().catch(() => "");
    return json({ error: `La API de Claude respondió ${resp.status}. ${detalle.slice(0, 300)}` }, 502);
  }

  const data = await resp.json();
  const texto = (data.content || [])
    .filter(b => b.type === "text")
    .map(b => b.text)
    .join("\n");

  // ---- 4. Extraer el JSON de la respuesta ----
  let resultado;
  try {
    const limpio = texto.replace(/```json|```/g, "").trim();
    const ini = limpio.indexOf("{");
    const fin = limpio.lastIndexOf("}");
    resultado = JSON.parse(limpio.slice(ini, fin + 1));
  } catch {
    return json({ error: "La IA respondió en un formato inesperado. Intenta de nuevo.", crudo: texto.slice(0, 300) }, 502);
  }

  return json({ ok: true, resultado });
};

export const config = { path: "/api/analizar-comprobante" };
