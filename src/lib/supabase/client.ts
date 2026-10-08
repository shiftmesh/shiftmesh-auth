"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicEnv } from "@/lib/env";

/**
 * Browser Supabase client. Uses the public publishable key only.
 * Import this from Client Components. Do not create a service-role client.
 */
export function createBrowserSupabaseClient() {
  const env = getSupabasePublicEnv();
  if (!env.ok) {
    throw new Error(env.message);
  }

  return createBrowserClient(env.url, env.publishableKey);
}
