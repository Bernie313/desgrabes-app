import type { Modo } from "../lib/chatApi";

interface Props {
  modo: Modo;
  onChange: (modo: Modo) => void;
}

export function ModeToggle({ modo, onChange }: Props) {
  return (
    <div className="mode-toggle" role="tablist" aria-label="Modo de consulta">
      <button
        role="tab"
        aria-selected={modo === "estudio"}
        className={modo === "estudio" ? "active" : ""}
        onClick={() => onChange("estudio")}
      >
        Modo Estudio
      </button>
      <button
        role="tab"
        aria-selected={modo === "caso_clinico"}
        className={modo === "caso_clinico" ? "active" : ""}
        onClick={() => onChange("caso_clinico")}
      >
        Modo Caso Clínico
      </button>
    </div>
  );
}
