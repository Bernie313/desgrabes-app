import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AccessDeniedError, askChat, type ChatMessage, type Modo, type Source } from "../lib/chatApi";

interface Turn {
  pregunta: string;
  respuesta?: string;
  sources?: Source[];
  error?: string;
  loading: boolean;
}

const DISCLAIMER_ESTUDIO =
  "Herramienta de apoyo educativo basada en el material de clase (desgrabes). No sustituye el criterio clínico ni la supervisión de un docente o médico tratante.";

const PLACEHOLDERS: Record<Modo, string> = {
  estudio: "Ej: resumen de manejo de la hemorragia postparto",
  caso_clinico: "Describe el caso clínico...",
  practicar: "Escribe un tema (ej: preeclampsia) o pulsa 'Caso al azar'",
};

function StethoscopeLoader() {
  return (
    <div className="steth-loader-wrap">
      <svg className="steth-loader" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle className="draw" pathLength={100} cx="44" cy="48" r="7" />
        <path className="draw" pathLength={100} d="M44 41 C44 26 30 30 30 20" />
        <path className="draw" pathLength={100} d="M30 20 C30 12 22 14 22 10" />
        <path className="draw" pathLength={100} d="M30 20 C30 12 38 14 38 10" />
        <circle className="dot" cx="22" cy="9" r="2.6" />
        <circle className="dot" cx="38" cy="9" r="2.6" />
      </svg>
      <span className="loading-text">Auscultando los desgrabes…</span>
    </div>
  );
}

// Convierte el Markdown de la respuesta a texto que WhatsApp muestra bien.
function toWhatsApp(md: string): string {
  return md
    .replace(/^#{1,6}\s+/gm, "")          // quita marcadores de título (#, ##, ...)
    .replace(/\*\*(.+?)\*\*/g, "*$1*")    // negrita **x** -> *x* (formato WhatsApp)
    .replace(/^\s*[-*]\s+/gm, "• ")       // viñetas -> •
    .replace(/^\s*\|?[-:\s|]{3,}\|?\s*$/gm, "") // quita filas separadoras de tabla
    .replace(/\|/g, "  ")                  // aplana columnas de tabla
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function compartirWhatsApp(respuesta: string, sources?: Source[]) {
  const cuerpo = toWhatsApp(respuesta);
  const fuentes =
    sources && sources.length > 0
      ? "\n\n_Fuentes:_\n" + sources.map((s) => `[${s.n}] ${s.label}${s.year ? ` (${s.year})` : ""}`).join("\n")
      : "";
  const footer = "\n\n— vía Desgrabes ULA";
  const texto = cuerpo + fuentes + footer;
  window.open("https://wa.me/?text=" + encodeURIComponent(texto), "_blank", "noopener");
}

interface Props {
  modo: Modo;
}

const storageKey = (modo: Modo) => `desgrabes-chat-${modo}`;

export function Chat({ modo }: Props) {
  const [pregunta, setPregunta] = useState("");
  const [turns, setTurns] = useState<Turn[]>(() => {
    try {
      const guardado = sessionStorage.getItem(storageKey(modo));
      return guardado ? (JSON.parse(guardado) as Turn[]) : [];
    } catch {
      return [];
    }
  });
  const [accessDenied, setAccessDenied] = useState<string | null>(null);

  // Guarda la conversación (solo turnos completos) para que sobreviva un refresco.
  useEffect(() => {
    try {
      const completos = turns.filter((t) => !t.loading);
      sessionStorage.setItem(storageKey(modo), JSON.stringify(completos));
    } catch {
      /* almacenamiento no disponible: se ignora */
    }
  }, [turns, modo]);

  const limpiar = () => {
    setTurns([]);
    try {
      sessionStorage.removeItem(storageKey(modo));
    } catch {
      /* ignore */
    }
  };

  const enviar = async (texto: string) => {
    const trimmed = texto.trim();
    // En "practicar" se permite iniciar sin texto (caso al azar).
    if (!trimmed && !(modo === "practicar" && turns.length === 0)) return;

    // La memoria: turnos previos ya completados (pregunta + respuesta).
    const historial: ChatMessage[] = turns
      .filter((t) => t.respuesta)
      .flatMap((t) => [
        { role: "user" as const, content: t.pregunta },
        { role: "assistant" as const, content: t.respuesta as string },
      ]);

    const index = turns.length;
    const preguntaMostrada = trimmed || "🎲 Plantéame un caso al azar";
    setTurns((prev) => [...prev, { pregunta: preguntaMostrada, loading: true }]);
    setPregunta("");

    try {
      const { answer, sources } = await askChat(modo, trimmed, historial);
      setTurns((prev) => {
        const next = [...prev];
        next[index] = { pregunta: preguntaMostrada, respuesta: answer, sources, loading: false };
        return next;
      });
    } catch (err) {
      if (err instanceof AccessDeniedError) {
        setAccessDenied(err.message);
        return;
      }
      const message = err instanceof Error ? err.message : "Error desconocido";
      setTurns((prev) => {
        const next = [...prev];
        next[index] = { pregunta: preguntaMostrada, error: message, loading: false };
        return next;
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    enviar(pregunta);
  };

  if (accessDenied) {
    return <p className="access-denied">{accessDenied}</p>;
  }

  const mostrarDisclaimer = modo === "caso_clinico" || modo === "practicar";
  const anyLoading = turns.some((t) => t.loading);

  return (
    <div className="chat">
      {mostrarDisclaimer && (
        <p className="disclaimer-banner">
          ⚠️ Uso exclusivamente educativo: este modo razona sobre diagnósticos y manejo como ejercicio de estudio. No sustituye el criterio clínico supervisado.
        </p>
      )}

      {turns.length > 0 && (
        <div className="chat-toolbar">
          <button className="nueva-btn" onClick={limpiar}>🗑️ Nueva conversación</button>
        </div>
      )}

      {modo === "practicar" && turns.length === 0 && (
        <div className="practica-intro">
          <p>El tutor te planteará un caso clínico y lo resolverán juntos, paso a paso. Escribe un tema o pide uno al azar.</p>
          <button className="azar-btn" onClick={() => enviar("sorpréndeme")} disabled={anyLoading}>
            🎲 Caso al azar
          </button>
        </div>
      )}

      <div className="chat-history">
        {turns.map((turn, i) => (
          <div className="turn" key={i}>
            <p className="pregunta">{turn.pregunta}</p>
            {turn.loading && <StethoscopeLoader />}
            {turn.error && <p className="error">{turn.error}</p>}
            {turn.respuesta && (
              <>
                <div className="respuesta">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.respuesta}</ReactMarkdown>
                </div>
                {turn.sources && turn.sources.length > 0 && (
                  <div className="fuentes">
                    <strong>Fuentes:</strong>
                    <ul>
                      {turn.sources.map((s) => (
                        <li key={s.n}>
                          [{s.n}] {s.label} {s.year ? `(${s.year})` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <button
                  className="share-btn"
                  onClick={() => compartirWhatsApp(turn.respuesta as string, turn.sources)}
                >
                  📲 Compartir por WhatsApp
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="chat-input">
        <input
          value={pregunta}
          onChange={(e) => setPregunta(e.target.value)}
          placeholder={PLACEHOLDERS[modo]}
        />
        <button type="submit" disabled={anyLoading}>Enviar</button>
      </form>

      <p className="footer-disclaimer">{DISCLAIMER_ESTUDIO}</p>
    </div>
  );
}
