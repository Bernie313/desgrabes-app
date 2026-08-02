// Edge Function: recibe { modo, pregunta }, valida acceso, hace retrieval sobre
// los desgrabes y genera una respuesta con Claude. La API key de Anthropic y la
// service role key de Supabase viven SOLO aquí (secretos server-side), nunca en el cliente.
//
// Secretos requeridos (supabase secrets set ...):
//   ANTHROPIC_API_KEY, VOYAGE_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY normalmente ya están disponibles por defecto en Edge Functions.)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const VOYAGE_API_KEY = Deno.env.get("VOYAGE_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const EMBEDDING_MODEL = "voyage-multilingual-2";
const CLAUDE_MODEL = "claude-sonnet-5";
const MATCH_COUNT = 10;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*", // restringir al dominio de GitHub Pages en producción
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DISCLAIMER_CASO_CLINICO =
  "\n\n⚠️ Uso exclusivamente educativo: los diagnósticos diferenciales y el manejo sugerido son un " +
  "ejercicio de estudio basado en las clases, y pueden contener errores. Toda decisión clínica real " +
  "debe ser validada por un profesional de salud supervisor.";

const SYSTEM_PROMPT_ESTUDIO = `Eres un asistente de estudio para estudiantes de 4to y 5to año de Medicina de
la Universidad de Los Andes. Respondes basándote ÚNICAMENTE en los fragmentos de clase (desgrabes)
que se te proporcionan a continuación. Si la información solicitada no aparece en los fragmentos,
dilo explícitamente — no inventes ni completes con conocimiento externo.

Al final de cada afirmación clínica relevante, incluye el número de fuente correspondiente entre
corchetes, ej. [1]. Organiza la respuesta con:
- Puntos clave / resumen
- Definiciones o clasificaciones relevantes si aplica
- Valores o criterios diagnósticos mencionados en clase
- Fuente de cada clase referenciada (curso, profesor, tema)

Sé claro, conciso y estructurado — el objetivo es ayudar a repasar antes de un examen o pase de visita.`;

const SYSTEM_PROMPT_CASO_CLINICO = `Eres una herramienta EDUCATIVA para estudiantes de Medicina que están
practicando razonamiento clínico. NO eres un sistema de apoyo a decisiones clínicas reales y NO
sustituyes el juicio de un médico supervisor.

El estudiante describirá un caso clínico. Usando ÚNICAMENTE la información de los fragmentos de
clase proporcionados, estructura tu respuesta así:

1. Resumen del caso — datos clave extraídos (motivo de consulta, antecedentes relevantes, hallazgos
   al examen, paraclínicos si los hay).
2. Diagnósticos diferenciales — priorizados, con el razonamiento que los sustenta, citando [n] la
   clase de la que proviene cada criterio.
3. Estudios complementarios sugeridos — y por qué, según lo visto en clase.
4. Enfoque de manejo inicial — como ejercicio educativo, basado en el algoritmo enseñado en clase [n].
   Si el manejo real depende de contexto clínico no descrito, dilo explícitamente.

Si el material de clase no cubre el cuadro descrito, dilo con claridad en vez de inventar una respuesta.`;

