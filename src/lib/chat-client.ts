import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
// Phone recognition is not proof of ownership. Production must verify the phone
// through WhatsApp or SMS before allowing access to customer appointments.
// Data is stored in Lovable Cloud PostgreSQL, not browser storage. A production
// migration to a separately owned PostgreSQL database should use a verified API.
export function createChatClient() {
  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Connection unavailable");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}
