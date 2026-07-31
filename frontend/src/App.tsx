import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabaseClient";
import { Login } from "./components/Login";
import { ModeToggle } from "./components/ModeToggle";
import { Chat } from "./components/Chat";
import type { Modo } from "./lib/chatApi";

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [modo, setModo] = useState<Modo>("estudio");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoadingSession(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  if (loadingSession) {
    return <p>Cargando...</p>;
  }

  if (!session) {
    return <Login />;
  }

  return (
    <div className="app">
      <header>
        <h1>Desgrabes ULA</h1>
        <button onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
      </header>
      <ModeToggle modo={modo} onChange={setModo} />
      <Chat key={modo} modo={modo} />
    </div>
  );
}
