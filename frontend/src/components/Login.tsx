import { useState } from "react";
import { supabase } from "../lib/supabaseClient";

export function Login() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    setStatus("sending");
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmed,
      options: { emailRedirectTo: window.location.href },
    });

    if (error) {
      setErrorMsg(error.message);
      setStatus("error");
    } else {
      setStatus("sent");
    }
  };

  return (
    <div className="login-screen">
      <h1>Desgrabes ULA</h1>
      <p>Asistente de estudio médico basado en las clases de 4to y 5to año.</p>

      {status === "sent" ? (
        <p className="login-sent">
          ✅ Te enviamos un enlace a <strong>{email}</strong>. Ábrelo desde este mismo dispositivo para entrar.
        </p>
      ) : (
        <form onSubmit={handleLogin} className="login-form">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu-correo@ejemplo.com"
            required
          />
          <button type="submit" disabled={status === "sending"}>
            {status === "sending" ? "Enviando..." : "Enviarme un enlace de acceso"}
          </button>
          {status === "error" && <p className="error">{errorMsg}</p>}
        </form>
      )}
    </div>
  );
}
