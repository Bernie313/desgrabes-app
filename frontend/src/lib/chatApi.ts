import { supabase } from "./supabaseClient";

export type Modo = "estudio" | "caso_clinico" | "practicar";

export interface Source {
  n: number;
  label: string;
  year: string | null;
  source_filename: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatResponse {
  answer: string;
  sources: Source[];
}

export class AccessDeniedError extends Error {}

const CHAT_FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`;

export async function askChat(
  modo: Modo,
  pregunta: string,
  historial: ChatMessage[] = [],
): Promise<ChatResponse> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    throw new Error("No hay sesión activa.");
  }

  const res = await fetch(CHAT_FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ modo, pregunta, historial }),
  });

  if (res.status === 403) {
    const body = await res.json().catch(() => ({}));
    throw new AccessDeniedError(body.error ?? "Acceso denegado.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Error del servidor (${res.status})`);
  }

  return res.json();
}
