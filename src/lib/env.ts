/**
 * Public environment values for the browser and server.
 * Do not read service-role keys, secret keys, database passwords, or access tokens here.
 */

const SECRET_KEY_MARKERS = ["sb_secret_", "service_role"] as const;

export type SupabasePublicEnv =
  | { ok: true; url: string; publishableKey: string }
  | { ok: false; message: string };

export function getPublicEnv() {
  return {
    appName: process.env.NEXT_PUBLIC_APP_NAME ?? "ShiftMesh Auth",
  };
}

export function getSupabasePublicEnv(): SupabasePublicEnv {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

  if (!url || !publishableKey) {
    return {
      ok: false,
      message:
        "Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local, then restart the dev server.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false,
      message: "NEXT_PUBLIC_SUPABASE_URL must be a valid https URL.",
    };
  }

  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return {
      ok: false,
      message:
        "NEXT_PUBLIC_SUPABASE_URL must be the https project URL, not a database connection string.",
    };
  }

  const normalizedKey = publishableKey.toLowerCase();
  if (SECRET_KEY_MARKERS.some((marker) => normalizedKey.includes(marker))) {
    return {
      ok: false,
      message:
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be the publishable key. Do not use a secret or service-role key.",
    };
  }

  return { ok: true, url, publishableKey };
}

/** Local Supabase on this machine. Hosted project URLs are not local development. */
export function isLoopbackSupabaseUrl(url: string) {
  try {
    const hostname = new URL(url).hostname;
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

export function usesLocalDevelopmentDatabase() {
  const env = getSupabasePublicEnv();
  return env.ok && isLoopbackSupabaseUrl(env.url);
}
