import type { Modo } from "../lib/chatApi";

interface Props {
  modo: Modo;
  onChange: (modo: Modo) => void;
}

const MODOS: { id: Modo; label: string }[] = [
  { id: "estudio", label: "📚 Estudio" },
  { id: "caso_clinico", label: "🩺 Resolver caso" },
  { id: "practicar", label: "🎓 Practicar caso" },
];

export function ModeToggle({ modo, onChange }: Props) {
  return (
    <div className="mode-toggle" role="tablist" aria-label="Modo de consulta">
      {MODOS.map((m) => (
        <button
          key={m.id}
          role="tab"
          aria-selected={modo === m.id}
          className={modo === m.id ? "active" : ""}
          onClick={() => onChange(m.id)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
