import { useState } from "react";
import { AccessDeniedError, askChat, type Modo, type Source } from "../lib/chatApi";

interface Turn {
  pregunta: string;
  respuesta?: string;
  sources?: Source[];
  error?: string;
  loading: boolean;
}

const DISCLAIMER_ESTUDIO =
  "Herramienta de apoyo educativo basada en el material de clase (desgrabes). No sustituye el criterio clínico ni la supervisión de un docente o médico tratante.";

interface Props {
  modo: Modo;
}

export function Chat({ modo }: Props) {
  const [pregunta, setPregunta] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [accessDenied, setAccessDenied] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pregunta.trim();
    if (!trimmed) return;

    const index = turns.length;
    setTurns((prev) => [...prev, { pregunta: trimmed, loading: true }]);
    setPregunta("");

    try {
      const { answer, sources } = await askChat(modo, trimmed);
      setTurns((prev) => {
        const next = [...prev];
        next[index] = { pregunta: trimmed, respuesta: answer, sources, loading: false };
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
        next[index] = { pregunta: trimmed, error: message, loading: false };
        return next;
      });
    }
  };

  if (accessDenied) {
    return <p className="access-denied">{accessDenied}</p>;
  }

  return (
    <div className="chat">
      {modo === "caso_clinico" && <p className="disclaimer-banner">⚠️ Uso exclusivamente educativo: este modo sugiere diagnósticos diferenciales y manejo como ejercicio de estudio. No sustituye el criterio clínico supervisado.</p>}

      <div className="chat-history">
        {turns.map((turn, i) => (
          <div className="turn" key={i}>
            <p className="pregunta">{turn.pregunta}</p>
            {turn.loading && <p className="loading">Consultando los desgrabes...</p>}
            {turn.error && <p className="error">{turn.error}</p>}
            {turn.respuesta && (
              <>
                <p className="respuesta">{turn.respuesta}</p>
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
              </>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="chat-input">
        <input
          value={pregunta}
          onChange={(e) => setPregunta(e.target.value)}
          placeholder={modo === "estudio" ? "Ej: resumen de manejo de insuficiencia cardíaca descompensada" : "Describe el caso clínico..."}
        />
        <button type="submit">Enviar</button>
      </form>

      <p className="footer-disclaimer">{DISCLAIMER_ESTUDIO}</p>
    </div>
  );
}
