import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client. Server-only: the password-gated /admin panel,
 * cron jobs, signed storage uploads and other server actions that must bypass
 * RLS after doing their own authorisation check.
 *
 * The public anon key has NO write access to trucks, schedules, photos, QR codes
 * or settings any more, so every admin write goes through this client.
 * Returns null if SUPABASE_SERVICE_ROLE_KEY is not set.
 */
export function getServiceSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const hasServiceRole = () => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

/** Like getServiceSupabase() but throws when the key is missing. */
export function requireServiceSupabase(): SupabaseClient {
  const client = getServiceSupabase();
  if (!client) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return client;
}
