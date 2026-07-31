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

interface ChatRequestBody {
  modo: "estudio" | "caso_clinico";
  pregunta: string;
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
  const res = await fetch("https://api.voyageai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${VOYAGE_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ input: [text], model: EMBEDDING_MODEL, input_type: "query" }),
  });
  if (!res.ok) {
    throw new Error(`Voyage embeddings error: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.data[0].embedding;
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

async function callClaude(systemPrompt: string, userMessage: string, highEffort: boolean): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 2048,
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: userMessage }],
      ...(highEffort ? { thinking: { type: "adaptive" } } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Claude API error: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  const textBlock = data.content.find((block: { type: string }) => block.type === "text");
  return textBlock?.text ?? "";
}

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

  const { modo, pregunta } = body;
  if (!pregunta || (modo !== "estudio" && modo !== "caso_clinico")) {
    return jsonResponse({ error: "Parámetros inválidos: se requiere 'modo' ('estudio'|'caso_clinico') y 'pregunta'." }, 400);
  }

  try {
    const queryEmbedding = await embedQuery(pregunta);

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

    const systemPrompt = modo === "estudio" ? SYSTEM_PROMPT_ESTUDIO : SYSTEM_PROMPT_CASO_CLINICO;
    const userMessage = `${pregunta}\n\n---\nFragmentos de clase disponibles:\n\n${contextBlock}`;

    let answer = await callClaude(systemPrompt, userMessage, modo === "caso_clinico");
    if (modo === "caso_clinico") {
      answer += DISCLAIMER_CASO_CLINICO;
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
    return jsonResponse({ error: "Error interno procesando la consulta." }, 500);
  }
});
