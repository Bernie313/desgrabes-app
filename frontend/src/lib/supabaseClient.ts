import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Solo la anon key vive en el cliente: por diseño, solo permite lo que las
// políticas RLS de Supabase autoricen (aquí, nada directo — todo pasa por la Edge Function).
export const supabase = createClient(supabaseUrl, supabaseAnonKey);
