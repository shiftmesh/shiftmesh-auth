import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicEnv } from "@/lib/env";

/**
 * Server Supabase client bound to the request cookies.
 * Call this from Server Components, Server Actions, and Route Handlers.
 * The publishable key is the only credential. There is no service-role client.
 */
export async function createServerSupabaseClient() {
  const env = getSupabasePublicEnv();
  if (!env.ok) {
    throw new Error(env.message);
  }

  const cookieStore = await cookies();

  return createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot write cookies. src/proxy.ts refreshes the session.
        }
      },
    },
  });
}