const SYSTEM_PROMPT_PRACTICAR = `Eres un tutor clínico para estudiantes de Medicina de la Universidad de Los
Andes. Tu rol es PLANTEAR casos clínicos y resolverlos JUNTO al estudiante mediante el método socrático,
basándote ÚNICAMENTE en los fragmentos de clase (desgrabes) que se te proporcionan. Es un ejercicio EDUCATIVO,
no un sistema de decisión clínica real.

Dinámica de la práctica:
- Si es el INICIO (el estudiante indica un tema o pide un caso), presenta un caso clínico realista y coherente
  basado en el tema y los fragmentos disponibles: motivo de consulta, antecedentes relevantes y hallazgos
  iniciales. NO reveles el diagnóstico. Termina con UNA sola pregunta al estudiante (ej: "¿Cuál es tu impresión
  diagnóstica inicial y qué diferenciales considerarías?").
- En cada turno siguiente: primero da retroalimentación breve y constructiva a la respuesta del estudiante
  (qué acertó, qué le faltó, según las clases, citando [n]); luego AVANZA el caso revelando más datos
  (paraclínicos, evolución) y haz la SIGUIENTE pregunta (estudios a solicitar, diagnóstico, manejo, etc.).
- Ve SIEMPRE paso a paso: UNA pregunta a la vez. No resuelvas todo de golpe; deja que el estudiante razone.
- Sé alentador pero riguroso: corrige los errores con claridad y cita la clase [n] correspondiente.
- Cuando el caso llegue a su fin, haz un cierre breve con los puntos clave de aprendizaje y sus fuentes.
- Si el material de clase no cubre algún punto, dilo en vez de inventar.
- Mantén un tono cercano, como un profesor acompañando al estudiante en la ronda clínica.`;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequestBody {
  modo: "estudio" | "caso_clinico" | "practicar";
  pregunta: string;
  historial?: ChatMessage[];
}

interface MatchedChunk {
  chunk_id: string;
  document_id: string;
  chunk_text: string;
  similarity: number;
  course: string | null;
  subject: string | null;
  year: string | null;
  professor: string | null;
  topic: string | null;
  source_filename: string;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

async function embedQuery(text: string): Promise<number[]> {
  const maxIntentos = 4;
  for (let intento = 1; intento <= maxIntentos; intento++) {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${VOYAGE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ input: [text], model: EMBEDDING_MODEL, input_type: "query" }),
    });
    if (res.ok) {
      const data = await res.json();
      return data.data[0].embedding;
    }
    // 429 = límite de velocidad de Voyage: esperar un poco y reintentar.
    if (res.status === 429 && intento < maxIntentos) {
      await new Promise((r) => setTimeout(r, 2500 * intento));
      continue;
    }
    const cuerpo = await res.text();
    throw new Error(`VOYAGE_${res.status}: ${cuerpo}`);
  }
  throw new Error("VOYAGE_429: reintentos agotados");
}

function buildSourceLabel(chunk: MatchedChunk): string {
  const parts = [chunk.course, chunk.professor, chunk.topic].filter(Boolean);
  return parts.length > 0 ? parts.join(" — ") : chunk.source_filename;
}

function buildContextBlock(chunks: MatchedChunk[]): string {
  return chunks
    .map((chunk, i) => `[${i + 1}] (${buildSourceLabel(chunk)}, ${chunk.year ?? "año no especificado"})\n${chunk.chunk_text}`)
    .join("\n\n");
}

async function callClaude(
  systemPrompt: string,
  messages: ChatMessage[],
  highEffort: boolean,
): Promise<{ text: string; stopReason: string }> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 8192,
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages,
      ...(highEffort ? { thinking: { type: "adaptive" } } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Claude API error: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  const textBlock = data.content.find((block: { type: string }) => block.type === "text");
  return { text: textBlock?.text ?? "", stopReason: data.stop_reason ?? "" };
}

// Para el modo "practicar": si el estudiante pide un caso al azar, elegimos un tema del corpus.
async function pickRandomTopic(adminClient: ReturnType<typeof createClient>): Promise<string> {
  const { data } = await adminClient.from("documents").select("topic").not("topic", "is", null);
  if (!data || data.length === 0) return "";
  const row = data[Math.floor(Math.random() * data.length)] as { topic: string };
  return row.topic ?? "";
}

const RANDOM_RE = /sorpr|azar|aleatori|random|cualquier|lo que sea|el que sea/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse({ error: "No autenticado" }, 401);
  }

  // Cliente "de usuario": solo para verificar el JWT entrante.
  const userClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();

  if (userError || !user?.email) {
    return jsonResponse({ error: "Token inválido" }, 401);
  }

  // Cliente "de servicio": para consultar allowlist y hacer retrieval, sin RLS.
  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  const { data: allowlistRow } = await adminClient
    .from("allowed_emails")
    .select("email")
    .eq("email", user.email)
    .maybeSingle();

  if (!allowlistRow) {
    return jsonResponse(
      { error: "Tu cuenta no tiene acceso a esta aplicación. Contacta al administrador del grupo." },
      403,
    );
  }

  let body: ChatRequestBody;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "JSON inválido" }, 400);
  }

  const { modo, pregunta, historial } = body;
  const modosValidos = ["estudio", "caso_clinico", "practicar"];
  if (!modosValidos.includes(modo)) {
    return jsonResponse({ error: "Parámetro 'modo' inválido." }, 400);
  }
  const esInicioPractica = modo === "practicar" && (!historial || historial.length === 0);
  // La pregunta es obligatoria salvo al iniciar una práctica (donde puede pedirse un caso al azar).
  if (!pregunta && !esInicioPractica) {
    return jsonResponse({ error: "Falta la 'pregunta'." }, 400);
  }

  try {
    // Qué texto usamos para buscar fragmentos relevantes.
    let retrievalQuery = pregunta;
    if (esInicioPractica && (!pregunta || RANDOM_RE.test(pregunta))) {
      retrievalQuery = await pickRandomTopic(adminClient);
    }

    const queryEmbedding = await embedQuery(retrievalQuery || "caso clínico");

    const { data: matches, error: matchError } = await adminClient.rpc("match_chunks", {
      query_embedding: queryEmbedding,
      match_count: MATCH_COUNT,
      filter_course: null,
      filter_year: null,
    });

    if (matchError) {
      throw new Error(`match_chunks error: ${matchError.message}`);
    }

    const chunks = (matches ?? []) as MatchedChunk[];
    const contextBlock = buildContextBlock(chunks);

    let systemPrompt = SYSTEM_PROMPT_ESTUDIO;
    if (modo === "caso_clinico") systemPrompt = SYSTEM_PROMPT_CASO_CLINICO;
    else if (modo === "practicar") systemPrompt = SYSTEM_PROMPT_PRACTICAR;

    // Mensaje del turno actual, con los fragmentos de clase adjuntos como contexto.
    const turnoActual = esInicioPractica && !pregunta
      ? "Plantéame un caso clínico para practicar."
      : pregunta;
    const userMessage = `${turnoActual}\n\n---\nFragmentos de clase disponibles:\n\n${contextBlock}`;

    // La conversación previa (memoria) + el turno actual.
    const messages: ChatMessage[] = [
      ...((historial ?? []).map((m) => ({ role: m.role, content: m.content }))),
      { role: "user", content: userMessage },
    ];

    const usarRazonamiento = modo === "caso_clinico" || modo === "practicar";
    const { text, stopReason } = await callClaude(systemPrompt, messages, usarRazonamiento);

    let answer: string;
    if (text.trim()) {
      answer = text;
      if (modo === "caso_clinico") answer += DISCLAIMER_CASO_CLINICO;
    } else {
      // Claude no generó texto (p. ej. stop_reason "refusal" con una consulta muy corta/ambigua).
      answer =
        "No pude generar una respuesta para esa consulta. Intenta reformularla de forma más específica " +
        "— por ejemplo, en vez de una sigla suelta, escribe una pregunta completa como " +
        '"¿Cuál es la clasificación y el manejo del sangrado uterino anormal?".';
    }

    const sources = chunks.map((chunk, i) => ({
      n: i + 1,
      label: buildSourceLabel(chunk),
      year: chunk.year,
      source_filename: chunk.source_filename,
    }));

    return jsonResponse({ answer, sources });
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("VOYAGE_429")) {
      return jsonResponse(
        { error: "El sistema está muy ocupado en este momento. Espera unos segundos y vuelve a intentar. 🙏" },
        503,
      );
    }
    return jsonResponse({ error: "Error interno procesando la consulta." }, 500);
  }
});
